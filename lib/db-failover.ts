/**
 * 多数据库自动故障转移（Failover）核心模块（PostgreSQL 协议版）
 *
 * 设计目标：
 *   - 候选库（主库 / 备库）列表与主库选择存放在 Supabase system_settings.db_failover_config，
 *     不再依赖 DATABASE_URL / DATABASE_FALLBACK_URLS 环境变量（env 仅在配置缺失时兜底）。
 *   - 主库配额超限（402）、断连、超时等基础设施级错误时自动切到健康备库；
 *     主库恢复后每分钟自动回切。
 *   - 对业务代码零侵入：FailoverPool 继承 pg.Pool，伪装成普通连接池交给 Drizzle(node-postgres)，
 *     每次 query/connect 都会按当前健康候选顺序尝试，失败即转移。
 *   - Supabase（主库）首次接入时若缺少业务表，自动执行幂等初始化 SQL（建表 + 核心数据）。
 *   - 业务 SQL 错误（语法/约束/表不存在）原样抛出，不误触发切换。
 */

import '@/lib/dev-proxy'
import { Pool } from 'pg'
import { createProxiedStream } from './dev-proxy'
import {
  DB_FAILOVER_STORAGE_LABEL,
  envFallbackConfig,
  loadDbFailoverConfig,
  loadDbFailoverConfigDetailed,
  maskConnectionString,
  parseDbEndpoint,
  saveDbFailoverConfig,
  type ConfigLoadVia,
  type DbCandidateConfig,
  type DbFailoverConfig,
} from './db-failover-config'
import { BUSINESS_BOOTSTRAP_SQL, BUSINESS_TABLES } from './sql/business-bootstrap'

export interface DbCandidateState {
  id: string
  name: string
  role: 'primary' | 'fallback'
  index: number
  host: string
  database: string
  urlMasked: string
  enabled: boolean
  isActive: boolean
  healthy: boolean
  failCount: number
  lastError: string | null
  lastCheck: string | null
}

export interface BootstrapState {
  status: 'idle' | 'ok' | 'created' | 'skipped' | 'failed'
  missingTables?: string[]
  error?: string
  checkedAt: string | null
}

export interface FailoverStatus {
  activeIndex: number
  activeId: string | null
  activeName: string
  activeHost: string
  activeDatabase: string
  isPrimaryActive: boolean
  switchCount: number
  lastSwitchAt: string | null
  lastSwitchReason: string | null
  configSource: 'supabase' | 'env' | 'none'
  configStorage: string
  configUpdatedAt: string | null
  configLoadedAt: string | null
  /** 最近一次从 Supabase 读取配置的通道（rest | pg），读取失败时为 null */
  configLoadVia: ConfigLoadVia | null
  /** 最近一次读取 Supabase 配置失败的原因（供面板诊断；走环境变量兜底时尤其有用） */
  configError: string | null
  bootstrap: BootstrapState
  candidates: DbCandidateState[]
  inactiveCandidates: Array<{ id: string; name: string; host: string; database: string; note?: string }>
}

export interface FailoverConfigView {
  source: 'supabase' | 'env' | 'none'
  storage: string
  updatedAt: string | null
  primary: string | null
  candidates: Array<{ id: string; name: string; host: string; database: string; urlMasked: string; enabled: boolean; note?: string }>
}

interface CandidateRuntime {
  id: string
  name: string
  url: string
  enabled: boolean
  note?: string
  role: 'primary' | 'fallback'
  host: string
  database: string
  pool: Pool
  healthy: boolean
  failCount: number
  lastError: string | null
  lastCheck: string | null
}

interface FailoverRuntime {
  candidates: CandidateRuntime[]
  rawConfig: DbFailoverConfig | null
  activeIndex: number
  switchCount: number
  lastSwitchAt: string | null
  lastSwitchReason: string | null
  configSignature: string
  configPrimaryId: string | null
  configSource: 'supabase' | 'env' | 'none'
  configUpdatedAt: string | null
  configLoadVia: ConfigLoadVia | null
  configLoadError: string | null
  loadedAt: number
  loadingPromise: Promise<void> | null
  bootstrap: BootstrapState
  bootstrapSignature: string
  timerStarted: boolean
  /** 告警节流：key -> 上次发送时间戳，避免同一故障每分钟刷屏 */
  alertThrottle: Record<string, number>
}

const GLOBAL_KEY = '__lacs_db_failover_v2__'
const g = globalThis as unknown as { [GLOBAL_KEY]?: FailoverRuntime }
if (!g[GLOBAL_KEY]) {
  g[GLOBAL_KEY] = {
    candidates: [],
    rawConfig: null,
    activeIndex: 0,
    switchCount: 0,
    lastSwitchAt: null,
    lastSwitchReason: null,
    configSignature: '',
    configPrimaryId: null,
    configSource: 'none',
    configUpdatedAt: null,
    configLoadVia: null,
    configLoadError: null,
    loadedAt: 0,
    loadingPromise: null,
    bootstrap: { status: 'idle', checkedAt: null },
    bootstrapSignature: '',
    timerStarted: false,
    alertThrottle: {},
  }
}
const rt = g[GLOBAL_KEY]!

/** 配置刷新间隔（毫秒）：期间使用内存缓存，避免每次查询都请求 Supabase REST */
const CONFIG_TTL_MS = 60_000

/** 判断是否为「基础设施级」可转移错误（配额超限 / 连接中断 / 资源耗尽 / 5xx） */
export function isFailoverError(err: unknown): boolean {
  const e = err as { status?: number; code?: string; message?: string; _sqlState?: string; cause?: any } | null
  if (!e) return false
  const status = e.status ?? e.cause?.status
  if (status === 402 || status === 502 || status === 503 || status === 504) return true
  const code = String(e.code || e._sqlState || e.cause?.code || '')
  // 网络层 / PostgreSQL 连接与资源类 SQLSTATE
  if (
    [
      'ECONNRESET', 'ECONNREFUSED', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN', 'EHOSTUNREACH',
      'ENETUNREACH', 'ECONNABORTED', 'EPIPE', 'ERR_STREAM_DESTROYED', 'ERR_SOCKET_CLOSED',
      '53000', '53100', '53200', '53300', '53400', '57P01', '57P02', '57P03', '08P01', '08000', '08003', '08006',
    ].includes(code)
  ) {
    return true
  }
  const msg = String(e.message || '')
  return /quota|exceeded the quota|HTTP status 402|Connection terminated|terminating connection|connection timeout|timeout exceeded when trying to connect|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|fetch failed|socket hang up|network error|the server is not reachable|please try again|too many clients|remaining connection slots|Cannot use a pool after calling end/i.test(
    msg
  )
}

function buildPool(cfg: DbCandidateConfig): Pool {
  const local = /(^|[/@])(localhost|127\.0\.0\.1)([:/]|$)/i.test(cfg.url) || /[?&]sslmode=disable/i.test(cfg.url)
  const useProxy = Boolean(process.env.NODE_ENV === 'development' && process.env.DEV_PROXY)
  const max = Math.max(1, parseInt(process.env.DB_POOL_MAX || '5', 10) || 5)
  const pool = new Pool({
    connectionString: cfg.url,
    ssl: local ? undefined : { rejectUnauthorized: false },
    max,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 8_000,
    allowExitOnIdle: true,
    ...(useProxy ? { stream: createProxiedStream as any } : {}),
  })
  // 空闲连接异常不能让进程崩溃
  pool.on('error', (err) => {
    console.warn(`[db-failover] ${cfg.name || cfg.id} 空闲连接异常: ${err.message}`)
  })
  return pool
}

function markFailure(idx: number, err: unknown) {
  const c = rt.candidates[idx]
  if (!c) return
  c.healthy = false
  c.failCount += 1
  c.lastError = String((err as { message?: string })?.message || err || '').slice(0, 240)
  c.lastCheck = new Date().toISOString()
}

function markSuccess(idx: number) {
  const c = rt.candidates[idx]
  if (!c) return
  c.healthy = true
  c.lastError = null
  c.lastCheck = new Date().toISOString()
}

/** 告警节流：同一 key 在 windowMs 内仅发送一次 */
function shouldSendAlert(key: string, windowMs = 5 * 60_000): boolean {
  const now = Date.now()
  const last = rt.alertThrottle[key] || 0
  if (now - last < windowMs) return false
  rt.alertThrottle[key] = now
  return true
}

/**
 * 数据库故障转移告警（复用项目现有 Webhook 通道：企业微信/钉钉/飞书/Discord/Slack/通用）。
 * - 仅在系统设置已开启 Webhook 通知并配置了地址时发送；
 * - 通过 system_error 事件通道发送（同时在 Webhook 配置里属于「系统严重异常」告警），
 *   并使用 customConfig 绕过事件订阅列表差异，确保数据库级故障一定送达；
 * - 失败不影响主流程，不阻塞业务查询。
 */
async function sendFailoverAlert(params: {
  key: string
  title: string
  content: string
  fields?: Record<string, string | number | boolean | undefined | null>
  windowMs?: number
}): Promise<void> {
  if (!shouldSendAlert(params.key, params.windowMs)) return
  try {
    const { initSystemConfigFromDb } = await import('./system-config-sync')
    await initSystemConfigFromDb().catch(() => {})
    const { getWebhookConfig, sendWebhookNotification } = await import('./webhook-service')
    const config = getWebhookConfig()
    if (!config.enabled || !config.url) return
    await sendWebhookNotification({
      event: 'system_error',
      title: params.title,
      content: params.content,
      fields: params.fields,
      customConfig: {
        enabled: config.enabled,
        url: config.url,
        secret: config.secret,
        platform: config.platform,
        events: config.events,
      },
    })
  } catch (err) {
    console.warn('[db-failover] 发送告警通知失败:', (err as Error)?.message || err)
  }
}

function switchTo(idx: number, reason: string) {
  if (idx === rt.activeIndex || !rt.candidates[idx]) return
  const prevIdx = rt.activeIndex
  const from = rt.candidates[prevIdx]?.name || rt.candidates[prevIdx]?.host || '无'
  const to = rt.candidates[idx]?.name || rt.candidates[idx]?.host
  const fromHost = rt.candidates[prevIdx]?.host || 'unknown'
  const toHost = rt.candidates[idx]?.host || 'unknown'
  const fromError = rt.candidates[prevIdx]?.lastError || ''
  rt.activeIndex = idx
  rt.switchCount += 1
  rt.lastSwitchAt = new Date().toISOString()
  rt.lastSwitchReason = `${from} -> ${to}: ${reason}`
  console.warn(`[db-failover] 切换数据库 ${rt.lastSwitchReason}`)

  const time = new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })
  if (idx === 0) {
    // 回切到主库（主库已恢复）
    void sendFailoverAlert({
      key: `db-recovered:${toHost}`,
      title: '【数据库恢复】主库已恢复，已自动回切',
      content: `主库（${to}）已恢复可用，系统已从备库（${from}）自动回切到主库。`,
      fields: {
        '主库': `${to} (${toHost})`,
        '原活跃库': `${from} (${fromHost})`,
        '切换原因': reason,
        '时间': time,
      },
    })
  } else {
    // 从主库或其它候选切到备库（主库不可用）
    void sendFailoverAlert({
      key: `db-failover:${toHost}`,
      title: '【数据库告警】主库不可用，已自动切换备库',
      content: `数据库 ${from} 不可用（${fromError || reason}），系统已自动切换到备库 ${to}，业务读写继续可用。`,
      fields: {
        '故障库': `${from} (${fromHost})`,
        '已切换至': `${to} (${toHost})`,
        '切换原因': reason,
        '错误信息': fromError || '—',
        '时间': time,
        '恢复策略': '主库恢复后每分钟自动回切',
      },
      windowMs: 60_000,
    })
  }
}

function applyConfig(config: DbFailoverConfig, source: 'supabase' | 'env') {
  const enabled = (config.candidates || []).filter((c) => c.enabled !== false && c.url)
  const ordered = [...enabled]
  const primaryIdx = ordered.findIndex((c) => c.id === config.primary)
  if (primaryIdx > 0) ordered.unshift(...ordered.splice(primaryIdx, 1))

  const signature = JSON.stringify([config.primary, ordered.map((c) => [c.id, c.name, c.url])])
  rt.configSource = source
  rt.configUpdatedAt = config.updatedAt || null
  rt.rawConfig = config

  if (signature === rt.configSignature && rt.candidates.length > 0) {
    rt.loadedAt = Date.now()
    return
  }

  const prevActiveId = rt.candidates[rt.activeIndex]?.id
  const prevPrimaryId = rt.configPrimaryId
  for (const c of rt.candidates) {
    c.pool.end().catch(() => {})
  }

  rt.candidates = ordered.map((c, index) => {
    const ep = parseDbEndpoint(c.url)
    return {
      id: c.id,
      name: c.name || c.id,
      url: c.url,
      enabled: true,
      note: c.note,
      role: index === 0 ? 'primary' : 'fallback',
      host: ep.host,
      database: ep.database,
      pool: buildPool(c),
      healthy: true, // 初始乐观假定健康，首次真实失败即标记并切换
      failCount: 0,
      lastError: null,
      lastCheck: null,
    }
  })
  rt.configSignature = signature
  rt.configPrimaryId = config.primary
  const keepIdx = prevPrimaryId === config.primary && prevActiveId ? ordered.findIndex((c) => c.id === prevActiveId) : -1
  rt.activeIndex = keepIdx >= 0 ? keepIdx : 0
  rt.bootstrap = { status: 'idle', checkedAt: null }
  rt.bootstrapSignature = ''
  rt.loadedAt = Date.now()
}

/**
 * Supabase 主库首次接入时的业务表自动初始化：
 * 仅当主库主机名命中 supabase 且业务表缺失时执行（幂等 SQL，包含建表 + 核心数据）。
 */
async function maybeBootstrapPrimary(): Promise<void> {
  const primary = rt.candidates[0]
  if (!primary) return
  if (rt.bootstrapSignature === rt.configSignature && rt.bootstrap.status !== 'idle') return
  if (!/supabase/i.test(primary.host)) {
    rt.bootstrapSignature = rt.configSignature
    rt.bootstrap = { status: 'skipped', checkedAt: new Date().toISOString() }
    return
  }

  try {
    const existing = await primary.pool.query(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name = ANY($1::text[])`,
      [[...BUSINESS_TABLES]]
    )
    const have = new Set(existing.rows.map((r: any) => r.table_name))
    const missing = BUSINESS_TABLES.filter((t) => !have.has(t))
    if (missing.length === 0) {
      rt.bootstrap = { status: 'ok', missingTables: [], checkedAt: new Date().toISOString() }
      rt.bootstrapSignature = rt.configSignature
      return
    }
    console.warn(`[db-failover] ${primary.name} 缺少 ${missing.length} 张业务表，执行自动初始化...`)
    await primary.pool.query(BUSINESS_BOOTSTRAP_SQL)
    rt.bootstrap = { status: 'created', missingTables: missing as unknown as string[], checkedAt: new Date().toISOString() }
    rt.bootstrapSignature = rt.configSignature
    markSuccess(0)
    console.warn('[db-failover] 业务表自动初始化完成')
  } catch (err) {
    const msg = String((err as Error)?.message || err).slice(0, 300)
    console.error('[db-failover] 主库业务表初始化失败:', msg)
    rt.bootstrap = { status: 'failed', error: msg, checkedAt: new Date().toISOString() }
    rt.bootstrapSignature = rt.configSignature
    markFailure(0, err)
    // 主库缺表不可用时切到备库，避免业务查询全部失败
    if (rt.activeIndex === 0 && rt.candidates.length > 1) {
      const idx = rt.candidates.findIndex((c, i) => i > 0 && c.enabled)
      if (idx > 0) switchTo(idx, '主库业务表初始化失败，切换备库')
    }
  }
}

async function ensureRuntime(force = false): Promise<void> {
  if (rt.loadingPromise) {
    await rt.loadingPromise
    if (!force) return
  }
  if (!force) {
    if (rt.candidates.length && Date.now() - rt.loadedAt < CONFIG_TTL_MS) return
    if (!rt.candidates.length && Date.now() - rt.loadedAt < 5000) return
  }

  rt.loadingPromise = (async () => {
    let cfg: DbFailoverConfig | null = null
    let source: 'supabase' | 'env' = 'supabase'
    try {
      const result = await loadDbFailoverConfigDetailed()
      if (result.config) {
        cfg = result.config
        rt.configLoadVia = result.via
        rt.configLoadError = null
      } else {
        rt.configLoadVia = null
        rt.configLoadError = result.error || 'Supabase 未返回可用的多库配置'
        console.warn('[db-failover] 读取 Supabase 多库配置失败:', rt.configLoadError)
        if (rt.candidates.length) {
          // 已有内存配置：优先保留，避免一次网络抖动就回退到旧的环境变量候选项
          rt.loadedAt = Date.now()
          return
        }
        cfg = envFallbackConfig()
        source = 'env'
      }
    } catch (err) {
      const msg = String((err as Error)?.message || err)
      rt.configLoadVia = null
      rt.configLoadError = msg.slice(0, 400)
      console.warn('[db-failover] 读取 Supabase 多库配置异常:', msg)
      if (rt.candidates.length) {
        /* 保留内存中上一份可用配置 */
        rt.loadedAt = Date.now()
        return
      }
      cfg = envFallbackConfig()
      source = 'env'
    }
    applyConfig(cfg, source)
    rt.loadedAt = Date.now()
    await maybeBootstrapPrimary().catch(() => {})
  })().finally(() => {
    rt.loadingPromise = null
  })
  return rt.loadingPromise
}

/** 按当前活跃库优先顺序执行一次操作，遇到基础设施级错误自动尝试下一个候选库 */
async function runWithFailover<T>(
  fn: (pool: Pool, cand: CandidateRuntime, idx: number) => Promise<T>
): Promise<T> {
  await ensureRuntime()
  const n = rt.candidates.length
  if (!n) {
    throw new Error('未配置可用的数据库候选（请在 Supabase system_settings 的 db_failover_config 中配置）')
  }
  let lastErr: unknown = null
  for (let attempt = 0; attempt < n; attempt++) {
    const idx = (rt.activeIndex + attempt) % n
    const cand = rt.candidates[idx]
    if (!cand || !cand.enabled) continue
    try {
      const res = await fn(cand.pool, cand, idx)
      markSuccess(idx)
      if (idx !== rt.activeIndex) {
        switchTo(idx, `当前库不可用，自动切换至 ${cand.name}`)
      }
      return res
    } catch (err) {
      if (!isFailoverError(err)) throw err
      markFailure(idx, err)
      lastErr = err
    }
  }
  throw lastErr || new Error('所有数据库候选均不可用')
}

async function failoverQuery(...args: any[]): Promise<any> {
  const [textOrConfig, values, callback] = args
  let cb = callback
  let vals = values
  if (typeof values === 'function') {
    cb = values
    vals = undefined
  }
  try {
    const result = await runWithFailover((pool) =>
      vals === undefined ? pool.query(textOrConfig) : pool.query(textOrConfig, vals)
    )
    if (typeof cb === 'function') {
      cb(null, result)
      return undefined
    }
    return result
  } catch (err) {
    if (typeof cb === 'function') {
      cb(err)
      return undefined
    }
    throw err
  }
}

async function failoverConnect(): Promise<any> {
  await ensureRuntime()
  const n = rt.candidates.length
  if (!n) throw new Error('未配置可用的数据库候选（请在 Supabase system_settings 的 db_failover_config 中配置）')
  let lastErr: unknown = null
  for (let attempt = 0; attempt < n; attempt++) {
    const idx = (rt.activeIndex + attempt) % n
    const cand = rt.candidates[idx]
    if (!cand || !cand.enabled) continue
    try {
      const client: any = await cand.pool.connect()
      markSuccess(idx)
      if (idx !== rt.activeIndex) {
        switchTo(idx, `当前库不可用，自动切换至 ${cand.name}`)
      }
      // 事务内出现基础设施级错误时标记该候选失败，后续请求自动转移
      try {
        const origQuery: any = client.query.bind(client)
        client.query = (...args: any[]) => {
          const out = origQuery(...args)
          if (out && typeof out.catch === 'function') {
            out.catch((e: any) => {
              if (isFailoverError(e)) markFailure(idx, e)
            })
          }
          return out
        }
      } catch {
        /* 忽略包装失败 */
      }
      return client
    } catch (err) {
      if (!isFailoverError(err)) throw err
      markFailure(idx, err)
      lastErr = err
    }
  }
  throw lastErr || new Error('所有数据库候选均不可用')
}

/**
 * 继承 pg.Pool 的故障转移连接池代理。
 * 必须 instanceof Pool，drizzle-orm/node-postgres 才会把事务走 connect() 专用连接。
 */
export class FailoverPool extends Pool {
  constructor() {
    super({} as any)
  }
}
;(FailoverPool.prototype as any).query = function (...args: any[]) {
  return failoverQuery(...args)
}
;(FailoverPool.prototype as any).connect = function () {
  return failoverConnect()
}
;(FailoverPool.prototype as any).end = async function () {
  /* 候选连接池由运行时统一管理 */
}

export const failoverPool: Pool = new FailoverPool() as unknown as Pool

/**
 * 在「非当前活跃」的候选库上执行操作（用于将备份写入独立备库，避免与主库同库存储）。
 * 会依次尝试所有非活跃候选，任一成功即返回；失败错误原样记录。
 */
export async function runOnInactiveCandidate<T>(
  fn: (pool: Pool, candidate: { id: string; name: string; host: string }) => Promise<T>
): Promise<T> {
  await ensureRuntime()
  if (rt.candidates.length < 2) throw new Error('未配置独立备库（候选库少于 2 个）')
  let lastErr: unknown = null
  for (let idx = 0; idx < rt.candidates.length; idx++) {
    if (idx === rt.activeIndex) continue
    const cand = rt.candidates[idx]
    if (!cand || !cand.enabled) continue
    try {
      const out = await fn(cand.pool, { id: cand.id, name: cand.name, host: cand.host })
      markSuccess(idx)
      return out
    } catch (err) {
      lastErr = err
    }
  }
  throw lastErr || new Error('没有可用的独立备库')
}

/** 主动探测所有启用候选库；主库恢复后自动回切，主库失败时切到健康备库 */
export async function runFailoverHealthCheck(opts: { reload?: boolean } = {}): Promise<FailoverStatus> {
  await ensureRuntime(Boolean(opts.reload))

  // 上次初始化失败则重试一次（例如主库临时不可用 / 权限问题已修复）
  if (rt.bootstrap.status === 'failed' && rt.bootstrapSignature === rt.configSignature) {
    rt.bootstrapSignature = ''
    await maybeBootstrapPrimary().catch(() => {})
  }

  await Promise.all(
    rt.candidates.map(async (c, idx) => {
      try {
        await c.pool.query('SELECT 1')
        if (idx === 0 && rt.bootstrap.status === 'failed') {
          // 主库连得上但业务表初始化失败，不能视为可用
          markFailure(0, new Error(rt.bootstrap.error || '业务表初始化失败'))
        } else {
          markSuccess(idx)
        }
      } catch (err) {
        markFailure(idx, err)
      }
    })
  )

  let switchedThisRound = false
  if (rt.candidates[0]?.healthy && rt.activeIndex !== 0) {
    switchTo(0, '主库已恢复，自动回切')
    switchedThisRound = true
  } else if (!rt.candidates[rt.activeIndex]?.healthy) {
    const firstHealthy = rt.candidates.findIndex((c) => c.healthy)
    if (firstHealthy >= 0) {
      switchTo(firstHealthy, '当前活跃库不可用，切换至健康库')
      switchedThisRound = true
    }
  }

  // 所有候选库都不可用（无法切换）：发送严重告警（5 分钟节流）
  if (rt.candidates.length > 0 && rt.candidates.every((c) => !c.healthy)) {
    void sendFailoverAlert({
      key: 'db-all-down',
      title: '【数据库严重告警】所有候选数据库均不可用',
      content: '主库与全部备库均无法连接，业务读写可能已经失败，请立即检查各数据库服务商状态与配额。',
      fields: {
        '活跃库': `${rt.candidates[rt.activeIndex]?.name || '未知'} (${rt.candidates[rt.activeIndex]?.host || 'unknown'})`,
        '错误摘要': rt.candidates
          .map((c) => `${c.name}: ${(c.lastError || '不可用').slice(0, 80)}`)
          .join(' | ')
          .slice(0, 500),
        '时间': new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' }),
        '已自动切换次数': rt.switchCount,
      },
      windowMs: 5 * 60_000,
    })
  } else if (!switchedThisRound && rt.candidates[0] && !rt.candidates[0].healthy && rt.activeIndex !== 0) {
    // 主库不健康但活跃在备库（通常是此前已切换过）：不重复刷屏
  }
  return getFailoverStatus()
}

/** 强制重新读取 Supabase 配置并探测（配置在外部被修改时用） */
export async function reloadFailoverConfig(): Promise<FailoverStatus> {
  return runFailoverHealthCheck({ reload: true })
}

/** 获取运行时状态（同步，不触发加载） */
export function getFailoverStatus(): FailoverStatus {
  const active = rt.candidates[rt.activeIndex]
  const inactive = (rt.rawConfig?.candidates || [])
    .filter((c) => c.enabled === false)
    .map((c) => {
      const ep = parseDbEndpoint(c.url)
      return { id: c.id, name: c.name || c.id, host: ep.host, database: ep.database, note: c.note }
    })
  return {
    activeIndex: rt.activeIndex,
    activeId: active?.id || null,
    activeName: active?.name || '未初始化',
    activeHost: active?.host || 'unknown',
    activeDatabase: active?.database || 'unknown',
    isPrimaryActive: rt.activeIndex === 0 && rt.candidates.length > 0,
    switchCount: rt.switchCount,
    lastSwitchAt: rt.lastSwitchAt,
    lastSwitchReason: rt.lastSwitchReason,
    configSource: rt.configSource,
    configStorage: DB_FAILOVER_STORAGE_LABEL,
    configUpdatedAt: rt.configUpdatedAt,
    configLoadedAt: rt.loadedAt ? new Date(rt.loadedAt).toISOString() : null,
    configLoadVia: rt.configLoadVia,
    configError: rt.configLoadError,
    bootstrap: rt.bootstrap,
    candidates: rt.candidates.map((c, index) => ({
      id: c.id,
      name: c.name,
      role: c.role,
      index,
      host: c.host,
      database: c.database,
      urlMasked: maskConnectionString(c.url),
      enabled: c.enabled,
      isActive: index === rt.activeIndex,
      healthy: c.healthy,
      failCount: c.failCount,
      lastError: c.lastError,
      lastCheck: c.lastCheck,
    })),
    inactiveCandidates: inactive,
  }
}

/** 确保已从 Supabase 加载配置后返回状态（API 查询用） */
export async function getFailoverStatusEnsured(): Promise<FailoverStatus> {
  await ensureRuntime()
  return getFailoverStatus()
}

/** 获取脱敏后的多库配置视图 */
export function getFailoverConfigView(): FailoverConfigView {
  return {
    source: rt.configSource,
    storage: DB_FAILOVER_STORAGE_LABEL,
    updatedAt: rt.configUpdatedAt,
    primary: rt.configPrimaryId,
    candidates: (rt.rawConfig?.candidates || []).map((c) => {
      const ep = parseDbEndpoint(c.url)
      return {
        id: c.id,
        name: c.name || c.id,
        host: ep.host,
        database: ep.database,
        urlMasked: maskConnectionString(c.url),
        enabled: c.enabled !== false,
        note: c.note,
      }
    }),
  }
}

/**
 * 管理员将某个候选库设为主库：
 * 先探测目标库可用，再把新的 primary 写回 Supabase 配置并立即生效（重启后保持）。
 */
export async function switchPrimary(
  id: string
): Promise<{ ok: boolean; error?: string; status: FailoverStatus }> {
  await ensureRuntime()
  const idx = rt.candidates.findIndex((c) => c.id === id)
  if (idx < 0) {
    return { ok: false, error: `候选库不存在或未启用: ${id}`, status: getFailoverStatus() }
  }
  const target = rt.candidates[idx]
  const prevActiveId = rt.candidates[rt.activeIndex]?.id
  try {
    await target.pool.query('SELECT 1')
    markSuccess(idx)
  } catch (err) {
    markFailure(idx, err)
    return {
      ok: false,
      error: `目标库不可用，无法设为主库: ${String((err as Error)?.message || err).slice(0, 160)}`,
      status: getFailoverStatus(),
    }
  }

  let current: DbFailoverConfig | null = rt.rawConfig
  try {
    current = (await loadDbFailoverConfig()) || rt.rawConfig
  } catch (err) {
    console.warn('[db-failover] 切换主库时读取配置失败，使用内存配置:', (err as Error)?.message || err)
  }
  if (!current) return { ok: false, error: '无法读取当前多库配置', status: getFailoverStatus() }
  const next: DbFailoverConfig = { primary: id, candidates: current.candidates }
  try {
    await saveDbFailoverConfig(next, 'admin')
  } catch (err) {
    return { ok: false, error: `保存配置失败: ${String((err as Error)?.message || err).slice(0, 200)}`, status: getFailoverStatus() }
  }

  applyConfig({ ...next, updatedAt: new Date().toISOString() }, 'supabase')
  await maybeBootstrapPrimary().catch(() => {})
  if (prevActiveId !== id) {
    rt.switchCount += 1
    rt.lastSwitchAt = new Date().toISOString()
    rt.lastSwitchReason = `管理员将主库切换为 ${target.name}`
  }
  return { ok: true, status: getFailoverStatus() }
}

/**
 * 保存完整多库配置（管理员编辑用）。
 * 候选对象中 url 省略或含 *** 时沿用原连接串，避免前端回传脱敏串覆盖真实凭据。
 */
export async function updateDbFailoverConfig(input: {
  primary?: string
  candidates: Array<{ id: string; name?: string; url?: string; enabled?: boolean; note?: string }>
}): Promise<FailoverStatus> {
  await ensureRuntime()
  let current: DbFailoverConfig | null = rt.rawConfig
  try {
    current = (await loadDbFailoverConfig()) || rt.rawConfig
  } catch (err) {
    console.warn('[db-failover] 保存配置前读取失败，使用内存配置:', (err as Error)?.message || err)
  }
  const existing = new Map((current?.candidates || []).map((c) => [c.id, c]))
  const merged: DbCandidateConfig[] = []
  const seen = new Set<string>()
  for (const item of input.candidates || []) {
    const id = String(item?.id || '').trim()
    if (!id || seen.has(id)) continue
    seen.add(id)
    const old = existing.get(id)
    let url = typeof item.url === 'string' ? item.url.trim() : ''
    if (!url || url.includes('***')) url = old?.url || ''
    if (!/^postgres(ql)?:\/\//i.test(url)) throw new Error(`候选库 ${id} 缺少有效的 PostgreSQL 连接串`)
    merged.push({
      id,
      name: String(item.name || old?.name || id),
      url,
      enabled: item.enabled !== false,
      note: item.note ?? old?.note,
    })
  }
  if (!merged.length) throw new Error('至少保留一个候选库')
  const enabledIds = merged.filter((c) => c.enabled !== false).map((c) => c.id)
  if (!enabledIds.length) throw new Error('至少启用一个候选库')
  const primary =
    input.primary && enabledIds.includes(input.primary)
      ? input.primary
      : current?.primary && enabledIds.includes(current.primary)
        ? current.primary
        : enabledIds[0]
  const next: DbFailoverConfig = { primary, candidates: merged }
  await saveDbFailoverConfig(next, 'admin')
  applyConfig({ ...next, updatedAt: new Date().toISOString() }, 'supabase')
  return runFailoverHealthCheck()
}

/** 启动后台健康检查（每分钟一次：刷新配置 + 探测 + 主库恢复自动回切） */
export function startFailoverMonitor(intervalMs = 60000) {
  if (rt.timerStarted) return
  rt.timerStarted = true
  const timer = setInterval(() => {
    runFailoverHealthCheck({ reload: true }).catch(() => {})
  }, intervalMs)
  if (typeof timer.unref === 'function') timer.unref()
}

startFailoverMonitor()
