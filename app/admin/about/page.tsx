'use client'

import React, { useMemo, useState } from 'react'
import {
  BookOpen,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  Database,
  GitBranch,
  Globe,
  Rocket,
  Server,
  ShieldCheck,
  Sparkles,
  Wrench,
} from 'lucide-react'
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { changelogData } from '@/lib/changelog-data'

const APP_VERSION = `v${process.env.NEXT_PUBLIC_APP_VERSION || '1.5.0'}`

const STACK_ITEMS = [
  { label: '核心框架', value: 'Next.js 14 App Router + Hono', icon: Server },
  { label: '数据访问', value: 'Drizzle ORM + node-postgres 故障转移池', icon: Database },
  { label: '业务主库', value: 'Neon PostgreSQL（Supabase 仅用于 Auth/系统设置）', icon: Database },
  { label: '认证鉴权', value: 'Supabase Auth + 2FA + API Key / HMAC 令牌', icon: ShieldCheck },
  { label: '运行时', value: 'Node.js（Vercel Serverless / 自建 1Panel）', icon: Cpu },
  { label: '代码仓库', value: 'github.com/LACS-Official/hono-nextjs', icon: GitBranch },
]


export default function AdminAboutPage() {
  const latest = changelogData[0]
  const [tab, setTab] = useState<'changelog' | 'system'>('changelog')
  const [expanded, setExpanded] = useState<Record<string, boolean>>({
    [latest?.version || '']: true,
  })

  const totalFeatures = useMemo(
    () => changelogData.reduce((sum, r) => sum + r.features.length, 0),
    []
  )
  const totalImprovements = useMemo(
    () => changelogData.reduce((sum, r) => sum + r.improvements.length, 0),
    []
  )

  const toggle = (version: string) => {
    setExpanded((prev) => ({ ...prev, [version]: !prev[version] }))
  }

  const expandAll = () => {
    const all: Record<string, boolean> = {}
    changelogData.forEach((r) => { all[r.version] = true })
    setExpanded(all)
  }

  const collapseAll = () => {
    setExpanded({ [latest?.version || '']: true })
  }

  return (
    <div className="space-y-6 pb-20 max-w-[1200px] mx-auto">
      <Breadcrumb>
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink href="/admin">管理后台</BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbPage>关于</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-black/[0.05] dark:border-white/[0.08] pb-5">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-[#1d1d1f] dark:text-[#f5f5f7] flex items-center gap-2">
            <BookOpen className="h-6 w-6 text-[#0071e3]" />
            关于系统
          </h2>
          <p className="text-xs text-[#6e6e73] dark:text-[#a1a1a6] mt-1">
            查看当前系统版本、运行环境与完整版本更新日志（仅后台可见）
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="secondary" className="rounded-full font-mono text-xs">
            当前版本 {latest?.version || APP_VERSION}
          </Badge>
          {latest?.date && (
            <Badge variant="outline" className="rounded-full text-xs">
              <Calendar className="mr-1 h-3 w-3" />
              {latest.date}
            </Badge>
          )}
        </div>
      </div>

      <Tabs value={tab} onValueChange={(v) => setTab(v as 'changelog' | 'system')} className="space-y-5">
        <TabsList className="bg-black/[0.03] dark:bg-white/[0.05] p-1 rounded-2xl flex flex-wrap h-auto gap-1 border border-black/[0.03] dark:border-white/[0.05]">
          <TabsTrigger
            value="changelog"
            className="rounded-xl px-4 py-2 text-xs font-medium data-[state=active]:bg-white dark:data-[state=active]:bg-[#1e1e20] data-[state=active]:text-[#0071e3] dark:data-[state=active]:text-[#2997ff] data-[state=active]:shadow-sm"
          >
            <Sparkles className="mr-1.5 h-3.5 w-3.5" />
            更新日志
            <span className="ml-1.5 rounded-full bg-black/[0.05] dark:bg-white/10 px-1.5 text-[10px] font-mono">
              {changelogData.length}
            </span>
          </TabsTrigger>
          <TabsTrigger
            value="system"
            className="rounded-xl px-4 py-2 text-xs font-medium data-[state=active]:bg-white dark:data-[state=active]:bg-[#1e1e20] data-[state=active]:text-[#0071e3] dark:data-[state=active]:text-[#2997ff] data-[state=active]:shadow-sm"
          >
            <Server className="mr-1.5 h-3.5 w-3.5" />
            系统信息
          </TabsTrigger>
        </TabsList>

        {/* ================= 更新日志 ================= */}
        <TabsContent value="changelog" className="space-y-4 outline-none">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs text-[#6e6e73] dark:text-[#a1a1a6]">
              共 {changelogData.length} 个版本 · {totalFeatures} 项新增功能 · {totalImprovements} 项优化修复
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={expandAll}
                className="rounded-lg border border-black/10 dark:border-white/10 px-3 py-1 text-xs hover:bg-black/[0.03] dark:hover:bg-white/[0.05]"
              >
                展开全部
              </button>
              <button
                type="button"
                onClick={collapseAll}
                className="rounded-lg border border-black/10 dark:border-white/10 px-3 py-1 text-xs hover:bg-black/[0.03] dark:hover:bg-white/[0.05]"
              >
                仅看最新
              </button>
            </div>
          </div>

          <div className="space-y-4">
            {changelogData.map((release) => {
              const isExpanded = !!expanded[release.version]
              const isLatest = Boolean(release.isLatest)
              return (
                <Card
                  key={release.version}
                  className={`rounded-2xl border shadow-sm overflow-hidden ${
                    isLatest
                      ? 'bg-gradient-to-br from-blue-50/80 via-white to-white dark:from-blue-950/30 dark:via-[#161618] dark:to-[#161618] border-blue-200 dark:border-blue-500/30'
                      : 'bg-white dark:bg-[#161618] border-black/[0.06] dark:border-white/[0.08]'
                  }`}
                >
                  <CardHeader className="pb-3 border-b border-black/[0.05] dark:border-white/[0.06]">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span className="font-mono text-xl font-black text-[#1d1d1f] dark:text-[#f5f5f7]">
                          {release.version}
                        </span>
                        {isLatest && (
                          <Badge className="bg-blue-500/15 text-blue-600 dark:text-blue-400 border border-blue-500/30 text-[10px]">
                            <Rocket className="mr-1 h-3 w-3" />
                            当前最新版本
                          </Badge>
                        )}
                        <span className="font-mono text-xs text-[#6e6e73] dark:text-[#a1a1a6] flex items-center gap-1">
                          <Calendar className="h-3 w-3" />
                          {release.date}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => toggle(release.version)}
                        className="inline-flex items-center gap-1 self-start sm:self-auto rounded-lg px-2 py-1 text-xs text-[#6e6e73] dark:text-[#a1a1a6] hover:bg-black/[0.04] dark:hover:bg-white/[0.06]"
                      >
                        {isExpanded ? (
                          <>收起明细 <ChevronUp className="h-3.5 w-3.5" /></>
                        ) : (
                          <>展开明细 <ChevronDown className="h-3.5 w-3.5" /></>
                        )}
                      </button>
                    </div>
                    <div className="space-y-1 pt-1">
                      <CardTitle className="text-base font-semibold text-[#1d1d1f] dark:text-[#f5f5f7]">
                        {release.tagline}
                      </CardTitle>
                      <CardDescription className="text-xs leading-relaxed text-[#6e6e73] dark:text-[#a1a1a6]">
                        {release.summary}
                      </CardDescription>
                    </div>
                  </CardHeader>
                  {isExpanded && (
                    <CardContent className="pt-4 space-y-5">
                      {release.features.length > 0 && (
                        <div className="space-y-2">
                          <div className="text-[11px] font-semibold uppercase tracking-wider text-blue-600 dark:text-blue-400 flex items-center gap-1.5">
                            <Sparkles className="h-3.5 w-3.5" />
                            新增功能与模块
                          </div>
                          <ul className="grid gap-1.5">
                            {release.features.map((item, i) => (
                              <li
                                key={i}
                                className="flex items-start gap-2 rounded-lg border border-black/[0.04] dark:border-white/[0.05] bg-black/[0.015] dark:bg-white/[0.015] p-2 text-xs leading-relaxed text-[#1d1d1f] dark:text-[#d1d1d6]"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 mt-0.5 text-blue-500" />
                                <span>{item}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {release.improvements.length > 0 && (
                        <div className="space-y-2">
                          <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
                            <Wrench className="h-3.5 w-3.5" />
                            系统调优与安全修复
                          </div>
                          <ul className="grid gap-1.5">
                            {release.improvements.map((item, i) => (
                              <li
                                key={i}
                                className="flex items-start gap-2 text-xs leading-relaxed text-[#6e6e73] dark:text-[#a1a1a6]"
                              >
                                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500/80 mt-1.5" />
                                <span>{item}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </CardContent>
                  )}
                </Card>
              )
            })}
          </div>
        </TabsContent>

        {/* ================= 系统信息 ================= */}
        <TabsContent value="system" className="space-y-4 outline-none">
          <Card className="rounded-2xl bg-white dark:bg-[#161618] border border-black/[0.06] dark:border-white/[0.08] shadow-sm">
            <CardHeader className="pb-3 border-b border-black/[0.05] dark:border-white/[0.06]">
              <div className="flex items-center gap-2.5">
                <div className="p-1.5 rounded-lg bg-blue-500/10 text-blue-600 dark:text-blue-400">
                  <Rocket className="h-4 w-4" />
                </div>
                <div>
                  <CardTitle className="text-base font-semibold text-[#1d1d1f] dark:text-[#f5f5f7]">
                    当前版本
                  </CardTitle>
                  <CardDescription className="text-xs text-[#6e6e73] dark:text-[#a1a1a6]">
                    领创互联网业务一站式管理系统
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="p-4 grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="rounded-xl border border-black/[0.05] dark:border-white/[0.08] p-4">
                <div className="text-[11px] text-[#6e6e73] dark:text-[#a1a1a6]">版本号</div>
                <div className="font-mono text-2xl font-black text-[#1d1d1f] dark:text-[#f5f5f7] mt-1">
                  {latest?.version || APP_VERSION}
                </div>
                <div className="text-[11px] text-[#6e6e73] dark:text-[#a1a1a6] mt-1">{latest?.tagline}</div>
              </div>
              <div className="rounded-xl border border-black/[0.05] dark:border-white/[0.08] p-4">
                <div className="text-[11px] text-[#6e6e73] dark:text-[#a1a1a6]">发布日期</div>
                <div className="font-mono text-2xl font-black text-[#1d1d1f] dark:text-[#f5f5f7] mt-1">
                  {latest?.date || '—'}
                </div>
                <div className="text-[11px] text-[#6e6e73] dark:text-[#a1a1a6] mt-1">遵循 SemVer 2.0.0</div>
              </div>
              <div className="rounded-xl border border-black/[0.05] dark:border-white/[0.08] p-4">
                <div className="text-[11px] text-[#6e6e73] dark:text-[#a1a1a6]">历史版本</div>
                <div className="font-mono text-2xl font-black text-[#1d1d1f] dark:text-[#f5f5f7] mt-1">
                  {changelogData.length}
                </div>
                <div className="text-[11px] text-[#6e6e73] dark:text-[#a1a1a6] mt-1">全部更新日志在「更新日志」页签查看</div>
              </div>
            </CardContent>
          </Card>

          <Card className="rounded-2xl bg-white dark:bg-[#161618] border border-black/[0.06] dark:border-white/[0.08] shadow-sm">
            <CardHeader className="pb-3 border-b border-black/[0.05] dark:border-white/[0.06]">
              <div className="flex items-center gap-2.5">
                <div className="p-1.5 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                  <Server className="h-4 w-4" />
                </div>
                <div>
                  <CardTitle className="text-base font-semibold text-[#1d1d1f] dark:text-[#f5f5f7]">
                    技术架构与运行环境
                  </CardTitle>
                  <CardDescription className="text-xs text-[#6e6e73] dark:text-[#a1a1a6]">
                    系统采用的技术栈与部署说明
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="p-0 divide-y divide-black/[0.04] dark:divide-white/[0.05]">
              {STACK_ITEMS.map((item) => {
                const Icon = item.icon
                return (
                  <div key={item.label} className="flex items-start gap-3 p-4">
                    <div className="p-1.5 rounded-lg bg-black/[0.04] dark:bg-white/[0.06] text-[#6e6e73] dark:text-[#a1a1a6]">
                      <Icon className="h-4 w-4" />
                    </div>
                    <div className="space-y-0.5">
                      <div className="text-xs font-medium text-[#1d1d1f] dark:text-[#f5f5f7]">{item.label}</div>
                      <div className="text-[11px] text-[#6e6e73] dark:text-[#a1a1a6] break-all">{item.value}</div>
                    </div>
                  </div>
                )
              })}
            </CardContent>
          </Card>

          <div className="rounded-2xl border border-black/[0.05] dark:border-white/[0.08] bg-black/[0.02] dark:bg-white/[0.02] p-4 flex flex-wrap items-center justify-between gap-3 text-xs text-[#6e6e73] dark:text-[#a1a1a6]">
            <div className="flex items-center gap-2">
              <Globe className="h-4 w-4" />
              领创软件工作室 · 一站式数字化管理系统
            </div>
            <a
              href="https://github.com/LACS-Official/hono-nextjs"
              target="_blank"
              rel="noopener noreferrer"
              className="text-[#0071e3] dark:text-[#2997ff] hover:underline inline-flex items-center gap-1"
            >
              <GitBranch className="h-3.5 w-3.5" />
              查看开源仓库
            </a>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  )
}
