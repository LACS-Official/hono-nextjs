'use client'

import React, { useMemo, useState } from 'react'
import { Zap, RefreshCw, Send } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Badge } from '@/components/ui/badge'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useToast } from '@/hooks/use-toast'
import { useSettings } from './settings-context'
import { SettingCard, SettingRow, RowGroup, DirtyBadge, Notice } from './setting-ui'

function eventsOf(cfg: {
  webhookEventSuspiciousLogin: boolean
  webhookEventVipActivation: boolean
  webhookEventSystemError: boolean
}) {
  return [
    cfg.webhookEventSuspiciousLogin ? 'suspicious_login' : null,
    cfg.webhookEventVipActivation ? 'vip_activation' : null,
    cfg.webhookEventSystemError ? 'system_error' : null,
  ]
    .filter(Boolean)
    .join(',')
}

export default function WebhookCard() {
  const { appConfig, dbConfig, updateConfig, persistSettingItem, refreshSettings } = useSettings()
  const { toast } = useToast()
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<{ success: boolean; message: string; durationMs?: number } | null>(
    null
  )

  const dirtyFields = useMemo(() => {
    const list: string[] = []
    if (String(appConfig.webhookEnabled) !== String(dbConfig.webhookEnabled)) list.push('enabled')
    if (appConfig.webhookPlatform !== dbConfig.webhookPlatform) list.push('platform')
    if (appConfig.webhookUrl !== dbConfig.webhookUrl) list.push('url')
    if (appConfig.webhookSecret !== dbConfig.webhookSecret) list.push('secret')
    if (eventsOf(appConfig) !== eventsOf(dbConfig)) list.push('events')
    return list
  }, [appConfig, dbConfig])

  const handleSave = async () => {
    setSaving(true)
    try {
      const items = [
        {
          key: 'webhook_enabled',
          value: String(appConfig.webhookEnabled),
          desc: '启用 Webhook 外部推送',
          type: 'boolean' as const,
        },
        {
          key: 'webhook_url',
          value: appConfig.webhookUrl,
          desc: 'Webhook 回调目标地址',
          type: 'string' as const,
        },
        {
          key: 'webhook_secret',
          value: appConfig.webhookSecret,
          desc: 'Webhook 验签/加签密钥',
          type: 'string' as const,
        },
        {
          key: 'webhook_platform',
          value: appConfig.webhookPlatform,
          desc: 'Webhook 推送平台模式',
          type: 'string' as const,
        },
        {
          key: 'webhook_events',
          value: eventsOf(appConfig),
          desc: 'Webhook 触发事件订阅列表',
          type: 'string' as const,
        },
      ]
      let failed = 0
      for (const item of items) {
        const ok = await persistSettingItem(item.key, item.value, 'notification', item.desc, item.type, false, {
          silent: true,
          skipRefresh: true,
        })
        if (!ok) failed++
      }
      await refreshSettings({ silent: true })
      if (failed > 0) {
        toast({
          variant: 'destructive',
          title: `有 ${failed} 项保存失败`,
          description: '请检查网络或数据库状态后重试',
        })
      } else {
        toast({
          title: 'Webhook 通知配置已保存',
          description: '机器人与推送通道设置已即时生效',
        })
      }
    } finally {
      setSaving(false)
    }
  }

  const handleSendTestWebhook = async () => {
    if (!appConfig.webhookUrl.trim() || !appConfig.webhookUrl.startsWith('http')) {
      toast({
        variant: 'destructive',
        title: '地址无效',
        description: '请输入以 http:// 或 https:// 开头的有效 Webhook 目标地址',
      })
      return
    }
    setTesting(true)
    setTestResult(null)
    try {
      const res = await fetch('/api/system-settings/test-webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          webhookUrl: appConfig.webhookUrl.trim(),
          webhookPlatform: appConfig.webhookPlatform,
          webhookSecret: appConfig.webhookSecret.trim(),
        }),
      })
      const result = await res.json()
      if (result.success) {
        setTestResult({
          success: true,
          message: result.message || `测试消息已成功投递 (耗时 ${result.durationMs || 0}ms)`,
          durationMs: result.durationMs,
        })
        toast({
          title: 'Webhook 测试成功！',
          description: result.message || '测试通知已成功推送到目标机器人/通道',
        })
      } else {
        setTestResult({
          success: false,
          message: result.error || 'Webhook 推送未通过',
          durationMs: result.durationMs,
        })
        toast({
          variant: 'destructive',
          title: 'Webhook 测试失败',
          description: result.error || '推送失败，请检查 Webhook 地址与加签密钥',
        })
      }
    } catch (err: any) {
      setTestResult({ success: false, message: err.message || '网络请求异常' })
      toast({
        variant: 'destructive',
        title: '测试请求异常',
        description: err.message || '无法连通测试接口，请重试',
      })
    } finally {
      setTesting(false)
    }
  }

  const urlPlaceholder =
    appConfig.webhookPlatform === 'wecom'
      ? 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=...'
      : appConfig.webhookPlatform === 'dingtalk'
        ? 'https://oapi.dingtalk.com/robot/send?access_token=...'
        : appConfig.webhookPlatform === 'feishu'
          ? 'https://open.feishu.cn/open-apis/bot/v2/hook/...'
          : 'https://your-server.com/api/webhook'

  const secretHint =
    appConfig.webhookPlatform === 'dingtalk'
      ? '钉钉机器人加签密钥 (SEC 开头)'
      : appConfig.webhookPlatform === 'feishu'
        ? '飞书机器人加签安全密钥'
        : appConfig.webhookPlatform === 'generic'
          ? 'HMAC-SHA256 签名密钥，将在请求头中带入 X-Webhook-Signature'
          : '可选的安全验证密钥或 Token'

  return (
    <SettingCard
      icon={Zap}
      tone="emerald"
      title="Webhook 机器人与实时推送"
      description="支持企业微信、钉钉、飞书机器人、Discord、Slack 及自定义 HTTP POST；修改后点击「保存配置」统一生效"
      actions={
        <>
          <DirtyBadge count={dirtyFields.length} />
          <Badge variant={appConfig.webhookEnabled ? 'default' : 'outline'} className="font-mono text-[10px]">
            {appConfig.webhookEnabled ? '已启用推送' : '未启用'}
          </Badge>
          <Button
            size="sm"
            onClick={handleSave}
            disabled={saving}
            className="h-7 rounded-lg px-2.5 text-xs"
          >
            {saving ? (
              <>
                <RefreshCw className="mr-1 h-3 w-3 animate-spin" />
                保存中
              </>
            ) : (
              '保存配置'
            )}
          </Button>
        </>
      }
    >
      <RowGroup>
        <SettingRow
          title="启用 Webhook 外部推送"
          description="开启后，系统在发生关键事件时将自动向配置的目标机器人发送通知"
        >
          <Switch
            checked={appConfig.webhookEnabled}
            onCheckedChange={(val) => updateConfig({ webhookEnabled: val })}
          />
        </SettingRow>

        <SettingRow title="推送平台模式" description="系统将自动格式化为对应平台的专属富文本或卡片样式">
          <Select
            value={appConfig.webhookPlatform}
            onValueChange={(val) => updateConfig({ webhookPlatform: val })}
          >
            <SelectTrigger className="h-8 w-[155px] rounded-lg text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="rounded-xl">
              <SelectItem value="generic">通用 HTTP POST</SelectItem>
              <SelectItem value="wecom">企业微信群机器人</SelectItem>
              <SelectItem value="dingtalk">钉钉群自定义机器人</SelectItem>
              <SelectItem value="feishu">飞书自定义机器人</SelectItem>
              <SelectItem value="discord">Discord Webhook</SelectItem>
              <SelectItem value="slack">Slack Webhook</SelectItem>
            </SelectContent>
          </Select>
        </SettingRow>

        <SettingRow
          title="Webhook 目标地址 (URL)"
          description={
            {
              wecom: '企业微信群机器人 Webhook (https://qyapi.weixin.qq.com/...)',
              dingtalk: '钉钉机器人 Webhook (https://oapi.dingtalk.com/...)',
              feishu: '飞书机器人 Webhook (https://open.feishu.cn/...)',
              discord: 'Discord Webhook (https://discord.com/api/webhooks/...)',
              slack: 'Slack Incoming Webhook (https://hooks.slack.com/...)',
              generic: '接收 POST JSON 的自定义 Webhook 服务端接口',
            }[appConfig.webhookPlatform] || '接收 POST JSON 的自定义 Webhook 服务端接口'
          }
          stacked
        >
          <Input
            value={appConfig.webhookUrl}
            onChange={(e) => updateConfig({ webhookUrl: e.target.value })}
            placeholder={urlPlaceholder}
            className="h-8 w-full rounded-lg font-mono text-xs"
          />
        </SettingRow>

        <SettingRow title="加签密钥 / Secret (可选)" description={secretHint} stacked>
          <Input
            type={appConfig.maskSensitiveData ? 'password' : 'text'}
            value={appConfig.webhookSecret}
            onChange={(e) => updateConfig({ webhookSecret: e.target.value })}
            placeholder="SEC... 或自定义签名密钥"
            className="h-8 w-full rounded-lg font-mono text-xs"
          />
        </SettingRow>

        <div className="space-y-3 bg-muted/30 p-4">
          <div className="text-xs font-medium text-foreground">触发推送事件订阅</div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {(
              [
                ['webhookEventSuspiciousLogin', '异地/新设备登录', '陌生 IP 或设备访问告警'],
                ['webhookEventVipActivation', 'VIP 卡密兑换', '激活码核销成功即时推送'],
                ['webhookEventSystemError', '系统严重异常', '关键错误与崩溃告警'],
              ] as const
            ).map(([field, title, desc]) => (
              <div
                key={field}
                className="flex items-center justify-between rounded-xl border border-border/70 bg-card p-3"
              >
                <div className="space-y-0.5 pr-2">
                  <div className="text-xs font-medium text-foreground">{title}</div>
                  <div className="text-[10px] text-muted-foreground">{desc}</div>
                </div>
                <Switch
                  checked={appConfig[field]}
                  onCheckedChange={(val) => updateConfig({ [field]: val } as any)}
                />
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-2.5 bg-emerald-500/5 p-4">
          <div className="flex items-center justify-between">
            <div className="text-xs font-medium text-foreground">Webhook 通道连通性测试</div>
            <span className="text-[10px] text-muted-foreground">
              校验机器人地址与签名配置是否能真实接收消息
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Input
              value={appConfig.webhookUrl}
              onChange={(e) => updateConfig({ webhookUrl: e.target.value })}
              placeholder="请先在上方输入 Webhook URL 地址"
              className="h-8 flex-1 rounded-lg font-mono text-xs"
            />
            <Button
              size="sm"
              onClick={handleSendTestWebhook}
              disabled={testing || !appConfig.webhookUrl}
              className="h-8 shrink-0 rounded-lg px-3 text-xs"
            >
              {testing ? (
                <>
                  <RefreshCw className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  推送中
                </>
              ) : (
                <>
                  <Send className="mr-1.5 h-3.5 w-3.5" />
                  发送测试通知
                </>
              )}
            </Button>
          </div>
          {testResult && (
            <Notice tone={testResult.success ? 'emerald' : 'rose'} className="justify-between">
              <div className="flex items-center justify-between gap-2">
                <span>{testResult.message}</span>
                {testResult.durationMs !== undefined && (
                  <span className="font-mono text-[10px] opacity-80">耗时: {testResult.durationMs}ms</span>
                )}
              </div>
            </Notice>
          )}
        </div>
      </RowGroup>
    </SettingCard>
  )
}
