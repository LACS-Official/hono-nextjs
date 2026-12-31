/**
 * 多数据库自动故障转移 - 状态查询 / 探测 / 切换主库 / 保存配置
 *
 * 配置存储：Supabase system_settings.db_failover_config（不再依赖环境变量）
 * GET   ?action=status|probe|config
 * POST  { action: 'probe' | 'reload' | 'switch', id?: string, index?: number }
 *       { action: 'save', primary?: string, candidates: [{ id, name?, url?, enabled?, note? }] }
 * 鉴权：管理员会话 或 服务端 API Key（X-API-Key）
 */

import { NextRequest, NextResponse } from 'next/server'
import { authenticateRequest, isAuthorizedAdmin } from '@/lib/auth'
import { validateApiKeyWithExpiration } from '@/lib/cors'
import {
  getFailoverConfigView,
  getFailoverStatus,
  getFailoverStatusEnsured,
  reloadFailoverConfig,
  runFailoverHealthCheck,
  switchPrimary,
  updateDbFailoverConfig,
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

function errorMessage(error: unknown): string {
  return String((error as Error)?.message || error).slice(0, 220)
}

export async function GET(request: NextRequest) {
  if (!(await authorize(request))) {
    return NextResponse.json({ error: 'UNAUTHENTICATED' }, { status: 401, headers: NO_STORE })
  }
  const action = request.nextUrl.searchParams.get('action')
  try {
    let status
    if (action === 'probe') {
      status = await runFailoverHealthCheck({ reload: true })
    } else {
      status = await getFailoverStatusEnsured()
    }
    return NextResponse.json(
      { success: true, data: status, config: getFailoverConfigView() },
      { headers: NO_STORE }
    )
  } catch (error) {
    return NextResponse.json(
      { success: false, error: errorMessage(error), data: getFailoverStatus(), config: getFailoverConfigView() },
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
    const action = String(body?.action || 'probe')

    if (action === 'switch') {
      const statusBefore = await getFailoverStatusEnsured()
      let id = typeof body?.id === 'string' ? body.id : ''
      if (!id && typeof body?.index === 'number') {
        id = statusBefore.candidates.find((c) => c.index === body.index)?.id || ''
      }
      if (!id) {
        return NextResponse.json(
          { success: false, error: '缺少目标候选库 id', data: statusBefore, config: getFailoverConfigView() },
          { status: 400, headers: NO_STORE }
        )
      }
      const result = await switchPrimary(id)
      return NextResponse.json(
        { success: result.ok, error: result.error, data: result.status, config: getFailoverConfigView() },
        { status: result.ok ? 200 : 409, headers: NO_STORE }
      )
    }

    if (action === 'reload') {
      const status = await reloadFailoverConfig()
      return NextResponse.json({ success: true, data: status, config: getFailoverConfigView() }, { headers: NO_STORE })
    }

    if (action === 'save') {
      if (body?.candidates !== undefined && !Array.isArray(body?.candidates)) {
        return NextResponse.json(
          { success: false, error: '候选库列表格式错误：candidates 必须为数组', data: getFailoverStatus(), config: getFailoverConfigView() },
          { status: 400, headers: NO_STORE }
        )
      }
      const status = await updateDbFailoverConfig({
        primary: typeof body?.primary === 'string' ? body.primary : undefined,
        candidates: Array.isArray(body?.candidates) ? body.candidates : [],
        tuning: body?.tuning && typeof body.tuning === 'object' ? body.tuning : undefined,
      })
      return NextResponse.json({ success: true, data: status, config: getFailoverConfigView() }, { headers: NO_STORE })
    }

    // 默认：立即探测全部候选库
    const status = await runFailoverHealthCheck({ reload: true })
    return NextResponse.json({ success: true, data: status, config: getFailoverConfigView() }, { headers: NO_STORE })
  } catch (error) {
    const isValidation = (error as Error)?.name === 'FailoverValidationError'
    return NextResponse.json(
      { success: false, error: errorMessage(error), data: getFailoverStatus(), config: getFailoverConfigView() },
      { status: isValidation ? 400 : 500, headers: NO_STORE }
    )
  }
}
