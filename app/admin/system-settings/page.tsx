'use client'

import React, { useEffect, useState } from 'react'
import {
  Monitor,
  Shield,
  Bell,
  Terminal,
  Database,
  RefreshCw,
  RotateCcw,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { SettingsProvider, useSettings } from './_components/settings-context'
import AppearanceTab from './_components/appearance-tab'
import SecurityTab from './_components/security-tab'
import NotificationsTab from './_components/notifications-tab'
import IntegrationsTab from './_components/integrations-tab'
import DataTab from './_components/data-tab'

const TABS = [
  { value: 'appearance', label: '外观偏好', icon: Monitor },
  { value: 'security', label: '安全与访问', icon: Shield },
  { value: 'notifications', label: '通知与推送', icon: Bell },
  { value: 'integrations', label: '服务与集成', icon: Terminal },
  { value: 'data', label: '数据与维护', icon: Database },
] as const

const VALID_TABS = TABS.map((t) => t.value) as readonly string[]

/** 兼容旧链接：/admin/system-settings?tab=login-logs 等历史页签映射到新分类 */
const LEGACY_TAB_MAP: Record<string, string> = {
  'login-logs': 'security',
  audit: 'security',
  'raw-settings': 'data',
}

const TAB_TRIGGER_CLASS =
  'flex-1 sm:flex-none rounded-xl px-4 py-2 text-xs font-medium text-muted-foreground transition-colors data-[state=active]:bg-card data-[state=active]:text-primary data-[state=active]:shadow-sm'

function SystemSettingsInner() {
  const { loading, refreshSettings, dirtyCount, resetLocalChanges } = useSettings()
  const [activeTab, setActiveTab] = useState<string>('appearance')

  // 页签与 URL 同步：支持 /admin/system-settings?tab=security 直达，刷新/分享后保持当前页签
  useEffect(() => {
    try {
      const raw = new URLSearchParams(window.location.search).get('tab')
      if (!raw) return
      const mapped = LEGACY_TAB_MAP[raw] || raw
      if (VALID_TABS.includes(mapped)) setActiveTab(mapped)
    } catch {}
  }, [])

  useEffect(() => {
    try {
      const url = new URL(window.location.href)
      if (url.searchParams.get('tab') !== activeTab) {
        url.searchParams.set('tab', activeTab)
        window.history.replaceState(null, '', url.toString())
      }
    } catch {}
  }, [activeTab])

  return (
    <div className="mx-auto max-w-[1440px] space-y-6 pb-20">
      {/* 顶部导航 */}
      <Breadcrumb>
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink href="/admin">管理后台</BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbPage>系统设置</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      {/* 标题栏 */}
      <div className="flex flex-col justify-between gap-4 border-b border-border/60 pb-5 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-foreground">系统设置</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            按分类管理界面偏好、访问安全、通知推送、服务集成与数据维护；开关类即时生效，表单类点击保存后生效
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {dirtyCount > 0 ? (
            <>
              <div className="flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-500/10 px-2.5 py-1 text-xs font-medium text-amber-700 dark:border-amber-700/60 dark:text-amber-300">
                <AlertTriangle className="h-3 w-3" />
                有 {dirtyCount} 项修改未保存
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={resetLocalChanges}
                className="h-8 rounded-xl px-3 text-xs"
              >
                <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
                放弃修改
              </Button>
            </>
          ) : (
            <div className="hidden items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-600 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-400 sm:flex">
              <CheckCircle2 className="h-3 w-3" />
              配置已同步
            </div>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={() => refreshSettings()}
            disabled={loading}
            className="h-8 rounded-xl px-3 text-xs"
          >
            <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            刷新
          </Button>
        </div>
      </div>

      {/* 分类页签 */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-5">
        <TabsList className="flex h-auto w-full justify-start gap-1 overflow-x-auto rounded-2xl border border-border/60 bg-muted/40 p-1">
          {TABS.map((tab) => {
            const Icon = tab.icon
            return (
              <TabsTrigger key={tab.value} value={tab.value} className={TAB_TRIGGER_CLASS}>
                <Icon className="mr-1.5 h-3.5 w-3.5" />
                {tab.label}
              </TabsTrigger>
            )
          })}
        </TabsList>

        <TabsContent value="appearance" className="outline-none">
          <AppearanceTab />
        </TabsContent>
        <TabsContent value="security" className="outline-none">
          <SecurityTab />
        </TabsContent>
        <TabsContent value="notifications" className="outline-none">
          <NotificationsTab />
        </TabsContent>
        <TabsContent value="integrations" className="outline-none">
          <IntegrationsTab />
        </TabsContent>
        <TabsContent value="data" className="outline-none">
          <DataTab />
        </TabsContent>
      </Tabs>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border/60 bg-muted/30 px-4 py-3 text-[11px] text-muted-foreground">
        <span>
          配置存储于 Supabase <code className="font-mono">system_settings</code>，所有变更写入审计日志（保留 30 天，由面板自动任务清理）
        </span>
        <span>
          登录日志与审计日志已独立成页：
          <a href="/admin/login-logs" className="ml-1 text-primary hover:underline">登录日志</a>
          <span className="mx-1.5">·</span>
          <a href="/admin/audit-logs" className="text-primary hover:underline">审计日志</a>
        </span>
      </div>
    </div>
  )
}

export default function SystemSettingsPage() {
  return (
    <SettingsProvider>
      <SystemSettingsInner />
    </SettingsProvider>
  )
}
