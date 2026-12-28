/**
 * 2FA 登录态门禁（Edge Middleware 与 Node.js Route Handler 共用，勿引入 Node 专有模块）
 *
 * 设计：Supabase 密码登录成功后，若全站启用了 2FA，则仅拥有 2FA 校验通过后签发的
 * HMAC 签名 Cookie（lacs_2fa，绑定用户 ID）的会话，才允许访问管理页面与管理 API。
 * 这样即使攻击者绕过前端 2FA 输入界面，也无法凭密码会话直接使用后台。
 */
import { signToken, verifyToken } from './security-token'

export const TWO_FACTOR_COOKIE = 'lacs_2fa'
export const TWO_FACTOR_TOKEN_PURPOSE = 'lacs-2fa-session'
export const TWO_FACTOR_SESSION_TTL_SECONDS = 12 * 60 * 60

let cachedEnabled: { value: boolean; fetchedAt: number; hasValue: boolean } = {
  value: false,
  fetchedAt: 0,
  hasValue: false,
}
const TWO_FACTOR_CONFIG_TTL_MS = 5000

export function clearTwoFactorGateCache() {
  cachedEnabled = { value: false, fetchedAt: 0, hasValue: false }
}

/**
 * 读取全站 2FA 开关（5 秒内存缓存）。
 * 读取失败时沿用上一次已知值；从未成功读取过则按未开启处理，避免数据库短时抖动锁死后台。
 */
export async function isTwoFactorEnabled(): Promise<boolean> {
  const now = Date.now()
  if (cachedEnabled.hasValue && now - cachedEnabled.fetchedAt < TWO_FACTOR_CONFIG_TTL_MS) {
    return cachedEnabled.value
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key =
    process.env.SUPABASE_SERVICE_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_OR_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY

  if (!supabaseUrl || !key) {
    return cachedEnabled.hasValue ? cachedEnabled.value : false
  }

  try {
    const res = await fetch(
      `${supabaseUrl}/rest/v1/system_settings?select=key,value&key=eq.two_factor_enabled&limit=1`,
      {
        method: 'GET',
        headers: {
          apikey: key,
          Authorization: `Bearer ${key}`,
          Accept: 'application/json',
        },
        cache: 'no-store',
      }
    )
    if (!res.ok) {
      throw new Error(`PostgREST ${res.status}`)
    }
    const rows = (await res.json()) as Array<{ key?: string; value?: string }>
    const enabled = Array.isArray(rows) && rows[0]?.value === 'true'
    cachedEnabled = { value: enabled, fetchedAt: now, hasValue: true }
    return enabled
  } catch (error) {
    console.warn('[2FA Gate] 读取 2FA 配置失败，沿用上次已知状态:', error)
    return cachedEnabled.hasValue ? cachedEnabled.value : false
  }
}

export async function createTwoFactorSessionToken(userId: string): Promise<string> {
  return signToken(TWO_FACTOR_TOKEN_PURPOSE, { uid: userId }, TWO_FACTOR_SESSION_TTL_SECONDS)
}

export async function verifyTwoFactorSessionToken(
  token: string | null | undefined,
  userId: string
): Promise<boolean> {
  if (!token || !userId) return false
  const payload = await verifyToken<{ uid?: string }>(TWO_FACTOR_TOKEN_PURPOSE, token)
  return Boolean(payload && payload.data.uid === userId)
}

export function twoFactorCookieOptions(maxAge: number = TWO_FACTOR_SESSION_TTL_SECONDS) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: '/',
    maxAge,
  }
}
