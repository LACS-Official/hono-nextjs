'use client'

/**
 * 多数据库自动故障转移监控面板（客户端组件）。
 * 候选库（主库/备库）与主库选择保存在 Supabase system_settings.db_failover_config，
 * 不再依赖环境变量；支持立即探测、重新读取配置、把一个健康备库设为主库（写回 Supabase）。
 */
import React, { useCallback, useEffect, useState } from 'react'
import FailoverConfigEditor, {
  type FailoverConfigView,
  type FailoverSavePayload,
} from '@/components/FailoverConfigEditor'
import BackupRestoreDialog from '@/components/BackupRestoreDialog'

interface Candidate {
  id: string
  name: string
  role: 'primary' | 'fallback'
  index: number
  host: string
  database: string
  urlMasked: string
  enabled: boolean
  isActive: boolean
  healthy: boolean
  failCount: number
  lastError: string | null
  lastCheck: string | null
}
interface BootstrapState {
  status: 'idle' | 'ok' | 'created' | 'skipped' | 'failed'
  missingTables?: string[]
  error?: string
  checkedAt: string | null
}
interface Status {
  activeIndex: number
  activeId: string | null
  activeName: string
  activeHost: string
  activeDatabase: string
  isPrimaryActive: boolean
  switchCount: number
  lastSwitchAt: string | null
  lastSwitchReason: string | null
  configSource: 'supabase' | 'env' | 'none'
  configStorage: string
  configUpdatedAt: string | null
  configLoadedAt: string | null
  configLoadVia?: 'rest' | 'pg' | null
  configError?: string | null
  bootstrap: BootstrapState
  candidates: Candidate[]
  inactiveCandidates: Array<{ id: string; name: string; host: string; database: string; note?: string }>
}

interface BackupRecord {
  id: string
  createdAt: string
  trigger: 'manual' | 'daily' | 'cron' | 'pre-restore'
  status: 'success' | 'failed'
  tableCount?: number
  rowCount?: number
  rawSizeBytes?: number
  sizeBytes?: number
  sha256?: string
  storage?: 'supabase-storage' | 'backup-db' | 'local'
  location?: string
  standbyMirror?: { ok: boolean; target?: string; error?: string }
  sourceHost?: string
  sourceDatabase?: string
  durationMs?: number
  error?: string
}

interface MergeTableSummary {
  table: string
  sourceRows: number
  pendingRows: number
  inserted: number
  updated: number
  skipped: number
  deltaUsed: number
  deltaLinked: number
  notes: string[]
}

interface MergeResult {
  dryRun: boolean
  mergedAt: string
  source: { id: string; name: string; host: string; database: string }
  target: { id: string; name: string; host: string; database: string }
  tables: MergeTableSummary[]
  totals: {
    sourceRows: number
    pendingRows: number
    inserted: number
    updated: number
    skipped: number
    deltaUsed: number
    deltaLinked: number
  }
}

const TABLE_LABEL: Record<string, string> = {
  software_usage: '软件使用统计',
  device_connections: '设备连接统计',
  behavior_stats: '行为汇总统计',
}

const SOURCE_LABEL: Record<string, string> = {
  supabase: 'Supabase 数据库配置',
  env: '环境变量兜底（尚未写入 Supabase 配置）',
  none: '未加载',
}

function formatBytes(n?: number): string {
  if (!n && n !== 0) return '—'
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / 1024 / 1024).toFixed(2)} MB`
}

const TRIGGER_LABEL: Record<string, string> = {
  manual: '手动',
  daily: '每日自动',
  cron: '定时任务',
  'pre-restore': '恢复前快照',
}

export default function DbFailoverPanel() {
  const [status, setStatus] = useState<Status | null>(null)
  const [loading, setLoading] = useState(false)
  const [switchingId, setSwitchingId] = useState<string | null>(null)
  const [message, setMessage] = useState('')
  const [messageTone, setMessageTone] = useState<'info' | 'error'>('info')
  const [backupHistory, setBackupHistory] = useState<BackupRecord[]>([])
  const [backupLoading, setBackupLoading] = useState(false)
  const [backupMessage, setBackupMessage] = useState('')
  const [backupError, setBackupError] = useState('')
  const [config, setConfig] = useState<FailoverConfigView | null>(null)
  const [editing, setEditing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [restoreTarget, setRestoreTarget] = useState<BackupRecord | null>(null)
  const [mergeResult, setMergeResult] = useState<MergeResult | null>(null)
  const [mergeLoading, setMergeLoading] = useState<'preview' | 'merge' | null>(null)
  const [mergeMessage, setMergeMessage] = useState('')
  const [mergeError, setMergeError] = useState('')
  const [mergeSourceId, setMergeSourceId] = useState('')
  const [mergeTargetId, setMergeTargetId] = useState('')

  const load = useCallback(async (action: 'status' | 'probe' = 'status') => {
    setLoading(true)
    try {
      const res = await fetch(`/api/admin/db-failover?action=${action}`, { cache: 'no-store' })
      const json = await res.json()
      if (!res.ok || !json.success) throw new Error(json.error || `HTTP ${res.status}`)
      setStatus(json.data || null)
      if (json.config) setConfig(json.config)
      setMessage('')
    } catch (e) {
      setMessage('加载失败：' + String((e as Error)?.message || e))
      setMessageTone('error')
    } finally {
      setLoading(false)
    }
  }, [])

  const loadBackupHistory = useCallback(async () => {
    try {
      const res = await fetch('/api/cron/db-backup?history=1', { cache: 'no-store' })
      const json = await res.json().catch(() => ({}))
      if (res.ok && json.success) {
        setBackupHistory(Array.isArray(json.history) ? json.history : [])
        setBackupError('')
      } else {
        setBackupError(json.error || `读取备份历史失败 (HTTP ${res.status})`)
      }
    } catch (e) {
      setBackupError('读取备份历史失败：' + String((e as Error)?.message || e))
    }
  }, [])

  const runBackupNow = useCallback(async () => {
    setBackupLoading(true)
    setBackupMessage('')
    setBackupError('')
    try {
      const res = await fetch('/api/cron/db-backup', { method: 'POST' })
      const json = await res.json().catch(() => ({}))
      if (Array.isArray(json.history)) setBackupHistory(json.history)
      if (!res.ok || !json.success) {
        throw new Error(json.error || json.data?.error || `备份失败 (HTTP ${res.status})`)
      }
      const rec: BackupRecord | undefined = json.data
      const mirror = rec?.standbyMirror
      const mirrorText = mirror
        ? mirror.ok
          ? `，已写入备用库 ${mirror.target || ''}`.trimEnd()
          : `，备用库副本失败：${mirror.error || '未知错误'}`
        : ''
      setBackupMessage(
        rec
          ? `备份成功：${rec.tableCount ?? 0} 张表 / ${rec.rowCount ?? 0} 行，${formatBytes(rec.sizeBytes)}，位置 ${rec.location || '-'}${mirrorText}`
          : '备份成功'
      )
      // 备份后刷新历史
      await loadBackupHistory()
    } catch (e) {
      setBackupError(String((e as Error)?.message || e))
      await loadBackupHistory()
    } finally {
      setBackupLoading(false)
    }
  }, [loadBackupHistory])

  useEffect(() => {
    load('status')
    loadBackupHistory()
  }, [load, loadBackupHistory])

  const post = useCallback(async (payload: Record<string, unknown>, okText: string) => {
    try {
      const res = await fetch('/api/admin/db-failover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const json = await res.json()
      if (json.data) setStatus(json.data)
      if (json.config) setConfig(json.config)
      if (!res.ok || !json.success) throw new Error(json.error || '操作失败')
      setMessage(okText)
      setMessageTone('info')
    } catch (e) {
      setMessage(String((e as Error)?.message || e))
      setMessageTone('error')
    }
  }, [])

  const switchTo = async (c: Candidate) => {
    if (loading || switchingId) return
    if (!window.confirm(`确认将「${c.name}」设为主库？配置会写回 Supabase，重启后保持。`)) return
    setSwitchingId(c.id)
    setLoading(true)
    await post({ action: 'switch', id: c.id }, `已将主库切换为「${c.name}」`)
    setSwitchingId(null)
    setLoading(false)
  }

  const reload = async () => {
    setLoading(true)
    await post({ action: 'reload' }, '已重新读取 Supabase 多库配置并完成探测')
    setLoading(false)
  }

  // 保存编辑后的配置（主从节点 + 运行参数）：后端校验通过后写入 Supabase 并立即生效
  const saveConfig = useCallback(async (payload: FailoverSavePayload): Promise<boolean> => {
    setSaving(true)
    setSaveError('')
    try {
      const res = await fetch('/api/admin/db-failover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'save', ...payload }),
      })
      const json = await res.json().catch(() => ({}))
      if (json.data) setStatus(json.data)
      if (json.config) setConfig(json.config)
      if (!res.ok || !json.success) throw new Error(json.error || `保存失败（HTTP ${res.status}）`)
      setEditing(false)
      setMessage('配置已保存并生效')
      setMessageTone('info')
      return true
    } catch (e) {
      setSaveError(String((e as Error)?.message || e))
      return false
    } finally {
      setSaving(false)
    }
  }, [])

  const enabledCandidates = (status?.candidates || []).filter((c) => c.enabled)
  const defaultTargetId =
    [config?.primary || '', status?.activeId || ''].find(
      (id) => id && enabledCandidates.some((c) => c.id === id)
    ) || ''
  const defaultSourceId = enabledCandidates.find((c) => c.id !== defaultTargetId)?.id || ''
  const mergeSourceValue = mergeSourceId || defaultSourceId
  const mergeTargetValue = mergeTargetId || defaultTargetId

  const runMergeAction = useCallback(
    async (action: 'preview' | 'merge') => {
      if (action === 'merge') {
        const src = enabledCandidates.find((c) => c.id === mergeSourceValue)
        const dst = enabledCandidates.find((c) => c.id === mergeTargetValue)
        const ok = window.confirm(
          `确认把「${src?.name || mergeSourceValue}」的用户行为记录合并到「${dst?.name || mergeTargetValue}」？重复执行不会重复计数。`
        )
        if (!ok) return
      }
      setMergeLoading(action)
      setMergeMessage('')
      setMergeError('')
      try {
        const res = await fetch('/api/admin/db-behavior-merge', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action,
            sourceId: mergeSourceValue,
            targetId: mergeTargetValue,
          }),
        })
        const json = await res.json().catch(() => ({}))
        if (!res.ok || !json.success) throw new Error(json.error || `合并请求失败（HTTP ${res.status}）`)
        const data = json.data as MergeResult
        setMergeResult(data)
        const t = data.totals
        if (action === 'preview') {
          setMergeMessage(
            t.pendingRows > 0
              ? `待合并 ${t.pendingRows} 条（新增 ${t.inserted} / 更新 ${t.updated}），使用次数 +${t.deltaUsed}，连接次数 +${t.deltaLinked}`
              : '没有待合并的新记录'
          )
        } else {
          setMergeMessage(
            `已合并：新增 ${t.inserted} 条，更新 ${t.updated} 条，使用次数 +${t.deltaUsed}，连接次数 +${t.deltaLinked}`
          )
        }
      } catch (e) {
        setMergeError(String((e as Error)?.message || e))
      } finally {
        setMergeLoading(null)
      }
    },
    [enabledCandidates, mergeSourceValue, mergeTargetValue]
  )

  const bootstrapTone =
    status?.bootstrap?.status === 'failed'
      ? 'bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300'
      : status?.bootstrap?.status === 'created'
        ? 'bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300'
        : 'bg-gray-50 text-gray-600 dark:bg-white/5 dark:text-gray-300'

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className={`inline-block h-2 w-2 rounded-full ${status?.isPrimaryActive ? 'bg-green-500' : 'bg-amber-500'}`} />
        <span className="font-medium">
          当前活跃：{status ? (status.isPrimaryActive ? '主库' : '备库') : '未知'}
          {status?.activeName ? `（${status.activeName}）` : ''}
        </span>
        {status && <span className="text-xs text-gray-500">· 自动切换 {status.switchCount} 次</span>}
      </div>

      {status && (
        <div className="text-[11px] leading-relaxed text-gray-500">
          配置存储：{status.configStorage}
          {status.configSource === 'supabase' ? (
            <span>
              {' '}· 当前来源：Supabase 数据库配置
              {status.configLoadVia ? `（读取通道：${status.configLoadVia === 'pg' ? '直连 PostgreSQL' : 'PostgREST'})` : ''}
            </span>
          ) : (
            <span className="text-amber-700"> · 当前来源：{SOURCE_LABEL[status.configSource] || status.configSource}</span>
          )}
          {status.configUpdatedAt && <span> · 更新于 {new Date(status.configUpdatedAt).toLocaleString('zh-CN')}</span>}
        </div>
      )}

      {status && status.configSource !== 'supabase' && status.configError && (
        <div className="rounded bg-amber-50 p-2 text-[11px] leading-relaxed text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
          读取 Supabase 多库配置失败：<span className="break-all font-mono">{status.configError}</span>
          <div className="mt-1">
            已临时使用环境变量兜底（只保留 Neon 等业务数据候选库；Supabase 仅用于 Auth/系统设置，不参与）。
            请确认环境变量 NEXT_PUBLIC_SUPABASE_URL 与 SUPABASE_SERVICE_KEY（或 ANON_KEY）可用，然后点击“重新读取配置”。
          </div>
        </div>
      )}

      {status && status.candidates.length === 1 && (
        <div className="rounded bg-amber-50 p-2 text-[11px] leading-relaxed text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
          当前仅启用 1 个业务数据候选库（无可用备库）：主库不可用时只能告警，无法自动切换。如需高可用，请启用或添加第二个业务数据库作为备库。
        </div>
      )}

      {status?.lastSwitchReason && (
        <div className="rounded bg-amber-50 p-2 text-xs text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
          最近切换：{status.lastSwitchReason}
          {status.lastSwitchAt ? `（${new Date(status.lastSwitchAt).toLocaleString('zh-CN')}）` : ''}
        </div>
      )}

      {status && status.bootstrap && status.bootstrap.status !== 'idle' && status.bootstrap.status !== 'skipped' && (
        <div className={`rounded p-2 text-[11px] leading-relaxed ${bootstrapTone}`}>
          Supabase 业务表初始化：
          {status.bootstrap.status === 'ok' && '业务表已存在，无需初始化'}
          {status.bootstrap.status === 'created' && `已自动创建 ${status.bootstrap.missingTables?.length || 0} 张缺失业务表并写入核心数据`}
          {status.bootstrap.status === 'failed' && (
            <>
              失败 —— {status.bootstrap.error || '未知错误'}
              <div className="mt-1">
                可稍后点击“立即探测全部”重试；若持续失败，请在 Supabase SQL Editor 粘贴执行
                scripts/sql/supabase-business-bootstrap.sql。
              </div>
            </>
          )}
        </div>
      )}

      {status?.candidates?.length ? (
        <div className="max-h-56 overflow-auto rounded border border-gray-200 dark:border-white/10">
          <table className="w-full text-left text-xs">
            <thead className="bg-gray-50 dark:bg-white/5 text-gray-600 dark:text-gray-300">
              <tr>
                <th className="px-2 py-1.5">角色</th>
                <th className="px-2 py-1.5">名称 / 端点</th>
                <th className="px-2 py-1.5">状态</th>
                <th className="px-2 py-1.5">操作</th>
              </tr>
            </thead>
            <tbody>
              {status.candidates.map((c) => (
                <tr key={c.id} className={c.index === status.activeIndex ? 'bg-blue-50/60 dark:bg-blue-500/10' : ''}>
                  <td className="px-2 py-1.5 whitespace-nowrap">
                    {c.role === 'primary' ? '主库' : '备库'}
                    {c.index === status.activeIndex && <span className="ml-1 text-blue-600">（活跃）</span>}
                  </td>
                  <td className="px-2 py-1.5">
                    <div className="font-medium">{c.name}</div>
                    <div className="font-mono text-[10px] text-gray-500">{c.host}</div>
                  </td>
                  <td className="px-2 py-1.5">
                    <span className={c.healthy ? 'text-green-600' : 'text-red-600'}>
                      {c.healthy ? '● 健康' : '● 不可用'}
                    </span>
                    {c.lastError && (
                      <div className="max-w-[260px] truncate text-[10px] text-gray-400" title={c.lastError}>
                        {c.lastError}
                      </div>
                    )}
                    {c.lastCheck && (
                      <div className="text-[10px] text-gray-400">
                        探测于 {new Date(c.lastCheck).toLocaleTimeString('zh-CN')}
                      </div>
                    )}
                  </td>
                  <td className="px-2 py-1.5 whitespace-nowrap">
                    {c.healthy && c.role !== 'primary' ? (
                      <button
                        type="button"
                        onClick={() => switchTo(c)}
                        disabled={loading || Boolean(switchingId)}
                        className="rounded border px-2 py-0.5 hover:bg-gray-100 disabled:opacity-50 dark:hover:bg-white/10"
                      >
                        {switchingId === c.id ? '切换中…' : '设为主库'}
                      </button>
                    ) : !c.healthy ? (
                      <span className="text-gray-400">不可用</span>
                    ) : (
                      <span className="text-gray-400">当前主库</span>
                    )}
                  </td>
                </tr>
              ))}
              {status.inactiveCandidates?.map((c) => (
                <tr key={c.id} className="text-gray-400">
                  <td className="px-2 py-1.5 whitespace-nowrap">已停用</td>
                  <td className="px-2 py-1.5">
                    <div>{c.name}</div>
                    <div className="font-mono text-[10px]">{c.host}</div>
                  </td>
                  <td className="px-2 py-1.5" colSpan={2}>
                    {c.note || '未启用，不参与故障转移'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="rounded bg-gray-50 p-3 text-xs text-gray-500 dark:bg-white/5">
          未读取到候选库配置。配置存放在 Supabase system_settings 表的 db_failover_config 项（可通过
          scripts/set-db-failover-config.mjs 写入），无需在 .env 中维护 DATABASE_URL / DATABASE_FALLBACK_URLS。
        </div>
      )}

      {config?.tuning && !editing && (
        <div className="text-[11px] leading-relaxed text-gray-500">
          运行参数：单次超时 {config.tuning.probeTimeoutMs}ms · 每轮探测 {config.tuning.probeMaxAttempts} 次 · 重试间隔 {config.tuning.probeRetryDelayMs}ms · 失败阈值 {config.tuning.failureThreshold} 轮 · 检查间隔 {Math.round(config.tuning.monitorIntervalMs / 1000)}s · 自动切换{config.tuning.autoFailover ? '开' : '关'} · 自动回切{config.tuning.autoFailback ? '开' : '关'}
        </div>
      )}

      {message && (
        <div className={`text-xs ${messageTone === 'error' ? 'text-red-600' : 'text-green-700'}`}>{message}</div>
      )}

      {editing && config && (
        <FailoverConfigEditor
          key={`${config.updatedAt || ''}-${config.candidates.map((c) => c.id).join(',')}`}
          config={config}
          saving={saving}
          error={saveError}
          onCancel={() => {
            setEditing(false)
            setSaveError('')
          }}
          onSave={saveConfig}
        />
      )}

      <div className="flex flex-wrap gap-2">
        {!editing && (
          <button
            type="button"
            onClick={() => {
              setSaveError('')
              setEditing(true)
            }}
            disabled={loading || !config}
            className="rounded bg-gray-900 px-3 py-1 text-xs text-white hover:bg-gray-800 disabled:opacity-50 dark:bg-white dark:text-gray-900 dark:hover:bg-gray-200"
          >
            编辑配置
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            setLoading(true)
            load('probe').finally(() => setLoading(false))
          }}
          disabled={loading || editing}
          className="rounded border px-3 py-1 text-xs hover:bg-gray-100 disabled:opacity-50 dark:hover:bg-white/10"
        >
          {loading ? '探测中…' : '立即探测全部'}
        </button>
        <button
          type="button"
          onClick={reload}
          disabled={loading || editing}
          className="rounded border px-3 py-1 text-xs hover:bg-gray-100 disabled:opacity-50 dark:hover:bg-white/10"
        >
          重新读取配置
        </button>
      </div>
      <div className="text-[11px] leading-relaxed text-gray-500">
        <span className="text-amber-700">Supabase 仅用于 Auth 与系统设置（含多库配置）存储，永久禁止作为业务数据主库/备库，不参与业务读写与切换。</span>
        {' '}主库配额超限（402）、断连或超时时自动切到健康备库，主库恢复后按下一次健康检查自动回切（默认每分钟）；业务 SQL 错误不会误触发切换。
        启用至少 2 个非 Supabase 的业务数据候选库时才能自动切换，仅 1 个时只能检测并推送告警。
        配置与主库选择均持久化在 Supabase，不依赖环境变量。主库不可用 / 自动切换 / 恢复回切时会通过系统设置的 Webhook 机器人推送告警。
      </div>

      {/* ---------------- 数据自动备份 ---------------- */}
      <div className="mt-4 border-t border-gray-200 pt-3 dark:border-white/10">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-xs font-medium">数据自动备份</div>
            <div className="text-[11px] text-gray-500">
              备份对象为当前活跃业务库（主库不可用时自动取健康备库）；面板自动任务每日首次调用时自动执行一次，同时把同一份快照写入独立备库，也可手动立即备份（默认保留最近 14 份）。
            </div>
          </div>
          <button
            type="button"
            onClick={runBackupNow}
            disabled={backupLoading}
            className="rounded border px-3 py-1 text-xs hover:bg-gray-100 disabled:opacity-50 dark:hover:bg-white/10"
          >
            {backupLoading ? '备份中…' : '立即备份'}
          </button>
        </div>

        {backupMessage && <div className="text-xs text-green-700">{backupMessage}</div>}
        {backupError && <div className="text-xs text-red-600">{backupError}</div>}

        {backupHistory.length > 0 ? (
          <div className="max-h-40 mt-2 overflow-auto rounded border border-gray-200 dark:border-white/10">
            <table className="w-full text-left text-[11px]">
              <thead className="bg-gray-50 text-gray-600 dark:bg-white/5 dark:text-gray-300">
                <tr>
                  <th className="px-2 py-1">时间</th>
                  <th className="px-2 py-1">触发</th>
                  <th className="px-2 py-1">状态</th>
                  <th className="px-2 py-1">表/行</th>
                  <th className="px-2 py-1">大小</th>
                  <th className="px-2 py-1">存储位置</th>
                  <th className="px-2 py-1">操作</th>
                </tr>
              </thead>
              <tbody>
                {backupHistory.slice(0, 8).map((b) => (
                  <tr key={b.id} className="border-t border-gray-100 dark:border-white/5">
                    <td className="px-2 py-1 whitespace-nowrap">{new Date(b.createdAt).toLocaleString('zh-CN')}</td>
                    <td className="px-2 py-1 whitespace-nowrap">{TRIGGER_LABEL[b.trigger] || b.trigger}</td>
                    <td className="px-2 py-1 whitespace-nowrap">
                      <span className={b.status === 'success' ? 'text-green-600' : 'text-red-600'}>
                        {b.status === 'success' ? '● 成功' : '● 失败'}
                      </span>
                      {b.error && (
                        <div className="max-w-[180px] truncate text-[10px] text-gray-400" title={b.error}>
                          {b.error}
                        </div>
                      )}
                    </td>
                    <td className="px-2 py-1 whitespace-nowrap">
                      {b.tableCount ?? '—'} / {b.rowCount ?? '—'}
                    </td>
                    <td className="px-2 py-1 whitespace-nowrap">{formatBytes(b.sizeBytes)}</td>
                    <td className="px-2 py-1">
                      <div className="max-w-[220px] truncate font-mono text-[10px] text-gray-500" title={b.location || ''}>
                        {b.location || (b.status === 'failed' ? '—' : '')}
                      </div>
                      {b.storage === 'backup-db' && (
                        <div className="text-[10px] text-emerald-600">
                          {/supabase/i.test(b.location || '')
                            ? 'Supabase 备份存储（仅存放快照，不参与业务读写）'
                            : '备库存储（与主库隔离）'}
                        </div>
                      )}
                      {b.storage === 'local' && (
                        <div className="text-[10px] text-amber-600">本地磁盘（非 Vercel 持久化，建议配置 SUPABASE_SERVICE_ROLE_KEY 使用云存储）</div>
                      )}
                      {b.standbyMirror && (
                        <div
                          className={`max-w-[220px] truncate text-[10px] ${b.standbyMirror.ok ? 'text-emerald-600' : 'text-amber-600'}`}
                          title={b.standbyMirror.error || b.standbyMirror.target || ''}
                        >
                          {b.standbyMirror.ok
                            ? `备库副本：${b.standbyMirror.target || '已写入'}`
                            : `备库副本失败：${b.standbyMirror.error || '未知错误'}`}
                        </div>
                      )}
                    </td>
                    <td className="px-2 py-1 whitespace-nowrap">
                      {b.status === 'success' ? (
                        <div className="flex items-center gap-2">
                          <a
                            href={`/api/admin/db-backup?action=download&id=${encodeURIComponent(b.id)}`}
                            className="text-blue-600 hover:underline"
                          >
                            下载
                          </a>
                          <button
                            type="button"
                            onClick={() => setRestoreTarget(b)}
                            className="text-red-600 hover:underline"
                          >
                            恢复
                          </button>
                        </div>
                      ) : (
                        <span className="text-gray-400">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="mt-2 rounded bg-gray-50 p-2 text-[11px] text-gray-500 dark:bg-white/5">
            暂无备份记录。点击「立即备份」即可生成第一份业务库快照；自动备份会随面板自动任务每日执行。
          </div>
        )}

        {restoreTarget && (
          <BackupRestoreDialog
            backup={restoreTarget}
            targets={(config?.candidates || []).filter((c) => c.enabled && c.database).map((c) => ({
              id: c.id,
              name: c.name,
              host: c.host,
              database: c.database,
            }))}
            onClose={() => setRestoreTarget(null)}
            onDone={(msg) => {
              setRestoreTarget(null)
              setBackupMessage(msg)
              setBackupError('')
              load('probe')
              loadBackupHistory()
            }}
          />
        )}
      </div>

      {/* ---------------- 用户行为数据合并 ---------------- */}
      <div className="mt-4 border-t border-gray-200 pt-3 dark:border-white/10">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-xs font-medium">用户行为数据合并</div>
            <div className="text-[11px] text-gray-500">
              把备用库在故障转移期间写入的软件使用、设备连接与行为汇总记录合并到主库；按设备与统计周期匹配，累加次数，重复执行不重复计数。
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => runMergeAction('preview')}
              disabled={mergeLoading !== null || enabledCandidates.length < 2}
              className="rounded border px-3 py-1 text-xs hover:bg-gray-100 disabled:opacity-50 dark:hover:bg-white/10"
            >
              {mergeLoading === 'preview' ? '检查中…' : '预览待合并'}
            </button>
            <button
              type="button"
              onClick={() => runMergeAction('merge')}
              disabled={mergeLoading !== null || enabledCandidates.length < 2}
              className="rounded bg-gray-900 px-3 py-1 text-xs text-white hover:bg-gray-800 disabled:opacity-50 dark:bg-white dark:text-gray-900 dark:hover:bg-gray-200"
            >
              {mergeLoading === 'merge' ? '合并中…' : '合并到主库'}
            </button>
          </div>
        </div>

        {enabledCandidates.length < 2 ? (
          <div className="rounded bg-gray-50 p-2 text-[11px] text-gray-500 dark:bg-white/5">
            当前只有 1 个已启用的业务数据库，没有可合并的备用库。
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <label className="flex items-center gap-1">
              来源库
              <select
                value={mergeSourceValue}
                onChange={(e) => setMergeSourceId(e.target.value)}
                className="rounded border px-1.5 py-0.5 text-[11px] dark:bg-transparent"
              >
                {enabledCandidates
                  .filter((c) => c.id !== mergeTargetValue)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </select>
            </label>
            <span className="text-gray-400">→</span>
            <label className="flex items-center gap-1">
              目标库
              <select
                value={mergeTargetValue}
                onChange={(e) => setMergeTargetId(e.target.value)}
                className="rounded border px-1.5 py-0.5 text-[11px] dark:bg-transparent"
              >
                {enabledCandidates
                  .filter((c) => c.id !== mergeSourceValue)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </select>
            </label>
          </div>
        )}

        {mergeMessage && <div className="mt-2 text-xs text-green-700">{mergeMessage}</div>}
        {mergeError && <div className="mt-2 text-xs text-red-600">{mergeError}</div>}

        {mergeResult && (
          <div className="mt-2 overflow-auto rounded border border-gray-200 dark:border-white/10">
            <table className="w-full text-left text-[11px]">
              <thead className="bg-gray-50 text-gray-600 dark:bg-white/5 dark:text-gray-300">
                <tr>
                  <th className="px-2 py-1">表</th>
                  <th className="px-2 py-1">源记录</th>
                  <th className="px-2 py-1">{mergeResult.dryRun ? '待合并' : '已处理'}</th>
                  <th className="px-2 py-1">新增</th>
                  <th className="px-2 py-1">更新</th>
                  <th className="px-2 py-1">跳过</th>
                  <th className="px-2 py-1">使用次数</th>
                  <th className="px-2 py-1">连接次数</th>
                </tr>
              </thead>
              <tbody>
                {mergeResult.tables.map((t) => (
                  <tr key={t.table} className="border-t border-gray-100 dark:border-white/5">
                    <td className="px-2 py-1 whitespace-nowrap">
                      {TABLE_LABEL[t.table] || t.table}
                      {t.notes.length > 0 && (
                        <div className="text-[10px] text-amber-600">{t.notes.join('；')}</div>
                      )}
                    </td>
                    <td className="px-2 py-1">{t.sourceRows}</td>
                    <td className="px-2 py-1">{t.pendingRows}</td>
                    <td className="px-2 py-1">{t.inserted}</td>
                    <td className="px-2 py-1">{t.updated}</td>
                    <td className="px-2 py-1">{t.skipped}</td>
                    <td className="px-2 py-1">{t.deltaUsed > 0 ? `+${t.deltaUsed}` : '—'}</td>
                    <td className="px-2 py-1">{t.deltaLinked > 0 ? `+${t.deltaLinked}` : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}
