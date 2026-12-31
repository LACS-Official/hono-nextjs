'use client'

/**
 * 面板运行状态 Hook（仪表板「运行状态」使用）
 * 聚合：业务数据库故障转移状态 / 最近备份 / 面板自动任务最近执行 / Webhook 告警通道
 */

import { useCallback, useEffect, useState } from 'react'

export interface PanelFailoverHealth {
  activeName?: string
  activeHost?: string
  activeDatabase?: string
  isPrimaryActive?: boolean
  switchCount?: number
  lastSwitchAt?: string | null
  lastSwitchReason?: string | null
  configSource?: 'supabase' | 'env' | 'none'
  candidateCount?: number
  enabledCount?: number
  healthyCount?: number
  lastCheck?: string | null
  hasStandby?: boolean
  timeout?: boolean
  error?: string
}

export interface PanelBackupRecord {
  id: string
  createdAt: string
  trigger: 'manual' | 'daily' | 'cron'
  status: 'success' | 'failed'
  tableCount?: number
  rowCount?: number
  sizeBytes?: number
  storage?: string
  location?: string
  error?: string
}

export interface PanelAutoTaskRecord {
  at: string
  durationMs?: number
  success: boolean
  probesOk?: number
  probesTotal?: number
  failoverActiveName?: string | null
  backupRan?: boolean
  backupStatus?: string
  auditDeleted?: number
  error?: string
}

export interface PanelHealthData {
  failover: PanelFailoverHealth | null
  backup: { last: PanelBackupRecord | null; total: number; error?: string } | null
  autoTask: PanelAutoTaskRecord | null
  webhook: { enabled: boolean; platform: string; configured: boolean } | null
  audit: { retentionDays: number } | null
  generatedAt: string
}

export function usePanelHealth() {
  const [data, setData] = useState<PanelHealthData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [backingUp, setBackingUp] = useState(false)

  const refresh = useCallback(async (opts: { silent?: boolean } = {}) => {
    if (!opts.silent) setLoading(true)
    try {
      const res = await fetch('/api/admin/panel-health', { cache: 'no-store' })
      if (!res.ok) {
        throw new Error(res.status === 401 ? '登录状态已失效' : `状态获取失败（${res.status}）`)
      }
      const json = await res.json()
      if (!json?.success) throw new Error(json?.error || '状态获取失败')
      setData(json.data)
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : '状态获取失败')
    } finally {
      setLoading(false)
    }
  }, [])

  /** 立即执行一次备份，完成后刷新状态 */
  const runBackup = useCallback(async (): Promise<{ ok: boolean; message: string }> => {
    setBackingUp(true)
    try {
      const res = await fetch('/api/cron/db-backup', { method: 'POST' })
      const json = await res.json().catch(() => ({}))
      await refresh({ silent: true })
      if (!res.ok || json?.success === false) {
        return { ok: false, message: json?.error || `备份失败（${res.status}）` }
      }
      const status = json?.data?.status || json?.status || 'success'
      return { ok: status === 'success', message: status === 'success' ? '备份完成' : json?.data?.error || '备份失败' }
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : '备份请求失败' }
    } finally {
      setBackingUp(false)
    }
  }, [refresh])

  useEffect(() => {
    refresh()
  }, [refresh])

  return { data, loading, error, refresh, runBackup, backingUp }
}

/** 格式化字节数 */
export function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '—'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`
}

/** 相对时间（多久之前） */
export function formatRelativeTime(value?: string | null): string {
  if (!value) return '—'
  const t = new Date(value).getTime()
  if (Number.isNaN(t)) return '—'
  const diff = Date.now() - t
  if (diff < 0) return '刚刚'
  const minutes = Math.floor(diff / 60000)
  if (minutes < 1) return '刚刚'
  if (minutes < 60) return `${minutes} 分钟前`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} 小时前`
  const days = Math.floor(hours / 24)
  if (days < 30) return `${days} 天前`
  return new Date(value).toLocaleDateString()
}
