/**
 * 夸克归档配置：统一存放于系统设置数据库（system_settings，category = quark_sync）
 *
 * - API 端调度与 worker 执行参数全部从数据库读取，不再依赖服务器环境变量
 * - 未配置的键使用代码内默认值，后台保存后立即生效
 * - 执行器 Token 仅用于 worker 调用 /api/cron/quark-sync 时的身份校验，不下发给未授权请求
 */

import { inArray } from 'drizzle-orm'
import {
  systemSettingsDb,
  systemSettings,
  ensureSystemSettingsTables,
  safeQuery,
} from '@/lib/system-settings-db'
import { SupabaseSystemSettingsService } from '@/lib/supabase-system-settings'

export const QUARK_SYNC_CATEGORY = 'quark_sync'

export const QUARK_KEYS = {
  repos: 'quark_sync_repos',
  folderPrefix: 'quark_sync_folder_prefix',
  cliPath: 'quark_cli_path',
  rootFid: 'quark_root_fid',
  downloadDir: 'quark_download_dir',
  pollMinutes: 'quark_poll_interval_minutes',
  shareTitlePrefix: 'quark_share_title_prefix',
  sessionInput: 'quark_session_input',
  targetFolder: 'quark_target_folder',
  workerToken: 'quark_worker_token',
} as const

export const QUARK_DEFAULTS: Record<string, string> = {
  [QUARK_KEYS.repos]: '',
  [QUARK_KEYS.folderPrefix]: '',
  [QUARK_KEYS.cliPath]: '',
  [QUARK_KEYS.rootFid]: '0',
  [QUARK_KEYS.downloadDir]: '/tmp/admt-quark-sync',
  [QUARK_KEYS.pollMinutes]: '10',
  [QUARK_KEYS.shareTitlePrefix]: 'ADMT',
  [QUARK_KEYS.sessionInput]: '自动归档 ADMT 安装包',
  // 归档目标目录：以 / 分隔的网盘路径（从根目录算起）。留空时退回 shareTitlePrefix/版本。
  [QUARK_KEYS.targetFolder]: '',
  [QUARK_KEYS.workerToken]: '',
}

/** 读取全部夸克归档配置（优先 Supabase REST，失败回退 SQL） */
export async function loadQuarkSyncSettings(): Promise<Record<string, string>> {
  const result = { ...QUARK_DEFAULTS }

  try {
    const { settings } = await SupabaseSystemSettingsService.getSettings({
      category: QUARK_SYNC_CATEGORY,
      limit: 100,
    })
    for (const item of settings || []) {
      if (item?.key && item.value != null) result[item.key] = String(item.value)
    }
    return result
  } catch (err: any) {
    console.warn('[QUARK_CONFIG] Supabase REST 读取失败，回退 SQL:', err?.message || err)
  }

  try {
    await ensureSystemSettingsTables()
    const rows = await safeQuery(() =>
      systemSettingsDb
        .select({ key: systemSettings.key, value: systemSettings.value })
        .from(systemSettings)
        .where(inArray(systemSettings.key, Object.keys(QUARK_DEFAULTS)))
    )
    for (const row of rows || []) {
      if (row.value != null) result[row.key] = String(row.value)
    }
  } catch (err: any) {
    console.warn('[QUARK_CONFIG] SQL 读取失败，使用默认配置:', err?.message || err)
  }

  return result
}

/** 下发给 worker 的非敏感执行参数 */
export async function getQuarkWorkerConfig() {
  const settings = await loadQuarkSyncSettings()
  const pollMinutes = Math.max(1, Number(settings[QUARK_KEYS.pollMinutes]) || 10)
  return {
    cliPath: settings[QUARK_KEYS.cliPath] || '',
    rootFid: settings[QUARK_KEYS.rootFid] || '0',
    downloadDir: settings[QUARK_KEYS.downloadDir] || QUARK_DEFAULTS[QUARK_KEYS.downloadDir],
    pollIntervalMs: pollMinutes * 60 * 1000,
    shareTitlePrefix: settings[QUARK_KEYS.shareTitlePrefix] || 'ADMT',
    sessionInput: settings[QUARK_KEYS.sessionInput] || QUARK_DEFAULTS[QUARK_KEYS.sessionInput],
    targetFolder: (settings[QUARK_KEYS.targetFolder] || '').trim(),
  }
}

/** worker 请求鉴权用的执行器 Token；未配置时返回空串 */
export async function getQuarkWorkerToken(): Promise<string> {
  const settings = await loadQuarkSyncSettings()
  return (settings[QUARK_KEYS.workerToken] || '').trim()
}
