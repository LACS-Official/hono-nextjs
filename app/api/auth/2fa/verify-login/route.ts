import { NextRequest, NextResponse } from 'next/server'
import { getClientIp } from '@/lib/login-log-utils'
import { checkIpDefenseStatus, recordLoginFailure, recordLoginSuccess } from '@/lib/login-defense'
import { verifyTwoFactorAuth, getTwoFactorConfig } from '@/lib/totp-service'
import { authenticateRequest, isAuthorizedAdmin } from '@/lib/auth'
import { checkRateLimit } from '@/lib/rate-limit'
import {
  TWO_FACTOR_COOKIE,
  clearTwoFactorGateCache,
  createTwoFactorSessionToken,
  twoFactorCookieOptions,
} from '@/lib/two-factor-gate'

export const dynamic = 'force-dynamic'

const NO_STORE = { 'Cache-Control': 'private, no-store' }

export async function POST(request: NextRequest) {
  try {
    // 1) 必须已通过密码登录（持有 Supabase 会话），且为管理员账号
    const authResult = await authenticateRequest(request, { skipTwoFactor: true })
    if (!authResult.success || !authResult.user || !isAuthorizedAdmin(authResult.user)) {
      return NextResponse.json(
        { success: false, verified: false, error: '登录会话无效，请重新登录' },
        { status: 401, headers: NO_STORE }
      )
    }
    const user = authResult.user
    const ip = getClientIp(request)

    // 2) 检查 IP 是否被封禁锁定
    const ipDefense = await checkIpDefenseStatus(ip)
    if (ipDefense.blocked) {
      return NextResponse.json(
        {
          success: false,
          verified: false,
          locked: true,
          error: ipDefense.reason || '当前 IP 已被系统安全锁定',
          remainingSeconds: ipDefense.remainingSeconds,
        },
        { status: 403, headers: NO_STORE }
      )
    }

    // 3) 尝试频率限制（防止在线爆破 6 位口令）
    const limit = checkRateLimit(`2fa-verify:${user.id}`, 8, 60 * 1000)
    if (!limit.allowed) {
      return NextResponse.json(
        {
          success: false,
          verified: false,
          error: `验证尝试过于频繁，请 ${limit.retryAfterSeconds} 秒后再试`,
        },
        { status: 429, headers: { ...NO_STORE, 'Retry-After': String(limit.retryAfterSeconds) } }
      )
    }

    const body = await request.json().catch(() => ({}))
    const code = typeof body.code === 'string' ? body.code.trim() : ''

    // 4) 检查 2FA 是否开启
    const config = await getTwoFactorConfig(true)
    if (!config.enabled) {
      return NextResponse.json(
        { success: true, verified: true, isBackupCode: false, message: '2FA 未启用' },
        { headers: NO_STORE }
      )
    }

    if (!code) {
      return NextResponse.json(
        { success: false, verified: false, error: '请输入 6 位动态验证码' },
        { status: 400, headers: NO_STORE }
      )
    }

    // 5) 执行 2FA 动态口令 / 备用码校验（账号身份取自服务端会话，不信任客户端 email）
    const result = await verifyTwoFactorAuth(code)

    if (result.valid) {
      recordLoginSuccess(ip)

      // 签发与当前用户绑定的 2FA 会话 Cookie，Middleware 与 API 门禁据此放行
      const sessionToken = await createTwoFactorSessionToken(user.id)
      clearTwoFactorGateCache()
      const response = NextResponse.json(
        {
          success: true,
          verified: true,
          isBackupCode: result.isBackupCode,
          remainingBackupCount: result.remainingBackupCount,
          message: result.isBackupCode
            ? `备用恢复码验证成功！当前剩余备用码: ${result.remainingBackupCount} 个`
            : '2FA 双因子认证通过',
        },
        { headers: NO_STORE }
      )
      response.cookies.set(TWO_FACTOR_COOKIE, sessionToken, twoFactorCookieOptions())
      return response
    } else {
      // 验证失败，计入防爆破失败次数
      const failRecord = await recordLoginFailure(ip, user.email)

      return NextResponse.json(
        {
          success: false,
          verified: false,
          locked: failRecord.locked,
          error: failRecord.locked
            ? failRecord.message
            : `2FA 动态口令错误（已失败 ${failRecord.attempts} 次，达到 3 次将自动锁定 IP 15 分钟）`,
          remainingAttempts: failRecord.remainingAttempts,
        },
        { status: 401, headers: NO_STORE }
      )
    }
  } catch (error: any) {
    console.error('[2FA Verify Login Error]:', error)
    return NextResponse.json(
      { success: false, verified: false, error: error.message || '2FA 认证过程发生异常' },
      { status: 500, headers: NO_STORE }
    )
  }
}
