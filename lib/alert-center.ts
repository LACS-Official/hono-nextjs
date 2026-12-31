/**
 * 告警中心：统一发送告警（Webhook 机器人 + 邮件），并把每次发送结果写入 system_settings.alert_center_log
 * 供后台查看最近告警、失败原因与手动重发。
 *
 * 通道配置：
 *  - Webhook：沿用 webhook_enabled / webhook_url / webhook_secret / webhook_platform / webhook_events
 *  - 邮件：alert_email_enabled / alert_email_to（逗号分隔），复用现有邮件服务的 sendSystemAlertEmail
 */
import { readSystemSettingRow, upsertSystemSettingRow } from './db-failover-config'
import { getWebhookConfig, sendWebhookNotification, type WebhookConfig } from './webhook-service'

const ALERT_LOG_KEY = 'alert_center_log'
const ALERT_LOG_ID = 'alert_center_log'
const MAX_ALERT_LOG = 100

export type AlertChannelKey = 'webhook' | 'email'

export interface AlertLogEntry {
  id: string
  at: string
  event: string
  title: string
  content: string
  fields?: Record<string, string | number | boolean | undefined | null>
  channel: AlertChannelKey | 'none'
  target?: string
  success: boolean
  error?: string
  durationMs?: number
  resentFrom?: string
}

export interface AlertChannelsView {
  webhook: {
    enabled: boolean
    platform: string
    urlConfigured: boolean
    targetHost: string
    events: string[]
  }
  email: {
    enabled: boolean
    recipients: string[]
  }
}

export interface AlertDispatchParams {
  event: string
  title: string
  content: string
  fields?: Record<string, string | number | boolean | undefined | null>
  /** 忽略 webhook_events 订阅列表强制发送（数据库级告警使用） */
  force?: boolean
  /** 限定通道；不传则发送到所有已配置的通道 */
  channels?: AlertChannelKey[]
  /** 重发来源记录 ID */
  resentFrom?: string
}

export interface AlertDispatchResult {
  webhook?: { success: boolean; error?: string; durationMs?: number }
  email?: { success: boolean; error?: string; durationMs?: number }
  entries: AlertLogEntry[]
}

function hostOf(url: string): string {
  try {
    return new URL(url).host
  } catch {
    return ''
  }
}

function alertEmailConfig(): { enabled: boolean; recipients: string[] } {
  const enabled = String(process.env.ALERT_EMAIL_ENABLED || '').toLowerCase() === 'true'
  const recipients = String(process.env.ALERT_EMAIL_TO || '')
    .split(/[,;\s]+/)
    .map((s) => s.trim())
    .filter((s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s))
  return { enabled, recipients }
}

export function getAlertChannelsView(): AlertChannelsView {
  const webhook = getWebhookConfig()
  const email = alertEmailConfig()
  return {
    webhook: {
      enabled: Boolean(webhook.enabled && webhook.url),
      platform: webhook.platform,
      urlConfigured: Boolean(webhook.url),
      targetHost: hostOf(webhook.url),
      events: webhook.events || [],
    },
    email: {
      enabled: email.enabled && email.recipients.length > 0,
      recipients: email.recipients,
    },
  }
}

/** 读取告警记录（最新在前） */
export async function readAlertLog(): Promise<AlertLogEntry[]> {
  try {
    const res = await readSystemSettingRow(ALERT_LOG_KEY)
    if (!res.row?.value) return []
    let val: any = res.row.value
    if (typeof val === 'string') val = JSON.parse(val)
    if (!Array.isArray(val)) return []
    return val.filter((x) => x && typeof x === 'object' && typeof x.at === 'string' && typeof x.id === 'string')
  } catch (err) {
    console.warn('[alert-center] 读取告警记录失败:', (err as Error)?.message || err)
    return []
  }
}

async function appendAlertEntries(entries: AlertLogEntry[]): Promise<void> {
  if (!entries.length) return
  try {
    const history = await readAlertLog()
    const next = [...entries, ...history].slice(0, MAX_ALERT_LOG)
    await upsertSystemSettingRow({
      id: ALERT_LOG_ID,
      category: 'notification',
      key: ALERT_LOG_KEY,
      value: JSON.stringify(next),
      description: '告警中心发送记录（最近 100 条）',
      type: 'json',
      is_secret: true,
      updated_at: new Date().toISOString(),
      updated_by: 'alert-center',
    })
  } catch (err) {
    console.warn('[alert-center] 写入告警记录失败:', (err as Error)?.message || err)
  }
}

function newEntryId(): string {
  return `al_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
}

function formatFieldsText(fields?: AlertDispatchParams['fields']): string {
  if (!fields) return ''
  return Object.entries(fields)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `<p><b>${k}</b>：${String(v)}</p>`)
    .join('')
}

/**
 * 发送一次告警到可用通道，并把每个通道的结果写入告警记录。
 * 不会抛出异常：通道失败只体现在返回值和告警记录中。
 */
export async function dispatchAlert(params: AlertDispatchParams): Promise<AlertDispatchResult> {
  const now = new Date()
  const entries: AlertLogEntry[] = []
  const result: AlertDispatchResult = { entries }

  // ---- Webhook ----
  const webhookCfg = getWebhookConfig()
  const webhookSubscribed =
    !webhookCfg.events || webhookCfg.events.length === 0 || webhookCfg.events.includes(params.event)
  const webhookConfigured = Boolean(webhookCfg.enabled && webhookCfg.url)
  if (webhookConfigured && (params.force || webhookSubscribed)) {
    const started = Date.now()
    const customConfig: Partial<WebhookConfig> = {
      enabled: webhookCfg.enabled,
      url: webhookCfg.url,
      secret: webhookCfg.secret,
      platform: webhookCfg.platform,
      events: webhookCfg.events,
    }
    const r = await sendWebhookNotification({
      event: params.event,
      title: params.title,
      content: params.content,
      fields: params.fields,
      customConfig,
    })
    result.webhook = { success: r.success, error: r.error, durationMs: r.durationMs }
    entries.push({
      id: newEntryId(),
      at: now.toISOString(),
      event: params.event,
      title: params.title,
      content: params.content,
      fields: params.fields,
      channel: 'webhook',
      target: `${webhookCfg.platform}@${hostOf(webhookCfg.url)}`,
      success: r.success,
      error: r.success ? undefined : r.error || 'Webhook 发送失败',
      durationMs: r.durationMs ?? Date.now() - started,
      resentFrom: params.resentFrom,
    })
  }

  // ---- 邮件 ----
  const emailCfg = alertEmailConfig()
  const emailConfigured = emailCfg.enabled && emailCfg.recipients.length > 0
  if (emailConfigured) {
    const started = Date.now()
    try {
      const { sendSystemAlertEmail } = await import('./email-service')
      const html = `<p>${params.content}</p>${formatFieldsText(params.fields)}<p>时间：${now.toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}</p>`
      const outcomes: Array<{ to: string; ok: boolean; error?: string }> = []
      for (const to of emailCfg.recipients) {
        try {
          const ok = await sendSystemAlertEmail(to, params.title, html)
          outcomes.push({ to, ok, error: ok ? undefined : '邮件发送失败' })
        } catch (err) {
          outcomes.push({ to, ok: false, error: String((err as Error)?.message || err).slice(0, 160) })
        }
      }
      const failed = outcomes.filter((o) => !o.ok)
      const okAny = outcomes.some((o) => o.ok)
      const durationMs = Date.now() - started
      result.email = {
        success: okAny,
        error: failed.length ? failed.map((f) => `${f.to}: ${f.error}`).join(' ; ').slice(0, 220) : undefined,
        durationMs,
      }
      entries.push({
        id: newEntryId(),
        at: now.toISOString(),
        event: params.event,
        title: params.title,
        content: params.content,
        fields: params.fields,
        channel: 'email',
        target: emailCfg.recipients.join(', '),
        success: okAny,
        error: failed.length
          ? (failed.length === outcomes.length ? failed.map((f) => `${f.to}: ${f.error}`).join(' ; ') : `部分失败：${failed.map((f) => f.to).join(', ')}`).slice(0, 220)
          : undefined,
        durationMs,
        resentFrom: params.resentFrom,
      })
    } catch (err) {
      const durationMs = Date.now() - started
      const msg = String((err as Error)?.message || err).slice(0, 200)
      result.email = { success: false, error: msg, durationMs }
      entries.push({
        id: newEntryId(),
        at: now.toISOString(),
        event: params.event,
        title: params.title,
        content: params.content,
        fields: params.fields,
        channel: 'email',
        target: emailCfg.recipients.join(', '),
        success: false,
        error: msg,
        durationMs,
        resentFrom: params.resentFrom,
      })
    }
  }

  // 两个通道都未配置时也记录一条，便于在告警中心看到「告警触发了但没有通道送达」
  if (!webhookConfigured && !emailConfigured) {
    entries.push({
      id: newEntryId(),
      at: now.toISOString(),
      event: params.event,
      title: params.title,
      content: params.content,
      fields: params.fields,
      channel: 'none',
      success: false,
      error: '未配置告警通道（Webhook 与告警邮件均未开启）',
      resentFrom: params.resentFrom,
    })
  }

  await appendAlertEntries(entries)
  return result
}

/** 手动重发某条告警：只重发到原通道；原通道为 none 时按当前已配置通道发送 */
export async function resendAlert(id: string): Promise<{
  ok: boolean
  error?: string
  results?: AlertDispatchResult
}> {
  const cleanId = String(id || '').trim()
  if (!cleanId) return { ok: false, error: '缺少告警记录 ID' }
  const log = await readAlertLog()
  const entry = log.find((e) => e.id === cleanId)
  if (!entry) return { ok: false, error: '告警记录不存在' }
  const channels: AlertChannelKey[] | undefined =
    entry.channel === 'none' ? undefined : [entry.channel]
  const results = await dispatchAlert({
    event: entry.event,
    title: entry.title,
    content: entry.content,
    fields: entry.fields,
    force: entry.channel === 'webhook',
    channels,
    resentFrom: entry.id,
  })
  const attempted = results.entries[0]
  if (!attempted) return { ok: false, error: '没有可用告警通道', results }
  return { ok: attempted.success, error: attempted.success ? undefined : attempted.error, results }
}
