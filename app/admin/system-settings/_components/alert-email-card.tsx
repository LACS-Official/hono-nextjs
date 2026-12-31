'use client'

import React, { useMemo, useState } from 'react'
import { Mail } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { useToast } from '@/hooks/use-toast'
import { useSettings } from './settings-context'
import { SettingCard, SettingRow, RowGroup, DirtyBadge } from './setting-ui'

/** 告警邮件通道：系统告警除 Webhook 外同时发送到指定邮箱（复用现有邮件服务配置） */
export default function AlertEmailCard() {
  const { appConfig, dbConfig, updateConfig, persistSettingItem, refreshSettings } = useSettings()
  const { toast } = useToast()
  const [saving, setSaving] = useState(false)

  const dirtyFields = useMemo(() => {
    const list: string[] = []
    if (appConfig.alertEmailEnabled !== dbConfig.alertEmailEnabled) list.push('enabled')
    if (appConfig.alertEmailTo.trim() !== dbConfig.alertEmailTo.trim()) list.push('to')
    return list
  }, [appConfig, dbConfig])

  const handleSave = async () => {
    setSaving(true)
    try {
      const items = [
        {
          key: 'alert_email_enabled',
          value: String(appConfig.alertEmailEnabled),
          desc: '启用告警邮件通道',
          type: 'boolean' as const,
        },
        {
          key: 'alert_email_to',
          value: appConfig.alertEmailTo.trim(),
          desc: '告警邮件接收地址（多个用逗号分隔）',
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
        toast({ variant: 'destructive', title: `有 ${failed} 项保存失败` })
      } else {
        toast({ title: '告警邮件配置已保存' })
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <SettingCard
      icon={Mail}
      tone="cyan"
      title="告警邮件"
      description="系统告警同时发送到指定邮箱；发信服务沿用上方「邮件服务」配置"
      actions={
        <div className="flex items-center gap-2">
          {dirtyFields.length > 0 && <DirtyBadge count={dirtyFields.length} />}
          <Button size="sm" className="h-8 rounded-xl px-3 text-xs" onClick={handleSave} disabled={saving}>
            {saving ? '保存中…' : '保存'}
          </Button>
        </div>
      }
    >
      <RowGroup>
        <SettingRow title="启用告警邮件" description="关闭时只通过 Webhook 发送">
          <Switch
            checked={appConfig.alertEmailEnabled}
            onCheckedChange={(v) => updateConfig({ alertEmailEnabled: v })}
          />
        </SettingRow>
        <SettingRow title="接收地址" description="多个邮箱用英文逗号分隔" stacked>
          <Input
            value={appConfig.alertEmailTo}
            onChange={(e) => updateConfig({ alertEmailTo: e.target.value })}
            placeholder="ops@example.com, admin@example.com"
            className="h-9 text-xs"
          />
        </SettingRow>
      </RowGroup>
    </SettingCard>
  )
}
