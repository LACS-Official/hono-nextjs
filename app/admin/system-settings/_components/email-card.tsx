'use client'

import React, { useMemo, useState } from 'react'
import { Mail, RefreshCw } from 'lucide-react'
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
import { useSettings, type AppConfigState, type SettingValueType } from './settings-context'
import { SettingCard, SettingRow, RowGroup, DirtyBadge, Notice } from './setting-ui'

const EMAIL_FIELDS: Array<{
  field: keyof AppConfigState
  key: string
  desc: string
  type: SettingValueType
}> = [
  { field: 'mailProvider', key: 'mail_provider', desc: '发信通道模式', type: 'string' },
  { field: 'resendApiKey', key: 'resend_api_key', desc: 'Resend API Key', type: 'string' },
  { field: 'resendFrom', key: 'resend_from', desc: 'Resend 发件人', type: 'string' },
  { field: 'smtpHost', key: 'smtp_host', desc: 'SMTP 主机', type: 'string' },
  { field: 'smtpPort', key: 'smtp_port', desc: 'SMTP 端口', type: 'number' },
  { field: 'smtpSecure', key: 'smtp_secure', desc: 'SMTP SSL加密', type: 'boolean' },
  { field: 'smtpUser', key: 'smtp_user', desc: 'SMTP 账号', type: 'string' },
  { field: 'smtpPass', key: 'smtp_pass', desc: 'SMTP 授权码', type: 'string' },
  { field: 'smtpFrom', key: 'smtp_from', desc: 'SMTP 发信签名', type: 'string' },
  { field: 'notifySuspiciousLogin', key: 'notify_suspicious_login', desc: '异地登录告警', type: 'boolean' },
  { field: 'notifyDailyDigest', key: 'notify_daily_digest', desc: '每日数据摘要', type: 'boolean' },
]

export default function EmailCard() {
  const { appConfig, dbConfig, updateConfig, persistSettingItem, refreshSettings } = useSettings()
  const { toast } = useToast()
  const [testEmailTarget, setTestEmailTarget] = useState('')
  const [testEmailSending, setTestEmailSending] = useState(false)
  const [saving, setSaving] = useState(false)

  const dirtyFields = useMemo(
    () => EMAIL_FIELDS.filter((f) => String(appConfig[f.field]) !== String(dbConfig[f.field])),
    [appConfig, dbConfig]
  )

  const applySmtpPreset = (preset: 'qq' | '163' | 'gmail' | 'aliyun') => {
    const presets: Record<string, { host: string; label: string }> = {
      qq: { host: 'smtp.qq.com', label: 'QQ 邮箱' },
      '163': { host: 'smtp.163.com', label: '163 邮箱' },
      gmail: { host: 'smtp.gmail.com', label: 'Gmail' },
      aliyun: { host: 'smtp.mxhichina.com', label: '阿里云企业邮' },
    }
    const p = presets[preset]
    updateConfig({ smtpHost: p.host, smtpPort: '465', smtpSecure: true })
    toast({ title: `已应用 ${p.label} 参数预设`, description: `主机: ${p.host}, 端口: 465, SSL 加密` })
  }

  const handleSave = async () => {
    setSaving(true)
    try {
      let failed = 0
      for (const item of EMAIL_FIELDS) {
        const raw = appConfig[item.field]
        const value = typeof raw === 'boolean' ? String(raw) : String(raw ?? '')
        const ok = await persistSettingItem(item.key, value, 'notification', item.desc, item.type, false, {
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
          title: '邮件与通知设置已保存',
          description: '发信通道配置已成功更新并即时生效',
        })
      }
    } finally {
      setSaving(false)
    }
  }

  const handleSendTestEmail = async () => {
    if (!testEmailTarget.trim() || !testEmailTarget.includes('@')) {
      toast({
        variant: 'destructive',
        title: '邮箱格式错误',
        description: '请输入接收测试邮件的有效邮箱地址',
      })
      return
    }
    setTestEmailSending(true)
    try {
      const res = await fetch('/api/system-settings/test-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          toEmail: testEmailTarget.trim(),
          provider: appConfig.mailProvider,
          resendApiKey: appConfig.resendApiKey,
          resendFrom: appConfig.resendFrom,
          smtpHost: appConfig.smtpHost,
          smtpPort: appConfig.smtpPort,
          smtpSecure: appConfig.smtpSecure,
          smtpUser: appConfig.smtpUser,
          smtpPass: appConfig.smtpPass,
          smtpFrom: appConfig.smtpFrom,
        }),
      })
      const result = await res.json()
      if (result.success) {
        toast({
          title: '测试邮件发送成功！',
          description: result.message || '测试邮件已成功投递至您的收件箱',
        })
      } else {
        toast({
          variant: 'destructive',
          title: '发信测试未通过',
          description: result.error || '发信失败，请检查通道密钥与发件人域名配置',
        })
      }
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: '请求异常',
        description: err.message || '网络错误，无法连接发信测试服务',
      })
    } finally {
      setTestEmailSending(false)
    }
  }

  return (
    <SettingCard
      icon={Mail}
      tone="amber"
      title="邮件发信与通知"
      description="配置验证码发信服务、SMTP 参数与通道测试；修改后点击「保存配置」统一生效"
      actions={
        <>
          <DirtyBadge count={dirtyFields.length} />
          <Badge variant="outline" className="font-mono text-[10px]">
            {appConfig.mailProvider === 'smtp' ? 'SMTP 协议' : 'Resend API'}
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
        <SettingRow title="发信通道模式" description="选择使用 HTTP 接口还是标准 SMTP 协议">
          <Select
            value={appConfig.mailProvider}
            onValueChange={(val) => updateConfig({ mailProvider: val })}
          >
            <SelectTrigger className="h-8 w-[125px] rounded-lg text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="rounded-xl">
              <SelectItem value="resend">Resend API</SelectItem>
              <SelectItem value="smtp">标准 SMTP</SelectItem>
            </SelectContent>
          </Select>
        </SettingRow>

        {appConfig.mailProvider === 'resend' && (
          <>
            <SettingRow
              title="Resend API Key"
              description="格式如 re_xxxxxxxx，发送前请先保存并测试"
              stacked
            >
              <Input
                type={appConfig.maskSensitiveData ? 'password' : 'text'}
                value={appConfig.resendApiKey}
                onChange={(e) => updateConfig({ resendApiKey: e.target.value })}
                placeholder="re_..."
                className="h-8 w-full rounded-lg font-mono text-xs"
              />
            </SettingRow>
            <SettingRow
              title="发件人地址"
              description="发信人名称与邮箱（免费沙箱仅能使用 onboarding@resend.dev）"
              stacked
            >
              <Input
                value={appConfig.resendFrom}
                onChange={(e) => updateConfig({ resendFrom: e.target.value })}
                placeholder="玩机管家 <onboarding@resend.dev>"
                className="h-8 w-full rounded-lg text-xs"
              />
            </SettingRow>
          </>
        )}

        {appConfig.mailProvider === 'smtp' && (
          <div className="space-y-3 bg-muted/30 p-4">
            <div className="flex flex-col justify-between gap-1.5 pb-1 sm:flex-row sm:items-center">
              <span className="text-[11px] font-medium text-muted-foreground">常用服务商预设</span>
              <div className="flex flex-wrap gap-1">
                {(
                  [
                    ['qq', 'QQ 邮箱'],
                    ['163', '163 邮箱'],
                    ['gmail', 'Gmail'],
                    ['aliyun', '阿里云'],
                  ] as const
                ).map(([value, label]) => (
                  <Button
                    key={value}
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-6 rounded-md px-2 text-[11px]"
                    onClick={() => applySmtpPreset(value)}
                  >
                    {label}
                  </Button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="text-[11px] text-muted-foreground">SMTP 主机</label>
                <Input
                  value={appConfig.smtpHost}
                  onChange={(e) => updateConfig({ smtpHost: e.target.value })}
                  placeholder="smtp.qq.com"
                  className="h-8 rounded-lg font-mono text-xs"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] text-muted-foreground">端口号</label>
                <Input
                  value={appConfig.smtpPort}
                  onChange={(e) => updateConfig({ smtpPort: e.target.value })}
                  placeholder="465"
                  className="h-8 rounded-lg font-mono text-xs"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] text-muted-foreground">发信账号</label>
                <Input
                  value={appConfig.smtpUser}
                  onChange={(e) => updateConfig({ smtpUser: e.target.value })}
                  placeholder="service@yourdomain.com"
                  className="h-8 rounded-lg font-mono text-xs"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] text-muted-foreground">发信密码 / 授权码</label>
                <Input
                  type={appConfig.maskSensitiveData ? 'password' : 'text'}
                  value={appConfig.smtpPass}
                  onChange={(e) => updateConfig({ smtpPass: e.target.value })}
                  placeholder="••••••••"
                  className="h-8 rounded-lg font-mono text-xs"
                />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <label className="text-[11px] text-muted-foreground">自定义发信人 (可选)</label>
                <Input
                  value={appConfig.smtpFrom}
                  onChange={(e) => updateConfig({ smtpFrom: e.target.value })}
                  placeholder='“玩机管家” <service@yourdomain.com>'
                  className="h-8 rounded-lg text-xs"
                />
              </div>
            </div>

            <div className="flex items-center justify-between pt-1">
              <span className="text-xs text-foreground">启用 SSL / TLS 加密 (465 端口推荐)</span>
              <Switch
                checked={appConfig.smtpSecure}
                onCheckedChange={(val) => updateConfig({ smtpSecure: val })}
              />
            </div>

            <Notice tone="amber">
              提示：QQ 邮箱与网易 163 邮箱须在网页版邮箱设置中开启 POP3/SMTP 服务，并在发信密码中填入生成的 16
              位专属授权码，不能直接填网页登录密码。
            </Notice>
          </div>
        )}

        <SettingRow title="异地登录告警" description="检测到陌生 IP 或新设备登录时发送提醒邮件">
          <Switch
            checked={appConfig.notifySuspiciousLogin}
            onCheckedChange={(val) => updateConfig({ notifySuspiciousLogin: val })}
          />
        </SettingRow>

        <div className="space-y-2 bg-amber-500/5 p-4">
          <div className="flex items-center justify-between">
            <div className="text-xs font-medium text-foreground">发信通道连通测试</div>
            <span className="text-[10px] text-muted-foreground">校验当前配置是否能真实投递邮件</span>
          </div>
          <div className="flex items-center gap-2">
            <Input
              value={testEmailTarget}
              onChange={(e) => setTestEmailTarget(e.target.value)}
              placeholder="输入测试收件邮箱 (如 test@qq.com)"
              className="h-8 flex-1 rounded-lg text-xs"
            />
            <Button
              size="sm"
              onClick={handleSendTestEmail}
              disabled={testEmailSending}
              className="h-8 rounded-lg px-3 text-xs"
            >
              {testEmailSending ? (
                <>
                  <RefreshCw className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  发送中
                </>
              ) : (
                <>
                  <Mail className="mr-1.5 h-3.5 w-3.5" />
                  发送测试
                </>
              )}
            </Button>
          </div>
        </div>
      </RowGroup>
    </SettingCard>
  )
}
