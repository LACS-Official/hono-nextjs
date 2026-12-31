/**
 * 多数据库故障转移配置存储
 *
 * 配置持久化在 Supabase 数据库 system_settings 表（category=database, key=db_failover_config），
 * 不再依赖 DATABASE_URL / DATABASE_FALLBACK_URLS 环境变量。
 *
 * 读取/写入支持双通道：
 *   1) Supabase PostgREST（HTTPS 443）—— 不依赖 5432 直连即可拿到候选库列表
 *   2) 系统设置库 PostgreSQL 直连（SYSTEM_SETTINGS_DATABASE_URL）—— 作为 REST 不可用
 *      （例如线上未配置 SERVICE/ANON key 变量、RLS 限制读不到行）时的兜底通道
 *
 * 因此：运行期修改主库（如在管理面板把备库设为主库）会写回 Supabase，重启后依然生效。
 */

import {
  DEFAULT_FAILOVER_TUNING,
  normalizeFailoverTuning,
  type DbFailoverTuning,
} from './db-failover-tuning'

export type { DbFailoverTuning }

export const DB_FAILOVER_CONFIG_KEY = 'db_failover_config'
export const DB_FAILOVER_CONFIG_ID = 'db_failover_config'
export const DB_FAILOVER_STORAGE_LABEL = 'Supabase system_settings.db_failover_config'

export interface DbCandidateConfig {
  /** 稳定标识，如 supabase / neon-primary / neon-old */
  id: string
  /** 展示名称 */
  name: string
  /** PostgreSQL 连接串（含凭据，仅在服务端使用，严禁返回给前端） */
  url: string
  /** 是否启用（默认 true） */
  enabled?: boolean
  /** 备注 */
  note?: string
}

export interface DbFailoverConfig {
  /** 主库候选 id */
  primary: string
  candidates: DbCandidateConfig[]
  /** 可编辑运行参数（超时 / 重试 / 切换阈值 / 检查间隔 / 自动切换开关），缺省时使用默认值 */
  tuning?: DbFailoverTuning
  updatedAt?: string | null
}

export type ConfigLoadVia = 'rest' | 'pg'

export interface DbFailoverConfigLoadResult {
  config: DbFailoverConfig | null
  via: ConfigLoadVia | null
  error?: string
}

function firstNonEmpty(...values: Array<string | undefined | null>): string {
  for (const v of values) {
    const s = (v || '').trim()
    if (s) return s
  }
  return ''
}

/**
 * 解析 Supabase PostgREST 访问配置。
 * 兼容 Vercel / Supabase 集成的多种环境变量命名（旧版 ANON_KEY、新版 PUBLISHABLE_KEY、SERVICE_KEY 等）。
 */
export function getSupabaseRestConfig(): { url: string; key: string } | null {
  const url = firstNonEmpty(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_PROJECT_URL
  ).replace(/\/+$/, '')
  const key = firstNonEmpty(
    process.env.SUPABASE_SERVICE_KEY,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    process.env.SUPABASE_SERVICE_ROLE,
    process.env.SUPABASE_SECRET_KEY,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    process.env.SUPABASE_ANON_KEY,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_OR_ANON_KEY,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  )
  if (!url || !key) return null
  return { url, key }
}

/** 解析连接串，返回主机名与数据库名（不包含凭据） */
export function parseDbEndpoint(url: string): { host: string; database: string } {
  try {
    const u = new URL(url)
    return { host: u.hostname || 'unknown', database: (u.pathname || '/').replace(/^\//, '') || 'postgres' }
  } catch {
    return { host: 'unknown', database: 'unknown' }
  }
}

/**
 * 判断一个连接串 / 主机名是否指向 Supabase 数据库。
 *
 * 业务铁律：Supabase 只用于 Auth、登录日志与系统设置（含多库配置）存储，
 * **永远不能作为业务数据主库或业务数据备库**，不参与业务读写与故障转移切换。
 */
export function isSupabaseHost(hostOrUrl: string): boolean {
  if (!hostOrUrl) return false
  const raw = String(hostOrUrl).trim()
  const host = /^postgres(ql)?:\/\//i.test(raw) ? parseDbEndpoint(raw).host : raw
  const h = host.toLowerCase()
  return /(^|\.)supabase\.(com|co|in|net)$/.test(h)
}

/** 脱敏连接串：只保留 协议://用户:****@host:port/db */
export function maskConnectionString(url: string): string {
  try {
    const u = new URL(url)
    const user = u.username ? `${decodeURIComponent(u.username)}:****@` : ''
    return `${u.protocol}//${user}${u.host}${u.pathname}`
  } catch {
    return 'invalid-connection-string'
  }
}

function normalizeConfig(raw: unknown): DbFailoverConfig | null {
  let val: any = raw
  if (typeof val === 'string') {
    try {
      val = JSON.parse(val)
    } catch {
      return null
    }
  }
  if (!val || typeof val !== 'object') return null
  const list = Array.isArray(val.candidates) ? val.candidates : []
  const candidates: DbCandidateConfig[] = []
  const seen = new Set<string>()
  for (const item of list) {
    if (!item || typeof item !== 'object') continue
    const id = String(item.id || '').trim()
    const url = String(item.url || '').trim()
    if (!id || seen.has(id)) continue
    if (!/^postgres(ql)?:\/\//i.test(url)) continue
    seen.add(id)
    // 硬性规则：Supabase 永不作为业务数据候选库（无论配置里怎么写，一律强制停用）
    const forbidden = isSupabaseHost(url)
    candidates.push({
      id,
      name: String(item.name || id),
      url,
      enabled: forbidden ? false : item.enabled !== false,
      note: forbidden
        ? 'Supabase 仅用于 Auth/系统设置，禁止作为业务数据主库/备库（已强制停用）'
        : typeof item.note === 'string'
          ? item.note
          : undefined,
    })
  }
  if (!candidates.length) return null
  const enabledIds = candidates
    .filter((c) => c.enabled !== false && !isSupabaseHost(c.url))
    .map((c) => c.id)
  let primary = String(val.primary || '')
  if (!enabledIds.includes(primary)) primary = enabledIds[0] || ''
  return {
    primary,
    candidates,
    tuning: normalizeFailoverTuning(val.tuning),
    updatedAt: typeof val.updatedAt === 'string' ? val.updatedAt : null,
  }
}

/** 读取系统设置库（SYSTEM_SETTINGS_DATABASE_URL）的连接串 */
export function systemSettingsConnectionString(): string {
  return firstNonEmpty(process.env.SYSTEM_SETTINGS_DATABASE_URL, process.env.SYSTEM_SETTINGS_POOLER_URL)
}

export interface SystemSettingRow {
  id: string
  category: string
  key: string
  value: string
  description: string
  type: string
  is_secret: boolean
  updated_at: string
  updated_by: string
}

/** 通过系统设置库 PostgreSQL 直连读取 system_settings 的一行 */
export async function readSystemSettingRowByPg(
  key: string
): Promise<{ value?: unknown; updated_at?: string | Date | null } | null> {
  const connectionString = systemSettingsConnectionString()
  if (!connectionString) return null
  const { Client } = await import('pg')
  const local = /(^|[/@])(localhost|127\.0\.0\.1)([:/]|$)/i.test(connectionString) || /[?&]sslmode=disable/i.test(connectionString)
  const client = new Client({
    connectionString,
    ssl: local ? undefined : { rejectUnauthorized: false },
    connectionTimeoutMillis: 5000,
    query_timeout: 5000,
  } as any)
  try {
    await client.connect()
    const res = await client.query(
      `SELECT value, updated_at FROM public.system_settings WHERE key = $1 ORDER BY updated_at DESC NULLS LAST LIMIT 1`,
      [key]
    )
    if (!res.rows.length) return null
    return res.rows[0]
  } finally {
    await client.end().catch(() => {})
  }
}

/** 通过系统设置库 PostgreSQL 直连 upsert system_settings */
export async function upsertSystemSettingRowByPg(row: SystemSettingRow): Promise<void> {
  const connectionString = systemSettingsConnectionString()
  if (!connectionString) throw new Error('SYSTEM_SETTINGS_DATABASE_URL 未配置')
  const { Client } = await import('pg')
  const local = /(^|[/@])(localhost|127\.0\.0\.1)([:/]|$)/i.test(connectionString) || /[?&]sslmode=disable/i.test(connectionString)
  const client = new Client({
    connectionString,
    ssl: local ? undefined : { rejectUnauthorized: false },
    connectionTimeoutMillis: 5000,
    query_timeout: 8000,
  } as any)
  try {
    await client.connect()
    await client.query(
      `INSERT INTO public.system_settings
         (id, category, key, value, description, type, is_secret, is_required, updated_at, updated_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       ON CONFLICT (id) DO UPDATE SET
         category = EXCLUDED.category,
         key = EXCLUDED.key,
         value = EXCLUDED.value,
         description = EXCLUDED.description,
         type = EXCLUDED.type,
         is_secret = EXCLUDED.is_secret,
         updated_at = EXCLUDED.updated_at,
         updated_by = EXCLUDED.updated_by`,
      [
        row.id,
        row.category,
        row.key,
        row.value,
        row.description,
        row.type,
        row.is_secret,
        false,
        row.updated_at,
        row.updated_by,
      ]
    )
  } finally {
    await client.end().catch(() => {})
  }
}

async function readSystemSettingRowViaRest(
  rest: { url: string; key: string },
  settingKey: string
): Promise<{ value?: unknown; updated_at?: string | null } | null> {
  const res = await fetch(
    `${rest.url}/rest/v1/system_settings?key=eq.${encodeURIComponent(settingKey)}&select=value,updated_at&limit=1`,
    {
      headers: {
        apikey: rest.key,
        Authorization: `Bearer ${rest.key}`,
        Accept: 'application/json',
      },
      cache: 'no-store',
      signal: AbortSignal.timeout(6000),
    }
  )
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`HTTP ${res.status} ${text.slice(0, 160)}`)
  }
  const rows = (await res.json().catch(() => [])) as Array<{ value?: unknown; updated_at?: string | null }>
  if (!Array.isArray(rows) || rows.length === 0) return null
  return rows[0]
}

async function upsertSystemSettingRowViaRest(
  rest: { url: string; key: string },
  row: SystemSettingRow
): Promise<void> {
  const res = await fetch(`${rest.url}/rest/v1/system_settings?on_conflict=id`, {
    method: 'POST',
    headers: {
      apikey: rest.key,
      Authorization: `Bearer ${rest.key}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Prefer: 'resolution=merge-duplicates,return=minimal',
    },
    body: JSON.stringify({
      id: row.id,
      category: row.category,
      key: row.key,
      value: row.value,
      description: row.description,
      type: row.type,
      is_secret: row.is_secret,
      updated_at: row.updated_at,
      updated_by: row.updated_by,
    }),
    cache: 'no-store',
    signal: AbortSignal.timeout(8000),
  })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`HTTP ${res.status} ${text.slice(0, 160)}`)
  }
}

/**
 * 通用读取 system_settings 一行（REST 优先，不可用/无行时回退系统设置库 PG 直连）。
 * 返回来源与错误信息，便于调用方诊断。
 */
export async function readSystemSettingRow(
  settingKey: string
): Promise<{ row: { value?: unknown; updated_at?: string | Date | null } | null; via: ConfigLoadVia | null; error?: string }> {
  const errors: string[] = []
  const rest = getSupabaseRestConfig()
  if (rest) {
    try {
      const row = await readSystemSettingRowViaRest(rest, settingKey)
      if (row) return { row, via: 'rest' }
      errors.push('REST: 未找到配置行')
    } catch (err) {
      errors.push(`REST: ${String((err as Error)?.message || err).slice(0, 180)}`)
    }
  } else {
    errors.push('REST: 未配置 Supabase URL/Key 环境变量')
  }

  try {
    const row = await readSystemSettingRowByPg(settingKey)
    if (row) return { row, via: 'pg' }
    errors.push('PG: 未找到配置行')
  } catch (err) {
    errors.push(`PG: ${String((err as Error)?.message || err).slice(0, 180)}`)
  }
  return { row: null, via: null, error: errors.join(' ; ') }
}

/**
 * 通用写入 system_settings 一行（REST 优先，失败/不可用时回退 PG 直连 upsert）。
 * 返回实际成功的通道，全部失败时抛错（含双通道错误摘要）。
 */
export async function upsertSystemSettingRow(row: SystemSettingRow): Promise<ConfigLoadVia> {
  const errors: string[] = []
  const rest = getSupabaseRestConfig()
  if (rest) {
    try {
      await upsertSystemSettingRowViaRest(rest, row)
      return 'rest'
    } catch (err) {
      errors.push(`REST: ${String((err as Error)?.message || err).slice(0, 160)}`)
    }
  } else {
    errors.push('REST: 未配置 Supabase URL/Key 环境变量')
  }
  try {
    await upsertSystemSettingRowByPg(row)
    return 'pg'
  } catch (err) {
    errors.push(`PG: ${String((err as Error)?.message || err).slice(0, 160)}`)
  }
  throw new Error(`写入 system_settings(${row.key}) 失败（${errors.join(' ; ')}）`)
}

/**
 * 读取故障转移配置（双通道，并返回加载来源与错误信息，便于管理面板诊断）。
 *  - 先走 Supabase PostgREST（HTTPS）；
 *  - 若 REST 不可用 / 无配置行（可能缺少 key 或被 RLS 过滤），回退到系统设置库 PostgreSQL 直连；
 *  - 两通道都拿不到时返回 { config: null, error }，由调用方决定是否回退到环境变量。
 */
export async function loadDbFailoverConfigDetailed(): Promise<DbFailoverConfigLoadResult> {
  const result = await readSystemSettingRow(DB_FAILOVER_CONFIG_KEY)
  if (result.row) {
    const cfg = normalizeConfig(result.row.value)
    if (cfg) {
      if (result.row.updated_at) {
        const t =
          result.row.updated_at instanceof Date
            ? result.row.updated_at.toISOString()
            : String(result.row.updated_at)
        if (t) cfg.updatedAt = t
      }
      return { config: cfg, via: result.via }
    }
    return {
      config: null,
      via: null,
      error: `${result.error ? result.error + ' ; ' : ''}${result.via || '配置'} 行内容不是有效的多库配置`,
    }
  }
  return { config: null, via: null, error: result.error }
}

/**
 * 从 Supabase system_settings 读取故障转移配置。
 * 配置不存在时返回 null；所有通道都失败且无有效配置时抛错。
 */
export async function loadDbFailoverConfig(): Promise<DbFailoverConfig | null> {
  const result = await loadDbFailoverConfigDetailed()
  if (result.config) return result.config
  if (result.error) throw new Error(result.error)
  return null
}

/** 将故障转移配置写回 Supabase system_settings（REST 优先，失败/不可用时走 PG 直连 upsert） */
export async function saveDbFailoverConfig(
  cfg: { primary: string; candidates: DbCandidateConfig[]; tuning?: Partial<DbFailoverTuning> },
  updatedBy = 'system'
): Promise<DbFailoverConfig> {
  const normalized = normalizeConfig({ primary: cfg.primary, candidates: cfg.candidates, tuning: cfg.tuning })
  if (!normalized) throw new Error('多库配置无效：至少需要一个启用的 PostgreSQL 候选库')
  const now = new Date().toISOString()
  const payload = {
    ...normalized,
    updatedAt: now,
  }
  await upsertSystemSettingRow({
    id: DB_FAILOVER_CONFIG_ID,
    category: 'database',
    key: DB_FAILOVER_CONFIG_KEY,
    value: JSON.stringify(payload),
    description: '多数据库自动故障转移配置（主库/备库候选，JSON）。在“系统设置-多库自动故障转移”中查看与切换。',
    type: 'json',
    is_secret: true,
    updated_at: now,
    updated_by: updatedBy.slice(0, 255),
  })
  return { ...normalized, updatedAt: now }
}

function normalizeUrlKey(url: string): string {
  try {
    const u = new URL(url)
    return `${u.hostname.toLowerCase()}:${u.port || ''}${u.pathname}${u.username ? '/' + u.username.toLowerCase() : ''}`
  } catch {
    return url.trim()
  }
}

/**
 * 兜底配置：仅当 Supabase 中尚未写入 db_failover_config（或 Supabase 配置通道不可达）时使用。
 *
 * 硬性规则：Supabase 永远不作为业务数据主库/备库，因此这里会过滤掉所有 *.supabase.* 主机
 * （包括 SYSTEM_SETTINGS_DATABASE_URL 与可能误配的 DATABASE_URL），只保留 Neon 等独立业务数据库。
 */
export function envFallbackConfig(): DbFailoverConfig {
  const candidates: DbCandidateConfig[] = []
  const seen = new Set<string>()
  const push = (c: DbCandidateConfig) => {
    if (!c.url || !/^postgres(ql)?:\/\//i.test(c.url)) return
    if (isSupabaseHost(c.url)) return // Supabase 仅用于 Auth/系统设置，永不作为业务数据候选
    const key = normalizeUrlKey(c.url)
    if (seen.has(key)) return
    seen.add(key)
    candidates.push(c)
  }

  const primary =
    process.env.DATABASE_URL ||
    process.env.SOFTWARE_DATABASE_URL ||
    process.env.ACTIVATION_CODES_DATABASE_URL ||
    ''
  if (primary) {
    push({ id: 'env-primary', name: '环境变量主库（兜底）', url: primary, enabled: true, note: 'Supabase 配置不可用时的兜底' })
  }

  const fallbacks = (process.env.DATABASE_FALLBACK_URLS || '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => /^postgres(ql)?:\/\//i.test(s))
  fallbacks.forEach((url, i) => {
    push({ id: `env-fallback-${i + 1}`, name: `环境变量备库 #${i + 1}`, url, enabled: true })
  })

  const settingsUrl = systemSettingsConnectionString()
  if (settingsUrl && !isSupabaseHost(settingsUrl)) {
    // 非 Supabase 的系统设置库不一定是业务库，仅作为末位候选
    push({ id: 'env-settings-db', name: '系统设置库（兜底）', url: settingsUrl, enabled: true, note: 'SYSTEM_SETTINGS_DATABASE_URL' })
  }

  return { primary: candidates[0]?.id || '', candidates, tuning: { ...DEFAULT_FAILOVER_TUNING }, updatedAt: null }
}
