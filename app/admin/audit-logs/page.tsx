'use client'

import React, { useCallback, useEffect, useState } from 'react'
import { History, RefreshCw } from 'lucide-react'
import dayjs from 'dayjs'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb'
import {
  CATEGORY_LABELS,
  type AuditLog,
} from '@/app/admin/system-settings/_components/settings-context'

export default function AuditLogsPage() {
  const [logs, setLogs] = useState<AuditLog[]>([])
  const [loading, setLoading] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/system-settings/audit-log', { cache: 'no-store' })
      const result = await res.json()
      if (result.success) setLogs(result.data?.auditLogs || [])
    } catch (error) {
      console.error('获取审计日志失败:', error)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const actionTone: Record<string, string> = {
    create: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
    update: 'bg-blue-500/10 text-blue-600 dark:text-blue-400',
    delete: 'bg-rose-500/10 text-rose-600 dark:text-rose-400',
  }
  const actionLabel: Record<string, string> = {
    create: '新增',
    update: '修改',
    delete: '删除',
  }

  return (
    <div className="mx-auto max-w-[1400px] space-y-6 pb-20">
      <Breadcrumb>
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink href="/admin">管理后台</BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbPage>审计日志</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      <div className="flex flex-col justify-between gap-4 border-b border-border/60 pb-5 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-foreground">系统设置审计日志</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            记录各项系统设置的历史新增、修改与删除，保留最近 30 天并随面板自动任务清理
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={load}
          disabled={loading}
          className="h-8 rounded-xl px-3 text-xs"
        >
          <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          刷新
        </Button>
      </div>

      <Card className="overflow-hidden rounded-2xl border-border/70 bg-card shadow-sm">
        <CardHeader className="border-b border-border/60 pb-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-500/10 text-blue-600 dark:text-blue-400">
              <History className="h-4 w-4" />
            </div>
            <div>
              <CardTitle className="text-sm font-semibold">系统设置变更记录</CardTitle>
              <CardDescription className="text-xs text-muted-foreground">
                共 {logs.length} 条记录，记录修改前后的数值与操作说明
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="border-border/60 hover:bg-transparent">
                  <TableHead className="text-xs font-medium">时间</TableHead>
                  <TableHead className="text-xs font-medium">键名</TableHead>
                  <TableHead className="text-xs font-medium">分类</TableHead>
                  <TableHead className="text-xs font-medium">操作</TableHead>
                  <TableHead className="text-xs font-medium">旧值</TableHead>
                  <TableHead className="text-xs font-medium">新值</TableHead>
                  <TableHead className="text-xs font-medium">修改说明</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  <TableRow>
                    <TableCell colSpan={7} className="py-10 text-center text-xs text-muted-foreground">
                      <RefreshCw className="mx-auto mb-1.5 h-5 w-5 animate-spin text-primary" />
                      正在加载审计日志...
                    </TableCell>
                  </TableRow>
                ) : logs.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} className="py-10 text-center text-xs text-muted-foreground">
                      暂无审计日志，在系统设置中修改任意配置后即可在此查看
                    </TableCell>
                  </TableRow>
                ) : (
                  logs.map((log) => (
                    <TableRow key={log.id} className="border-border/50 hover:bg-muted/30">
                      <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                        {dayjs(log.timestamp).format('MM-DD HH:mm')}
                      </TableCell>
                      <TableCell className="font-mono text-xs font-medium">{log.settingKey}</TableCell>
                      <TableCell>
                        <Badge variant="outline" className="rounded-md text-[10px] font-normal">
                          {CATEGORY_LABELS[log.settingCategory] || log.settingCategory}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant="secondary"
                          className={`rounded-md border-0 text-[10px] ${
                            actionTone[log.action] || 'bg-muted text-muted-foreground'
                          }`}
                        >
                          {actionLabel[log.action] || log.action}
                        </Badge>
                      </TableCell>
                      <TableCell className="max-w-[140px] truncate font-mono text-xs text-muted-foreground">
                        {log.oldValue || '-'}
                      </TableCell>
                      <TableCell className="max-w-[140px] truncate font-mono text-xs text-emerald-600 dark:text-emerald-400">
                        {log.newValue || '-'}
                      </TableCell>
                      <TableCell className="max-w-[160px] truncate text-xs text-muted-foreground">
                        {log.reason || '即时生效保存'}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
