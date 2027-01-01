/**
 * 数据库自动备份（业务库快照）
 *
 * - 数据源：故障转移连接池当前活跃的业务数据主库（Neon 等；Supabase 永不作为业务数据主库），
 *   主库异常时自动取健康备库
 * - 备份方式：导出 public 全部基表结构与数据为 JSON 快照并 gzip 压缩，计算 sha256
 * - 存储位置（按可用性依次尝试）：
 *     1) Supabase Storage 私有桶（对象存储，非数据库；默认 db-backups，需要真正的 service_role 密钥）
 *     2) 独立备库 public._lacs_db_backups 表（非当前活跃的业务数据候选库，与主库物理隔离）
 *     3) Supabase 系统设置库的备份表 public._lacs_db_backups（仅存放备份快照，不参与业务读写）
 *     4) 本地磁盘 backups/auto（仅非 Vercel 的自建/1Panel 部署可用）
 * - 历史记录：写入 system_settings.db_backup_history（JSON 数组，最多 30 条）
 * - 备用库副本：除首次成功写入的存储位置外，还会把同一份快照再写入独立备库 public._lacs_db_backups
 *   （触发源不是恢复前快照时），保证「主库数据每日备份到备用库」始终成立
 * - 定时策略：由 /api/cron/keep-alive 每次调用时检查「今日是否已成功备份」，
 *   若未备份则自动执行一次（无需额外配置定时任务）；也可单独通过 /api/cron/db-backup 调度/手动触发。
 */

import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { gzipSync, gunzipSync } from 'node:zlib'
import { failoverPool, getFailoverStatusEnsured, runOnInactiveCandidate, withCandidatePool } from './db-failover'
import {
  getSupabaseRestConfig,
  readSystemSettingRow,
  systemSettingsConnectionString,
  upsertSystemSettingRow,
} from './db-failover-config'

export const DB_BACKUP_HISTORY_KEY = 'db_backup_history'
export const DB_BACKUP_HISTORY_ID = 'db_backup_history'
const MAX_HISTORY = 30
const BACKUP_RETENTION = Math.max(3, parseInt(process.env.DB_BACKUP_KEEP || '14', 10) || 14)
const STORAGE_BUCKET = process.env.DB_BACKUP_STORAGE_BUCKET || 'db-backups'
const AUTO_BACKUP_RETRY_MS = 60 * 60_000

export interface DbBackupRecord {
  id: string
  createdAt: string
  trigger: 'manual' | 'daily' | 'cron' | 'pre-restore'
  status: 'success' | 'failed'
  tableCount?: number
  rowCount?: number
  rawSizeBytes?: number
  sizeBytes?: number
  sha256?: string
  storage?: 'supabase-storage' | 'backup-db' | 'local'
  location?: string
  /** 备用库副本写入结果（同一份快照额外写入独立备库 _lacs_db_backups） */
  standbyMirror?: { ok: boolean; target?: string; error?: string }
  sourceHost?: string
  sourceDatabase?: string
  durationMs?: number
  error?: string
}

function firstNonEmpty(...values: Array<string | undefined | null>): string {
  for (const v of values) {
    const s = (v || '').trim()
    if (s) return s
  }
  return ''
}

function beijingDateStr(value: Date | string): string {
  const t = new Date(value).getTime() + 8 * 3600_000
  return new Date(t).toISOString().slice(0, 10)
}

/**
 * 仅返回真正的 service_role 密钥（Supabase Storage 建桶/上传需要绕过 RLS）。
 * 注意：项目历史环境变量里的 SUPABASE_SERVICE_KEY 可能是 anon 角色 JWT，不能用于 Storage；
 * 这里通过解析 JWT 的 role 或识别新版 sb_secret_ 前缀来确认，避免误用导致上传失败。
 */
function storageServiceKey(): string {
  const candidates = [
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    process.env.SUPABASE_SERVICE_ROLE,
    process.env.SUPABASE_SERVICE_KEY,
    process.env.SUPABASE_SECRET_KEY,
  ]
  for (const raw of candidates) {
    const key = (raw || '').trim()
    if (!key) continue
    if (key.startsWith('sb_secret_')) return key
    try {
      const payload = JSON.parse(Buffer.from(key.split('.')[1] || '', 'base64url').toString('utf8'))
      if (payload?.role === 'service_role') return key
    } catch {
      /* ignore malformed */
    }
  }
  return ''
}

function toBytes(buf: any): Uint8Array<ArrayBuffer> {
  const ab = new ArrayBuffer(buf.byteLength)
  new Uint8Array(ab).set(buf as ArrayLike<number>)
  return new Uint8Array(ab)
}

function quoteIdent(name: string): string {
  return `"${String(name).replace(/"/g, '""')}"`
}

/** 读取备份历史（最新在前） */
export async function readBackupHistory(): Promise<DbBackupRecord[]> {
  try {
    const res = await readSystemSettingRow(DB_BACKUP_HISTORY_KEY)
    if (!res.row?.value) return []
    let val: any = res.row.value
    if (typeof val === 'string') val = JSON.parse(val)
    if (!Array.isArray(val)) return []
    return val
      .filter((x) => x && typeof x === 'object' && typeof x.createdAt === 'string')
      .slice(0, MAX_HISTORY) as DbBackupRecord[]
  } catch (err) {
    console.warn('[db-backup] 读取备份历史失败:', (err as Error)?.message || err)
    return []
  }
}

async function appendBackupHistory(record: DbBackupRecord): Promise<void> {
  try {
    const history = await readBackupHistory()
    const next = [record, ...history.filter((h) => h.id !== record.id)].slice(0, MAX_HISTORY)
    await upsertSystemSettingRow({
      id: DB_BACKUP_HISTORY_ID,
      category: 'database',
      key: DB_BACKUP_HISTORY_KEY,
      value: JSON.stringify(next),
      description: '数据库自动备份历史记录（最近 30 次）',
      type: 'json',
      is_secret: true,
      updated_at: new Date().toISOString(),
      updated_by: 'db-backup',
    })
  } catch (err) {
    console.warn('[db-backup] 写入备份历史失败:', (err as Error)?.message || err)
  }
}

// ---------------------------------------------------------------------------
// Supabase Storage 操作
// ---------------------------------------------------------------------------

async function ensureStorageBucket(rest: { url: string; key: string }): Promise<void> {
  // 先查询 bucket 是否存在
  try {
    const head = await fetch(`${rest.url}/storage/v1/bucket/${encodeURIComponent(STORAGE_BUCKET)}`, {
      headers: { apikey: rest.key, Authorization: `Bearer ${rest.key}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    })
    if (head.ok) return
  } catch {
    /* 继续尝试创建 */
  }
  const create = await fetch(`${rest.url}/storage/v1/bucket`, {
    method: 'POST',
    headers: {
      apikey: rest.key,
      Authorization: `Bearer ${rest.key}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ id: STORAGE_BUCKET, name: STORAGE_BUCKET, public: false }),
    cache: 'no-store',
    signal: AbortSignal.timeout(8000),
  })
  if (create.ok) return
  const text = await create.text().catch(() => '')
  // 已存在（409 / Duplicate）视为成功
  if (create.status === 409 || /already exists|duplicate/i.test(text)) return
  throw new Error(`创建存储桶失败: HTTP ${create.status} ${text.slice(0, 160)}`)
}

async function uploadToStorage(
  rest: { url: string; key: string },
  filename: string,
  data: any
): Promise<void> {
  await ensureStorageBucket(rest)
  const res = await fetch(
    `${rest.url}/storage/v1/object/${encodeURIComponent(STORAGE_BUCKET)}/${encodeURIComponent(filename)}`,
    {
      method: 'POST',
      headers: {
        apikey: rest.key,
        Authorization: `Bearer ${rest.key}`,
        'Content-Type': 'application/gzip',
        'Cache-Control': '3600',
        'x-upsert': 'true',
      },
      body: data,
      cache: 'no-store',
      signal: AbortSignal.timeout(30_000),
    }
  )
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`上传备份到 Supabase Storage 失败: HTTP ${res.status} ${text.slice(0, 200)}`)
  }
}

async function pruneStorageBackups(rest: { url: string; key: string }): Promise<void> {
  try {
    const listRes = await fetch(`${rest.url}/storage/v1/object/list/${encodeURIComponent(STORAGE_BUCKET)}`, {
      method: 'POST',
      headers: {
        apikey: rest.key,
        Authorization: `Bearer ${rest.key}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        prefix: '',
        limit: 100,
        offset: 0,
        sortBy: { column: 'name', order: 'desc' },
      }),
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
    })
    if (!listRes.ok) return
    const items = (await listRes.json().catch(() => [])) as Array<{ name?: string }>
    const backupFiles = items
      .map((i) => i.name || '')
      .filter((n) => /^db-backup-.*\.json\.gz$/.test(n))
      .sort()
      .reverse()
    const old = backupFiles.slice(BACKUP_RETENTION)
    for (const name of old) {
      await fetch(
        `${rest.url}/storage/v1/object/${encodeURIComponent(STORAGE_BUCKET)}/${encodeURIComponent(name)}`,
        {
          method: 'DELETE',
          headers: { apikey: rest.key, Authorization: `Bearer ${rest.key}` },
          cache: 'no-store',
          signal: AbortSignal.timeout(8000),
        }
      ).catch(() => {})
    }
  } catch {
    /* 清理失败不影响备份结果 */
  }
}

// ---------------------------------------------------------------------------
// 本地磁盘（非 Vercel 自建部署）
// ---------------------------------------------------------------------------

function localBackupDir(): string {
  return process.env.DB_BACKUP_LOCAL_DIR || path.join(process.cwd(), 'backups', 'auto')
}

function saveToLocal(filename: string, data: any): void {
  const dir = localBackupDir()
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, filename), data)
  try {
    const files = fs
      .readdirSync(dir)
      .filter((n) => /^db-backup-.*\.json\.gz$/.test(n))
      .sort()
      .reverse()
    for (const name of files.slice(BACKUP_RETENTION)) {
      fs.unlinkSync(path.join(dir, name))
    }
  } catch {
    /* 清理失败不影响备份结果 */
  }
}

// ---------------------------------------------------------------------------
// 快照生成
// ---------------------------------------------------------------------------

interface SnapshotTable {
  columns: string[]
  rows: Record<string, unknown>[]
}

async function buildSnapshot(opts: {
  query?: QueryFn
  source?: { host: string; database: string }
} = {}): Promise<{
  snapshot: {
    version: number
    createdAt: string
    source: { host: string; database: string }
    tables: Record<string, SnapshotTable>
  }
  tableCount: number
  rowCount: number
}> {
  const query: QueryFn = opts.query || ((text, values) => failoverPool.query(text, values))
  const tableRes = await query(
    `SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
      ORDER BY table_name`
  )
  // _lacs_ 前缀为内部表（例如 _lacs_db_backups 备份存储），不进入快照也不参与恢复
  const tableNames = (tableRes.rows || [])
    .map((r: any) => String(r.table_name || ''))
    .filter((n: string) => Boolean(n) && !n.startsWith('_lacs_'))
  if (!tableNames.length) {
    throw new Error('当前业务库没有任何 public 表，无法备份')
  }

  const status = opts.source ? null : await getFailoverStatusEnsured().catch(() => null)
  const tables: Record<string, SnapshotTable> = {}
  let rowCount = 0

  for (const name of tableNames) {
    const res = await query(`SELECT * FROM public.${quoteIdent(name)}`)
    const rows = (res.rows || []) as Record<string, unknown>[]
    const columns = res.fields?.length
      ? res.fields.map((f: any) => String(f.name))
      : rows.length
        ? Object.keys(rows[0])
        : []
    tables[name] = { columns, rows }
    rowCount += rows.length
  }

  return {
    snapshot: {
      version: 1,
      createdAt: new Date().toISOString(),
      source: {
        host: opts.source?.host || status?.activeHost || 'unknown',
        database: opts.source?.database || status?.activeDatabase || 'postgres',
      },
      tables,
    },
    tableCount: tableNames.length,
    rowCount,
  }
}

interface BackupDbWriteParams {
  id: string
  filename: string
  sizeBytes: number
  sha256: string
  tableCount: number
  rowCount: number
  data: Uint8Array
}

type QueryFn = (text: string, values?: any[]) => Promise<any>

/** 在目标库的 public._lacs_db_backups 表写入一份备份，并按保留策略清理旧备份 */
async function writeBackupIntoDb(query: QueryFn, params: BackupDbWriteParams): Promise<void> {
  await query(`
    CREATE TABLE IF NOT EXISTS public._lacs_db_backups (
      id text PRIMARY KEY,
      filename text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      size_bytes bigint,
      sha256 text,
      table_count integer,
      row_count integer,
      data bytea NOT NULL
    )
  `)
  await query(
    `INSERT INTO public._lacs_db_backups (id, filename, created_at, size_bytes, sha256, table_count, row_count, data)
     VALUES ($1,$2,now(),$3,$4,$5,$6,$7)
     ON CONFLICT (id) DO NOTHING`,
    [
      params.id,
      params.filename,
      params.sizeBytes,
      params.sha256,
      params.tableCount,
      params.rowCount,
      Buffer.from(params.data),
    ]
  )
  // 仅保留最近 BACKUP_RETENTION 份
  await query(
    `DELETE FROM public._lacs_db_backups WHERE id NOT IN (
       SELECT id FROM public._lacs_db_backups ORDER BY created_at DESC LIMIT $1
     )`,
    [BACKUP_RETENTION]
  )
}

/**
 * 将备份写入独立备库（非当前活跃的业务数据候选库）的 _lacs_db_backups 表。
 * 这样主库整体不可用时，备份仍存在于另一个数据库/服务商侧（例如 Neon 备库）。
 */
async function saveToBackupDb(params: BackupDbWriteParams): Promise<{ name: string }> {
  return runOnInactiveCandidate(async (pool, cand) => {
    await writeBackupIntoDb((text, values) => pool.query(text, values), params)
    return { name: cand.name || cand.id }
  })
}

/**
 * 将备份写入 Supabase 系统设置库的备份表（public._lacs_db_backups）。
 * 仅用于存放备份快照，不参与任何业务读写；当没有其它独立业务备库可存时作为隔离兜底。
 */
async function saveToSettingsDbBackupTable(params: BackupDbWriteParams): Promise<{ name: string }> {
  const connectionString = systemSettingsConnectionString()
  if (!connectionString) throw new Error('SYSTEM_SETTINGS_DATABASE_URL 未配置')
  const { Client } = await import('pg')
  const local =
    /(^|[/@])(localhost|127\.0\.0\.1)([:/]|$)/i.test(connectionString) || /[?&]sslmode=disable/i.test(connectionString)
  const client = new Client({
    connectionString,
    ssl: local ? undefined : { rejectUnauthorized: false },
    connectionTimeoutMillis: 6000,
    query_timeout: 30_000,
  } as any)
  try {
    await client.connect()
    await writeBackupIntoDb((text, values) => client.query(text, values), params)
    return { name: 'Supabase 备份存储' }
  } finally {
    await client.end().catch(() => {})
  }
}

/** 立即执行一次数据库备份 */
export async function runDatabaseBackup(
  opts: { trigger?: DbBackupRecord['trigger']; query?: QueryFn; source?: { host: string; database: string } } = {}
): Promise<DbBackupRecord> {
  const start = Date.now()
  const trigger = opts.trigger || 'manual'
  const now = new Date()
  const record: DbBackupRecord = {
    id: `bk_${now.getTime()}_${Math.random().toString(36).slice(2, 8)}`,
    createdAt: now.toISOString(),
    trigger,
    status: 'failed',
  }

  try {
    const { snapshot, tableCount, rowCount } = await buildSnapshot({ query: opts.query, source: opts.source })
    record.sourceHost = snapshot.source.host
    record.sourceDatabase = snapshot.source.database
    record.tableCount = tableCount
    record.rowCount = rowCount

    const raw = new TextEncoder().encode(JSON.stringify(snapshot))
    const gz = toBytes(gzipSync(toBytes(raw), { level: 6 }))
    const sha256 = crypto.createHash('sha256').update(gz).digest('hex')
    const stamp = now.toISOString().replace(/[:.]/g, '-').replace('T', '_').slice(0, 19)
    const filename = `db-backup-${stamp}-${trigger}.json.gz`

    record.rawSizeBytes = raw.length
    record.sizeBytes = gz.length
    record.sha256 = sha256

    // ---- 存储目标选择（按可用性依次尝试）----
    // 1) Supabase Storage 对象存储（需要真正的 service_role 密钥）
    // 2) 独立业务备库（把备份快照写入非当前活跃的业务候选库，与主库物理隔离；无需额外密钥）
    // 3) Supabase 系统设置库的备份表（仅存快照，不参与业务读写）
    // 4) 本地磁盘 backups/auto（仅非 Vercel 自建部署）
    const storageErrors: string[] = []
    let stored = false
    const writeParams: BackupDbWriteParams = {
      id: record.id,
      filename,
      sizeBytes: gz.length,
      sha256,
      tableCount,
      rowCount,
      data: gz,
    }

    const rest = getSupabaseRestConfig()
    const serviceKey = storageServiceKey()
    let storedVia: 'storage' | 'standby-db' | 'settings-db' | 'local' | null = null
    let standbyName = ''
    if (rest && serviceKey) {
      const uploadRest = { url: rest.url, key: serviceKey }
      try {
        await uploadToStorage(uploadRest, filename, gz)
        record.storage = 'supabase-storage'
        record.location = `supabase-storage:${STORAGE_BUCKET}/${filename}`
        await pruneStorageBackups(uploadRest)
        stored = true
        storedVia = 'storage'
      } catch (uploadErr) {
        storageErrors.push(`Supabase Storage: ${String((uploadErr as Error)?.message || uploadErr).slice(0, 160)}`)
      }
    }

    if (!stored) {
      try {
        const info = await saveToBackupDb(writeParams)
        record.storage = 'backup-db'
        record.location = `backup-db:${info.name}/_lacs_db_backups/${filename}`
        stored = true
        storedVia = 'standby-db'
        standbyName = info.name
      } catch (dbErr) {
        storageErrors.push(`备库存储: ${String((dbErr as Error)?.message || dbErr).slice(0, 160)}`)
      }
    }

    if (!stored) {
      try {
        const info = await saveToSettingsDbBackupTable(writeParams)
        record.storage = 'backup-db'
        record.location = `backup-db:${info.name}/_lacs_db_backups/${filename}`
        stored = true
        storedVia = 'settings-db'
      } catch (settingsErr) {
        storageErrors.push(`Supabase 备份存储: ${String((settingsErr as Error)?.message || settingsErr).slice(0, 160)}`)
      }
    }

    if (!stored && !process.env.VERCEL) {
      try {
        saveToLocal(filename, gz)
        record.storage = 'local'
        record.location = `local:backups/auto/${filename}`
        stored = true
        storedVia = 'local'
      } catch (localErr) {
        storageErrors.push(`本地磁盘: ${String((localErr as Error)?.message || localErr).slice(0, 160)}`)
      }
    }

    if (!stored) {
      throw new Error(
        `没有可用的备份存储目标（${storageErrors.join(' ; ') || '未配置任何目标'}）。` +
          '请在环境变量配置真正的 SUPABASE_SERVICE_ROLE_KEY 以启用 Supabase Storage，或配置第二个可连接的独立业务备库存放备份，或确保 SYSTEM_SETTINGS_DATABASE_URL 可用。'
      )
    }

    // 备份已落在其它位置时，再向独立备库写入同一份快照作为固定副本；
    // 备库副本失败不影响本次备份结果，只在记录中标注。
    const isPreRestore = trigger === 'pre-restore'
    if (!isPreRestore) {
      if (storedVia === 'standby-db') {
        record.standbyMirror = { ok: true, target: standbyName }
      } else {
        try {
          const info = await saveToBackupDb(writeParams)
          record.standbyMirror = { ok: true, target: info.name }
        } catch (mirrorErr) {
          record.standbyMirror = {
            ok: false,
            error: String((mirrorErr as Error)?.message || mirrorErr).slice(0, 160),
          }
        }
      }
    }

    record.status = 'success'
  } catch (err) {
    record.status = 'failed'
    record.error = String((err as Error)?.message || err).slice(0, 300)
  }

  record.durationMs = Date.now() - start
  await appendBackupHistory(record)
  return record
}

/**
 * 每日自动备份检查（由 keep-alive 定时任务调用）：
 *  - 今天（北京时间）已有成功备份 → 跳过
 *  - 最近 1 小时内刚失败过 → 跳过（避免每分钟调用都重试刷错误）
 *  - 否则执行一次备份
 */
export async function runDailyBackupIfDue(opts: { force?: boolean } = {}): Promise<{
  ran: boolean
  reason?: string
  record?: DbBackupRecord
}> {
  const history = await readBackupHistory()
  if (!opts.force) {
    const today = beijingDateStr(new Date())
    const todaySuccess = history.find(
      (h) => h.status === 'success' && beijingDateStr(h.createdAt) === today
    )
    if (todaySuccess) {
      return { ran: false, reason: '今日（北京时间）已完成自动备份', record: todaySuccess }
    }
    const last = history[0]
    if (last && last.status === 'failed' && Date.now() - new Date(last.createdAt).getTime() < AUTO_BACKUP_RETRY_MS) {
      return { ran: false, reason: '最近一次备份失败未满 1 小时，暂不重试', record: last }
    }
  }
  const record = await runDatabaseBackup({ trigger: 'daily' })
  return { ran: true, record }
}

// ---------------------------------------------------------------------------
// 备份读取 / 下载 / 恢复
// ---------------------------------------------------------------------------

export class BackupValidationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'BackupValidationError'
  }
}

function backupFilenameFromRecord(record: DbBackupRecord): string {
  const loc = record.location || ''
  const m = loc.match(/db-backup-[^/\\:]+\.json\.gz/)
  if (m) return m[0]
  return `${record.id}.json.gz`
}

async function readBackupBytesFromDb(query: QueryFn, id: string): Promise<Uint8Array | null> {
  try {
    const res = await query(`SELECT data FROM public._lacs_db_backups WHERE id = $1 LIMIT 1`, [id])
    const data = res?.rows?.[0]?.data
    if (!data) return null
    return new Uint8Array(Buffer.isBuffer(data) ? data : Buffer.from(data))
  } catch (err) {
    // 备份表尚未创建时按「未找到」处理，继续尝试其它来源
    if (/does not exist|42P01/i.test(String((err as Error)?.message || err))) return null
    throw err
  }
}

async function readBackupBytesFromSettingsDb(id: string): Promise<Uint8Array | null> {
  const connectionString = systemSettingsConnectionString()
  if (!connectionString) return null
  const { Client } = await import('pg')
  const local =
    /(^|[/@])(localhost|127\.0\.0\.1)([:/]|$)/i.test(connectionString) || /[?&]sslmode=disable/i.test(connectionString)
  const client = new Client({
    connectionString,
    ssl: local ? undefined : { rejectUnauthorized: false },
    connectionTimeoutMillis: 6000,
    query_timeout: 30_000,
  } as any)
  try {
    await client.connect()
    return await readBackupBytesFromDb((text, values) => client.query(text, values), id)
  } finally {
    await client.end().catch(() => {})
  }
}

/** 读取备份文件内容并按记录中的 sha256 校验，来源按记录存储位置依次回退 */
export async function getBackupBytes(record: DbBackupRecord): Promise<{ filename: string; data: Uint8Array }> {
  const filename = backupFilenameFromRecord(record)
  const errors: string[] = []
  let data: Uint8Array | null = null
  const storage = record.storage || ''

  const tryStorage = async () => {
    if (storage === 'supabase-storage') {
      const rest = getSupabaseRestConfig()
      const key = storageServiceKey()
      if (!rest || !key) throw new Error('未配置 Supabase service_role 密钥')
      const res = await fetch(
        `${rest.url}/storage/v1/object/${encodeURIComponent(STORAGE_BUCKET)}/${encodeURIComponent(filename)}`,
        {
          headers: { apikey: key, Authorization: `Bearer ${key}` },
          cache: 'no-store',
          signal: AbortSignal.timeout(30_000),
        }
      )
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      data = new Uint8Array(await res.arrayBuffer())
    } else if (storage === 'backup-db') {
      try {
        data = await runOnInactiveCandidate(async (pool) => await readBackupBytesFromDb((t, v) => pool.query(t, v), record.id))
      } catch (err) {
        errors.push(`备库读取失败: ${String((err as Error)?.message || err).slice(0, 160)}`)
      }
      if (!data) data = await readBackupBytesFromSettingsDb(record.id)
    } else if (storage === 'local') {
      const file = path.join(localBackupDir(), filename)
      data = new Uint8Array(fs.readFileSync(file))
    } else {
      throw new Error('未知的备份存储位置')
    }
  }

  try {
    await tryStorage()
  } catch (err) {
    errors.push(String((err as Error)?.message || err).slice(0, 160))
  }

  // 记录中的存储位置不可用时，再按其余来源兜底
  if (!data) {
    if (storage !== 'supabase-storage') {
      const rest = getSupabaseRestConfig()
      const key = storageServiceKey()
      if (rest && key) {
        try {
          const res = await fetch(
            `${rest.url}/storage/v1/object/${encodeURIComponent(STORAGE_BUCKET)}/${encodeURIComponent(filename)}`,
            {
              headers: { apikey: key, Authorization: `Bearer ${key}` },
              cache: 'no-store',
              signal: AbortSignal.timeout(30_000),
            }
          )
          if (res.ok) data = new Uint8Array(await res.arrayBuffer())
        } catch {
          /* ignore */
        }
      }
    }
    if (!data) {
      try {
        data = await readBackupBytesFromSettingsDb(record.id)
      } catch (err) {
        errors.push(`Supabase 备份存储读取失败: ${String((err as Error)?.message || err).slice(0, 160)}`)
      }
    }
    if (!data && !process.env.VERCEL) {
      try {
        data = new Uint8Array(fs.readFileSync(path.join(localBackupDir(), filename)))
      } catch {
        /* ignore */
      }
    }
  }

  if (!data) throw new Error(`备份文件不可用：${errors.join(' ; ') || '所有存储来源均未找到该备份'}`)

  if (record.sha256) {
    const actual = crypto.createHash('sha256').update(data).digest('hex')
    if (actual !== record.sha256) throw new Error('备份文件校验失败：sha256 与备份记录不一致')
  }
  return { filename, data }
}

export interface DbRestoreResult {
  backupId: string
  target: { id: string; name: string; host: string; database: string }
  preRestoreBackupId: string | null
  restoredTables: string[]
  skippedTables: string[]
  restoredRows: number
  warnings: string[]
  durationMs: number
}

function restoreValue(value: unknown): unknown {
  if (value === undefined || value === null) return null
  if (typeof value === 'object') {
    const v = value as any
    // JSON 序列化后的 bytea 会变成 { type: 'Buffer', data: [...] }
    if (v.type === 'Buffer' && Array.isArray(v.data)) return Buffer.from(v.data)
  }
  return value
}

/**
 * 把指定备份恢复到某个候选库。
 * 安全约束：必须输入目标库名确认；恢复前先对目标库做一次快照（trigger=pre-restore），快照失败则中止；
 * 恢复在单个事务内执行，失败整体回滚；只恢复快照与目标库都存在的表，_lacs_ 内部表不参与。
 */
export async function restoreBackupToCandidate(input: {
  backupId: string
  targetId: string
  confirmName: string
}): Promise<DbRestoreResult> {
  const started = Date.now()
  const backupId = String(input.backupId || '').trim()
  const targetId = String(input.targetId || '').trim()
  const confirmName = String(input.confirmName || '').trim()
  if (!backupId) throw new BackupValidationError('缺少备份 ID')
  if (!targetId) throw new BackupValidationError('请选择恢复目标库')

  const history = await readBackupHistory()
  const record = history.find((h) => h.id === backupId)
  if (!record) throw new BackupValidationError('备份记录不存在')
  if (record.status !== 'success') throw new BackupValidationError('该记录不是成功备份，不能用于恢复')

  const { data } = await getBackupBytes(record)
  let snapshot: any
  try {
    snapshot = JSON.parse(gunzipSync(data as unknown as Uint8Array<ArrayBuffer>).toString('utf8'))
  } catch (err) {
    throw new Error(`备份文件解压或解析失败：${String((err as Error)?.message || err).slice(0, 160)}`)
  }
  if (!snapshot || typeof snapshot.tables !== 'object' || !snapshot.tables) {
    throw new Error('备份文件格式不正确：缺少 tables')
  }
  const snapshotTables = snapshot.tables as Record<string, SnapshotTable>

  return withCandidatePool(targetId, async (pool, cand) => {
    if (confirmName !== cand.database) {
      throw new BackupValidationError(`确认库名不匹配：请输入目标库名「${cand.database}」`)
    }

    // 1) 恢复前快照（仅针对目标库），失败则中止恢复
    let preRestoreBackupId: string | null = null
    try {
      const pre = await runDatabaseBackup({
        trigger: 'pre-restore',
        query: (text, values) => pool.query(text, values),
        source: { host: cand.host, database: cand.database },
      })
      if (pre.status !== 'success') throw new Error(pre.error || '未知错误')
      preRestoreBackupId = pre.id
    } catch (err) {
      throw new Error(`恢复前快照失败，已中止恢复：${String((err as Error)?.message || err).slice(0, 200)}`)
    }

    const warnings: string[] = []
    const client = await pool.connect()
    try {
      await client.query('BEGIN')

      const existingRes = await client.query(
        `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`
      )
      const existing = new Set((existingRes.rows || []).map((r: any) => String(r.table_name)))
      const snapshotNames = Object.keys(snapshotTables).filter((n) => !n.startsWith('_lacs_'))
      const toRestore = snapshotNames.filter((n) => existing.has(n))
      const skippedTables = snapshotNames.filter((n) => !existing.has(n))
      if (!toRestore.length) {
        throw new BackupValidationError('目标库中没有与备份匹配的表，已取消恢复')
      }

      const colsRes = await client.query(
        `SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'public'`
      )
      const targetColumns = new Map<string, Set<string>>()
      for (const row of colsRes.rows || []) {
        const t = String(row.table_name)
        if (!targetColumns.has(t)) targetColumns.set(t, new Set())
        targetColumns.get(t)!.add(String(row.column_name))
      }

      // 关闭外键与触发器检查（无权限时忽略，仍通过单条 TRUNCATE 处理表间引用）
      await client.query('SAVEPOINT sp_replica')
      try {
        await client.query(`SET LOCAL session_replication_role = 'replica'`)
        await client.query('RELEASE SAVEPOINT sp_replica')
      } catch {
        await client.query('ROLLBACK TO SAVEPOINT sp_replica')
      }

      const tableList = toRestore.map((n) => `public.${quoteIdent(n)}`).join(', ')
      await client.query(`TRUNCATE TABLE ${tableList} RESTART IDENTITY`)

      let restoredRows = 0
      for (const name of toRestore) {
        const table = snapshotTables[name]
        const rows = Array.isArray(table?.rows) ? (table.rows as Record<string, unknown>[]) : []
        const allowed = targetColumns.get(name) || new Set<string>()
        const snapshotCols = Array.isArray(table?.columns) && table.columns.length ? table.columns : rows[0] ? Object.keys(rows[0]) : []
        const cols = snapshotCols.filter((c) => allowed.has(c))
        const droppedCols = snapshotCols.filter((c) => !allowed.has(c))
        if (droppedCols.length) warnings.push(`${name}: 目标库缺少列 ${droppedCols.join(', ')}，已跳过这些列`)
        if (!rows.length) continue
        if (!cols.length) {
          warnings.push(`${name}: 没有可写入的列，跳过 ${rows.length} 行`)
          continue
        }
        const colSql = cols.map((c) => quoteIdent(c)).join(', ')
        const CHUNK = 200
        for (let start = 0; start < rows.length; start += CHUNK) {
          const chunk = rows.slice(start, start + CHUNK)
          const values: unknown[] = []
          const tuples: string[] = []
          for (const row of chunk) {
            const placeholders = cols.map((c) => {
              values.push(restoreValue(row[c]))
              return `$${values.length}`
            })
            tuples.push(`(${placeholders.join(', ')})`)
          }
          await client.query(
            `INSERT INTO public.${quoteIdent(name)} (${colSql}) VALUES ${tuples.join(', ')}`,
            values
          )
          restoredRows += chunk.length
        }
      }

      // 重置自增序列，避免恢复后新增记录的 id 冲突
      const seqRes = await client.query(
        `SELECT table_name, column_name FROM information_schema.columns
          WHERE table_schema = 'public' AND (column_default LIKE 'nextval(%' OR is_identity = 'YES')`
      )
      const restoredSet = new Set(toRestore)
      for (const row of seqRes.rows || []) {
        const tableName = String(row.table_name)
        const columnName = String(row.column_name)
        if (!restoredSet.has(tableName)) continue
        try {
          const seqLookup = await client.query(`SELECT pg_get_serial_sequence($1, $2) AS seq`, [
            `public.${tableName}`,
            columnName,
          ])
          const seq = seqLookup.rows?.[0]?.seq
          if (!seq) continue
          const maxRes = await client.query(
            `SELECT MAX(${quoteIdent(columnName)}) AS max FROM public.${quoteIdent(tableName)}`
          )
          const max = maxRes.rows?.[0]?.max
          if (max === null || max === undefined) {
            await client.query(`SELECT setval($1, 1, false)`, [seq])
          } else {
            await client.query(`SELECT setval($1, $2, true)`, [seq, max])
          }
        } catch (err) {
          warnings.push(`${tableName}.${columnName}: 序列重置失败（${String((err as Error)?.message || err).slice(0, 120)}）`)
        }
      }

      await client.query('COMMIT')
      return {
        backupId,
        target: { id: cand.id, name: cand.name, host: cand.host, database: cand.database },
        preRestoreBackupId,
        restoredTables: toRestore,
        skippedTables,
        restoredRows,
        warnings,
        durationMs: Date.now() - started,
      } satisfies DbRestoreResult
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {})
      throw err
    } finally {
      client.release()
    }
  })
}
