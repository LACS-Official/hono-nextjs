/**
 * 多数据库自动故障转移（Failover）核心模块
 *
 * 设计目标：
 *   - 单库配额超限（Neon HTTP 402）或连接中断时，应用不中断，自动切到健康备库。
 *   - 主库恢复后自动回切到主库（优先主库策略）。
 *   - 对业务代码零侵入：提供一个实现 drizzle neon-http client 接口的动态代理，
 *     drizzle-orm/neon-http 通过 client.query(sql, params, config) 调用，代理层
 *     在每次调用时按当前健康候选顺序尝试，失败即转移。
 *
 * 环境变量：
 *   DATABASE_URL             主库（必填，兼容 SOFTWARE_DATABASE_URL / ACTIVATION_CODES_DATABASE_URL）
 *   DATABASE_FALLBACK_URLS   备库列表，逗号分隔，按优先级排列（可选）
 *
 * 注意：
 *   - 备库需与主库结构一致（同为本项目 drizzle 迁移建成的库）。
 *   - 只针对「基础设施级」错误（402 配额、连接中断、5xx）做转移；
 *     业务 SQL 错误（语法/约束/表不存在）原样抛出，不掩盖真实问题。
 */

import { neon } from '@neondatabase/serverless'

export interface DbCandidateState {
  role: 'primary' | 'fallback'
  index: number
  host: string
  database: string
  healthy: boolean
  failCount: number
  lastError: string | null
  lastCheck: string | null
}

export interface FailoverStatus {
  activeIndex: number
  activeHost: string
  isPrimaryActive: boolean
  switchCount: number
  lastSwitchAt: string | null
  lastSwitchReason: string | null
  candidates: DbCandidateState[]
}

interface Candidate {
  role: 'primary' | 'fallback'
  url: string
  host: string
  database: string
  client: ReturnType<typeof neon>
  healthy: boolean
  failCount: number
  lastError: string | null
  lastCheck: string | null
}

function parseAuthority(url: string): string {
  // 取 @ 之后、查询串之前的部分，形如 host/neondb
  return (url.match(/@([^?]+)/) || [])[1] || ''
}
function parseHost(url: string): string {
  return parseAuthority(url).split('/')[0] || 'unknown'
}
function parseDatabase(url: string): string {
  const parts = parseAuthority(url).split('/')
  return parts[1] || 'neondb'
}

function buildCandidates(): Candidate[] {
  const primary =
    process.env.DATABASE_URL ||
    process.env.SOFTWARE_DATABASE_URL ||
    process.env.ACTIVATION_CODES_DATABASE_URL
  const fallbacks = (process.env.DATABASE_FALLBACK_URLS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)

  const urls = [primary, ...fallbacks].filter((u): u is string => Boolean(u))
  return urls.map((url, index) => ({
    role: index === 0 ? 'primary' : 'fallback',
    url,
    host: parseHost(url),
    database: parseDatabase(url),
    client: neon(url),
    healthy: index === 0, // 假定主库初始健康，首次失败即标记
    failCount: 0,
    lastError: null,
    lastCheck: null,
  }))
}

/** 判断是否为「基础设施级」可转移错误 */
export function isFailoverError(err: unknown): boolean {
  const e = err as { status?: number; code?: string; message?: string;_sqlState?: string } | null
  if (!e) return false
  if (e.status === 402 || e.status === 503 || e.status === 502 || e.status === 504) return true
  const msg = String(e.message || '')
  const code = String(e.code || e._sqlState || '')
  if (code === '53000' || code === '53300') return true // insufficient_resources / too_many_connections
  return /quota|exceeded the quota|402|Connection terminated|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|fetch failed|socket hang up|network error|the server is not reachable|please try again/i.test(
    msg
  )
}

// 用 globalThis 缓存单例，避免 Next.js 开发热重载重复创建定时器
type FailoverRuntime = {
  candidates: Candidate[]
  activeIndex: number
  switchCount: number
  lastSwitchAt: string | null
  lastSwitchReason: string | null
  timerStarted: boolean
}
const GLOBAL_KEY = '__lacs_db_failover__'
const g = globalThis as unknown as { [GLOBAL_KEY]?: FailoverRuntime }
if (!g[GLOBAL_KEY]) {
  g[GLOBAL_KEY] = {
    candidates: buildCandidates(),
    activeIndex: 0,
    switchCount: 0,
    lastSwitchAt: null,
    lastSwitchReason: null,
    timerStarted: false,
  }
}
const rt = g[GLOBAL_KEY]!

function markFailure(idx: number, err: unknown) {
  const c = rt.candidates[idx]
  c.healthy = false
  c.failCount += 1
  c.lastError = String((err as { message?: string })?.message || err || '').slice(0, 240)
  c.lastCheck = new Date().toISOString()
}

function switchTo(idx: number, reason: string) {
  if (idx === rt.activeIndex) return
  const from = rt.candidates[rt.activeIndex]?.host
  const to = rt.candidates[idx]?.host
  rt.activeIndex = idx
  rt.switchCount += 1
  rt.lastSwitchAt = new Date().toISOString()
  rt.lastSwitchReason = `${from} -> ${to}: ${reason}`
  console.warn(`[db-failover] 切换数据库 ${rt.lastSwitchReason}`)
}

/**
 * drizzle neon-http client 动态代理
 * 兼容三种调用形态：
 *   - client(sql, params, config)             （drizzle 使用 client.query ?? client）
 *   - client.query(sql, params, config)
 *   - client`SELECT ${x}`                     （tagged template，业务代码直接调用 neonSql）
 */
type NeonQuery = (...args: any[]) => Promise<any>

const isTaggedTemplate = (first: any): boolean =>
  Array.isArray(first) && Object.prototype.hasOwnProperty.call(first, 'raw')

const proxyQuery: NeonQuery = async (...args: any[]) => {
  const n = rt.candidates.length
  let lastErr: unknown = null
  const tagged = isTaggedTemplate(args[0])
  for (let attempt = 0; attempt < n; attempt++) {
    const idx = (rt.activeIndex + attempt) % n
    const c = rt.candidates[idx]
    try {
      // tagged template 直接转发给底层 neon 函数；drizzle 调用则走 .query
      const res = tagged
        ? await (c.client as any)(...args)
        : await (c.client.query as any)(...args)
      c.healthy = true
      c.lastError = null
      c.lastCheck = new Date().toISOString()
      if (idx !== rt.activeIndex) {
        switchTo(idx, `主库不可用，自动转移（首次命中 ${c.host}）`)
      }
      return res
    } catch (err) {
      if (!isFailoverError(err)) throw err // 业务 SQL 错误不转移
      lastErr = err
      markFailure(idx, err)
    }
  }
  throw lastErr
}
// drizzle NeonHttpSession 使用 client.query ?? client
;(proxyQuery as any).query = proxyQuery

export const failoverClient: NeonQuery & { query: NeonQuery } = proxyQuery as any

/** 主动探测所有候选库，主库恢复时自动回切 */
export async function runFailoverHealthCheck(): Promise<FailoverStatus> {
  const n = rt.candidates.length
  await Promise.all(
    rt.candidates.map(async (c, idx) => {
      try {
        await c.client.query('SELECT 1', [], { arrayMode: false, fullResults: true })
        c.healthy = true
        c.lastError = null
        c.lastCheck = new Date().toISOString()
        // 主库恢复且当前在备库 → 回切主库
        if (idx === 0 && rt.activeIndex !== 0) {
          switchTo(0, '主库已恢复，自动回切')
        }
      } catch (err) {
        markFailure(idx, err)
      }
    })
  )
  return getFailoverStatus()
}

export function getFailoverStatus(): FailoverStatus {
  const active = rt.candidates[rt.activeIndex]
  return {
    activeIndex: rt.activeIndex,
    activeHost: active?.host || 'unknown',
    isPrimaryActive: rt.activeIndex === 0,
    switchCount: rt.switchCount,
    lastSwitchAt: rt.lastSwitchAt,
    lastSwitchReason: rt.lastSwitchReason,
    candidates: rt.candidates.map((c, index) => ({
      role: c.role,
      index,
      host: c.host,
      database: c.database,
      healthy: c.healthy,
      failCount: c.failCount,
      lastError: c.lastError,
      lastCheck: c.lastCheck,
    })),
  }
}

/** 手动将活跃库切到指定索引（仅当该候选健康时生效） */
export function setActiveCandidate(index: number): FailoverStatus {
  if (index < 0 || index >= rt.candidates.length) return getFailoverStatus()
  if (!rt.candidates[index].healthy) return getFailoverStatus()
  switchTo(index, '管理员手动切换')
  return getFailoverStatus()
}

/** 启动后台健康检查（每分钟一次，主库恢复自动回切） */
export function startFailoverMonitor(intervalMs = 60000) {
  if (rt.timerStarted) return
  rt.timerStarted = true
  const timer = setInterval(() => {
    runFailoverHealthCheck().catch(() => {})
  }, intervalMs)
  if (typeof timer.unref === 'function') timer.unref()
}

startFailoverMonitor()
