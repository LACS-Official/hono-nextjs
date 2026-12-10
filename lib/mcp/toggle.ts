/**
 * MCP 运行时配置：总开关与访问密钥全部从 system_settings 读取，不再依赖环境变量。
 *
 * 数据库键（category = mcp / security）：
 * - mcp_enabled：显式 'false' 才关闭；缺行视为开启（兼容存量环境）
 * - mcp_read_key：只读 Key，支持英文逗号分隔多个便于轮换
 * - mcp_write_key：写 Key，同样支持多个
 *
 * 语义：
 * - 任一 Key 未配置都不影响端点本身，但对应权限不可用；两者都缺 → 端点 503。
 * - 数据库读取失败 → fail-closed：视为关闭且无任何 Key。
 * - 30 秒内存缓存，避免每个请求打数据库；设置变更后最多 30 秒全实例生效。
 */

import { desc, eq, inArray } from 'drizzle-orm'
import { systemSettingsDb, systemSettings, safeQuery } from '@/lib/system-settings-db'

const CACHE_TTL_MS = 30_000
const CONFIG_KEYS = ['mcp_enabled', 'mcp_read_key', 'mcp_write_key'] as const

export interface McpRuntimeConfig {
  switchEnabled: boolean
  readKeys: string[]
  writeKeys: string[]
}

let cached: { value: McpRuntimeConfig; expiresAt: number } | null = null

const splitKeys = (raw?: string | null): string[] =>
  (raw || '')
    .split(',')
    .map((k) => k.trim())
    .filter((k) => k.length >= 16)

export async function getMcpRuntimeConfig(): Promise<McpRuntimeConfig> {
  if (cached && cached.expiresAt > Date.now()) return cached.value

  let value: McpRuntimeConfig = { switchEnabled: false, readKeys: [], writeKeys: [] }
  try {
    const rows = await safeQuery(() =>
      systemSettingsDb
        .select({ key: systemSettings.key, value: systemSettings.value })
        .from(systemSettings)
        .where(inArray(systemSettings.key, [...CONFIG_KEYS]))
        .orderBy(desc(systemSettings.updatedAt))
    )
    const find = (key: (typeof CONFIG_KEYS)[number]) =>
      rows.find((r: { key: string; value: string | null }) => r.key === key)?.value
    value = {
      // 缺行 = 未配置开关 → 默认开启；显式 'false' 才关闭
      switchEnabled: find('mcp_enabled') !== 'false',
      readKeys: splitKeys(find('mcp_read_key')),
      writeKeys: splitKeys(find('mcp_write_key')),
    }
  } catch (error) {
    console.warn('[MCP] 读取运行时配置失败，fail-closed 视为关闭:', (error as Error).message)
  }

  cached = { value, expiresAt: Date.now() + CACHE_TTL_MS }
  return value
}

/** 供设置变更后立即生效使用（跨实例仍需等缓存过期） */
export function invalidateMcpSwitchCache(): void {
  cached = null
}
