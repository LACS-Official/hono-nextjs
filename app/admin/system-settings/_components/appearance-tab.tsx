'use client'

import React from 'react'
import { Monitor, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useSettings } from './settings-context'
import { SettingCard, SettingRow, RowGroup, SavedHint } from './setting-ui'

export default function AppearanceTab() {
  const { appConfig, updateConfig, persistSettingItem, savingKey, savedKey } = useSettings()

  const toggleInstant = (
    field: 'compactMode' | 'enableAnimations' | 'maskSensitiveData',
    key: string,
    desc: string
  ) => (val: boolean) => {
    const prev = appConfig[field]
    updateConfig({ [field]: val } as any)
    persistSettingItem(key, String(val), 'display', desc, 'boolean', false, {
      silent: true,
      rollback: () => updateConfig({ [field]: prev } as any),
    })
  }

  return (
    <div className="space-y-5">
      <SettingCard
        icon={Monitor}
        tone="blue"
        title="显示与界面"
        description="调整后台信息密度、过渡动效与列表默认参数；开关类改动保存后立即生效"
      >
        <RowGroup>
          <SettingRow
            title="紧凑布局模式"
            description="缩小表格行高与卡片边距，增加单屏数据量"
          >
            <div className="flex items-center gap-2.5">
              <SavedHint saving={savingKey === 'compact_mode'} saved={savedKey === 'compact_mode'} />
              <Switch
                checked={appConfig.compactMode}
                onCheckedChange={toggleInstant('compactMode', 'compact_mode', '紧凑布局模式')}
              />
            </div>
          </SettingRow>

          <SettingRow
            title="界面过渡动效"
            description="开启页面与弹窗微动效，关闭可减小图形负载"
          >
            <div className="flex items-center gap-2.5">
              <SavedHint
                saving={savingKey === 'enable_animations'}
                saved={savedKey === 'enable_animations'}
              />
              <Switch
                checked={appConfig.enableAnimations}
                onCheckedChange={toggleInstant('enableAnimations', 'enable_animations', '界面过渡动效')}
              />
            </div>
          </SettingRow>

          <SettingRow title="默认每页条数" description="数据列表初次拉取的默认数量">
            <Select
              value={appConfig.defaultPageSize}
              onValueChange={(val) => {
                const prev = appConfig.defaultPageSize
                updateConfig({ defaultPageSize: val })
                persistSettingItem('default_page_size', val, 'display', '默认每页条数', 'number', false, {
                  silent: true,
                  rollback: () => updateConfig({ defaultPageSize: prev }),
                })
              }}
            >
              <SelectTrigger className="h-8 w-[110px] rounded-lg text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="rounded-xl">
                <SelectItem value="10">10 条</SelectItem>
                <SelectItem value="20">20 条</SelectItem>
                <SelectItem value="50">50 条</SelectItem>
                <SelectItem value="100">100 条</SelectItem>
              </SelectContent>
            </Select>
          </SettingRow>

          <SettingRow
            title="敏感信息掩码"
            description="默认隐藏 API Key、Token、SMTP 授权码等凭证的明文"
          >
            <div className="flex items-center gap-2.5">
              <SavedHint
                saving={savingKey === 'mask_sensitive_data'}
                saved={savedKey === 'mask_sensitive_data'}
              />
              <Switch
                checked={appConfig.maskSensitiveData}
                onCheckedChange={toggleInstant('maskSensitiveData', 'mask_sensitive_data', '敏感信息掩码')}
              />
            </div>
          </SettingRow>

          <SettingRow
            title="系统标识标题"
            description="显示在后台导航与浏览器标签页上的系统名称"
            stacked
          >
            <div className="flex items-center gap-1.5">
              <Input
                value={appConfig.systemTitle}
                onChange={(e) => updateConfig({ systemTitle: e.target.value })}
                placeholder="系统标题"
                className="h-8 flex-1 rounded-lg text-xs sm:max-w-xs"
              />
              <SavedHint saving={savingKey === 'system_title'} saved={savedKey === 'system_title'} />
              <Button
                size="sm"
                variant="outline"
                className="h-8 rounded-lg px-2.5 text-xs"
                onClick={() =>
                  persistSettingItem('system_title', appConfig.systemTitle, 'display', '系统标识标题', 'string')
                }
                disabled={savingKey === 'system_title'}
              >
                {savingKey === 'system_title' ? (
                  <RefreshCw className="h-3 w-3 animate-spin" />
                ) : (
                  '保存'
                )}
              </Button>
            </div>
          </SettingRow>
        </RowGroup>
      </SettingCard>
    </div>
  )
}
