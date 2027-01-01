export const dynamic = 'force-dynamic'

/**
 * 面板自动任务端点（原「Supabase 保活」任务，路由与调用方式保持不变）
 *
 * 每次调用依次执行：
 *   1) Supabase 保活探针：通过 PostgREST（HTTPS）发起真实查询，避免 Free 项目 7 天无活动被暂停
 *   2) 多数据库故障转移健康探测：主库不可用自动切备库 / 恢复自动回切 / Webhook 告警
 *   3) 每日自动备份（当日首次调用）
 *   4) 审计日志自动清理：删除 system_settings_audit_log 中超过 30 天的记录
 *
 * 调用方：1Panel / Linux crontab / Vercel Cron / 管理后台
 * 鉴权：与 /api/cron/github-sync 完全一致（Cron Secret / API Key / Vercel Cron / 管理员会话）
 * 告警：探针失败时复用项目现有 Webhook 通道（钉钉/企微/飞书/自定义）推送
 */

import { NextRequest, NextResponse } from 'next/server'
import { supabase } from '@/lib/supabase-client'
import { verifyCronAuth } from '@/lib/cron-auth'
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
    const { dispatchAlert } = await import('@/lib/alert-center')
    const result = await dispatchAlert({
      event: 'system_error',
      title: '【面板自动任务告警】Supabase 项目连接异常',
      content,
      fields,
      force: true,
    })
    if (!result.entries.length) return { sent: false, reason: '未配置告警通道' }
    const okAny = result.entries.some((e) => e.success)
    return {
      sent: okAny,
      reason: okAny ? undefined : result.entries.map((e) => e.error).filter(Boolean).join(' ; '),
      durationMs: result.entries[0]?.durationMs,
    }
  } catch (error: any) {
    return { sent: false, reason: error?.message || '告警发送异常' }
  }
}

interface AutoTaskRunRecord {
  at: string
  durationMs: number
  success: boolean
  probesOk?: number
  probesTotal?: number
  failoverActiveName?: string | null
  failoverSwitched?: boolean
  backupRan?: boolean
  backupStatus?: string
  auditDeleted?: number
  expiryNotified?: number
  error?: string
}

const AUTO_TASK_HISTORY_KEY = 'panel_auto_task_history'
const AUTO_TASK_HISTORY_MAX = 30

/** 将最近一次执行结果写入 Supabase system_settings.panel_auto_task，并追加到历史 panel_auto_task_history（失败不影响任务主流程） */
async function recordAutoTaskRun(record: AutoTaskRunRecord): Promise<void> {
  try {
    const { upsertSystemSettingRow, readSystemSettingRow } = await import('@/lib/db-failover-config')
    const nowIso = new Date().toISOString()
    await upsertSystemSettingRow({
      id: 'panel_auto_task',
      category: 'system',
      key: 'panel_auto_task',
      value: JSON.stringify(record),
      description: '面板自动任务最近一次执行记录（由自动任务写入，仅用于状态展示）',
      type: 'json',
      is_secret: false,
      updated_at: nowIso,
      updated_by: 'panel-auto-task',
    })

    let history: Array<AutoTaskRunRecord & { id?: string }> = []
    try {
      const { row } = await readSystemSettingRow(AUTO_TASK_HISTORY_KEY)
      let raw = (row as any)?.value
      if (typeof raw === 'string' && raw.trim()) raw = JSON.parse(raw)
      if (Array.isArray(raw)) history = raw
    } catch {
      history = []
    }
    const next = [{ ...record, id: `at_${Date.now()}_${Math.random().toString(36).slice(2, 8)}` }, ...history].slice(
      0,
      AUTO_TASK_HISTORY_MAX
    )
    await upsertSystemSettingRow({
      id: AUTO_TASK_HISTORY_KEY,
      category: 'system',
      key: AUTO_TASK_HISTORY_KEY,
      value: JSON.stringify(next),
      description: '面板自动任务执行历史（最近 30 次）',
      type: 'json',
      is_secret: false,
      updated_at: nowIso,
      updated_by: 'panel-auto-task',
    })
  } catch (err: any) {
    console.warn('[CRON_KEEP_ALIVE] 写入执行记录失败:', err?.message || err)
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
          error: authResult.error || '未授权访问：拒绝执行面板自动任务',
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
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 12000)),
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
        '面板自动任务探针无法连接 Supabase 数据库，项目可能已被暂停或网络异常。请登录 Supabase Dashboard 确认项目状态（暂停后 1 年内可一键恢复，数据不丢失）。',
        {
          '触发时间': beijingTime,
          '鉴权方式': authResult.authType || 'unknown',
          '探针结果': probes.map((p) => `${p.table}: ${p.detail || '不可达'}`).join(' | '),
          '耗时': `${totalDurationMs}ms`,
        }
      )
      console.error('[CRON_KEEP_ALIVE] 面板自动任务探针失败:', JSON.stringify(probes))
      await recordAutoTaskRun({
        at: timestamp,
        durationMs: Date.now() - startedAt,
        success: false,
        probesOk: 0,
        probesTotal: probes.length,
        failoverActiveName: failover?.activeName || null,
        error: '面板自动任务探针失败：所有数据库查询均不可达',
      })
      return NextResponse.json(
        {
          success: false,
          error: '面板自动任务探针失败：所有数据库查询均不可达',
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
      testAlert = await sendKeepAliveAlert('这是一条面板自动任务执行成功后的通道测试通知，收到即表示告警链路正常。', {
        '触发时间': beijingTime,
        '鉴权方式': authResult.authType || 'unknown',
        '探针结果': probes.map((p) => `${p.table}: ${p.reachable ? '正常' : p.detail}`).join(' | '),
        '耗时': `${totalDurationMs}ms`,
      })
    }

    // 每日自动备份：每次面板自动任务调用时检查「今天（北京时间）是否已有成功备份」，未备份则自动执行一次。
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

    // 审计日志自动清理：删除 system_settings_audit_log 中超过 30 天的记录（存储在 Supabase 系统设置库）。
    let auditCleanup: any = null
    try {
      const { AuditLogService } = await import('@/lib/audit-log-service')
      auditCleanup = await AuditLogService.cleanupExpiredAuditLogs()
    } catch (acErr: any) {
      auditCleanup = { ok: false, deleted: 0, error: acErr?.message || '审计日志清理异常' }
    }

    // 激活码到期前提醒：未使用且临近过期的激活码通过告警通道提醒一次
    let expiryReminders: any = null
    try {
      const { runActivationExpiryReminders } = await import('@/lib/activation-expiry')
      expiryReminders = await runActivationExpiryReminders()
    } catch (expErr: any) {
      expiryReminders = { ok: false, sent: 0, error: expErr?.message || '激活码到期提醒异常' }
    }

    // 记录本次执行结果到 system_settings.panel_auto_task，供仪表板「系统脉搏」读取
    await recordAutoTaskRun({
      at: timestamp,
      durationMs: Date.now() - startedAt,
      success: true,
      probesOk: probes.filter((p) => p.reachable).length,
      probesTotal: probes.length,
      failoverActiveName: failover?.activeName || null,
      failoverSwitched: Boolean(failover?.lastSwitchAt && failover?.switchCount > 0),
      backupRan: Boolean(backup?.ran),
      backupStatus: backup?.record?.status || backup?.reason || (backupParam === '0' ? 'skipped' : 'not-run'),
      auditDeleted: Number(auditCleanup?.deleted || 0),
      expiryNotified: Number(expiryReminders?.sent || 0),
    })

    const host = request.headers.get('host') || 'admin.lacs.cc'
    const protocol = request.headers.get('x-forwarded-proto') || 'https'
    const secretHint = 'YOUR_CRON_SECRET'

    return NextResponse.json({
      success: true,
      message: '面板自动任务执行成功：Supabase 数据库已收到真实查询请求，项目将保持活跃状态。',
      code: 200,
      timestamp,
      authType: authResult.authType,
      probes,
      failover,
      backup,
      auditCleanup,
      expiryReminders,
      durationMs: Date.now() - startedAt,
      host,
      suggestions: {
        frequency: '每 6 小时执行一次（每天 4 次）已足够避免免费版暂停，无需高频调用；每次调用还会探测主/备数据库并在故障时自动切换与 Webhook 告警、每日首次调用自动完成一次数据备份、并清理超过 30 天的审计日志。',
        onePanelCommand: `curl -sS -H "Authorization: Bearer ${secretHint}" "${protocol}://${host}/api/cron/keep-alive"`,
        queryCommand: `curl -sS "${protocol}://${host}/api/cron/keep-alive?token=${secretHint}"`,
        crontabExample: `0 */6 * * * curl -sS -H "Authorization: Bearer ${secretHint}" "${protocol}://${host}/api/cron/keep-alive" >> /var/log/supabase-keepalive.log 2>&1`,
        verifyAlertChannel: `在 URL 后追加 ?alert=1 可主动推送一条测试告警，验证 Webhook 通道是否正常。`,
        backupControls: `?backup=0 跳过自动备份；?backup=1 立即强制执行一次备份；每日备份除首选存储外会同步写入独立备库；也可单独定时调用 /api/cron/db-backup。`,
        auditRetention: `审计日志（system_settings_audit_log）保留 30 天，每次调用本端点都会自动删除超期记录。`,
      },
      ...(authResult.notice ? { notice: authResult.notice } : {}),
      ...(testAlert ? { testAlert } : {}),
    })
  } catch (error: any) {
    console.error('[CRON_KEEP_ALIVE] 执行异常:', error)
    return NextResponse.json(
      {
        success: false,
        error: error?.message || '面板自动任务执行过程中发生内部错误',
        code: 500,
      },
      { status: 500 }
    )
  }
}

export async function POST(request: NextRequest) {
  return GET(request)
}
