/**
 * 服务端登录预校验接口
 *
 * 由服务端向 Supabase Auth 校验邮箱密码，并在此处完成：
 * - 真实 IP 防爆破锁定与失败计数（客户端不再能伪造 record-login-failure）
 * - 管理员账号白名单校验（非管理员账号即使密码正确也不予放行）
 * - 判断是否需要 2FA（返回 requiresTwoFactor，由前端继续走 /api/auth/2fa/verify-login）
 *
 * 注意：本接口不向浏览器下发会话 Cookie；校验通过后由客户端 SDK 建立会话，
 * 若启用了 2FA，会话在通过动态口令校验前无法访问任何管理页面与管理 API。
 */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { getClientIp } from '@/lib/login-log-utils'
import { checkIpDefenseStatus, recordLoginFailure, recordLoginSuccess } from '@/lib/login-defense'
import { isAuthorizedAdmin } from '@/lib/auth'
import { isTwoFactorEnabled } from '@/lib/two-factor-gate'

export const dynamic = 'force-dynamic'

const NO_STORE = { 'Cache-Control': 'private, no-store' }

const loginSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(200),
})

function failureResponse(
  result: Awaited<ReturnType<typeof recordLoginFailure>>,
  status: number = 401
) {
  return NextResponse.json(
    {
      success: false,
      locked: result.locked,
      error: result.message,
      message: result.message,
      attempts: result.attempts,
      remainingAttempts: result.remainingAttempts,
      lockDurationMinutes: result.lockDurationMinutes,
      expiresAt: result.expiresAt,
    },
    { status, headers: NO_STORE }
  )
}

export async function POST(request: NextRequest) {
  const ip = getClientIp(request)

  try {
    // 1) IP 锁定检查
    const defense = await checkIpDefenseStatus(ip)
    if (defense.blocked) {
      return NextResponse.json(
        {
          success: false,
          locked: true,
          error: defense.reason || '当前 IP 已被系统安全锁定',
          message: defense.reason || '当前 IP 已被系统安全锁定',
          remainingSeconds: defense.remainingSeconds,
        },
        { status: 403, headers: NO_STORE }
      )
    }

    // 2) 参数校验
    const parsed = loginSchema.safeParse(await request.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: '请输入有效的邮箱和密码', message: '请输入有效的邮箱和密码' },
        { status: 400, headers: NO_STORE }
      )
    }
    const { email, password } = parsed.data

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
    const anonKey =
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_OR_ANON_KEY ||
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY

    if (!supabaseUrl || !anonKey) {
      console.error('[Login] Supabase 环境变量未配置')
      return NextResponse.json(
        { success: false, error: '登录服务暂不可用，请稍后重试', message: '登录服务暂不可用，请稍后重试' },
        { status: 503, headers: NO_STORE }
      )
    }

    // 3) 服务端向 Supabase Auth 校验邮箱密码
    const authRes = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: anonKey,
        Authorization: `Bearer ${anonKey}`,
      },
      body: JSON.stringify({ email, password }),
      cache: 'no-store',
    })

    if (!authRes.ok) {
      if (authRes.status === 429) {
        return NextResponse.json(
          {
            success: false,
            error: '登录尝试过于频繁，请稍后再试',
            message: '登录尝试过于频繁，请稍后再试',
          },
          { status: 429, headers: NO_STORE }
        )
      }
      const result = await recordLoginFailure(ip, email)
      return failureResponse(result)
    }

    const sessionData = (await authRes.json().catch(() => ({}))) as {
      access_token?: string
      user?: {
        id?: string
        email?: string
        user_metadata?: Record<string, any>
      }
    }

    const authUser = sessionData.user
    const isAdmin =
      Boolean(authUser?.id) &&
      isAuthorizedAdmin({
        id: authUser!.id!,
        email: authUser!.email || email,
        name: authUser!.user_metadata?.full_name || (authUser!.email || email).split('@')[0],
        role: authUser!.user_metadata?.role,
      })

    if (!isAdmin) {
      // 非管理员账号：立即吊销刚签发的 Supabase 会话，并表现为普通凭据错误，避免枚举管理员账号
      if (sessionData.access_token) {
        fetch(`${supabaseUrl}/auth/v1/logout`, {
          method: 'POST',
          headers: { apikey: anonKey, Authorization: `Bearer ${sessionData.access_token}` },
        }).catch(() => {})
      }
      const result = await recordLoginFailure(ip, email)
      return failureResponse(result)
    }

    // 4) 凭证有效：清除该 IP 的失败计数，并告知前端是否需要继续 2FA 校验
    recordLoginSuccess(ip)
    const requiresTwoFactor = await isTwoFactorEnabled()

    return NextResponse.json(
      { success: true, requiresTwoFactor },
      { headers: NO_STORE }
    )
  } catch (error) {
    console.error('[Login] 服务端登录校验异常:', error)
    return NextResponse.json(
      { success: false, error: '登录服务暂时不可用，请稍后重试', message: '登录服务暂时不可用，请稍后重试' },
      { status: 503, headers: NO_STORE }
    )
  }
}
