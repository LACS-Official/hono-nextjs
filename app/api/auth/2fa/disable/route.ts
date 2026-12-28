import { NextRequest, NextResponse } from 'next/server'
import { getTwoFactorConfig, clear2FACache, verifyTwoFactorAuth } from '@/lib/totp-service'
import { SupabaseSystemSettingsService } from '@/lib/supabase-system-settings'
import { authenticateRequest, isAuthorizedAdmin } from '@/lib/auth'
import { TWO_FACTOR_COOKIE, clearTwoFactorGateCache } from '@/lib/two-factor-gate'
import { checkRateLimit } from '@/lib/rate-limit'

export const dynamic = 'force-dynamic'

const NO_STORE = { 'Cache-Control': 'private, no-store' }

export async function POST(request: NextRequest) {
  try {
    // 1) 仅管理员会话可停用 2FA
    const authResult = await authenticateRequest(request)
    if (!authResult.success || !authResult.user || !isAuthorizedAdmin(authResult.user)) {
      return NextResponse.json(
        { success: false, error: '未授权访问：需要管理员权限' },
        { status: 401, headers: NO_STORE }
      )
    }

    // 2) 频率限制，防止在线爆破动态口令
    const limit = checkRateLimit(`2fa-disable:${authResult.user.id}`, 5, 60 * 1000)
    if (!limit.allowed) {
      return NextResponse.json(
        { success: false, error: '尝试过于频繁，请稍后再试' },
        { status: 429, headers: { ...NO_STORE, 'Retry-After': String(limit.retryAfterSeconds) } }
      )
    }

    const body = await request.json().catch(() => ({}))
    const code = typeof body.code === 'string' ? body.code.trim() : ''

    const config = await getTwoFactorConfig(true)
    if (!config.enabled) {
      return NextResponse.json(
        { success: true, message: '2FA 目前未启用' },
        { headers: NO_STORE }
      )
    }

    // 3) 必须提供有效动态口令或备用恢复码，缺失一律拒绝（修复原先不传 code 即可关闭的漏洞）
    if (!code) {
      return NextResponse.json(
        { success: false, error: '请输入 6 位动态口令或备用恢复码以确认停用' },
        { status: 400, headers: NO_STORE }
      )
    }

    if (!config.secret) {
      return NextResponse.json(
        { success: false, error: '2FA 密钥状态异常，请使用备用恢复码或联系管理员处理' },
        { status: 400, headers: NO_STORE }
      )
    }

    const verification = await verifyTwoFactorAuth(code)
    if (!verification.valid) {
      return NextResponse.json(
        { success: false, error: '动态口令校验未通过，无法解绑' },
        { status: 400, headers: NO_STORE }
      )
    }

    // 4) 停用并清除敏感凭据（密钥、备用码、绑定时间），避免残留可用凭据
    await SupabaseSystemSettingsService.createSetting({
      category: 'security',
      key: 'two_factor_enabled',
      value: 'false',
      description: '2FA 双因子认证开关',
      type: 'boolean',
    })
    await SupabaseSystemSettingsService.createSetting({
      category: 'security',
      key: 'two_factor_secret',
      value: '',
      description: '2FA TOTP Base32 密钥',
      type: 'string',
      isSecret: true,
    })
    await SupabaseSystemSettingsService.createSetting({
      category: 'security',
      key: 'two_factor_backup_codes',
      value: '[]',
      description: '2FA 应急备用恢复码列表',
      type: 'json',
      isSecret: true,
    })
    await SupabaseSystemSettingsService.createSetting({
      category: 'security',
      key: 'two_factor_bound_at',
      value: '',
      description: '2FA 绑定时间',
      type: 'string',
    })

    clear2FACache()
    clearTwoFactorGateCache()

    const response = NextResponse.json(
      {
        success: true,
        message: '2FA 双因子认证已成功停用',
      },
      { headers: NO_STORE }
    )
    // 清除 2FA 会话凭证
    response.cookies.set(TWO_FACTOR_COOKIE, '', { ...twoFactorCookieClearOptions() })
    return response
  } catch (error: any) {
    console.error('[2FA Disable Error]:', error)
    return NextResponse.json(
      { success: false, error: error.message || '停用 2FA 失败' },
      { status: 500, headers: NO_STORE }
    )
  }
}

function twoFactorCookieClearOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: '/',
    maxAge: 0,
  }
}
