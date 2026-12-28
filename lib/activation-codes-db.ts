import '@/lib/dev-proxy'
import { drizzle } from 'drizzle-orm/node-postgres'
import { failoverPool } from './db-failover'
import * as activationCodesSchema from './activation-codes-schema'

/**
 * 激活码专用数据库连接
 * 复用多库故障转移连接池（候选库由 Supabase system_settings.db_failover_config 管理），
 * 不再单独读取 ACTIVATION_CODES_DATABASE_URL / DATABASE_URL 环境变量。
 */
export const activationCodesDb = drizzle(failoverPool, {
  schema: activationCodesSchema,
})

// 导出具体的表引用
export const { activationCodes } = activationCodesSchema

// 数据库健康检查函数
export async function checkActivationCodesDbHealth(): Promise<boolean> {
  try {
    await failoverPool.query('SELECT 1')
    return true
  } catch (error) {
    console.error('Activation codes database health check failed:', error)
    return false
  }
}

// 事务辅助函数
export async function withActivationCodeTransaction<T>(
  callback: (tx: any) => Promise<T>
): Promise<T> {
  return await activationCodesDb.transaction(callback)
}

// 批量操作辅助函数
export async function batchInsertActivationCodes<T extends Record<string, any>>(
  data: T[],
  batchSize: number = 100
) {
  const results: any[] = []

  for (let i = 0; i < data.length; i += batchSize) {
    const batch = data.slice(i, i + batchSize)
    const result = await activationCodesDb.insert(activationCodes).values(batch as any).returning()
    if (Array.isArray(result)) {
      results.push(...result)
    }
  }

  return results
}
