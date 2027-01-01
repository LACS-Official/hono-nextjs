/**
 * 图床（CloudFlare ImgBed）配置读取
 * 存储在 system_settings（category = 'imgbed'）：
 *   - imgbed_base_url ：部署地址（上传端点为 {base}/upload）
 *   - imgbed_token    ：访问令牌
 * 环境变量 IMGBED_TOKEN 作为回退。仅供服务端使用。
 */

import { SupabaseSystemSettingsService } from './supabase-system-settings'
import { systemSettingsDb, systemSettings, ensureSystemSettingsTables, safeQuery } from './system-settings-db'
import { eq } from 'drizzle-orm'
import '@/lib/dev-proxy'

export interface ImgbedSettings {
  baseUrl: string
  token: string
}

export const IMGBED_DEFAULT_BASE_URL = 'https://cfbed.sanyue.de'

export async function getImgbedSettings(): Promise<ImgbedSettings> {
  const map: Record<string, string> = {}

  try {
    const result = await SupabaseSystemSettingsService.getSettings({ category: 'imgbed', limit: 100 })
    for (const s of result.settings || []) {
      if (!s) continue
      map[s.key] = s.value || ''
    }
  } catch (err: any) {
    console.warn('[ImgBed] Supabase REST 读取图床设置失败，回退 SQL:', err?.message)
    await ensureSystemSettingsTables()
    const rows = await safeQuery(() =>
      systemSettingsDb.select().from(systemSettings).where(eq(systemSettings.category, 'imgbed'))
    )
    for (const row of rows) {
      map[row.key] = row.value || ''
    }
  }

  return {
    baseUrl: (map.imgbed_base_url || IMGBED_DEFAULT_BASE_URL).trim().replace(/\/+$/, ''),
    token: (map.imgbed_token || process.env.IMGBED_TOKEN || '').trim(),
  }
}
