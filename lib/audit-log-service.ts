/**
 * 审计日志服务
 * 用于记录系统设置的变更审计日志，数据持久化到 Supabase 的 system_settings_audit_log 表。
 *
 * 双通道写入（与系统设置 API 保持一致）：
 *   1) Supabase PostgREST（HTTPS，稳定，优先）
 *   2) systemSettingsDb 直连 PostgreSQL（SYSTEM_SETTINGS_DATABASE_URL 指向 Supabase 时同库）
 *
 * 自动清理：cleanupExpiredAuditLogs() 删除超过 30 天的日志，由 /api/cron/keep-alive
 * （后台「面板自动任务」）每次调用时顺带执行。
 */

import { NextRequest } from 'next/server'
import { v4 as uuidv4 } from 'uuid'
import { lt } from 'drizzle-orm'
import { supabase } from './supabase-client'
import {
  systemSettingsDb,
  systemSettingsAuditLog,
  ensureSystemSettingsTables,
} from './system-settings-db'

export enum AuditAction {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LOGIN = 'login',
  LOGOUT = 'logout',
  ACCESS = 'access',
}

export interface AuditLogEntry {
  action: AuditAction
  resourceType: string
  resourceId: string
  userId: string
  details?: any
  request?: NextRequest
}

/** 审计日志保留天数（超过后由面板自动任务清理） */
export const AUDIT_LOG_RETENTION_DAYS = 30

function toStringValue(value: any): string | null {
  if (value === undefined || value === null) return null
  if (typeof value === 'string') return value
  try {
    return JSON.stringify(value)
  } catch {
    return String(value)
  }
}

function defaultReason(action: AuditAction): string | null {
  switch (action) {
    case AuditAction.CREATE:
      return '新增系统设置'
    case AuditAction.UPDATE:
      return '即时生效保存'
    case AuditAction.DELETE:
      return '删除系统设置'
    default:
      return null
  }
}

export class AuditLogService {
  /**
   * 记录审计日志到 Supabase system_settings_audit_log
   */
  static async log(entry: AuditLogEntry): Promise<void> {
    try {
      const details = entry.details || {}
      const row = {
        id: uuidv4(),
        setting_id: String(entry.resourceId || details.settingId || ''),
        action: String(entry.action),
        old_value: toStringValue(details.oldValue),
        new_value: toStringValue(details.newValue),
        reason: details.reason ?? defaultReason(entry.action),
        user_id: String(entry.userId || 'admin'),
        user_agent: entry.request?.headers.get('user-agent') || null,
        ip_address: this.getClientIP(entry.request) || null,
        timestamp: new Date().toISOString(),
      }

      // 1) 优先走 Supabase PostgREST 写入
      try {
        const { error } = await supabase
          .from('system_settings_audit_log')
          .insert(row)
        if (!error) return
        console.warn('[AuditLog] Supabase REST 写入失败，回退 SQL:', error.message)
      } catch (restErr: any) {
        console.warn('[AuditLog] Supabase REST 写入异常，回退 SQL:', restErr?.message || restErr)
      }

      // 2) 回退：直连 PostgreSQL（SYSTEM_SETTINGS_DATABASE_URL）
      await ensureSystemSettingsTables()
      await systemSettingsDb.insert(systemSettingsAuditLog).values({
        id: row.id,
        settingId: row.setting_id,
        action: row.action,
        oldValue: row.old_value,
        newValue: row.new_value,
        reason: row.reason,
        userId: row.user_id,
        userAgent: row.user_agent,
        ipAddress: row.ip_address,
        timestamp: new Date(row.timestamp),
      })
    } catch (error) {
      console.error('记录审计日志失败:', error)
    }
  }

  /**
   * 清理超过保留天数（默认 30 天）的审计日志
   * 由面板自动任务（/api/cron/keep-alive）调用
   */
  static async cleanupExpiredAuditLogs(retentionDays = AUDIT_LOG_RETENTION_DAYS): Promise<{
    ok: boolean
    deleted: number
    retentionDays: number
    cutoff: string
    via?: 'rest' | 'sql'
    error?: string
  }> {
    const days = Math.max(1, Number(retentionDays) || AUDIT_LOG_RETENTION_DAYS)
    const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000)
    const cutoffIso = cutoff.toISOString()

    // 1) Supabase PostgREST 删除
    try {
      const { data, error } = await supabase
        .from('system_settings_audit_log')
        .delete()
        .lt('timestamp', cutoffIso)
        .select('id')
      if (!error) {
        return {
          ok: true,
          deleted: Array.isArray(data) ? data.length : 0,
          retentionDays: days,
          cutoff: cutoffIso,
          via: 'rest',
        }
      }
      console.warn('[AuditLog] Supabase REST 清理失败，回退 SQL:', error.message)
    } catch (restErr: any) {
      console.warn('[AuditLog] Supabase REST 清理异常，回退 SQL:', restErr?.message || restErr)
    }

    // 2) 回退：直连 PostgreSQL 删除
    try {
      await ensureSystemSettingsTables()
      const deletedRows = await systemSettingsDb
        .delete(systemSettingsAuditLog)
        .where(lt(systemSettingsAuditLog.timestamp, cutoff))
        .returning({ id: systemSettingsAuditLog.id })
      return {
        ok: true,
        deleted: deletedRows.length,
        retentionDays: days,
        cutoff: cutoffIso,
        via: 'sql',
      }
    } catch (sqlErr: any) {
      return {
        ok: false,
        deleted: 0,
        retentionDays: days,
        cutoff: cutoffIso,
        error: sqlErr?.message || String(sqlErr),
      }
    }
  }

  /**
   * 获取客户端IP地址
   */
  private static getClientIP(request?: NextRequest): string | undefined {
    if (!request) return undefined

    // 尝试从各种头部获取真实IP
    const forwardedFor = request.headers.get('x-forwarded-for')
    if (forwardedFor) {
      return forwardedFor.split(',')[0].trim()
    }

    const realIP = request.headers.get('x-real-ip')
    if (realIP) {
      return realIP
    }

    const clientIP = request.headers.get('x-client-ip')
    if (clientIP) {
      return clientIP
    }

    // 如果没有找到，返回undefined
    return undefined
  }
}
