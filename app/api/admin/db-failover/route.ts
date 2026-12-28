/**
 * 多数据库自动故障转移 - 状态查询 / 探测 / 手动切换
 * GET  ?action=status|probe   查看各候选库状态 / 立即探测
 * POST { action: 'probe' | 'switch', index?: number }
 * 鉴权：管理员会话 或 服务端 API Key
 */

import { NextRequest, NextResponse } from 'next/server'
import { authenticateRequest, isAuthorizedAdmin } from '@/lib/auth'
import { validateApiKeyWithExpiration } from '@/lib/cors'
import {
  getFailoverStatus,
  runFailoverHealthCheck,
  setActiveCandidate,
} from '@/lib/db-failover'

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
  const action = request.nextUrl.searchParams.get('action')
  try {
    const status =
      action === 'probe' ? await runFailoverHealthCheck() : getFailoverStatus()
    return NextResponse.json({ success: true, data: status }, { headers: NO_STORE })
  } catch (error) {
    return NextResponse.json(
      { success: false, error: String((error as Error)?.message || error).slice(0, 200) },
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
    const action = body?.action || 'probe'
    const status =
      action === 'switch' && typeof body?.index === 'number'
        ? setActiveCandidate(body.index)
        : await runFailoverHealthCheck()
    return NextResponse.json({ success: true, data: status }, { headers: NO_STORE })
  } catch (error) {
    return NextResponse.json(
      { success: false, error: String((error as Error)?.message || error).slice(0, 200) },
      { status: 500, headers: NO_STORE }
    )
  }
}
