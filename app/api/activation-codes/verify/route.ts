// 验证激活码接口（公开接口，供客户端软件直接兑换）
import { NextRequest } from 'next/server'
import { activationCodesDb as db, activationCodes } from '@/lib/activation-codes-db'
import { eq, and } from 'drizzle-orm'
import { corsResponse, handleOptions } from '@/lib/cors'
import { TimeUtils } from '@/lib/time-utils'
import { getClientIp } from '@/lib/login-log-utils'
import { checkIpDefenseStatus } from '@/lib/login-defense'
import {
  checkRateLimit,
  clearFailures,
  getFailureLock,
  registerFailure,
} from '@/lib/rate-limit'
import { SupabaseSystemSettingsService } from '@/lib/supabase-system-settings'
import { z } from 'zod'

const requestSchema = z.object({
  code: z
    .string()
    .trim()
    .min(1, '激活码不能为空')
    .max(64, '激活码格式不正确')
    .transform((value) => value.toUpperCase()),
})

// 防爆破策略
const RATE_LIMIT_MAX = 10 // 每 IP 每分钟最多 10 次验证请求
const RATE_LIMIT_WINDOW_MS = 60 * 1000
const FAILURE_MAX = 8 // 10 分钟内累计失败 8 次触发锁定
const FAILURE_WINDOW_MS = 10 * 60 * 1000
const FAILURE_LOCK_MS = 15 * 60 * 1000
const GENERIC_INVALID_ERROR = '激活码无效或不可用'

// 验证激活码格式（支持新旧两种格式）
function isValidActivationCodeFormat(code: string): boolean {
  // 新格式：8位大写字母和数字
  const newFormatRegex = /^[A-Z0-9]{8}$/

  // 旧格式：带连字符的格式（如 "MDMNBPJX-3S0P6E-B1360C10"）
  const oldFormatRegex = /^[A-Z0-9]+-[A-Z0-9]+-[A-Z0-9]+$/

  return newFormatRegex.test(code) || oldFormatRegex.test(code)
}

// OPTIONS 方法处理 CORS 预检请求
export async function OPTIONS(request: NextRequest) {
  const origin = request.headers.get('Origin')
  const userAgent = request.headers.get('User-Agent')
  return handleOptions(origin, userAgent)
}

export async function POST(request: NextRequest) {
  const origin = request.headers.get('Origin')
  const userAgent = request.headers.get('User-Agent')
  const ip = getClientIp(request)
  const failKey = `activation-verify:${ip}`

  const tooManyRequests = (retryAfterSeconds: number) =>
    corsResponse(
      {
        success: false,
        error: '请求过于频繁，请稍后再试',
        retryAfterSeconds,
      },
      { status: 429, headers: { 'Retry-After': String(retryAfterSeconds) } },
      origin,
      userAgent
    )

  /**
   * 记录一次失败：达到阈值后锁定 IP（进程内 + 持久化黑名单），否则返回统一的无效提示。
   * 不再区分“不存在 / 已使用 / 已过期”，也不再回传卡密元信息，避免被枚举探测。
   */
  const fail = async () => {
    const result = registerFailure(failKey, {
      maxFailures: FAILURE_MAX,
      windowMs: FAILURE_WINDOW_MS,
      lockMs: FAILURE_LOCK_MS,
    })
    if (result.locked) {
      try {
        await SupabaseSystemSettingsService.addBlockedItem({
          type: 'ip',
          value: ip,
          reason: '激活码验证失败次数过多，已被临时限制访问',
          expiresAt: new Date(Date.now() + FAILURE_LOCK_MS),
          createdBy: 'activation_defense',
        })
      } catch (e) {
        console.warn('[Activation Defense] 持久化黑名单写入失败（进程内锁定仍生效）:', e)
      }
      return tooManyRequests(result.retryAfterSeconds)
    }
    return corsResponse({ success: false, error: GENERIC_INVALID_ERROR }, { status: 400 }, origin, userAgent)
  }

  try {
    // 1) 已被安全黑名单 / 防爆破锁定的 IP 直接拒绝
    try {
      const defense = await checkIpDefenseStatus(ip)
      if (defense.blocked) {
        return tooManyRequests(defense.remainingSeconds || FAILURE_LOCK_MS / 1000)
      }
    } catch (e) {
      console.warn('[Activation Defense] 黑名单状态检查失败:', e)
    }

    // 2) 本 IP 是否处于激活码验证失败锁定中
    const existingLock = getFailureLock(failKey)
    if (existingLock) {
      return tooManyRequests(existingLock.retryAfterSeconds)
    }

    // 3) 每分钟请求频率限制（拦截高速爆破）
    const limit = checkRateLimit(`activation-verify-rate:${ip}`, RATE_LIMIT_MAX, RATE_LIMIT_WINDOW_MS)
    if (!limit.allowed) {
      return tooManyRequests(limit.retryAfterSeconds)
    }

    // 4) 解析请求体
    const body = await request.json().catch(() => null)
    const parseResult = requestSchema.safeParse(body)
    if (!parseResult.success) {
      return fail()
    }

    const { code } = parseResult.data

    // 5) 格式校验（统一返回无效提示，不暴露格式规则）
    if (!isValidActivationCodeFormat(code)) {
      return fail()
    }

    // 6) 查找激活码
    const [activationCode] = await db
      .select()
      .from(activationCodes)
      .where(eq(activationCodes.code, code))
      .limit(1)

    if (!activationCode) {
      return fail()
    }

    // 7) 已使用 / 已过期：统一返回无效提示，不泄露状态与元数据
    if (activationCode.isUsed) {
      return fail()
    }

    const now = TimeUtils.nowInChina()
    // 过期宽限期：过期后 N 天内仍可激活（0 表示关闭宽限期）
    let inGracePeriod = false
    let graceUntil: Date | null = null
    if (now > activationCode.expiresAt) {
      const { getActivationExpiryPolicy } = await import('@/lib/activation-expiry')
      const policy = await getActivationExpiryPolicy()
      if (policy.graceDays > 0) {
        graceUntil = new Date(activationCode.expiresAt.getTime() + policy.graceDays * 24 * 60 * 60 * 1000)
        inGracePeriod = now <= graceUntil
      }
      if (!inGracePeriod) {
        return fail()
      }
    }

    // 8) 标记为已使用（带并发条件防重复兑换）
    const [updatedCode] = await db
      .update(activationCodes)
      .set({
        isUsed: true,
        usedAt: now
      })
      .where(and(eq(activationCodes.id, activationCode.id), eq(activationCodes.isUsed, false)))
      .returning()

    if (!updatedCode) {
      return corsResponse(
        { success: false, error: '激活码不可用，请稍后重试' },
        { status: 409 },
        origin,
        userAgent
      )
    }

    clearFailures(failKey)

    // 构建返回数据，符合 API 文档格式（使用 UTC 时间格式供 Rust 解析）
    const responseData: any = {
      id: updatedCode.id,
      code: updatedCode.code,
      createdAt: activationCode.createdAt.toISOString(),
      expiresAt: activationCode.expiresAt.toISOString(),
      isUsed: updatedCode.isUsed,
      usedAt: updatedCode.usedAt!.toISOString(),
      isExpired: false,
      inGracePeriod,
      productInfo: updatedCode.productInfo,
      metadata: updatedCode.metadata
    }

    // 计算激活码的剩余有效时间（基于激活码的真实过期时间）
    const remainingTime = Math.max(0, Math.floor((activationCode.expiresAt.getTime() - now.getTime()) / 1000))
    const remainingDays = Math.floor(remainingTime / (24 * 60 * 60))
    const remainingHours = Math.floor((remainingTime % (24 * 60 * 60)) / 3600)
    const remainingMinutes = Math.floor((remainingTime % 3600) / 60)

    // 添加激活码验证过期时间信息（使用激活码的真实过期时间，UTC 格式）
    responseData.apiValidation = {
      expiresAt: activationCode.expiresAt.toISOString(),
      remainingTime: remainingTime,
      inGracePeriod,
      graceUntil: graceUntil ? graceUntil.toISOString() : null,
      message: remainingTime > 0
        ? `激活码原本将在 ${remainingDays} 天 ${remainingHours} 小时 ${remainingMinutes} 分钟后过期（现已激活）`
        : inGracePeriod && graceUntil
          ? `激活码已过期，处于宽限期内（宽限期至 ${graceUntil.toISOString()}），已成功激活`
          : '激活码已过期（但已成功激活）'
    }

    // 异步触发卡密核销激活通知（Webhook + 告警邮件）
    import('@/lib/alert-center').then(({ dispatchAlert }) => {
      dispatchAlert({
        event: 'vip_activation',
        title: 'VIP 卡密兑换激活提醒',
        content: `卡密 [${updatedCode.code}] 已成功核销激活。`,
        fields: {
          '卡密编码': updatedCode.code,
          '产品名称': (updatedCode.productInfo as any)?.name || '默认产品',
          '核销时间': now.toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' }),
          '请求来源': origin || 'API Direct',
          '客户端环境': userAgent || '未知'
        }
      }).catch(err => console.error('[Webhook Alert] 卡密激活通知失败:', err))
    }).catch(() => {})

    return corsResponse({
      success: true,
      data: responseData
    }, undefined, origin, userAgent)
  } catch (error) {
    console.error('Error verifying activation code:', error)
    return corsResponse({
      success: false,
      error: 'Failed to verify activation code'
    }, { status: 500 }, origin, userAgent)
  }
}
