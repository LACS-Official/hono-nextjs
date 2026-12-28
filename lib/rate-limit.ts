/**
 * 轻量进程内限流与暴力破解防护（滑动窗口 / 失败计数）。
 * 注意：进程内状态在 Serverless 多实例间不共享，因此关键接口同时叠加了
 * 持久化黑名单（blocked_items）与业务层校验，此处作为第一道快速防线。
 */

interface RateBucket {
  count: number
  resetAt: number
}

const buckets = new Map<string, RateBucket>()
const MAX_BUCKETS = 5000

function maybeCleanup(now: number) {
  if (buckets.size < MAX_BUCKETS) return
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key)
  }
  if (buckets.size >= MAX_BUCKETS) {
    // 极端情况下清空一半，避免内存无限增长
    let removed = 0
    const target = Math.floor(buckets.size / 2)
    for (const key of buckets.keys()) {
      buckets.delete(key)
      if (++removed >= target) break
    }
  }
}

export interface RateLimitResult {
  allowed: boolean
  remaining: number
  retryAfterSeconds: number
  resetAt: number
}

/**
 * 固定窗口限流
 */
export function checkRateLimit(key: string, limit: number, windowMs: number): RateLimitResult {
  const now = Date.now()
  maybeCleanup(now)
  const existing = buckets.get(key)
  if (!existing || existing.resetAt <= now) {
    const resetAt = now + windowMs
    buckets.set(key, { count: 1, resetAt })
    return {
      allowed: true,
      remaining: Math.max(0, limit - 1),
      retryAfterSeconds: Math.ceil(windowMs / 1000),
      resetAt,
    }
  }
  existing.count += 1
  const allowed = existing.count <= limit
  return {
    allowed,
    remaining: Math.max(0, limit - existing.count),
    retryAfterSeconds: allowed ? 0 : Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
    resetAt: existing.resetAt,
  }
}

export function resetRateLimit(key: string) {
  buckets.delete(key)
}

// ---------- 连续失败锁定 ----------

interface FailureState {
  failures: number[]
  lockedUntil: number
}

const failures = new Map<string, FailureState>()
const MAX_FAILURE_KEYS = 2000

export interface FailureGuardOptions {
  maxFailures: number
  windowMs: number
  lockMs: number
}

export interface FailureGuardResult {
  locked: boolean
  failures: number
  remainingAttempts: number
  retryAfterSeconds: number
  lockedUntil?: number
}

function cleanupFailures(now: number) {
  if (failures.size < MAX_FAILURE_KEYS) return
  for (const [key, state] of failures) {
    const fresh = state.failures.filter((t) => now - t < 60 * 60 * 1000)
    if (fresh.length === 0 && state.lockedUntil <= now) failures.delete(key)
  }
}

/**
 * 检查 key 是否处于失败锁定中
 */
export function getFailureLock(key: string): FailureGuardResult | null {
  const state = failures.get(key)
  if (!state || state.lockedUntil <= Date.now()) return null
  const retryAfterSeconds = Math.max(1, Math.ceil((state.lockedUntil - Date.now()) / 1000))
  return {
    locked: true,
    failures: state.failures.length,
    remainingAttempts: 0,
    retryAfterSeconds,
    lockedUntil: state.lockedUntil,
  }
}

/**
 * 记录一次失败；达到阈值后在窗口内锁定
 */
export function registerFailure(key: string, options: FailureGuardOptions): FailureGuardResult {
  const now = Date.now()
  cleanupFailures(now)
  const state: FailureState = failures.get(key) || { failures: [], lockedUntil: 0 }
  state.failures = state.failures.filter((t) => now - t < options.windowMs)
  state.failures.push(now)

  if (state.failures.length >= options.maxFailures) {
    state.lockedUntil = now + options.lockMs
    state.failures = []
    failures.set(key, state)
    return {
      locked: true,
      failures: 0,
      remainingAttempts: 0,
      retryAfterSeconds: Math.max(1, Math.ceil(options.lockMs / 1000)),
      lockedUntil: state.lockedUntil,
    }
  }

  failures.set(key, state)
  return {
    locked: false,
    failures: state.failures.length,
    remainingAttempts: Math.max(0, options.maxFailures - state.failures.length),
    retryAfterSeconds: 0,
  }
}

export function clearFailures(key: string) {
  failures.delete(key)
}
