/**
 * 面板自动任务：执行历史 / 立即执行（仅管理员）
 * GET  → { success, data: 最近 30 次执行记录, latest }
 * POST { action: 'run' } → 以当前管理员身份执行一次面板自动任务（不暴露 CRON_SECRET）
 */

import { NextRequest, NextResponse } from 'next/server'
import { authenticateRequest, isAuthorizedAdmin } from '@/lib/auth'
import { validateApiKeyWithExpiration } from '@/lib/cors'
import { readSystemSettingRow } from '@/lib/db-failover-config'

export const dynamic = 'force-dynamic'

const NO_STORE = { 'Cache-Control': 'private, no-store' }
const HISTORY_KEY = 'panel_auto_task_history'
const LATEST_KEY = 'panel_auto_task'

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

async function readJsonSetting(key: string): Promise<any> {
  try {
    const { row } = await readSystemSettingRow(key)
    let raw = (row as any)?.value
    if (typeof raw === 'string' && raw.trim()) raw = JSON.parse(raw)
    return raw ?? null
  } catch {
    return null
  }
}

async function loadSnapshot() {
  const history = await readJsonSetting(HISTORY_KEY)
  const latest = await readJsonSetting(LATEST_KEY)
  return {
    history: Array.isArray(history) ? history.slice(0, 30) : [],
    latest: latest && typeof latest === 'object' ? latest : null,
  }
}

export async function GET(request: NextRequest) {
  if (!(await authorize(request))) {
    return NextResponse.json({ error: 'UNAUTHENTICATED' }, { status: 401, headers: NO_STORE })
  }
  try {
    return NextResponse.json({ success: true, ...(await loadSnapshot()) }, { headers: NO_STORE })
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
    const body = await request.json().catch(() => ({}))
    if (String(body?.action || '') !== 'run') {
      return NextResponse.json({ success: false, error: '不支持的操作' }, { status: 400, headers: NO_STORE })
    }
    // 复用面板自动任务端点：请求携带当前管理员会话，由 verifyCronAuth 的 admin_session 分支鉴权，不下发 CRON_SECRET
    const { GET: runAutoTask } = await import('@/app/api/cron/keep-alive/route')
    const res = await runAutoTask(request)
    const payload = await res.json().catch(() => ({}))
    const snapshot = await loadSnapshot()
    return NextResponse.json(
      {
        success: Boolean(payload?.success),
        error: payload?.error,
        run: payload,
        ...snapshot,
      },
      { status: res.status, headers: NO_STORE }
    )
  } catch (error) {
    return NextResponse.json(
      { success: false, error: String((error as Error)?.message || error).slice(0, 220) },
      { status: 500, headers: NO_STORE }
    )
  }
}
