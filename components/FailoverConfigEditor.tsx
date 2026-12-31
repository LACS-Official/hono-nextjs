'use client'

/**
 * 多数据库故障转移 - 配置编辑器
 * 可编辑：主库选择、候选库（主从节点：名称 / 连接串 / 启用 / 备注 / 增删）、
 * 运行参数（单次探测超时、每轮探测次数、重试间隔、失败阈值、健康检查间隔、自动切换/回切开关）。
 * 客户端先做与后端一致的校验，校验通过后由父组件提交 /api/admin/db-failover?action=save。
 */

import React, { useEffect, useMemo, useState } from 'react'
import {
  DEFAULT_FAILOVER_TUNING,
  FAILOVER_TUNING_LIMITS,
  NUMERIC_TUNING_KEYS,
  computeProbeRoundBudgetMs,
  validateFailoverTuning,
  type DbFailoverTuning,
  type NumericTuningKey,
} from '@/lib/db-failover-tuning'

export interface FailoverConfigCandidateView {
  id: string
  name: string
  host: string
  database: string
  urlMasked: string
  enabled: boolean
  note?: string
}

export interface FailoverConfigView {
  source: 'supabase' | 'env' | 'none'
  storage?: string
  updatedAt: string | null
  primary: string | null
  tuning?: DbFailoverTuning
  candidates: FailoverConfigCandidateView[]
}

export interface FailoverSavePayload {
  primary: string
  candidates: Array<{ id: string; name: string; url?: string; enabled: boolean; note?: string }>
  tuning: DbFailoverTuning
}

interface Props {
  config: FailoverConfigView
  saving: boolean
  error?: string
  onCancel: () => void
  onSave: (payload: FailoverSavePayload) => Promise<boolean>
}

interface Row {
  id: string
  name: string
  url: string
  enabled: boolean
  note: string
  isNew: boolean
  urlMasked: string
  host: string
}

const SUPABASE_HOST_RE = /(^|\.)supabase\.(com|co|in|net)$/i
function looksLikeSupabase(url: string): boolean {
  if (!url) return false
  try {
    return SUPABASE_HOST_RE.test(new URL(url).hostname)
  } catch {
    return false
  }
}

const inputCls =
  'w-full rounded border border-border bg-background px-2 py-1 text-xs text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-60'

const BOOLEAN_FIELDS: Array<{ key: 'autoFailover' | 'autoFailback'; label: string; hint: string }> = [
  { key: 'autoFailover', label: '自动切换备库', hint: '活跃库连续失败达到阈值时自动切到健康备库' },
  { key: 'autoFailback', label: '自动回切主库', hint: '主库恢复健康后自动切回主库' },
]

export default function FailoverConfigEditor({ config, saving, error, onCancel, onSave }: Props) {
  const [rows, setRows] = useState<Row[]>(() =>
    config.candidates.map((c) => ({
      id: c.id,
      name: c.name || c.id,
      url: '',
      enabled: c.enabled !== false,
      note: c.note || '',
      isNew: false,
      urlMasked: c.urlMasked,
      host: c.host,
    }))
  )
  const [primary, setPrimary] = useState(config.primary || '')
  const initialTuning = config.tuning || DEFAULT_FAILOVER_TUNING
  const [numeric, setNumeric] = useState<Record<NumericTuningKey, string>>(() => ({
    probeTimeoutMs: String(initialTuning.probeTimeoutMs),
    probeMaxAttempts: String(initialTuning.probeMaxAttempts),
    probeRetryDelayMs: String(initialTuning.probeRetryDelayMs),
    failureThreshold: String(initialTuning.failureThreshold),
    monitorIntervalMs: String(initialTuning.monitorIntervalMs),
  }))
  const [flags, setFlags] = useState<{ autoFailover: boolean; autoFailback: boolean }>({
    autoFailover: initialTuning.autoFailover !== false,
    autoFailback: initialTuning.autoFailback !== false,
  })
  const [errors, setErrors] = useState<string[]>([])

  // 可作为主库的候选：已启用、非 Supabase、连接串有效（新候选需已填写合法 URL）
  const selectablePrimaryIds = useMemo(
    () =>
      rows
        .filter((r) => {
          if (!r.enabled) return false
          if (r.isNew) return /^postgres(ql)?:\/\//i.test(r.url.trim()) && !looksLikeSupabase(r.url.trim())
          return true
        })
        .map((r) => r.id),
    [rows]
  )

  // 主库被停用/删除时自动指向第一个可用候选，避免提交非法主库
  useEffect(() => {
    if (!selectablePrimaryIds.includes(primary)) {
      setPrimary(selectablePrimaryIds[0] || '')
    }
  }, [selectablePrimaryIds, primary])

  const updateRow = (id: string, patch: Partial<Row>) => {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)))
  }

  const addRow = () => {
    const suffix = Math.random().toString(36).slice(2, 6)
    const id = `node-${suffix}`
    setRows((prev) => [
      ...prev,
      { id, name: '', url: '', enabled: true, note: '', isNew: true, urlMasked: '', host: '' },
    ])
  }

  const removeRow = (id: string) => {
    setRows((prev) => (prev.length <= 1 ? prev : prev.filter((r) => r.id !== id)))
  }

  const resetTuning = () => {
    setNumeric({
      probeTimeoutMs: String(DEFAULT_FAILOVER_TUNING.probeTimeoutMs),
      probeMaxAttempts: String(DEFAULT_FAILOVER_TUNING.probeMaxAttempts),
      probeRetryDelayMs: String(DEFAULT_FAILOVER_TUNING.probeRetryDelayMs),
      failureThreshold: String(DEFAULT_FAILOVER_TUNING.failureThreshold),
      monitorIntervalMs: String(DEFAULT_FAILOVER_TUNING.monitorIntervalMs),
    })
    setFlags({ autoFailover: true, autoFailback: true })
    setErrors([])
  }

  const collect = (): { payload: FailoverSavePayload | null; errors: string[] } => {
    const errs: string[] = []
    if (!rows.length) errs.push('至少保留一个候选库')

    for (const r of rows) {
      if (r.isNew) {
        const url = r.url.trim()
        if (!url) errs.push(`候选库「${r.name || r.id}」缺少连接串`)
        else if (!/^postgres(ql)?:\/\//i.test(url)) errs.push(`候选库「${r.name || r.id}」连接串必须以 postgres:// 或 postgresql:// 开头`)
      }
    }

    const enabledCount = rows.filter((r) => r.enabled && (r.isNew ? /^postgres(ql)?:\/\//i.test(r.url.trim()) && !looksLikeSupabase(r.url.trim()) : !looksLikeSupabase(r.urlMasked))).length
    if (enabledCount < 1) errs.push('至少启用一个非 Supabase 的业务数据候选库')

    if (!primary || !selectablePrimaryIds.includes(primary)) {
      errs.push('请选择一个已启用的候选库作为主库')
    }

    // 运行参数：与后端共用同一套校验规则
    const rawTuning: Record<string, unknown> = { ...flags }
    for (const key of NUMERIC_TUNING_KEYS) {
      const raw = numeric[key].trim()
      rawTuning[key] = raw === '' ? undefined : Number(raw)
    }
    const tuningCheck = validateFailoverTuning(rawTuning, initialTuning)
    // 未填写的数字字段沿用旧值，不应因「留空」报错，这里逐项给出更明确的提示
    for (const key of NUMERIC_TUNING_KEYS) {
      if (numeric[key].trim() === '') {
        const lim = FAILOVER_TUNING_LIMITS[key]
        errs.push(`${lim.label}不能为空`)
      }
    }
    for (const msg of tuningCheck.errors) {
      if (!errs.includes(msg)) errs.push(msg)
    }

    if (errs.length) return { payload: null, errors: errs }

    return {
      payload: {
        primary,
        candidates: rows.map((r) => ({
          id: r.id,
          name: r.name.trim() || r.id,
          ...(r.isNew || r.url.trim() ? { url: r.url.trim() } : {}),
          enabled: r.enabled,
          note: r.note.trim(),
        })),
        tuning: tuningCheck.tuning,
      },
      errors: [],
    }
  }

  const handleSave = async () => {
    const { payload, errors: errs } = collect()
    setErrors(errs)
    if (!payload) return
    await onSave(payload)
  }

  // 单轮最长探测耗时提示
  const previewBudget = (() => {
    const nums = NUMERIC_TUNING_KEYS.reduce(
      (acc, k) => ({ ...acc, [k]: Number(numeric[k]) || 0 }),
      {} as Record<NumericTuningKey, number>
    )
    return computeProbeRoundBudgetMs({
      probeMaxAttempts: nums.probeMaxAttempts || 1,
      probeTimeoutMs: nums.probeTimeoutMs || 0,
      probeRetryDelayMs: nums.probeRetryDelayMs || 0,
    })
  })()

  return (
    <div className="space-y-3 rounded border border-border bg-muted/20 p-3">
      <div className="flex items-center justify-between">
        <div className="text-xs font-medium">编辑故障转移配置</div>
        <div className="text-[11px] text-muted-foreground">保存后写入 Supabase 配置并立即生效</div>
      </div>

      {/* 候选库（主从节点） */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-[11px] font-medium text-muted-foreground">候选库（主从节点）</div>
          <div className="flex items-center gap-2">
            <label className="flex items-center gap-1 text-[11px] text-muted-foreground">
              主库
              <select
                value={primary}
                onChange={(e) => setPrimary(e.target.value)}
                disabled={!selectablePrimaryIds.length}
                className={`${inputCls} w-40`}
              >
                {!selectablePrimaryIds.length && <option value="">无可用候选</option>}
                {rows
                  .filter((r) => selectablePrimaryIds.includes(r.id))
                  .map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name || r.id}（{r.id}）
                    </option>
                  ))}
              </select>
            </label>
            <button
              type="button"
              onClick={addRow}
              disabled={rows.length >= 20}
              className="rounded border border-border px-2 py-1 text-[11px] hover:bg-muted disabled:opacity-50"
            >
              + 添加候选库
            </button>
          </div>
        </div>

        <div className="space-y-2">
          {rows.map((r) => {
            const newUrlInvalid = r.isNew && r.url.trim() !== '' && !/^postgres(ql)?:\/\//i.test(r.url.trim())
            const supabaseWarn = r.isNew && looksLikeSupabase(r.url.trim())
            return (
              <div key={r.id} className="rounded border border-border bg-background p-2">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="flex items-center gap-1 text-[11px] whitespace-nowrap">
                    <input
                      type="checkbox"
                      checked={r.enabled}
                      disabled={!r.isNew && looksLikeSupabase(r.urlMasked)}
                      onChange={(e) => updateRow(r.id, { enabled: e.target.checked })}
                    />
                    启用
                  </label>
                  <span className="font-mono text-[10px] text-muted-foreground" title={r.id}>
                    {r.id}
                  </span>
                  <input
                    value={r.name}
                    onChange={(e) => updateRow(r.id, { name: e.target.value })}
                    maxLength={60}
                    placeholder="显示名称"
                    className={`${inputCls} w-40`}
                  />
                  <input
                    value={r.note}
                    onChange={(e) => updateRow(r.id, { note: e.target.value })}
                    maxLength={200}
                    placeholder="备注（可选）"
                    className={`${inputCls} flex-1 min-w-[140px]`}
                  />
                  {rows.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeRow(r.id)}
                      className="rounded border border-red-300 px-2 py-1 text-[11px] text-red-600 hover:bg-red-50 dark:border-red-800 dark:hover:bg-red-500/10"
                    >
                      删除
                    </button>
                  )}
                </div>
                <div className="mt-1.5">
                  <input
                    value={r.url}
                    onChange={(e) => updateRow(r.id, { url: e.target.value })}
                    placeholder={r.isNew ? 'postgres://user:password@host:5432/dbname' : `留空保持原连接串（${r.urlMasked}）`}
                    spellCheck={false}
                    autoComplete="off"
                    className={`${inputCls} font-mono ${newUrlInvalid || supabaseWarn ? 'border-red-400' : ''}`}
                  />
                  {r.isNew && r.url.trim() !== '' && !newUrlInvalid && !supabaseWarn && (
                    <div className="mt-0.5 text-[10px] text-muted-foreground">
                      主机：{(() => {
                        try {
                          return new URL(r.url.trim()).hostname
                        } catch {
                          return '—'
                        }
                      })()}
                    </div>
                  )}
                  {newUrlInvalid && <div className="mt-0.5 text-[10px] text-red-600">连接串必须以 postgres:// 或 postgresql:// 开头</div>}
                  {supabaseWarn && <div className="mt-0.5 text-[10px] text-amber-600">Supabase 仅用于 Auth/系统设置，禁止作为业务数据候选库（保存后会被强制停用）</div>}
                </div>
              </div>
            )
          })}
        </div>
      </div>

      {/* 运行参数 */}
      <div className="space-y-2 border-t border-border pt-2">
        <div className="flex items-center justify-between">
          <div className="text-[11px] font-medium text-muted-foreground">运行参数（超时 / 重试 / 切换阈值）</div>
          <button type="button" onClick={resetTuning} className="text-[11px] text-primary hover:underline">
            恢复默认参数
          </button>
        </div>
        <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-5">
          {NUMERIC_TUNING_KEYS.map((key) => {
            const lim = FAILOVER_TUNING_LIMITS[key]
            return (
              <label key={key} className="space-y-1">
                <span className="block text-[11px] text-muted-foreground">
                  {lim.label}（{lim.unit === 'ms' ? 'ms' : lim.unit}）
                </span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={lim.min}
                  max={lim.max}
                  step={1}
                  value={numeric[key]}
                  onChange={(e) => setNumeric((prev) => ({ ...prev, [key]: e.target.value }))}
                  className={`${inputCls} font-mono`}
                />
                <span className="block text-[10px] text-muted-foreground">
                  范围 {lim.min}–{lim.max}
                </span>
              </label>
            )
          })}
        </div>
        <div className="flex flex-wrap gap-x-5 gap-y-1.5">
          {BOOLEAN_FIELDS.map((f) => (
            <label key={f.key} className="flex items-start gap-1.5 text-[11px]">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={flags[f.key]}
                onChange={(e) => setFlags((prev) => ({ ...prev, [f.key]: e.target.checked }))}
              />
              <span>
                <span className="font-medium">{f.label}</span>
                <span className="ml-1 text-muted-foreground">— {f.hint}</span>
              </span>
            </label>
          ))}
        </div>
        <div className="text-[10px] text-muted-foreground">
          单轮最长探测耗时约 {previewBudget}ms（次数 × 超时 + 重试间隔），健康检查间隔需大于该值；失败阈值表示连续多少轮探测失败后才判定不可用并触发切换/告警（默认 1 轮，与原有行为一致）。
        </div>
      </div>

      {(errors.length > 0 || error) && (
        <div className="rounded bg-red-50 p-2 text-[11px] leading-relaxed text-red-700 dark:bg-red-500/10 dark:text-red-300">
          {errors.map((e, i) => (
            <div key={i}>· {e}</div>
          ))}
          {error && !errors.includes(error) && <div>· {error}</div>}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={handleSave}
          disabled={saving}
          className="rounded bg-primary px-3 py-1 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
        >
          {saving ? '保存并校验中…' : '保存并生效'}
        </button>
        <button
          type="button"
          onClick={onCancel}
          disabled={saving}
          className="rounded border border-border px-3 py-1 text-xs hover:bg-muted disabled:opacity-50"
        >
          取消
        </button>
      </div>
    </div>
  )
}
