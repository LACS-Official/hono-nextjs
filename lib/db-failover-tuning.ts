/**
 * 多数据库故障转移 - 可编辑运行参数（超时 / 重试 / 切换阈值 / 检查间隔 / 自动切换开关）
 *
 * 纯函数模块，不依赖 Node 内置模块，服务端校验与客户端表单共用同一套约束，
 * 保证面板输入与服务端校验永远一致。
 */

export interface DbFailoverTuning {
  /** 单次健康探测超时（毫秒） */
  probeTimeoutMs: number
  /** 每轮健康检查对单个候选库的最大探测次数（1 表示不重试） */
  probeMaxAttempts: number
  /** 两次探测尝试之间的间隔（毫秒） */
  probeRetryDelayMs: number
  /** 连续失败多少轮健康检查后判定候选库不可用（达到阈值才触发切换/告警） */
  failureThreshold: number
  /** 后台健康检查（刷新配置 + 探测 + 自动回切）的执行间隔（毫秒） */
  monitorIntervalMs: number
  /** 活跃库不可用时是否自动切换到健康备库 */
  autoFailover: boolean
  /** 主库恢复后是否自动回切到主库 */
  autoFailback: boolean
}

export interface NumericTuningLimit {
  min: number
  max: number
  default: number
  label: string
  unit: string
}

export const FAILOVER_TUNING_LIMITS = {
  probeTimeoutMs: { min: 500, max: 30000, default: 4000, label: '单次探测超时', unit: 'ms' },
  probeMaxAttempts: { min: 1, max: 5, default: 2, label: '每轮探测次数', unit: '次' },
  probeRetryDelayMs: { min: 0, max: 5000, default: 800, label: '重试间隔', unit: 'ms' },
  failureThreshold: { min: 1, max: 5, default: 1, label: '失败阈值', unit: '轮' },
  monitorIntervalMs: { min: 10000, max: 600000, default: 60000, label: '健康检查间隔', unit: 'ms' },
} as const satisfies Record<string, NumericTuningLimit>

export type NumericTuningKey = keyof typeof FAILOVER_TUNING_LIMITS
export type BooleanTuningKey = 'autoFailover' | 'autoFailback'

export const NUMERIC_TUNING_KEYS: NumericTuningKey[] = [
  'probeTimeoutMs',
  'probeMaxAttempts',
  'probeRetryDelayMs',
  'failureThreshold',
  'monitorIntervalMs',
]

export const DEFAULT_FAILOVER_TUNING: DbFailoverTuning = {
  probeTimeoutMs: FAILOVER_TUNING_LIMITS.probeTimeoutMs.default,
  probeMaxAttempts: FAILOVER_TUNING_LIMITS.probeMaxAttempts.default,
  probeRetryDelayMs: FAILOVER_TUNING_LIMITS.probeRetryDelayMs.default,
  failureThreshold: FAILOVER_TUNING_LIMITS.failureThreshold.default,
  monitorIntervalMs: FAILOVER_TUNING_LIMITS.monitorIntervalMs.default,
  autoFailover: true,
  autoFailback: true,
}

/** 单轮健康检查对单个候选库的最长耗时（毫秒） */
export function computeProbeRoundBudgetMs(t: Pick<DbFailoverTuning, 'probeMaxAttempts' | 'probeTimeoutMs' | 'probeRetryDelayMs'>): number {
  const attempts = Math.max(1, t.probeMaxAttempts)
  return attempts * t.probeTimeoutMs + Math.max(0, attempts - 1) * t.probeRetryDelayMs
}

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, Math.round(n)))
}

/**
 * 宽松归一化（读取历史配置时使用）：缺失字段取默认值，越界值钳制到合法区间，不抛错。
 * 保证旧版本写入的配置（没有 tuning 字段）或异常数据不会破坏运行时。
 */
export function normalizeFailoverTuning(raw: unknown): DbFailoverTuning {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const tuning: DbFailoverTuning = {
    probeTimeoutMs: clampInt(
      src.probeTimeoutMs,
      FAILOVER_TUNING_LIMITS.probeTimeoutMs.default,
      FAILOVER_TUNING_LIMITS.probeTimeoutMs.min,
      FAILOVER_TUNING_LIMITS.probeTimeoutMs.max
    ),
    probeMaxAttempts: clampInt(
      src.probeMaxAttempts,
      FAILOVER_TUNING_LIMITS.probeMaxAttempts.default,
      FAILOVER_TUNING_LIMITS.probeMaxAttempts.min,
      FAILOVER_TUNING_LIMITS.probeMaxAttempts.max
    ),
    probeRetryDelayMs: clampInt(
      src.probeRetryDelayMs,
      FAILOVER_TUNING_LIMITS.probeRetryDelayMs.default,
      FAILOVER_TUNING_LIMITS.probeRetryDelayMs.min,
      FAILOVER_TUNING_LIMITS.probeRetryDelayMs.max
    ),
    failureThreshold: clampInt(
      src.failureThreshold,
      FAILOVER_TUNING_LIMITS.failureThreshold.default,
      FAILOVER_TUNING_LIMITS.failureThreshold.min,
      FAILOVER_TUNING_LIMITS.failureThreshold.max
    ),
    monitorIntervalMs: clampInt(
      src.monitorIntervalMs,
      FAILOVER_TUNING_LIMITS.monitorIntervalMs.default,
      FAILOVER_TUNING_LIMITS.monitorIntervalMs.min,
      FAILOVER_TUNING_LIMITS.monitorIntervalMs.max
    ),
    autoFailover: src.autoFailover !== false,
    autoFailback: src.autoFailback !== false,
  }
  // 组合约束：检查间隔至少比单轮探测耗时多 1 秒，避免探测尚未结束下一轮又开始
  const budget = computeProbeRoundBudgetMs(tuning)
  if (tuning.monitorIntervalMs <= budget) {
    tuning.monitorIntervalMs = Math.min(
      FAILOVER_TUNING_LIMITS.monitorIntervalMs.max,
      Math.max(FAILOVER_TUNING_LIMITS.monitorIntervalMs.min, budget + 1000)
    )
  }
  return tuning
}

export interface TuningValidationResult {
  ok: boolean
  errors: string[]
  tuning: DbFailoverTuning
}

/**
 * 严格校验（保存配置时使用）：只接受合法范围内的整数与布尔值，错误信息可直接展示给用户。
 * 未提供的字段沿用 fallback（默认取当前生效值）。
 */
export function validateFailoverTuning(input: unknown, fallback: DbFailoverTuning = DEFAULT_FAILOVER_TUNING): TuningValidationResult {
  const errors: string[] = []
  const src = (input === undefined || input === null ? {} : input) as Record<string, unknown>
  if (input !== undefined && input !== null && (typeof input !== 'object' || Array.isArray(input))) {
    return { ok: false, errors: ['参数格式错误：tuning 必须为对象'], tuning: { ...fallback } }
  }
  const tuning: DbFailoverTuning = { ...fallback }

  for (const key of NUMERIC_TUNING_KEYS) {
    const raw = src[key]
    if (raw === undefined || raw === null || raw === '') continue
    const n = typeof raw === 'number' ? raw : Number(String(raw).trim())
    const lim = FAILOVER_TUNING_LIMITS[key]
    if (!Number.isFinite(n) || !Number.isInteger(n)) {
      errors.push(`${lim.label}必须为整数`)
      continue
    }
    if (n < lim.min || n > lim.max) {
      errors.push(`${lim.label}需在 ${lim.min}–${lim.max}${lim.unit === 'ms' ? 'ms' : ` ${lim.unit}`} 之间`)
      continue
    }
    tuning[key] = n
  }

  for (const key of ['autoFailover', 'autoFailback'] as BooleanTuningKey[]) {
    const raw = src[key]
    if (raw === undefined || raw === null) continue
    if (typeof raw !== 'boolean') {
      errors.push(key === 'autoFailover' ? '自动切换备库开关必须为布尔值' : '自动回切主库开关必须为布尔值')
      continue
    }
    tuning[key] = raw
  }

  const budget = computeProbeRoundBudgetMs(tuning)
  if (tuning.monitorIntervalMs <= budget) {
    errors.push(
      `健康检查间隔（${tuning.monitorIntervalMs}ms）必须大于单轮最长探测耗时（${budget}ms = 次数 × 超时 + 重试间隔之和）`
    )
  }

  return { ok: errors.length === 0, errors, tuning }
}
