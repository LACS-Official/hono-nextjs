'use client'

/**
 * 备份恢复确认弹窗：选择目标候选库、输入目标库名确认后提交恢复。
 * 恢复前服务端会自动对目标库做一次快照，快照失败则中止。
 */
import React, { useEffect, useState } from 'react'

export interface RestoreTarget {
  id: string
  name: string
  host: string
  database: string
}

interface Props {
  backup: { id: string; createdAt: string; rowCount?: number; sizeBytes?: number }
  targets: RestoreTarget[]
  onClose: () => void
  onDone: (message: string) => void
}

export default function BackupRestoreDialog({ backup, targets, onClose, onDone }: Props) {
  const defaultTarget =
    targets.find((t) => t.database === (backup as { sourceDatabase?: string }).sourceDatabase) || targets[0]
  const [targetId, setTargetId] = useState(defaultTarget?.id || '')
  const [confirmName, setConfirmName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const target = targets.find((t) => t.id === targetId)

  useEffect(() => {
    setConfirmName('')
    setError('')
  }, [targetId])

  const matched = Boolean(target && confirmName.trim() === target.database)

  const submit = async () => {
    if (!target || !matched || busy) return
    setBusy(true)
    setError('')
    try {
      const res = await fetch('/api/admin/db-backup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'restore',
          backupId: backup.id,
          targetId: target.id,
          confirmName: confirmName.trim(),
        }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok || !json.success) throw new Error(json.error || `恢复失败（HTTP ${res.status}）`)
      const d = json.data || {}
      const warn = Array.isArray(d.warnings) && d.warnings.length ? `；提示 ${d.warnings.length} 条` : ''
      onDone(
        `已恢复到 ${target.name}（库 ${d.target?.database || target.database}）：${d.restoredTables?.length ?? 0} 张表 / ${d.restoredRows ?? 0} 行` +
          `${d.skippedTables?.length ? `，跳过 ${d.skippedTables.length} 张目标库不存在的表` : ''}${warn}`
      )
    } catch (e) {
      setError(String((e as Error)?.message || e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-md rounded-lg border border-gray-200 bg-white p-4 text-xs shadow-xl dark:border-white/10 dark:bg-neutral-900">
        <div className="text-sm font-medium">恢复备份到候选库</div>
        <div className="mt-1 text-[11px] text-gray-500">
          备份时间 {new Date(backup.createdAt).toLocaleString('zh-CN')}，{backup.rowCount ?? '—'} 行。恢复会先清空目标库中与备份同名的表再写入。
        </div>

        {!targets.length ? (
          <div className="mt-3 rounded bg-amber-50 p-2 text-[11px] text-amber-700 dark:bg-amber-950/30">
            没有已启用的非 Supabase 候选库可作为恢复目标。
          </div>
        ) : (
          <>
            <label className="mt-3 block text-[11px] text-gray-600 dark:text-gray-300">目标库</label>
            <select
              value={targetId}
              onChange={(e) => setTargetId(e.target.value)}
              disabled={busy}
              className="mt-1 w-full rounded border border-gray-300 bg-white px-2 py-1.5 text-xs dark:border-white/15 dark:bg-neutral-800"
            >
              {targets.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}（{t.host} / {t.database}）
                </option>
              ))}
            </select>

            <div className="mt-3 rounded bg-amber-50 p-2 text-[11px] leading-relaxed text-amber-700 dark:bg-amber-950/30">
              恢复前会自动对目标库做一次快照并记录到备份历史；确认操作会覆盖目标库现有数据。请输入目标库名
              <span className="mx-1 font-mono font-semibold">{target?.database}</span>
              以确认。
            </div>

            <input
              value={confirmName}
              onChange={(e) => setConfirmName(e.target.value)}
              disabled={busy}
              placeholder={`输入 ${target?.database || '库名'} 确认`}
              className="mt-2 w-full rounded border border-gray-300 bg-white px-2 py-1.5 font-mono text-xs dark:border-white/15 dark:bg-neutral-800"
            />

            {error && <div className="mt-2 rounded bg-red-50 p-2 text-[11px] text-red-600 dark:bg-red-950/30">{error}</div>}

            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                disabled={busy}
                className="rounded border px-3 py-1 text-xs hover:bg-gray-100 disabled:opacity-50 dark:hover:bg-white/10"
              >
                取消
              </button>
              <button
                type="button"
                onClick={submit}
                disabled={busy || !matched}
                className="rounded bg-red-600 px-3 py-1 text-xs text-white hover:bg-red-700 disabled:opacity-40"
              >
                {busy ? '恢复中…' : '确认恢复'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
