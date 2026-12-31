'use client'

import React, { useCallback, useEffect, useState } from 'react'
import { RefreshCw, Send, Bell } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { PageHeader } from '@/components/PageHeader'
import { useToast } from '@/hooks/use-toast'

interface AlertEntry {
  id: string
  at: string
  event: string
  title: string
  content: string
  fields?: Record<string, string | number | boolean | null>
  channel: 'webhook' | 'email' | 'none'
  target?: string
  success: boolean
  error?: string
  durationMs?: number
  resentFrom?: string
}

interface Channels {
  webhook: { enabled: boolean; platform: string; urlConfigured: boolean; targetHost: string; events: string[] }
  email: { enabled: boolean; recipients: string[] }
}

const CHANNEL_LABEL: Record<string, string> = {
  webhook: 'Webhook',
  email: '邮件',
  none: '未配置通道',
}

const EVENT_LABEL: Record<string, string> = {
  system_error: '系统异常',
  suspicious_login: '异常登录',
  vip_activation: '激活码激活',
  activation_expiring: '激活码即将到期',
}

export default function AlertsPage() {
  const { toast } = useToast()
  const [entries, setEntries] = useState<AlertEntry[]>([])
  const [channels, setChannels] = useState<Channels | null>(null)
  const [loading, setLoading] = useState(false)
  const [resendingId, setResendingId] = useState<string | null>(null)

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true)
    try {
      const res = await fetch('/api/admin/alerts', { cache: 'no-store' })
      const json = await res.json().catch(() => ({}))
      if (!res.ok || !json.success) throw new Error(json.error || `HTTP ${res.status}`)
      setEntries(Array.isArray(json.data) ? json.data : [])
      setChannels(json.channels || null)
    } catch (e) {
      toast({ variant: 'destructive', title: '读取告警记录失败', description: String((e as Error)?.message || e) })
    } finally {
      setLoading(false)
    }
  }, [toast])

  useEffect(() => {
    load()
  }, [load])

  const resend = useCallback(async (entry: AlertEntry) => {
    setResendingId(entry.id)
    try {
      const res = await fetch('/api/admin/alerts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'resend', id: entry.id }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok || !json.success) throw new Error(json.error || `HTTP ${res.status}`)
      setEntries(Array.isArray(json.data) ? json.data : entries)
      if (json.channels) setChannels(json.channels)
      if (json.resend?.ok) {
        toast({ title: '已重发', description: entry.title })
      } else {
        toast({
          variant: 'destructive',
          title: '重发失败',
          description: json.resend?.error || '未知错误',
        })
      }
    } catch (e) {
      toast({ variant: 'destructive', title: '重发失败', description: String((e as Error)?.message || e) })
    } finally {
      setResendingId(null)
    }
  }, [entries, toast])

  const successCount = entries.filter((e) => e.success).length

  return (
    <div className="space-y-5">
      <PageHeader
        title="告警中心"
        description="最近 100 条告警发送记录，可查看失败原因并手动重发"
        actions={
          <Button variant="outline" size="sm" onClick={() => load()} disabled={loading}>
            <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            刷新
          </Button>
        }
      />

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <Badge variant={channels?.webhook.enabled ? 'secondary' : 'outline'}>
          Webhook：{channels?.webhook.enabled ? `${channels.webhook.platform}@${channels.webhook.targetHost}` : '未启用'}
        </Badge>
        <Badge variant={channels?.email.enabled ? 'secondary' : 'outline'}>
          告警邮件：{channels?.email.enabled ? channels.email.recipients.join(', ') : '未启用'}
        </Badge>
        <span className="text-muted-foreground">
          共 {entries.length} 条，成功 {successCount} 条
        </span>
      </div>

      <div className="overflow-hidden rounded-xl border border-border">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-muted/50 text-muted-foreground">
              <tr>
                <th className="px-3 py-2 font-medium">时间</th>
                <th className="px-3 py-2 font-medium">通道</th>
                <th className="px-3 py-2 font-medium">事件</th>
                <th className="px-3 py-2 font-medium">标题与内容</th>
                <th className="px-3 py-2 font-medium">结果</th>
                <th className="px-3 py-2 font-medium">操作</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => (
                <tr key={e.id} className="border-t border-border/60 align-top">
                  <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">
                    {new Date(e.at).toLocaleString('zh-CN')}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2">
                    <div>{CHANNEL_LABEL[e.channel] || e.channel}</div>
                    {e.target && <div className="max-w-[180px] truncate text-[11px] text-muted-foreground" title={e.target}>{e.target}</div>}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2">{EVENT_LABEL[e.event] || e.event}</td>
                  <td className="max-w-[420px] px-3 py-2">
                    <div className="font-medium">{e.title}</div>
                    <div className="text-muted-foreground">{e.content}</div>
                    {e.resentFrom && <div className="mt-0.5 text-[11px] text-muted-foreground">手动重发</div>}
                  </td>
                  <td className="px-3 py-2">
                    <span className={e.success ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                      {e.success ? '成功' : '失败'}
                    </span>
                    {e.durationMs != null && <div className="text-[11px] text-muted-foreground">{e.durationMs}ms</div>}
                    {!e.success && e.error && (
                      <div className="max-w-[220px] text-[11px] text-muted-foreground" title={e.error}>{e.error}</div>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2">
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7 px-2 text-xs"
                      onClick={() => resend(e)}
                      disabled={resendingId === e.id}
                    >
                      <Send className="mr-1 h-3 w-3" />
                      {resendingId === e.id ? '发送中' : '重发'}
                    </Button>
                  </td>
                </tr>
              ))}
              {!entries.length && (
                <tr>
                  <td colSpan={6} className="px-3 py-10 text-center text-muted-foreground">
                    <Bell className="mx-auto mb-2 h-5 w-5" />
                    暂无告警记录
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
