/**
 * 激活码到期策略：到期前提醒天数、过期宽限期。
 * 设置存储在 system_settings（activation_expiry_notify_days / activation_grace_days），
 * 未设置时使用默认值：提前 3 天提醒、宽限期 0 天（关闭）。
 */
import { and, eq, gt, lte } from 'drizzle-orm'
import { activationCodesDb as db, activationCodes } from './activation-codes-db'
import { readSystemSettingRow, upsertSystemSettingRow } from './db-failover-config'

export const ACTIVATION_NOTIFY_DAYS_KEY = 'activation_expiry_notify_days'
export const ACTIVATION_GRACE_DAYS_KEY = 'activation_grace_days'
const REMINDER_SENT_KEY = 'activation_expiry_reminders'
const REMINDER_SENT_ID = 'activation_expiry_reminders'
const MAX_REMINDERS_PER_RUN = 50

export interface ActivationExpiryPolicy {
  notifyDays: number
  graceDays: number
}

function clampInt(raw: unknown, min: number, max: number, fallback: number): number {
  const n = parseInt(String(raw ?? '').trim(), 10)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, n))
}

async function readSettingNumber(key: string): Promise<string | null> {
  try {
    const { row } = await readSystemSettingRow(key)
    const raw = (row as any)?.value
    if (raw === null || raw === undefined) return null
    if (typeof raw === 'string') return raw
    if (typeof raw === 'number') return String(raw)
    return JSON.stringify(raw)
  } catch {
    return null
  }
}

export async function getActivationExpiryPolicy(): Promise<ActivationExpiryPolicy> {
  const [notifyRaw, graceRaw] = await Promise.all([
    readSettingNumber(ACTIVATION_NOTIFY_DAYS_KEY),
    readSettingNumber(ACTIVATION_GRACE_DAYS_KEY),
  ])
  const fallbackNotify = clampInt(process.env.ACTIVATION_EXPIRY_NOTIFY_DAYS, 0, 30, 3)
  const fallbackGrace = clampInt(process.env.ACTIVATION_GRACE_DAYS, 0, 30, 0)
  return {
    notifyDays: clampInt(notifyRaw ?? fallbackNotify, 0, 30, fallbackNotify),
    graceDays: clampInt(graceRaw ?? fallbackGrace, 0, 30, fallbackGrace),
  }
}

async function readReminderSent(): Promise<Record<string, string>> {
  try {
    const { row } = await readSystemSettingRow(REMINDER_SENT_KEY)
    let raw = (row as any)?.value
    if (typeof raw === 'string' && raw.trim()) raw = JSON.parse(raw)
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw as Record<string, string>
  } catch {
    /* ignore */
  }
  return {}
}

async function writeReminderSent(map: Record<string, string>): Promise<void> {
  try {
    await upsertSystemSettingRow({
      id: REMINDER_SENT_ID,
      category: 'database',
      key: REMINDER_SENT_KEY,
      value: JSON.stringify(map),
      description: '激活码到期提醒已发送记录（codeId -> expiresAt）',
      type: 'json',
      is_secret: false,
      updated_at: new Date().toISOString(),
      updated_by: 'activation-expiry',
    })
  } catch (err) {
    console.warn('[activation-expiry] 写入提醒记录失败:', (err as Error)?.message || err)
  }
}

/**
 * 到期前提醒：查找 N 天内到期且未使用的激活码，同一到期时间只提醒一次。
 * 由面板自动任务（/api/cron/keep-alive）每次调用时执行。
 */
export async function runActivationExpiryReminders(): Promise<{
  ok: boolean
  notifyDays: number
  graceDays: number
  candidates: number
  sent: number
  skipped?: string
  error?: string
}> {
  try {
    const policy = await getActivationExpiryPolicy()
    if (policy.notifyDays <= 0) {
      return { ok: true, notifyDays: 0, graceDays: policy.graceDays, candidates: 0, sent: 0, skipped: '未开启到期提醒' }
    }

    const now = new Date()
    const deadline = new Date(now.getTime() + policy.notifyDays * 24 * 60 * 60 * 1000)
    const rows = await db
      .select({
        id: activationCodes.id,
        code: activationCodes.code,
        expiresAt: activationCodes.expiresAt,
        productInfo: activationCodes.productInfo,
      })
      .from(activationCodes)
      .where(
        and(
          eq(activationCodes.isUsed, false),
          gt(activationCodes.expiresAt, now),
          lte(activationCodes.expiresAt, deadline)
        )
      )
      .limit(500)

    if (!rows.length) {
      return { ok: true, notifyDays: policy.notifyDays, graceDays: policy.graceDays, candidates: 0, sent: 0 }
    }

    const sentMap = await readReminderSent()
    const pending = rows.filter((r) => sentMap[r.id] !== r.expiresAt.toISOString())
    if (!pending.length) {
      return { ok: true, notifyDays: policy.notifyDays, graceDays: policy.graceDays, candidates: rows.length, sent: 0 }
    }

    // 没有配置任何告警通道时直接跳过，避免每次调用都在告警中心写入无意义的「未配置通道」记录
    const { getAlertChannelsView, dispatchAlert } = await import('./alert-center')
    const channels = getAlertChannelsView()
    if (!channels.webhook.enabled && !channels.email.enabled) {
      return {
        ok: true,
        notifyDays: policy.notifyDays,
        graceDays: policy.graceDays,
        candidates: rows.length,
        sent: 0,
        skipped: '未配置告警通道',
      }
    }

    const batch = pending.slice(0, MAX_REMINDERS_PER_RUN)
    const listText = batch
      .slice(0, 20)
      .map((r) => `${r.code}（${r.expiresAt.toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}）`)
      .join('\n')
    const result = await dispatchAlert({
      event: 'activation_expiring',
      title: `激活码即将到期（${batch.length} 个）`,
      content: `以下未使用的激活码将在 ${policy.notifyDays} 天内过期：\n${listText}${batch.length > 20 ? `\n… 另有 ${batch.length - 20} 个` : ''}`,
      fields: {
        数量: batch.length,
        提醒窗口: `到期前 ${policy.notifyDays} 天`,
        宽限期: policy.graceDays > 0 ? `${policy.graceDays} 天` : '未开启',
      },
      force: true,
    })

    const okAny = result.entries.some((e) => e.success)
    if (okAny) {
      const activeIds = new Set(rows.map((r) => r.id))
      const next: Record<string, string> = {}
      for (const [id, exp] of Object.entries(sentMap)) {
        if (activeIds.has(id)) next[id] = exp
      }
      for (const r of batch) next[r.id] = r.expiresAt.toISOString()
      await writeReminderSent(next)
    }

    return {
      ok: okAny,
      notifyDays: policy.notifyDays,
      graceDays: policy.graceDays,
      candidates: rows.length,
      sent: okAny ? batch.length : 0,
      error: okAny ? undefined : result.entries.map((e) => e.error).filter(Boolean).join(' ; ') || '发送失败',
    }
  } catch (err) {
    return {
      ok: false,
      notifyDays: 0,
      graceDays: 0,
      candidates: 0,
      sent: 0,
      error: String((err as Error)?.message || err).slice(0, 200),
    }
  }
}
