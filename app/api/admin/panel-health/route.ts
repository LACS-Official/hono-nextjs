/**
 * 面板运行状态聚合（仪表板「系统脉搏」与系统设置复用）
 *
 * GET /api/admin/panel-health
 * 返回：
 *  - failover : 当前活跃业务库 / 主备状态 / 切换次数（只读快照，不主动探测）
 *  - backup   : 最近一次备份记录与历史总数
 *  - autoTask : 面板自动任务（/api/cron/keep-alive）最近一次执行记录
 *  - webhook  : Webhook 告警通道配置状态
 *  - audit    : 审计日志保留天数
 *
 * 鉴权：管理员会话 或 服务端 API Key（X-API-Key）
 */

import { NextRequest, NextResponse } from 'next/server'
import { authenticateRequest, isAuthorizedAdmin } from '@/lib/auth'
import { validateApiKeyWithExpiration } from '@/lib/cors'
import { getFailoverStatusEnsured } from '@/lib/db-failover'
import { readBackupHistory } from '@/lib/db-backup'
import { readSystemSettingRow } from '@/lib/db-failover-config'
import { getWebhookConfig } from '@/lib/webhook-service'
import { AUDIT_LOG_RETENTION_DAYS } from '@/lib/audit-log-service'

export const dynamic = 'force-dynamic'

const NO_STORE = { 'Cache-Control': 'private, no-store' }

const PANEL_AUTO_TASK_KEY = 'panel_auto_task'

async function authorize(request: NextRequest): Promise<boolean> {
  try {
    const auth = await authenticateRequest(request)
    if (auth.success && auth.user && isAuthorizedAdmin(auth.user)) return true
  } catch {
    /* fallthrough */
  }
  try {
    return validateApiKeyWithExpiration(request).isValid
  } catch {
    return false
  }
}

export async function GET(request: NextRequest) {
  if (!(await authorize(request))) {
    return NextResponse.json({ error: 'UNAUTHENTICATED' }, { status: 401, headers: NO_STORE })
  }

  // 数据库故障转移状态（不触发主动探测，避免仪表板加载拖慢）
  let failover: any = null
  try {
    const status = await Promise.race([
      getFailoverStatusEnsured(),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 5000)),
    ])
    if (status) {
      failover = {
        activeName: status.activeName,
        activeHost: status.activeHost,
        activeDatabase: status.activeDatabase,
        isPrimaryActive: status.isPrimaryActive,
        switchCount: status.switchCount,
        lastSwitchAt: status.lastSwitchAt,
        lastSwitchReason: status.lastSwitchReason,
        configSource: status.configSource,
        candidateCount: status.candidates.length,
        enabledCount: status.candidates.filter((c) => c.enabled).length,
        healthyCount: status.candidates.filter((c) => c.enabled && c.healthy).length,
        lastCheck: status.candidates
          .map((c) => c.lastCheck)
          .filter(Boolean)
          .sort()
          .pop() || null,
        hasStandby: status.candidates.filter((c) => c.enabled && !c.isActive).length > 0,
      }
    } else {
      failover = { timeout: true }
    }
  } catch (err: any) {
    failover = { error: String(err?.message || err).slice(0, 200) }
  }

  // 备份历史
  let backup: any = null
  try {
    const history = await readBackupHistory()
    backup = { last: history[0] || null, total: history.length }
  } catch (err: any) {
    backup = { last: null, total: 0, error: String(err?.message || err).slice(0, 200) }
  }

  // 面板自动任务最近一次执行记录
  let autoTask: any = null
  try {
    const { row } = await readSystemSettingRow(PANEL_AUTO_TASK_KEY)
    const raw = (row as any)?.value
    if (typeof raw === 'string' && raw.trim()) {
      autoTask = JSON.parse(raw)
    } else if (raw && typeof raw === 'object') {
      autoTask = raw
    }
  } catch {
    autoTask = null
  }

  // Webhook 告警通道
  let webhook: any = { enabled: false, platform: 'generic', configured: false }
  try {
    const cfg = getWebhookConfig()
    webhook = {
      enabled: Boolean(cfg.enabled),
      platform: cfg.platform || 'generic',
      configured: Boolean(cfg.url),
    }
  } catch {
    /* 保持默认值 */
  }

  return NextResponse.json(
    {
      success: true,
      data: {
        failover,
        backup,
        autoTask,
        webhook,
        audit: { retentionDays: AUDIT_LOG_RETENTION_DAYS },
        generatedAt: new Date().toISOString(),
      },
    },
    { headers: NO_STORE }
  )
}
