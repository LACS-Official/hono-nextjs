import { NextRequest, NextResponse } from 'next/server'
import { verifyTOTP } from '@/lib/totp'
import { SupabaseSystemSettingsService } from '@/lib/supabase-system-settings'
import { getTwoFactorConfig, clear2FACache } from '@/lib/totp-service'
import { authenticateRequest, isAuthorizedAdmin } from '@/lib/auth'
import { verifyToken } from '@/lib/security-token'
import {
  TWO_FACTOR_COOKIE,
  clearTwoFactorGateCache,
  createTwoFactorSessionToken,
  twoFactorCookieOptions,
} from '@/lib/two-factor-gate'
import { checkRateLimit } from '@/lib/rate-limit'

export const dynamic = 'force-dynamic'

const SETUP_TOKEN_PURPOSE = 'lacs-2fa-setup'
const NO_STORE = { 'Cache-Control': 'private, no-store' }

export async function POST(request: NextRequest) {
  try {
    // 1) 必须为管理员会话
    const authResult = await authenticateRequest(request)
    if (!authResult.success || !authResult.user || !isAuthorizedAdmin(authResult.user)) {
      return NextResponse.json(
        { success: false, error: '未授权访问：需要管理员权限' },
        { status: 401, headers: NO_STORE }
      )
    }

    // 2) 绑定接口本身也做尝试频率限制，防止在线爆破 6 位口令
    const limit = checkRateLimit(`2fa-bind:${authResult.user.id}`, 10, 60 * 1000)
    if (!limit.allowed) {
      return NextResponse.json(
        { success: false, error: '验证尝试过于频繁，请稍后再试' },
        { status: 429, headers: { ...NO_STORE, 'Retry-After': String(limit.retryAfterSeconds) } }
      )
    }

    const body = await request.json().catch(() => ({}))
    const setupToken = typeof body.setupToken === 'string' ? body.setupToken : ''
    const code = typeof body.code === 'string' ? body.code.trim() : ''

    if (!setupToken || !code) {
      return NextResponse.json(
        { success: false, error: '缺少绑定令牌或验证码，请重新生成二维码' },
        { status: 400, headers: NO_STORE }
      )
    }

    // 3) 只信任服务端签发且未过期的绑定令牌，拒绝客户端自带的 secret / backupCodes
    const tokenResult = await verifyToken<{ uid?: string; secret?: string; backupCodes?: string[] }>(
      SETUP_TOKEN_PURPOSE,
      setupToken
    )
    if (
      !tokenResult ||
      tokenResult.data.uid !== authResult.user.id ||
      !tokenResult.data.secret ||
      !Array.isArray(tokenResult.data.backupCodes)
    ) {
      return NextResponse.json(
        { success: false, error: '绑定会话已失效，请重新生成二维码' },
        { status: 400, headers: NO_STORE }
      )
    }

    // 4) 已启用状态下禁止覆盖绑定
    const currentConfig = await getTwoFactorConfig(true)
    if (currentConfig.enabled) {
      return NextResponse.json(
        { success: false, error: '2FA 已启用，如需重新绑定请先停用当前 2FA' },
        { status: 409, headers: NO_STORE }
      )
    }

    // 5) 校验用户输入的 6 位动态验证码（针对服务端保存的 secret）
    const isValid = verifyTOTP(tokenResult.data.secret, code)
    if (!isValid) {
      return NextResponse.json(
        { success: false, error: '动态口令错误，请核对手机身份验证器时间后重试' },
        { status: 400, headers: NO_STORE }
      )
    }

    // 6) 持久化存储至 system_settings
    await SupabaseSystemSettingsService.createSetting({
      category: 'security',
      key: 'two_factor_enabled',
      value: 'true',
      description: '2FA 双因子认证开关',
      type: 'boolean',
    })

    await SupabaseSystemSettingsService.createSetting({
      category: 'security',
      key: 'two_factor_secret',
      value: tokenResult.data.secret,
      description: '2FA TOTP Base32 密钥',
      type: 'string',
      isSecret: true,
    })

    await SupabaseSystemSettingsService.createSetting({
      category: 'security',
      key: 'two_factor_backup_codes',
      value: JSON.stringify(tokenResult.data.backupCodes),
      description: '2FA 应急备用恢复码列表',
      type: 'json',
      isSecret: true,
    })

    await SupabaseSystemSettingsService.createSetting({
      category: 'security',
      key: 'two_factor_bound_at',
      value: new Date().toISOString(),
      description: '2FA 绑定时间',
      type: 'string',
    })

    clear2FACache()
    clearTwoFactorGateCache()

    // 7) 当前会话已完成动态口令校验，签发 2FA 会话 Cookie，避免启用后被自己的门禁踢出
    const sessionToken = await createTwoFactorSessionToken(authResult.user.id)
    const response = NextResponse.json(
      { success: true, message: '2FA 双因子安全认证已成功绑定并启用！' },
      { headers: NO_STORE }
    )
    response.cookies.set(TWO_FACTOR_COOKIE, sessionToken, twoFactorCookieOptions())
    return response
  } catch (error: any) {
    console.error('[2FA Verify Binding Error]:', error)
    return NextResponse.json(
      { success: false, error: error.message || '绑定 2FA 失败' },
      { status: 500, headers: NO_STORE }
    )
  }
}
