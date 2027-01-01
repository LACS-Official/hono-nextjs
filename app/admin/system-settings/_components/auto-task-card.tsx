'use client'

import React, { useState } from 'react'
import {
  HeartPulse,
  Terminal,
  Copy,
  Check,
  Send,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { useToast } from '@/hooks/use-toast'
import { useSettings } from './settings-context'
import { SettingCard, RowGroup } from './setting-ui'

interface KeepAliveResult {
  success: boolean
  timestamp: string
  authType?: string
  durationMs?: number
  probes?: Array<{ table: string; reachable: boolean; rowCount: number | null; durationMs: number; detail?: string }>
  error?: string
  alert?: { sent: boolean; reason?: string }
  auditCleanup?: {
    ok: boolean
    deleted?: number
    retentionDays?: number
    cutoff?: string
    via?: string
    error?: string
  }
}

export default function AutoTaskCard() {
  const { appConfig, currentOrigin, copyText } = useSettings()
  const { toast } = useToast()
  const [triggering, setTriggering] = useState(false)
  const [result, setResult] = useState<KeepAliveResult | null>(null)
  const [lastRun, setLastRun] = useState<string | null>(null)
  const [copiedCommand, setCopiedCommand] = useState(false)

  const keepAliveCommand = `curl -s "${currentOrigin || 'https://admin.lacs.cc'}/api/cron/keep-alive?token=${
    appConfig.cronSecret || 'YOUR_CRON_SECRET'
  }"`

  const handleTriggerKeepAlive = async (sendTestAlert = false) => {
    setTriggering(true)
    try {
      // 管理后台触发走管理员会话接口，不携带 Cron Secret，执行记录标记为「手动执行」
      const url = `/api/admin/auto-task${sendTestAlert ? '?alert=1' : ''}`
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'run' }),
        cache: 'no-store',
      })
      const json = await res.json()
      const data = json.run || json
      setResult(data)
      setLastRun(new Date().toLocaleString('zh-CN', { hour12: false }))

      if (data.success) {
        const reachable = data.probes?.filter((p: any) => p.reachable).length || 0
        const total = data.probes?.length || 0
        const cleanup = data.auditCleanup
        const cleanupHint =
          cleanup && cleanup.ok
            ? `审计日志清理 ${cleanup.deleted || 0} 条（保留 ${cleanup.retentionDays || 30} 天）。`
            : ''
        toast({
          title: `面板自动任务执行成功 · ${reachable}/${total} 项探针正常`,
          description: `耗时 ${data.durationMs}ms。${cleanupHint}${
            sendTestAlert ? ' 测试告警已尝试推送，请检查告警群。' : ''
          }`,
        })
      } else {
        toast({
          variant: 'destructive',
          title: '面板自动任务探针失败',
          description: data.error || '无法连接 Supabase 数据库，请检查项目是否已被暂停。',
        })
      }
    } catch (e: any) {
      const errResult: KeepAliveResult = {
        success: false,
        timestamp: new Date().toISOString(),
        error: e?.message || '请求异常',
      }
      setResult(errResult)
      setLastRun(new Date().toLocaleString('zh-CN', { hour12: false }))
      toast({
        variant: 'destructive',
        title: '请求异常',
        description: e?.message || '无法连接面板自动任务接口',
      })
    } finally {
      setTriggering(false)
    }
  }

  return (
    <SettingCard
      icon={HeartPulse}
      tone="emerald"
      title="面板自动任务"
      description="定时保活 Supabase、探测主备数据库、每日自动备份并清理 30 天前审计日志"
      actions={
        <>
          {result ? (
            <Badge
              variant="secondary"
              className={`border-0 font-mono text-[10px] ${
                result.success
                  ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                  : 'bg-rose-500/10 text-rose-600 dark:text-rose-400'
              }`}
            >
              {result.success ? '运行正常' : '探针异常'}
            </Badge>
          ) : (
            <Badge variant="outline" className="text-[10px] text-muted-foreground">
              未检测
            </Badge>
          )}
          <Button
            size="sm"
            onClick={() => handleTriggerKeepAlive()}
            disabled={triggering}
            className="h-7 rounded-lg px-2.5 text-xs"
          >
            <HeartPulse className={`mr-1 h-3 w-3 ${triggering ? 'animate-pulse' : ''}`} />
            {triggering ? '探测中...' : '立即探测'}
          </Button>
        </>
      }
    >
      <RowGroup>
        {/* 探针结果 */}
        <div className="space-y-2 p-4">
          <div className="flex items-center justify-between">
            <div className="space-y-0.5">
              <div className="text-xs font-medium text-foreground">数据库探针状态</div>
              <div className="text-[11px] text-muted-foreground">
                通过 PostgREST 发起真实查询，只要数据库响应即视为有效活动
              </div>
            </div>
            {lastRun && <span className="shrink-0 font-mono text-[10px] text-muted-foreground">{lastRun}</span>}
          </div>

          {result?.probes && result.probes.length > 0 ? (
            <div className="space-y-1.5 pt-1">
              {result.probes.map((probe) => (
                <div
                  key={probe.table}
                  className="flex items-center justify-between rounded-lg bg-muted/40 p-2"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    {probe.reachable ? (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                    ) : (
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-500" />
                    )}
                    <span className="truncate font-mono text-[11px] text-foreground/80">{probe.table}</span>
                    {probe.rowCount !== null && (
                      <span className="text-[10px] text-muted-foreground">{probe.rowCount} 行</span>
                    )}
                  </div>
                  <span className="shrink-0 font-mono text-[10px] text-muted-foreground">{probe.durationMs}ms</span>
                </div>
              ))}
            </div>
          ) : (
            <div className="rounded-lg bg-muted/40 p-3 text-[11px] text-muted-foreground">
              {result?.error ? (
                <span className="text-rose-500">{result.error}</span>
              ) : (
                '点击「立即探测」验证 Supabase 项目活跃状态'
              )}
            </div>
          )}

          {result?.auditCleanup && (
            <div className="flex items-center justify-between pt-1 text-[10px] text-muted-foreground">
              <span>
                审计日志自动清理（保留 {result.auditCleanup.retentionDays || 30} 天）：
                {result.auditCleanup.ok
                  ? `已删除 ${result.auditCleanup.deleted || 0} 条`
                  : `失败 - ${result.auditCleanup.error || '未知错误'}`}
              </span>
            </div>
          )}
        </div>

        {/* 1Panel 命令 */}
        <div className="space-y-2 bg-muted/30 p-4">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[11px] font-medium text-foreground">
              <Terminal className="h-3.5 w-3.5 text-muted-foreground" />
              1Panel 面板自动任务命令
            </span>
            <span className="text-[10px] text-muted-foreground">建议每 6 小时一次</span>
          </div>
          <div className="flex items-center justify-between gap-2 rounded-xl border border-border/60 bg-muted/50 p-2.5 font-mono text-[11px] break-all">
            <span className="text-foreground/80">{keepAliveCommand}</span>
            <Button
              size="sm"
              variant="ghost"
              className="h-6 shrink-0 px-2 text-[10px]"
              onClick={async () => {
                if (await copyText(keepAliveCommand)) {
                  setCopiedCommand(true)
                  setTimeout(() => setCopiedCommand(false), 2000)
                  toast({ title: '已复制到剪贴板' })
                }
              }}
            >
              {copiedCommand ? (
                <span className="flex items-center gap-1 text-emerald-500">
                  <Check className="h-3 w-3" /> 已复制
                </span>
              ) : (
                <span className="flex items-center gap-1">
                  <Copy className="h-3 w-3" /> 复制命令
                </span>
              )}
            </Button>
          </div>
          <div className="text-[10px] leading-relaxed text-muted-foreground">
            每 6 小时执行 1 次（每天 4 次）即可避免免费版暂停；同时会顺带执行故障转移探测、每日自动备份与超过 30
            天的审计日志清理。路由与命令格式保持不变。
          </div>
        </div>

        {/* 告警通道测试 */}
        <div className="flex items-center justify-between gap-4 bg-muted/20 p-4">
          <div className="space-y-0.5">
            <div className="text-xs font-medium text-foreground">告警通道测试</div>
            <div className="text-[11px] text-muted-foreground">
              主动推送一条测试通知，验证 Webhook 机器人是否可达
            </div>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => handleTriggerKeepAlive(true)}
            disabled={triggering}
            className="h-8 shrink-0 rounded-lg px-3 text-xs"
          >
            <Send className="mr-1.5 h-3.5 w-3.5" />
            发送测试告警
          </Button>
        </div>
      </RowGroup>
    </SettingCard>
  )
}
