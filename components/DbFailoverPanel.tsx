'use client'

/**
 * 多数据库自动故障转移监控面板（客户端组件）。
 * 候选库（主库/备库）与主库选择保存在 Supabase system_settings.db_failover_config，
 * 不再依赖环境变量；支持立即探测、重新读取配置、把一个健康备库设为主库（写回 Supabase）。
 */
import React, { useCallback, useEffect, useState } from 'react'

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
  bootstrap: BootstrapState
  candidates: Candidate[]
  inactiveCandidates: Array<{ id: string; name: string; host: string; database: string; note?: string }>
}

const SOURCE_LABEL: Record<string, string> = {
  supabase: 'Supabase 数据库配置',
  env: '环境变量兜底（尚未写入 Supabase 配置）',
  none: '未加载',
}

export default function DbFailoverPanel() {
  const [status, setStatus] = useState<Status | null>(null)
  const [loading, setLoading] = useState(false)
  const [switchingId, setSwitchingId] = useState<string | null>(null)
  const [message, setMessage] = useState('')
  const [messageTone, setMessageTone] = useState<'info' | 'error'>('info')

  const load = useCallback(async (action: 'status' | 'probe' = 'status') => {
    setLoading(true)
    try {
      const res = await fetch(`/api/admin/db-failover?action=${action}`, { cache: 'no-store' })
      const json = await res.json()
      if (!res.ok || !json.success) throw new Error(json.error || `HTTP ${res.status}`)
      setStatus(json.data || null)
      setMessage('')
    } catch (e) {
      setMessage('加载失败：' + String((e as Error)?.message || e))
      setMessageTone('error')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load('status')
  }, [load])

  const post = useCallback(async (payload: Record<string, unknown>, okText: string) => {
    try {
      const res = await fetch('/api/admin/db-failover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const json = await res.json()
      if (json.data) setStatus(json.data)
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
          {status.configSource !== 'supabase' && (
            <span className="text-amber-700"> · 当前来源：{SOURCE_LABEL[status.configSource] || status.configSource}</span>
          )}
          {status.configUpdatedAt && <span> · 更新于 {new Date(status.configUpdatedAt).toLocaleString('zh-CN')}</span>}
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

      {message && (
        <div className={`text-xs ${messageTone === 'error' ? 'text-red-600' : 'text-green-700'}`}>{message}</div>
      )}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => {
            setLoading(true)
            load('probe').finally(() => setLoading(false))
          }}
          disabled={loading}
          className="rounded border px-3 py-1 text-xs hover:bg-gray-100 disabled:opacity-50 dark:hover:bg-white/10"
        >
          {loading ? '探测中…' : '立即探测全部'}
        </button>
        <button
          type="button"
          onClick={reload}
          disabled={loading}
          className="rounded border px-3 py-1 text-xs hover:bg-gray-100 disabled:opacity-50 dark:hover:bg-white/10"
        >
          重新读取配置
        </button>
      </div>
      <div className="text-[11px] leading-relaxed text-gray-500">
        主库配额超限（402）、断连或超时时自动切到健康备库，主库恢复后每分钟自动回切；业务 SQL 错误不会误触发切换。
        主库为 Supabase 时，首次接入会自动创建缺失的业务表。配置与主库选择均持久化在 Supabase，不依赖环境变量。
      </div>
    </div>
  )
}
