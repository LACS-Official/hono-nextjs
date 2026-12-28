/**
 * 多数据库故障转移配置存储
 *
 * 配置持久化在 Supabase 数据库 system_settings 表（category=database, key=db_failover_config），
 * 不再依赖 DATABASE_URL / DATABASE_FALLBACK_URLS 环境变量。
 *
 * 读取/写入走 Supabase PostgREST（HTTPS 443），因此：
 *   - 不需要 5432 直连即可拿到候选库列表（主库、备库都在配置里）
 *   - 运行期修改主库（如在管理面板把备库设为主库）会写回 Supabase，重启后依然生效
 */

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
  updatedAt?: string | null
}

function supabaseRest(): { url: string; key: string } | null {
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL || '').replace(/\/+$/, '')
  const key =
    process.env.SUPABASE_SERVICE_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    ''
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
    candidates.push({
      id,
      name: String(item.name || id),
      url,
      enabled: item.enabled !== false,
      note: typeof item.note === 'string' ? item.note : undefined,
    })
  }
  if (!candidates.length) return null
  const enabledIds = candidates.filter((c) => c.enabled !== false).map((c) => c.id)
  let primary = String(val.primary || '')
  if (!enabledIds.includes(primary)) primary = enabledIds[0] || candidates[0].id
  return {
    primary,
    candidates,
    updatedAt: typeof val.updatedAt === 'string' ? val.updatedAt : null,
  }
}

/**
 * 从 Supabase system_settings 读取故障转移配置。
 * 配置不存在时返回 null；网络/接口异常时抛出，由调用方决定是否回退 env。
 */
export async function loadDbFailoverConfig(): Promise<DbFailoverConfig | null> {
  const rest = supabaseRest()
  if (!rest) return null
  const res = await fetch(
    `${rest.url}/rest/v1/system_settings?key=eq.${encodeURIComponent(DB_FAILOVER_CONFIG_KEY)}&select=value,updated_at&limit=1`,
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
    throw new Error(`读取 db_failover_config 失败: HTTP ${res.status} ${text.slice(0, 160)}`)
  }
  const rows = (await res.json().catch(() => [])) as Array<{ value?: string; updated_at?: string }>
  if (!Array.isArray(rows) || rows.length === 0) return null
  const cfg = normalizeConfig(rows[0].value)
  if (!cfg) return null
  if (rows[0].updated_at) cfg.updatedAt = rows[0].updated_at
  return cfg
}

/** 将故障转移配置写回 Supabase system_settings（upsert） */
export async function saveDbFailoverConfig(
  cfg: { primary: string; candidates: DbCandidateConfig[] },
  updatedBy = 'system'
): Promise<DbFailoverConfig> {
  const rest = supabaseRest()
  if (!rest) throw new Error('Supabase 未配置（缺少 NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_KEY），无法保存多库配置')
  const normalized = normalizeConfig({ primary: cfg.primary, candidates: cfg.candidates })
  if (!normalized) throw new Error('多库配置无效：至少需要一个启用的 PostgreSQL 候选库')
  const now = new Date().toISOString()
  const payload = {
    ...normalized,
    updatedAt: now,
  }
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
      id: DB_FAILOVER_CONFIG_ID,
      category: 'database',
      key: DB_FAILOVER_CONFIG_KEY,
      value: JSON.stringify(payload),
      description: '多数据库自动故障转移配置（主库/备库候选，JSON）。在“系统设置-多库自动故障转移”中查看与切换。',
      type: 'json',
      is_secret: true,
      is_required: false,
      updated_at: now,
      updated_by: updatedBy.slice(0, 255),
    }),
    cache: 'no-store',
    signal: AbortSignal.timeout(8000),
  })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`保存 db_failover_config 失败: HTTP ${res.status} ${text.slice(0, 200)}`)
  }
  return { ...normalized, updatedAt: now }
}

/**
 * 兜底配置：仅当 Supabase 中尚未写入 db_failover_config（或 Supabase 不可达且运行期无缓存）时使用，
 * 正常运行时主库/备库完全由 Supabase 中的配置决定。
 */
export function envFallbackConfig(): DbFailoverConfig {
  const primary =
    process.env.DATABASE_URL ||
    process.env.SOFTWARE_DATABASE_URL ||
    process.env.ACTIVATION_CODES_DATABASE_URL ||
    ''
  const fallbacks = (process.env.DATABASE_FALLBACK_URLS || '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => /^postgres(ql)?:\/\//i.test(s))
  const candidates: DbCandidateConfig[] = []
  if (primary) candidates.push({ id: 'env-primary', name: '环境变量主库（兜底）', url: primary, enabled: true, note: 'Supabase 配置不可用时的兜底' })
  fallbacks.forEach((url, i) => {
    candidates.push({ id: `env-fallback-${i + 1}`, name: `环境变量备库 #${i + 1}`, url, enabled: true })
  })
  return { primary: candidates[0]?.id || '', candidates, updatedAt: null }
}
