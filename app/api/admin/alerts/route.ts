/**
 * 告警中心：最近告警记录 + 通道状态 + 手动重发（仅管理员）
 * GET  → { success, data: AlertLogEntry[], channels: AlertChannelsView }
 * POST { action: 'resend', id } → 重发一条告警
 */

import { NextRequest, NextResponse } from 'next/server'
import { authenticateRequest, isAuthorizedAdmin } from '@/lib/auth'
import { validateApiKeyWithExpiration } from '@/lib/cors'
import { getAlertChannelsView, readAlertLog, resendAlert } from '@/lib/alert-center'
import { initSystemConfigFromDb } from '@/lib/system-config-sync'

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

export async function GET(request: NextRequest) {
  if (!(await authorize(request))) {
    return NextResponse.json({ error: 'UNAUTHENTICATED' }, { status: 401, headers: NO_STORE })
  }
  try {
    await initSystemConfigFromDb().catch(() => {})
    const log = await readAlertLog()
    return NextResponse.json(
      { success: true, data: log, channels: getAlertChannelsView() },
      { headers: NO_STORE }
    )
  } catch (error) {
    return NextResponse.json(
      { success: false, error: String((error as Error)?.message || error).slice(0, 220) },
      { status: 500, headers: NO_STORE }
    )
  }
}

export async function POST(request: NextRequest) {
  if (!(await authorize(request))) {
    return NextResponse.json({ error: 'UNAUTHENTICATED' }, { status: 401, headers: NO_STORE })
  }
  try {
    await initSystemConfigFromDb().catch(() => {})
    const body = await request.json().catch(() => ({}))
    const action = String(body?.action || '')
    if (action !== 'resend') {
      return NextResponse.json(
        { success: false, error: `不支持的操作：${action || '(空)'}` },
        { status: 400, headers: NO_STORE }
      )
    }
    const id = String(body?.id || '').trim()
    if (!id) {
      return NextResponse.json({ success: false, error: '缺少告警记录 ID' }, { status: 400, headers: NO_STORE })
    }
    const result = await resendAlert(id)
    const log = await readAlertLog()
    return NextResponse.json(
      {
        success: true,
        data: log,
        channels: getAlertChannelsView(),
        resend: { ok: result.ok, error: result.error || null },
      },
      { headers: NO_STORE }
    )
  } catch (error) {
    return NextResponse.json(
      { success: false, error: String((error as Error)?.message || error).slice(0, 220) },
      { status: 500, headers: NO_STORE }
    )
  }
}
