'use client'

/**
 * 多数据库自动故障转移监控面板（客户端组件）。
 * 展示主库/备库健康状态、当前活跃库、切换次数，支持立即探测与手动切换。
 */
import React, { useCallback, useEffect, useState } from 'react'

interface Candidate {
  role: 'primary' | 'fallback'
  index: number
  host: string
  database: string
  healthy: boolean
  failCount: number
  lastError: string | null
  lastCheck: string | null
}
interface Status {
  activeIndex: number
  activeHost: string
  isPrimaryActive: boolean
  switchCount: number
  lastSwitchAt: string | null
  lastSwitchReason: string | null
  candidates: Candidate[]
}

export default function DbFailoverPanel() {
  const [status, setStatus] = useState<Status | null>(null)
  const [loading, setLoading] = useState(false)
  const [message, setMessage] = useState('')

  const load = useCallback(async (action: 'status' | 'probe' = 'status') => {
    setLoading(true)
    try {
      const res = await fetch(`/api/admin/db-failover?action=${action}`, { cache: 'no-store' })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const json = await res.json()
      setStatus(json.data || null)
      setMessage('')
    } catch (e) {
      setMessage('加载失败：' + String((e as Error)?.message || e))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load('status')
  }, [load])

  const switchTo = async (index: number) => {
    setLoading(true)
    try {
      const res = await fetch('/api/admin/db-failover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'switch', index }),
      })
      const json = await res.json()
      if (json.data) setStatus(json.data)
      setMessage(json.success ? '已切换活跃库' : '切换失败')
    } catch (e) {
      setMessage('切换失败：' + String((e as Error)?.message || e))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 text-sm">
        <span className={`inline-block h-2 w-2 rounded-full ${status?.isPrimaryActive ? 'bg-green-500' : 'bg-amber-500'}`} />
        <span className="font-medium">
          当前活跃：{status ? (status.isPrimaryActive ? '主库' : `备库 #${status.activeIndex}`) : '未知'}
        </span>
        {status && <span className="text-xs text-gray-500">· 自动切换 {status.switchCount} 次</span>}
      </div>

      {status?.lastSwitchReason && (
        <div className="rounded bg-amber-50 p-2 text-xs text-amber-800">
          最近切换：{status.lastSwitchReason}
        </div>
      )}

      {status?.candidates?.length ? (
        <div className="max-h-48 overflow-auto rounded border border-gray-200 dark:border-white/10">
          <table className="w-full text-left text-xs">
            <thead className="bg-gray-50 dark:bg-white/5 text-gray-600 dark:text-gray-300">
              <tr>
                <th className="px-2 py-1.5">角色</th>
                <th className="px-2 py-1.5">端点</th>
                <th className="px-2 py-1.5">状态</th>
                <th className="px-2 py-1.5">操作</th>
              </tr>
            </thead>
            <tbody>
              {status.candidates.map((c) => (
                <tr key={c.index} className={c.index === status.activeIndex ? 'bg-blue-50/60 dark:bg-blue-500/10' : ''}>
                  <td className="px-2 py-1.5">{c.role === 'primary' ? '主库' : `备库 #${c.index}`}</td>
                  <td className="px-2 py-1.5 font-mono">{c.host}</td>
                  <td className="px-2 py-1.5">
                    <span className={c.healthy ? 'text-green-600' : 'text-red-600'}>
                      {c.healthy ? '● 健康' : '● 不可用'}
                    </span>
                    {c.lastError && <div className="text-[10px] text-gray-400 truncate max-w-[220px]">{c.lastError}</div>}
                  </td>
                  <td className="px-2 py-1.5">
                    {c.healthy && c.index !== status.activeIndex ? (
                      <button
                        type="button"
                        onClick={() => switchTo(c.index)}
                        disabled={loading}
                        className="rounded border px-2 py-0.5 hover:bg-gray-100 dark:hover:bg-white/10"
                      >
                        切到此库
                      </button>
                    ) : (
                      <span className="text-gray-400">{c.index === status.activeIndex ? '当前' : '-'}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="rounded bg-gray-50 p-3 text-xs text-gray-500">
          未配置备库。在 .env.local 设置 DATABASE_FALLBACK_URLS（逗号分隔）后重启生效。
        </div>
      )}

      {message && <div className="text-xs text-amber-700">{message}</div>}

      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => load('probe')}
          disabled={loading}
          className="rounded border px-3 py-1 text-xs hover:bg-gray-100 dark:hover:bg-white/10"
        >
          {loading ? '探测中…' : '立即探测全部'}
        </button>
      </div>
      <div className="text-[11px] text-gray-500">
        主库 402 配额超限或连接中断时自动切到健康备库，主库恢复后每分钟自动回切。业务 SQL 错误不会误触发切换。
      </div>
    </div>
  )
}
