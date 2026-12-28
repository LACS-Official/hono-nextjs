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
 * - 定时策略：由 /api/cron/keep-alive 每次调用时检查「今日是否已成功备份」，
 *   若未备份则自动执行一次（无需额外配置定时任务）；也可单独通过 /api/cron/db-backup 调度/手动触发。
 */

import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { gzipSync } from 'node:zlib'
import { failoverPool, getFailoverStatusEnsured, runOnInactiveCandidate } from './db-failover'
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
  trigger: 'manual' | 'daily' | 'cron'
  status: 'success' | 'failed'
  tableCount?: number
  rowCount?: number
  rawSizeBytes?: number
  sizeBytes?: number
  sha256?: string
  storage?: 'supabase-storage' | 'backup-db' | 'local'
  location?: string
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

async function buildSnapshot(): Promise<{
  snapshot: {
    version: number
    createdAt: string
    source: { host: string; database: string }
    tables: Record<string, SnapshotTable>
  }
  tableCount: number
  rowCount: number
}> {
  const tableRes = await failoverPool.query(
    `SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
      ORDER BY table_name`
  )
  const tableNames = (tableRes.rows || [])
    .map((r: any) => String(r.table_name || ''))
    .filter(Boolean)
  if (!tableNames.length) {
    throw new Error('当前业务库没有任何 public 表，无法备份')
  }

  const status = await getFailoverStatusEnsured().catch(() => null)
  const tables: Record<string, SnapshotTable> = {}
  let rowCount = 0

  for (const name of tableNames) {
    const res = await failoverPool.query(`SELECT * FROM public.${quoteIdent(name)}`)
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
        host: status?.activeHost || 'unknown',
        database: status?.activeDatabase || 'postgres',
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
export async function runDatabaseBackup(opts: { trigger?: DbBackupRecord['trigger'] } = {}): Promise<DbBackupRecord> {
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
    const { snapshot, tableCount, rowCount } = await buildSnapshot()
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
    if (rest && serviceKey) {
      const uploadRest = { url: rest.url, key: serviceKey }
      try {
        await uploadToStorage(uploadRest, filename, gz)
        record.storage = 'supabase-storage'
        record.location = `supabase-storage:${STORAGE_BUCKET}/${filename}`
        await pruneStorageBackups(uploadRest)
        stored = true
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
