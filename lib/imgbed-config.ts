/**
 * 图床（CloudFlare ImgBed）配置读取
 * 存储在 system_settings（category = 'imgbed'）：
 *   - imgbed_base_url      ：部署地址（上传端点为 {base}/upload）
 *   - imgbed_token         ：访问令牌
 *   - imgbed_default_folder：默认上传路径（目录前缀，各业务子目录置于其下）
 * 环境变量 IMGBED_TOKEN / IMGBED_DEFAULT_FOLDER 作为回退。仅供服务端使用。
 */

import { SupabaseSystemSettingsService } from './supabase-system-settings'
import { systemSettingsDb, systemSettings, ensureSystemSettingsTables, safeQuery } from './system-settings-db'
import { eq } from 'drizzle-orm'
import '@/lib/dev-proxy'

export interface ImgbedSettings {
  baseUrl: string
  token: string
  defaultFolder: string
}

export const IMGBED_DEFAULT_BASE_URL = 'https://cfbed.sanyue.de'

/** 规范化并拼接上传目录：去首尾斜杠、统一分隔符，忽略空段 */
export function joinUploadFolder(...parts: (string | undefined | null)[]): string {
  return parts
    .map((p) => (p || '').trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, ''))
    .filter(Boolean)
    .join('/')
}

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
    defaultFolder: joinUploadFolder(map.imgbed_default_folder || process.env.IMGBED_DEFAULT_FOLDER || ''),
  }
}
