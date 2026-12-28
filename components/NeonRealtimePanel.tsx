'use client'

/**
 * Neon Realtime 实时订阅面板（客户端组件）。
 * 通过受鉴权的 /api/realtime/seal 获取 sealed query，再用 @neon/realtime-react
 * 订阅 software 表的实时变更，验证 Neon Realtime 服务端到端可用。
 */
import React, { useCallback, useEffect, useState } from 'react'
import { createRealtimeClient, type SealedLiveQuery } from '@neon/realtime/client'
import { RealtimeProvider, useLiveQuery } from '@neon/realtime-react'
import type { LiveSoftwareRow } from '@/lib/neon-realtime'

interface SealResponse {
  sealedQuery: SealedLiveQuery<LiveSoftwareRow>
  url: string
}

type ViewState =
  | { phase: 'loading' }
  | { phase: 'idle'; message: string }
  | { phase: 'ready'; url: string; sealedQuery: SealedLiveQuery<LiveSoftwareRow>; client: ReturnType<typeof createRealtimeClient> }

function LiveSoftwareList({
  sealedQuery,
  refreshQuery,
}: {
  sealedQuery: SealedLiveQuery<LiveSoftwareRow>
  refreshQuery: () => Promise<SealedLiveQuery<LiveSoftwareRow>>
}) {
  const { data, status, error } = useLiveQuery(sealedQuery, { refreshQuery })
  const rows = data ?? []

  const statusLabel: Record<string, string> = {
    connecting: '连接中',
    live: '实时同步中',
    ready: '已就绪',
    error: '连接异常',
    expired: '凭证过期',
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 text-sm">
        <span className={`inline-block h-2 w-2 rounded-full ${status === 'error' ? 'bg-red-500' : 'bg-green-500'}`} />
        <span className="font-medium">状态：{statusLabel[String(status)] || String(status)}</span>
        <span className="text-gray-500">· 实时软件数：{rows.length}</span>
      </div>
      {status === 'error' && error && (
        <div className="rounded bg-red-50 p-2 text-xs text-red-700">实时订阅错误：{String(error.message || error)}</div>
      )}
      {rows.length === 0 ? (
        <div className="rounded bg-gray-50 p-3 text-xs text-gray-500">
          当前业务库 software 表暂无数据；向该表写入记录后此处会自动实时更新（无需刷新页面）。
        </div>
      ) : (
        <div className="max-h-48 overflow-auto rounded border border-gray-200">
          <table className="w-full text-left text-xs">
            <thead className="bg-gray-50 text-gray-600">
              <tr>
                <th className="px-2 py-1.5">ID</th>
                <th className="px-2 py-1.5">软件名称</th>
                <th className="px-2 py-1.5">版本</th>
                <th className="px-2 py-1.5">访问量</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-t border-gray-100">
                  <td className="px-2 py-1.5">{row.id}</td>
                  <td className="px-2 py-1.5">{row.name}</td>
                  <td className="px-2 py-1.5">{row.current_version}</td>
                  <td className="px-2 py-1.5">{String(row.view_count)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

export default function NeonRealtimePanel() {
  const [state, setState] = useState<ViewState>({ phase: 'loading' })

  const fetchSeal = useCallback(async (): Promise<SealResponse> => {
    const res = await fetch('/api/realtime/seal', { method: 'POST', cache: 'no-store' })
    if (!res.ok) {
      const body = await res.json().catch(() => ({}))
      throw new Error(body.error || `HTTP ${res.status}`)
    }
    return res.json()
  }, [])

  useEffect(() => {
    let cancelled = false
    fetchSeal()
      .then(({ sealedQuery, url }) => {
        if (cancelled) return
        if (!url) {
          setState({ phase: 'idle', message: '未配置 NEON_REALTIME_URL' })
          return
        }
        const client = createRealtimeClient({ url })
        setState({ phase: 'ready', url, sealedQuery, client })
      })
      .catch((err) => {
        if (cancelled) return
        setState({ phase: 'idle', message: `获取实时凭证失败：${err instanceof Error ? err.message : String(err)}` })
      })
    return () => {
      cancelled = true
    }
  }, [fetchSeal])

  const refreshQuery = useCallback(() => fetchSeal().then((r) => r.sealedQuery), [fetchSeal])

  return (
    <div className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-sm font-semibold text-gray-900">Neon Realtime 实时订阅</h3>
        <span className="text-xs text-gray-400">software 表 live query</span>
      </div>
      {state.phase === 'loading' && <p className="text-xs text-gray-500">正在初始化实时订阅…</p>}
      {state.phase === 'idle' && <p className="text-xs text-amber-700">{state.message}</p>}
      {state.phase === 'ready' && (
        <RealtimeProvider client={state.client}>
          <LiveSoftwareList sealedQuery={state.sealedQuery} refreshQuery={refreshQuery} />
        </RealtimeProvider>
      )}
    </div>
  )
}
