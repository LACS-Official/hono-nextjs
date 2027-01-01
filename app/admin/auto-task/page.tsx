'use client'

import React, { useCallback, useEffect, useState } from 'react'
import { Play, RefreshCw, Timer } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { PageHeader } from '@/components/PageHeader'
import { useToast } from '@/hooks/use-toast'

interface AutoTaskRun {
  id?: string
  at: string
  durationMs: number
  success: boolean
  task?: 'panel' | 'db-backup'
  trigger?: 'auto' | 'manual'
  authType?: string
  probesOk?: number
  probesTotal?: number
  failoverActiveName?: string | null
  failoverSwitched?: boolean
  backupRan?: boolean
  backupStatus?: string
  auditDeleted?: number
  expiryNotified?: number
  error?: string
}

const TASK_LABEL: Record<string, string> = {
  panel: '面板自动任务',
  'db-backup': '数据库备份',
}

const TRIGGER_LABEL: Record<string, string> = {
  auto: '自动运行',
  manual: '手动执行',
}

export default function AutoTaskPage() {
  const { toast } = useToast()
  const [history, setHistory] = useState<AutoTaskRun[]>([])
  const [latest, setLatest] = useState<AutoTaskRun | null>(null)
  const [loading, setLoading] = useState(false)
  const [running, setRunning] = useState(false)

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true)
    try {
      const res = await fetch('/api/admin/auto-task', { cache: 'no-store' })
      const json = await res.json().catch(() => ({}))
      if (!res.ok || !json.success) throw new Error(json.error || `HTTP ${res.status}`)
      setHistory(Array.isArray(json.history) ? json.history : [])
      setLatest(json.latest || null)
    } catch (e) {
      toast({ variant: 'destructive', title: '读取执行历史失败', description: String((e as Error)?.message || e) })
    } finally {
      setLoading(false)
    }
  }, [toast])

  useEffect(() => {
    load()
    // 自动运行（外部定时任务）产生的新记录定时拉取，页面打开期间无需手动刷新
    const timer = setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') load(true)
    }, 20000)
    const onVisible = () => {
      if (document.visibilityState === 'visible') load(true)
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [load])

  const runNow = useCallback(async () => {
    setRunning(true)
    try {
      const res = await fetch('/api/admin/auto-task', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'run' }),
      })
      const json = await res.json().catch(() => ({}))
      if (Array.isArray(json.history)) setHistory(json.history)
      if (json.latest) setLatest(json.latest)
      if (!res.ok || !json.success) {
        toast({ variant: 'destructive', title: '执行失败', description: json.error || `HTTP ${res.status}` })
      } else {
        toast({
          title: '执行完成',
          description: `耗时 ${json.run?.durationMs ?? json.latest?.durationMs ?? '-'}ms`,
        })
      }
    } catch (e) {
      toast({ variant: 'destructive', title: '执行失败', description: String((e as Error)?.message || e) })
    } finally {
      setRunning(false)
    }
  }, [toast])

  const successCount = history.filter((h) => h.success).length

  return (
    <div className="space-y-5">
      <PageHeader
        title="面板自动任务"
        description="Supabase 保活探测、故障转移探测、每日备份与审计日志清理；定时任务自动运行与后台手动执行都会记录在这里（最近 30 次）"
        actions={
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => load()} disabled={loading}>
              <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              刷新
            </Button>
            <Button size="sm" onClick={runNow} disabled={running}>
              <Play className={`mr-1.5 h-3.5 w-3.5 ${running ? 'animate-pulse' : ''}`} />
              {running ? '执行中…' : '立即执行'}
            </Button>
          </div>
        }
      />

      <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
        <span>共 {history.length} 条，成功 {successCount} 条</span>
        {latest?.at && <span>最近一次：{new Date(latest.at).toLocaleString('zh-CN')}</span>}
      </div>

      <div className="overflow-hidden rounded-xl border border-border">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-muted/50 text-muted-foreground">
              <tr>
                <th className="px-3 py-2 font-medium">时间</th>
                <th className="px-3 py-2 font-medium">任务</th>
                <th className="px-3 py-2 font-medium">触发方式</th>
                <th className="px-3 py-2 font-medium">结果</th>
                <th className="px-3 py-2 font-medium">耗时</th>
                <th className="px-3 py-2 font-medium">探针</th>
                <th className="px-3 py-2 font-medium">活跃业务库</th>
                <th className="px-3 py-2 font-medium">备份</th>
                <th className="px-3 py-2 font-medium">清理审计日志</th>
                <th className="px-3 py-2 font-medium">到期提醒</th>
                <th className="px-3 py-2 font-medium">失败原因</th>
              </tr>
            </thead>
            <tbody>
              {history.map((h, idx) => (
                <tr key={h.id || `${h.at}-${idx}`} className="border-t border-border/60 align-top">
                  <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">
                    {new Date(h.at).toLocaleString('zh-CN')}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2">{TASK_LABEL[h.task || 'panel'] || h.task || '面板自动任务'}</td>
                  <td className="whitespace-nowrap px-3 py-2">
                    {h.trigger ? (
                      <span className={h.trigger === 'auto' ? 'text-sky-600 dark:text-sky-400' : 'text-muted-foreground'}>
                        {TRIGGER_LABEL[h.trigger] || h.trigger}
                      </span>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="px-3 py-2">
                    <span className={h.success ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                      {h.success ? '成功' : '失败'}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2">{h.durationMs != null ? `${h.durationMs}ms` : '—'}</td>
                  <td className="whitespace-nowrap px-3 py-2">
                    {h.probesTotal != null ? `${h.probesOk ?? 0}/${h.probesTotal}` : '—'}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2">
                    {h.failoverActiveName || '—'}
                    {h.failoverSwitched && <span className="ml-1 text-amber-600">已切换</span>}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2">
                    {h.backupRan ? `已执行（${h.backupStatus || 'ok'}）` : h.backupStatus ? '今日已备份' : '—'}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2">
                    {h.auditDeleted != null ? `${h.auditDeleted} 条` : '—'}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2">
                    {h.expiryNotified != null ? `${h.expiryNotified} 个` : '—'}
                  </td>
                  <td className="max-w-[280px] px-3 py-2 text-rose-600 dark:text-rose-400">
                    {h.error || '—'}
                  </td>
                </tr>
              ))}
              {!history.length && (
                <tr>
                  <td colSpan={11} className="px-3 py-10 text-center text-muted-foreground">
                    <Timer className="mx-auto mb-2 h-5 w-5" />
                    暂无执行记录，点击「立即执行」创建第一条；外部定时任务自动运行时也会显示在这里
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
