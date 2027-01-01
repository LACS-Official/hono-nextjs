/**
 * 面板自动任务执行记录（最近一次 + 最近 30 次历史）。
 *
 * 写入位置：Supabase system_settings 的 panel_auto_task 与 panel_auto_task_history。
 * 调用方：
 *   - /api/cron/keep-alive（定时任务触发或管理员立即执行）
 *   - /api/cron/db-backup（独立的定时备份任务）
 */

import { readSystemSettingRow, upsertSystemSettingRow } from './db-failover-config'

export const AUTO_TASK_LATEST_KEY = 'panel_auto_task'
export const AUTO_TASK_LATEST_ID = 'panel_auto_task'
export const AUTO_TASK_HISTORY_KEY = 'panel_auto_task_history'
export const AUTO_TASK_HISTORY_ID = 'panel_auto_task_history'
export const AUTO_TASK_HISTORY_MAX = 30

export type AutoTaskTrigger = 'auto' | 'manual'
export type AutoTaskKind = 'panel' | 'db-backup'

export interface AutoTaskRunRecord {
  id?: string
  at: string
  durationMs: number
  success: boolean
  /** 任务类型：panel = 面板自动任务，db-backup = 数据库备份独立定时任务 */
  task?: AutoTaskKind
  /** 触发方式：auto = 定时任务 / 外部调度，manual = 管理员在后台触发 */
  trigger?: AutoTaskTrigger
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

/** 鉴权方式转触发方式：管理员会话为手动执行，其余（定时密钥 / API Key / Vercel Cron）为自动运行 */
export function triggerFromAuthType(authType?: string | null): AutoTaskTrigger {
  return authType === 'admin_session' ? 'manual' : 'auto'
}

/** 将本次执行结果写入最近一次记录，并追加到历史（失败不影响任务主流程） */
export async function recordAutoTaskRun(input: AutoTaskRunRecord): Promise<void> {
  const record: AutoTaskRunRecord = { ...input, task: input.task || 'panel' }
  try {
    const nowIso = new Date().toISOString()
    // 最近一次记录只反映面板自动任务（仪表板状态卡使用）；独立备份任务只追加历史
    if (record.task === 'panel') {
      await upsertSystemSettingRow({
        id: AUTO_TASK_LATEST_ID,
        category: 'system',
        key: AUTO_TASK_LATEST_KEY,
        value: JSON.stringify(record),
        description: '面板自动任务最近一次执行记录（由自动任务写入，仅用于状态展示）',
        type: 'json',
        is_secret: false,
        updated_at: nowIso,
        updated_by: 'panel-auto-task',
      })
    }

    let history: AutoTaskRunRecord[] = []
    try {
      const { row } = await readSystemSettingRow(AUTO_TASK_HISTORY_KEY)
      let raw = (row as any)?.value
      if (typeof raw === 'string' && raw.trim()) raw = JSON.parse(raw)
      if (Array.isArray(raw)) history = raw
    } catch {
      history = []
    }
    const entry: AutoTaskRunRecord = {
      ...record,
      id: record.id || `at_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    }
    const next = [entry, ...history].slice(0, AUTO_TASK_HISTORY_MAX)
    await upsertSystemSettingRow({
      id: AUTO_TASK_HISTORY_ID,
      category: 'system',
      key: AUTO_TASK_HISTORY_KEY,
      value: JSON.stringify(next),
      description: '面板自动任务执行历史（最近 30 次）',
      type: 'json',
      is_secret: false,
      updated_at: nowIso,
      updated_by: 'panel-auto-task',
    })
  } catch (err: any) {
    console.warn('[AUTO_TASK] 写入执行记录失败:', err?.message || err)
  }
}
