/**
 * Neon Realtime 服务端能力签发（server-only，禁止在客户端组件导入）。
 * 依据 Neon agent skill（neon-realtime）的 raw SQL + createRealtime() 无 adapter 模式：
 * 保留项目现有 drizzle-orm 0.44，不引入需要 drizzle-orm>=0.45 的 @neon/realtime-drizzle。
 */
import { createRealtime, rawSql } from '@neon/realtime/server'
import type { SealedLiveQuery } from '@neon/realtime/client'

/** 实时订阅的软件行结构（与 rawSql SELECT 列一一对应） */
export interface LiveSoftwareRow {
  id: number
  name: string
  current_version: string
  view_count: number
  is_active: boolean
  updated_at: string
}

/** 从 DATABASE_URL 提取数据库名，供 createRealtime 的 db 参数使用 */
function getDatabaseName(): string {
  const url = process.env.DATABASE_URL || ''
  const match = url.match(/\/([^/?]+)(?:\?|$)/)
  return match ? decodeURIComponent(match[1]) : 'neondb'
}

let cachedRealtime: ReturnType<typeof createRealtime> | undefined

/** 懒创建，避免 next build 在无运行时 secret 时导入模块报错 */
export function getRealtime() {
  if (!cachedRealtime) {
    const secret = process.env.NEON_REALTIME_SECRET
    if (!secret) {
      throw new Error('NEON_REALTIME_SECRET is required for Neon Realtime')
    }
    cachedRealtime = createRealtime({
      secret,
      db: getDatabaseName(),
      debugMode: process.env.NODE_ENV === 'development',
    })
  }
  return cachedRealtime
}

/**
 * 只读、确定性 live query：任何对软件表的写入都会推送变更批次。
 * 注意：rawSql 必须是单条 SELECT，不含分号，不调用 now()/gen_random_uuid() 等非确定性函数。
 */
export function softwareLiveQuery() {
  return rawSql<LiveSoftwareRow>(
    'SELECT id, name, current_version, view_count, is_active, updated_at FROM software ORDER BY id LIMIT 100'
  )
}

/** 签发短期 sealed query（bearer capability，需在鉴权端点返回） */
export async function sealSoftwareLiveQuery(): Promise<SealedLiveQuery<LiveSoftwareRow>> {
  return getRealtime().seal({ query: softwareLiveQuery() })
}

/** 浏览器可用的 Realtime URL（非机密，可公开） */
export function getRealtimeUrl(): string {
  return process.env.NEXT_PUBLIC_NEON_REALTIME_URL || process.env.NEON_REALTIME_URL || ''
}
