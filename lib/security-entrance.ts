/**
 * 1Panel 风格安全入口（Edge Middleware 与 Node.js 共用，仅使用 fetch + Web Crypto）
 *
 * 安全约定：
 * 1. 入口码永远不会出现在 API 响应、重定向后的 URL 查询串或非 httpOnly Cookie 中；
 * 2. 校验通过后只下发 HMAC 签名的 httpOnly Cookie（lacs_entrance_pass），载荷为入口码哈希；
 * 3. 入口码被修改后，旧 Cookie 因哈希不匹配立即失效。
 */
import { constantTimeEqual, sha256Hex, signToken, verifyToken } from './security-token'

export const ENTRANCE_COOKIE = 'lacs_entrance_pass'
export const ENTRANCE_TOKEN_PURPOSE = 'lacs-security-entrance'
export const ENTRANCE_TTL_SECONDS = 2 * 60 * 60

export interface SecurityEntranceConfig {
  enabled: boolean
  code: string
}

// 内存短期缓存（5秒），降低高频扫描与连续请求对数据库的开销
let cachedConfig: SecurityEntranceConfig | null = null
let cacheExpiresAt = 0
let lastKnownConfig: SecurityEntranceConfig | null = null

/**
 * 获取当前安全入口配置（仿 1Panel 机制）
 */
export async function getSecurityEntranceConfig(): Promise<SecurityEntranceConfig> {
  const now = Date.now()
  if (cachedConfig && now < cacheExpiresAt) {
    return cachedConfig
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key =
    process.env.SUPABASE_SERVICE_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_OR_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY

  try {
    if (!supabaseUrl || !key) throw new Error('Supabase 环境变量未配置')
    const res = await fetch(
      `${supabaseUrl}/rest/v1/system_settings?select=key,value&key=in.(security_entrance_enabled,security_entrance_code)`,
      {
        headers: { apikey: key, Authorization: `Bearer ${key}`, Accept: 'application/json' },
        cache: 'no-store',
      }
    )
    if (!res.ok) throw new Error(`PostgREST ${res.status}`)
    const data = (await res.json()) as Array<{ key: string; value: string | null }>

    let enabled = false
    let code = ''
    for (const row of data || []) {
      if (row.key === 'security_entrance_enabled') {
        enabled = row.value === 'true'
      }
      if (row.key === 'security_entrance_code') {
        code = (row.value || '').trim()
      }
    }
    const config = { enabled, code }
    cachedConfig = config
    lastKnownConfig = config
    cacheExpiresAt = now + 5000
    return config
  } catch (e) {
    console.warn('[Security Entrance] 读取配置异常，沿用上次已知状态:', e)
    return lastKnownConfig || { enabled: false, code: '' }
  }
}

/**
 * 清除内存缓存以使更新即时生效
 */
export function clearSecurityEntranceCache() {
  cachedConfig = null
  cacheExpiresAt = 0
}

/**
 * 校验用户提交的入口码是否与配置一致（恒定时间比较）
 */
export async function isEntranceCodeMatch(input: string, configuredCode: string): Promise<boolean> {
  if (!input || !configuredCode) return false
  return constantTimeEqual(input.trim(), configuredCode.trim())
}

/**
 * 生成安全入口通过后的签名 Cookie 值（载荷为入口码 SHA-256，而非入口码明文）
 */
export async function createEntrancePassToken(configuredCode: string): Promise<string> {
  const h = await sha256Hex(configuredCode.trim())
  return signToken(ENTRANCE_TOKEN_PURPOSE, { h }, ENTRANCE_TTL_SECONDS)
}

/**
 * 校验签名 Cookie 是否仍然有效（与当前入口码匹配且未过期）
 */
export async function isEntrancePassTokenValid(
  token: string | null | undefined,
  configuredCode: string
): Promise<boolean> {
  if (!token || !configuredCode) return false
  const payload = await verifyToken<{ h?: string }>(ENTRANCE_TOKEN_PURPOSE, token)
  if (!payload?.data?.h) return false
  const expected = await sha256Hex(configuredCode.trim())
  return payload.data.h === expected
}

/**
 * 校验当前访问是否已满足安全入口凭据
 * 1. URL 查询参数 ?entrance=xxx（Middleware 会校验后换发 httpOnly Cookie 并跳转清除查询串）
 * 2. 其次校验签名 Cookie lacs_entrance_pass
 *
 * 注意：返回值不再包含入口码明文。
 */
export async function checkSecurityEntrance(
  entranceQuery?: string | null,
  entranceCookie?: string | null
): Promise<{ enabled: boolean; allowed: boolean }> {
  const config = await getSecurityEntranceConfig()

  // 未启用安全入口，直接放行
  if (!config.enabled) {
    return { enabled: false, allowed: true }
  }

  // 若开启但未设置有效代码，默认放行避免管理员被意外锁在外部
  if (!config.code) {
    return { enabled: true, allowed: true }
  }

  if (entranceQuery && (await isEntranceCodeMatch(entranceQuery, config.code))) {
    return { enabled: true, allowed: true }
  }

  if (entranceCookie && (await isEntrancePassTokenValid(entranceCookie, config.code))) {
    return { enabled: true, allowed: true }
  }

  return { enabled: true, allowed: false }
}
