/**
 * MCP 服务的安全层。
 *
 * 设计原则：
 * 1. 失败即关闭（fail-closed）：管理面板未配置 Key 时整个端点返回 503，
 *    绝不回落到 API_KEY 或匿名访问；Key 全部存数据库，不再读环境变量。
 * 2. 读写分离：读 Key 只能调只读工具；写 Key 额外获得写权限，且仍需要一次性确认令牌。
 * 3. 常量时间比较（比较 sha256 摘要），避免通过响应时间猜 Key。
 * 4. 只记录参数「键名」，不记录参数值，防止卡密等敏感数据落日志。
 */

import { createHash, randomBytes, timingSafeEqual } from 'crypto'

export type McpScope = 'read' | 'write'

export interface McpPrincipal {
  scope: McpScope
  /** 便于日志关联的 Key 指纹（sha256 前 12 位），不泄露原值 */
  keyId: string
  ip: string
}

function safeEqual(a: Buffer, b: Buffer): boolean {
  if (a.length !== b.length) return false
  // Buffer 在 TS 5.7+ 泛型下不直接兼容 ArrayBufferView，显式转 Uint8Array
  return timingSafeEqual(new Uint8Array(a), new Uint8Array(b))
}

/**
 * 常量时间比对：候选 Key 与数据库中配置的任一 Key 是否匹配。
 * 两端都先算 sha256 再比固定长度摘要，避免长度/时序侧信道；
 * 遍历全部候选项、不提前 break，进一步削弱时序差异。
 */
export function keyMatches(candidate: string, configured: string[]): boolean {
  if (!candidate || configured.length === 0) return false
  const digest = createHash('sha256').update(candidate).digest()
  let matched = false
  for (const key of configured) {
    if (safeEqual(digest, createHash('sha256').update(key).digest())) matched = true
  }
  return matched
}

export function extractApiKey(request: Request): string {
  const auth = request.headers.get('authorization') || ''
  if (auth.toLowerCase().startsWith('bearer ')) {
    return auth.slice(7).trim()
  }
  return (request.headers.get('x-api-key') || '').trim()
}

export function fingerprint(key: string): string {
  return createHash('sha256').update(key).digest('hex').slice(0, 12)
}

export function clientIp(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for')
  if (forwarded) return forwarded.split(',')[0].trim()
  return (
    request.headers.get('x-real-ip') ||
    request.headers.get('cf-connecting-ip') ||
    'unknown'
  )
}

/** IP 白名单：支持精确匹配与 `1.2.3.*` 前缀匹配；未配置表示不限制 */
export function isIpAllowed(ip: string): boolean {
  const list = (process.env.MCP_ALLOWED_IPS || '')
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean)
  if (list.length === 0) return true
  return list.some((rule) => {
    if (rule.endsWith('*')) return ip.startsWith(rule.slice(0, -1))
    return rule === ip
  })
}

/**
 * 限流：内存滑动窗口。
 * Serverless 每个实例独立计数，属于「削峰」而非严格配额；
 * 严格配额请配合网关/Upstash。这里的目标是挡住脚本化刷接口。
 */
const buckets = new Map<string, { count: number; resetAt: number }>()

export function checkRateLimit(keyId: string, limit = 60, windowMs = 60_000): boolean {
  const now = Date.now()
  const bucket = buckets.get(keyId)
  if (!bucket || now > bucket.resetAt) {
    buckets.set(keyId, { count: 1, resetAt: now + windowMs })
    return true
  }
  if (bucket.count >= limit) return false
  bucket.count += 1
  return true
}

// ---------------------------------------------------------------------------
// 写操作的一次性确认令牌
// ---------------------------------------------------------------------------

interface PendingConfirmation {
  tool: string
  argsHash: string
  expiresAt: number
}

const confirmations = new Map<string, PendingConfirmation>()
const CONFIRM_TTL_MS = 120_000

function canonicalize(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canonicalize).join(',')}]`
  const obj = value as Record<string, unknown>
  const keys = Object.keys(obj).sort()
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalize(obj[k])}`).join(',')}}`
}

export function argsHash(args: unknown): string {
  return createHash('sha256').update(canonicalize(args ?? {})).digest('hex').slice(0, 32)
}

export function issueConfirmation(tool: string, args: unknown): { token: string; expiresAt: number } {
  const token = randomBytes(24).toString('hex')
  const expiresAt = Date.now() + CONFIRM_TTL_MS
  confirmations.set(token, { tool, argsHash: argsHash(args), expiresAt })
  // 顺手清理过期令牌
  for (const [key, value] of confirmations) {
    if (value.expiresAt < Date.now()) confirmations.delete(key)
  }
  return { token, expiresAt }
}

export function consumeConfirmation(token: string, tool: string, args: unknown): string | null {
  if (!token) return '缺少 confirmToken，写操作需要先调用 lacs_request_confirmation'
  const entry = confirmations.get(token)
  if (!entry) return 'confirmToken 无效或已被使用'
  if (entry.expiresAt < Date.now()) {
    confirmations.delete(token)
    return 'confirmToken 已过期（有效期 2 分钟）'
  }
  if (entry.tool !== tool) {
    return `confirmToken 绑定的工具是 ${entry.tool}，与本次调用不一致`
  }
  if (entry.argsHash !== argsHash(args)) {
    // 不匹配不消费令牌：避免调用方改错一个字段就得重新申请，
    // 也避免用同一令牌反复试探参数组合。
    return 'confirmToken 与本次参数不匹配（参数变化后需重新申请）'
  }
  // 只有工具与参数完全匹配才消费，保证单次可用
  confirmations.delete(token)
  return null
}

/** 结构化审计日志：Vercel 日志里可按 [MCP-AUDIT] 过滤 */
export function audit(event: {
  action: 'auth' | 'tools/list' | 'tools/call' | 'rate_limited' | 'rejected'
  keyId?: string
  scope?: McpScope
  tool?: string
  ok?: boolean
  ip?: string
  ua?: string
  durationMs?: number
  argKeys?: string[]
  error?: string
}): void {
  console.log(
    `[MCP-AUDIT] ${JSON.stringify({
      ts: new Date().toISOString(),
      ...event,
    })}`
  )
}
