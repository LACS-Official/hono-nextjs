/**
 * MCP 端点的管理面板总开关（存 system_settings，key = mcp_enabled）。
 *
 * 语义：
 * - 开关显式为 'false' → 端点关闭（503）
 * - 开关不存在或非 'false' → 视为开启（兼容未配置开关的存量环境）
 * - 数据库读取失败 → fail-closed，视为关闭
 *
 * 与环境变量的关系：
 * - MCP_READ_KEY 未配置 → 端点关闭（security.ts 的 isMcpEnabled）
 * - 两者都通过才放行。开关管「要不要开这项服务」，环境变量管「谁能接进来」。
 */

import { desc, eq } from 'drizzle-orm'
import { systemSettingsDb, systemSettings, safeQuery } from '@/lib/system-settings-db'

const CACHE_TTL_MS = 30_000

let cached: { value: boolean; expiresAt: number } | null = null

export async function isMcpSwitchEnabled(): Promise<boolean> {
  if (cached && cached.expiresAt > Date.now()) return cached.value

  let value = false
  try {
    const rows = await safeQuery(() =>
      systemSettingsDb
        .select({ value: systemSettings.value })
        .from(systemSettings)
        .where(eq(systemSettings.key, 'mcp_enabled'))
        .orderBy(desc(systemSettings.updatedAt))
        .limit(1)
    )
    const raw = rows[0]?.value
    // 行不存在 = 未配置开关 → 默认开启；显式 'false' 才关闭
    value = raw !== 'false'
  } catch (error) {
    console.warn('[MCP] 读取 mcp_enabled 开关失败，fail-closed 视为关闭:', (error as Error).message)
    value = false
  }

  cached = { value, expiresAt: Date.now() + CACHE_TTL_MS }
  return value
}

/** 供测试或设置变更后立即生效使用 */
export function invalidateMcpSwitchCache(): void {
  cached = null
}
