export const dynamic = 'force-dynamic'

/**
 * Supabase 免费版保活端点
 *
 * 背景：Supabase Free 项目在连续 7 天缺少「用户数据库活动」时会自动暂停。
 * 本端点通过 PostgREST（HTTPS）对项目发起一次真实的数据库查询，产生官方认可的
 * 活动信号，从而在无需升级付费计划的前提下避免被暂停。
 *
 * 调用方：1Panel / Linux crontab / Vercel Cron / 管理后台
 * 鉴权：与 /api/cron/github-sync 完全一致（Cron Secret / API Key / Vercel Cron / 管理员会话）
 * 告警：探针失败时复用项目现有 Webhook 通道（钉钉/企微/飞书/自定义）推送
 */

import { NextRequest, NextResponse } from 'next/server'
import { supabase } from '@/lib/supabase-client'
import { verifyCronAuth } from '@/lib/cron-auth'
import {
  sendWebhookNotification,
  WebhookPlatform,
  getWebhookConfig,
} from '@/lib/webhook-service'
import { handleOptions } from '@/lib/cors'

// OPTIONS 预检处理
export async function OPTIONS(request: NextRequest) {
  const origin = request.headers.get('Origin')
  const userAgent = request.headers.get('User-Agent')
  return handleOptions(origin, userAgent)
}

interface ProbeResult {
  table: string
  reachable: boolean
  rowCount: number | null
  durationMs: number
  detail?: string
}

/**
 * 对 Supabase 发起真实数据库查询（PostgREST HTTPS 协议）
 * 使用 head 模式只取 count，不传输行数据，开销极低但会在数据库侧产生真实查询。
 */
async function probeSupabase(): Promise<ProbeResult[]> {
  const probes: ProbeResult[] = []
  // system_settings 为项目常驻表；若表结构变更导致查询报错，只要 PostgREST 有响应即视为项目在线
  const tables = ['system_settings', 'login_logs']

  for (const table of tables) {
    const start = Date.now()
    try {
      const { count, error } = await supabase
        .from(table)
        .select('id', { count: 'exact', head: true })

      if (!error) {
        probes.push({
          table,
          reachable: true,
          rowCount: count ?? null,
          durationMs: Date.now() - start,
        })
        continue
      }

      // 表不存在/无权限等属于「数据库已响应」的情况，仍能构成有效活动信号
      const code = (error as any)?.code || ''
      const message = error.message || ''
      const respondedByDb =
        code === 'PGRST205' ||
        /could not find the table|relation .* does not exist|permission denied|schema cache/i.test(
          message
        )

      probes.push({
        table,
        reachable: respondedByDb,
        rowCount: null,
        durationMs: Date.now() - start,
        detail: respondedByDb
          ? `查询返回提示（数据库仍在线）: ${message}`
          : `查询失败: ${message}`,
      })
    } catch (err: any) {
      probes.push({
        table,
        reachable: false,
        rowCount: null,
        durationMs: Date.now() - start,
        detail: `网络/连接异常: ${err?.message || '未知错误'}`,
      })
    }
  }

  return probes
}

/**
 * 失败时通过现有 Webhook 通道推送告警
 */
async function sendKeepAliveAlert(content: string, fields: Record<string, string | number>) {
  try {
    const config = getWebhookConfig()
    if (!config.enabled || !config.url) {
      return { sent: false, reason: 'Webhook 未启用或未配置地址' }
    }

    const result = await sendWebhookNotification({
      event: 'system_error',
      title: '【保活告警】Supabase 项目连接异常',
      content,
      fields,
      customConfig: {
        enabled: config.enabled,
        url: config.url,
        secret: config.secret,
        platform: config.platform as WebhookPlatform,
        events: config.events,
      },
    })
    return {
      sent: result.success,
      reason: result.success ? undefined : result.error,
      durationMs: result.durationMs,
    }
  } catch (error: any) {
    return { sent: false, reason: error?.message || '告警发送异常' }
  }
}

export async function GET(request: NextRequest) {
  const startedAt = Date.now()

  try {
    const authResult = await verifyCronAuth(request)
    if (!authResult.authorized) {
      return NextResponse.json(
        {
          success: false,
          error: authResult.error || '未授权访问：拒绝执行保活任务',
          code: 401,
        },
        { status: 401 }
      )
    }

    const probes = await probeSupabase()
    const anyReachable = probes.some((p) => p.reachable)
    const totalDurationMs = Date.now() - startedAt
    const timestamp = new Date().toISOString()
    const beijingTime = new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })

    // 多数据库故障转移健康探测：主库不可用自动切备库 / 主库恢复自动回切 / Webhook 告警。
    // 通过外部定时任务调用本端点即可实现周期性探测（Vercel serverless 无常驻进程）。
    let failover: any = null
    try {
      const { runFailoverHealthCheck } = await import('@/lib/db-failover')
      const status = await Promise.race([
        runFailoverHealthCheck({ reload: true }),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 7000)),
      ])
      if (status) {
        failover = {
          activeName: status.activeName,
          activeHost: status.activeHost,
          isPrimaryActive: status.isPrimaryActive,
          switchCount: status.switchCount,
          lastSwitchAt: status.lastSwitchAt,
          lastSwitchReason: status.lastSwitchReason,
          configSource: status.configSource,
          candidates: status.candidates.map((c) => ({
            name: c.name,
            host: c.host,
            healthy: c.healthy,
            error: c.lastError,
          })),
        }
      } else {
        failover = { timeout: true }
      }
    } catch (foErr: any) {
      failover = { error: foErr?.message || '故障转移探测异常' }
    }

    if (!anyReachable) {
      const alert = await sendKeepAliveAlert(
        '保活探针无法连接 Supabase 数据库，项目可能已被暂停或网络异常。请登录 Supabase Dashboard 确认项目状态（暂停后 1 年内可一键恢复，数据不丢失）。',
        {
          '触发时间': beijingTime,
          '鉴权方式': authResult.authType || 'unknown',
          '探针结果': probes.map((p) => `${p.table}: ${p.detail || '不可达'}`).join(' | '),
          '耗时': `${totalDurationMs}ms`,
        }
      )
      console.error('[CRON_KEEP_ALIVE] 保活探针失败:', JSON.stringify(probes))
      return NextResponse.json(
        {
          success: false,
          error: 'Supabase 保活探针失败：所有数据库查询均不可达',
          code: 503,
          timestamp,
          authType: authResult.authType,
          probes,
          failover,
          durationMs: Date.now() - startedAt,
          alert,
        },
        { status: 500 }
      )
    }

    // 可选：?alert=1 时成功也推送一条通知，用于验证告警通道连通性
    let testAlert: Awaited<ReturnType<typeof sendKeepAliveAlert>> | undefined
    if (request.nextUrl.searchParams.get('alert') === '1') {
      testAlert = await sendKeepAliveAlert('这是一条保活成功后的通道测试通知，收到即表示告警链路正常。', {
        '触发时间': beijingTime,
        '鉴权方式': authResult.authType || 'unknown',
        '探针结果': probes.map((p) => `${p.table}: ${p.reachable ? '正常' : p.detail}`).join(' | '),
        '耗时': `${totalDurationMs}ms`,
      })
    }

    // 每日自动备份：每次保活调用时检查「今天（北京时间）是否已有成功备份」，未备份则自动执行一次。
    // ?backup=0 跳过；?backup=1 强制执行一次（不看今日是否已备份）。
    let backup: any = null
    const backupParam = request.nextUrl.searchParams.get('backup')
    if (backupParam !== '0') {
      try {
        const { runDailyBackupIfDue } = await import('@/lib/db-backup')
        const result = await runDailyBackupIfDue({ force: backupParam === '1' })
        backup = {
          ran: result.ran,
          reason: result.reason,
          record: result.record
            ? {
                createdAt: result.record.createdAt,
                trigger: result.record.trigger,
                status: result.record.status,
                tableCount: result.record.tableCount,
                rowCount: result.record.rowCount,
                sizeBytes: result.record.sizeBytes,
                storage: result.record.storage,
                location: result.record.location,
                error: result.record.error,
              }
            : undefined,
        }
      } catch (bkErr: any) {
        backup = { ran: false, error: bkErr?.message || '自动备份执行异常' }
      }
    }

    const host = request.headers.get('host') || 'admin.lacs.cc'
    const protocol = request.headers.get('x-forwarded-proto') || 'https'
    const secretHint = 'YOUR_CRON_SECRET'

    return NextResponse.json({
      success: true,
      message: '保活成功：Supabase 数据库已收到真实查询请求，项目将保持活跃状态。',
      code: 200,
      timestamp,
      authType: authResult.authType,
      probes,
      failover,
      backup,
      durationMs: Date.now() - startedAt,
      host,
      suggestions: {
        frequency: '每 6 小时执行一次（每天 4 次）已足够避免免费版暂停，无需高频调用；同时每次调用会顺带探测主/备数据库并在故障时自动切换与 Webhook 告警，且每日首次调用会自动完成一次数据备份。',
        onePanelCommand: `curl -sS -H "Authorization: Bearer ${secretHint}" "${protocol}://${host}/api/cron/keep-alive"`,
        queryCommand: `curl -sS "${protocol}://${host}/api/cron/keep-alive?token=${secretHint}"`,
        crontabExample: `0 */6 * * * curl -sS -H "Authorization: Bearer ${secretHint}" "${protocol}://${host}/api/cron/keep-alive" >> /var/log/supabase-keepalive.log 2>&1`,
        verifyAlertChannel: `在 URL 后追加 ?alert=1 可主动推送一条测试告警，验证 Webhook 通道是否正常。`,
        backupControls: `?backup=0 跳过自动备份；?backup=1 立即强制执行一次备份；也可单独定时调用 /api/cron/db-backup。`,
      },
      ...(authResult.notice ? { notice: authResult.notice } : {}),
      ...(testAlert ? { testAlert } : {}),
    })
  } catch (error: any) {
    console.error('[CRON_KEEP_ALIVE] 执行异常:', error)
    return NextResponse.json(
      {
        success: false,
        error: error?.message || '保活任务执行过程中发生内部错误',
        code: 500,
      },
      { status: 500 }
    )
  }
}

export async function POST(request: NextRequest) {
  return GET(request)
}
