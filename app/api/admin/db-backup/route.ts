/**
 * 数据库备份：列表 / 下载 / 恢复到指定候选库（仅管理员）
 *
 * GET  ?action=history                     备份历史 + 可恢复目标库
 * GET  ?action=download&id=<备份ID>        下载备份压缩包（.json.gz）
 * POST { action: 'restore', backupId, targetId, confirmName }
 * 鉴权：管理员会话 或 服务端 API Key（X-API-Key）
 */

import { NextRequest, NextResponse } from 'next/server'
import { authenticateRequest, isAuthorizedAdmin } from '@/lib/auth'
import { validateApiKeyWithExpiration } from '@/lib/cors'
import { getFailoverConfigView } from '@/lib/db-failover'
import {
  BackupValidationError,
  getBackupBytes,
  readBackupHistory,
  restoreBackupToCandidate,
} from '@/lib/db-backup'

export const dynamic = 'force-dynamic'

const NO_STORE = { 'Cache-Control': 'private, no-store' }

async function authorize(request: NextRequest): Promise<boolean> {
  try {
    const auth = await authenticateRequest(request)
    if (auth.success && auth.user && isAuthorizedAdmin(auth.user)) return true
  } catch {
    /* fallthrough */
  }
  try {
    return validateApiKeyWithExpiration(request).isValid
  } catch {
    return false
  }
}

function errorMessage(error: unknown): string {
  return String((error as Error)?.message || error).slice(0, 300)
}

export async function GET(request: NextRequest) {
  if (!(await authorize(request))) {
    return NextResponse.json({ error: 'UNAUTHENTICATED' }, { status: 401, headers: NO_STORE })
  }
  const action = request.nextUrl.searchParams.get('action') || 'history'

  try {
    if (action === 'download') {
      const id = (request.nextUrl.searchParams.get('id') || '').trim()
      if (!id) {
        return NextResponse.json({ success: false, error: '缺少备份 ID' }, { status: 400, headers: NO_STORE })
      }
      const history = await readBackupHistory()
      const record = history.find((h) => h.id === id)
      if (!record) {
        return NextResponse.json({ success: false, error: '备份记录不存在' }, { status: 404, headers: NO_STORE })
      }
      if (record.status !== 'success') {
        return NextResponse.json({ success: false, error: '该记录不是成功备份，无法下载' }, { status: 400, headers: NO_STORE })
      }
      const { filename, data } = await getBackupBytes(record)
      return new NextResponse(Buffer.from(data) as any, {
        status: 200,
        headers: {
          'Content-Type': 'application/gzip',
          'Content-Disposition': `attachment; filename="${filename}"`,
          'Content-Length': String(data.byteLength),
          ...NO_STORE,
        },
      })
    }

    const history = await readBackupHistory()
    const config = getFailoverConfigView()
    const targets = (config.candidates || [])
      .filter((c) => c.enabled && c.database)
      .map((c) => ({ id: c.id, name: c.name, host: c.host, database: c.database }))
    return NextResponse.json({ success: true, data: history, targets }, { headers: NO_STORE })
  } catch (error) {
    return NextResponse.json({ success: false, error: errorMessage(error) }, { status: 500, headers: NO_STORE })
  }
}

export async function POST(request: NextRequest) {
  if (!(await authorize(request))) {
    return NextResponse.json({ error: 'UNAUTHENTICATED' }, { status: 401, headers: NO_STORE })
  }
  try {
    const body = await request.json().catch(() => ({}))
    const action = String(body?.action || '')
    if (action !== 'restore') {
      return NextResponse.json({ success: false, error: `不支持的操作：${action || '(空)'}` }, { status: 400, headers: NO_STORE })
    }
    const result = await restoreBackupToCandidate({
      backupId: String(body?.backupId || ''),
      targetId: String(body?.targetId || ''),
      confirmName: String(body?.confirmName || ''),
    })
    return NextResponse.json({ success: true, data: result }, { headers: NO_STORE })
  } catch (error) {
    const isValidation =
      error instanceof BackupValidationError || (error as Error)?.name === 'BackupValidationError'
    return NextResponse.json(
      { success: false, error: errorMessage(error) },
      { status: isValidation ? 400 : 500, headers: NO_STORE }
    )
  }
}
