/**
 * 数据库自动备份端点
 *
 * 鉴权与 /api/cron/keep-alive 一致（Cron Secret / API Key / Vercel Cron / 管理员会话）：
 *   - GET  /api/cron/db-backup              执行一次备份（可供外部定时任务调用）
 *   - GET  /api/cron/db-backup?history=1    仅查询备份历史与最近状态（管理面板使用，不执行备份）
 *   - POST /api/cron/db-backup              执行一次备份（管理面板「立即备份」按钮）
 *
 * 说明：备份的自动执行也可由 /api/cron/keep-alive 每日首次调用自动完成，无需单独调度本端点。
 */
import { NextRequest, NextResponse } from 'next/server'
import { verifyCronAuth } from '@/lib/cron-auth'
import { readBackupHistory, runDatabaseBackup } from '@/lib/db-backup'
import { handleOptions } from '@/lib/cors'
import { recordAutoTaskRun, triggerFromAuthType } from '@/lib/auto-task-history'

export const dynamic = 'force-dynamic'

const NO_STORE = { 'Cache-Control': 'private, no-store' }

export async function OPTIONS(request: NextRequest) {
  const origin = request.headers.get('Origin')
  const userAgent = request.headers.get('User-Agent')
  return handleOptions(origin, userAgent)
}

function backupSummary() {
  return {
    description: '备份内容为当前活跃业务库 public 下全部表结构与数据（JSON + gzip + sha256）；除首选存储外，同一份快照还会写入独立备库 public._lacs_db_backups 作为固定副本',
    storages: [
      'supabase-storage（推荐，需配置真正的 service_role 密钥 SUPABASE_SERVICE_ROLE_KEY）',
      '独立备库 public._lacs_db_backups 表（每日备份固定写入，无需额外密钥，与主库隔离存放）',
      'local:backups/auto（仅非 Vercel 自建部署）',
    ],
    retention: '默认保留最近 14 份（可通过 DB_BACKUP_KEEP 调整）',
    schedule: {
      recommended: '每日一次；可直接复用 /api/cron/keep-alive 的定时任务（每日首次调用会自动备份一次）',
      standalone: 'curl -sS "https://<你的域名>/api/cron/db-backup?token=YOUR_CRON_SECRET"',
      behaviorMerge: '用户行为统计合并：GET/POST /api/admin/db-behavior-merge（管理员鉴权）',
    },
  }
}

export async function GET(request: NextRequest) {
  const auth = await verifyCronAuth(request)
  if (!auth.authorized) {
    return NextResponse.json(
      { success: false, error: auth.error || '未授权访问', code: 401 },
      { status: 401, headers: NO_STORE }
    )
  }

  try {
    // 仅查询历史
    if (request.nextUrl.searchParams.get('history') === '1') {
      const history = await readBackupHistory()
      return NextResponse.json(
        {
          success: true,
          history,
          last: history[0] || null,
          authType: auth.authType,
          guide: backupSummary(),
        },
        { headers: NO_STORE }
      )
    }

    // 执行一次备份
    const record = await runDatabaseBackup({ trigger: 'cron' })
    // 独立定时备份同样记录到「面板自动任务」历史，后台页面可看到自动运行记录
    await recordAutoTaskRun({
      at: record.createdAt,
      durationMs: record.durationMs ?? 0,
      success: record.status === 'success',
      task: 'db-backup',
      trigger: triggerFromAuthType(auth.authType),
      authType: auth.authType,
      backupRan: true,
      backupStatus: record.status,
      error: record.error,
    })
    const history = await readBackupHistory()
    return NextResponse.json(
      {
        success: record.status === 'success',
        data: record,
        last: record,
        history: history.slice(0, 10),
        authType: auth.authType,
        guide: backupSummary(),
        ...(record.status === 'success' ? {} : { error: record.error }),
        ...(auth.notice ? { notice: auth.notice } : {}),
      },
      { status: record.status === 'success' ? 200 : 500, headers: NO_STORE }
    )
  } catch (error: any) {
    console.error('[CRON_DB_BACKUP] 执行异常:', error)
    return NextResponse.json(
      { success: false, error: error?.message || '备份任务执行异常', code: 500 },
      { status: 500, headers: NO_STORE }
    )
  }
}

export async function POST(request: NextRequest) {
  const auth = await verifyCronAuth(request)
  if (!auth.authorized) {
    return NextResponse.json(
      { success: false, error: auth.error || '未授权访问', code: 401 },
      { status: 401, headers: NO_STORE }
    )
  }
  try {
    const record = await runDatabaseBackup({ trigger: 'manual' })
    const history = await readBackupHistory()
    return NextResponse.json(
      {
        success: record.status === 'success',
        data: record,
        last: record,
        history: history.slice(0, 10),
        authType: auth.authType,
        ...(record.status === 'success' ? {} : { error: record.error }),
        ...(auth.notice ? { notice: auth.notice } : {}),
      },
      { status: record.status === 'success' ? 200 : 500, headers: NO_STORE }
    )
  } catch (error: any) {
    console.error('[CRON_DB_BACKUP] 执行异常:', error)
    return NextResponse.json(
      { success: false, error: error?.message || '备份任务执行异常', code: 500 },
      { status: 500, headers: NO_STORE }
    )
  }
}
