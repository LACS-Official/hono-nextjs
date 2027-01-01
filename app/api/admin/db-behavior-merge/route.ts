/**
 * 用户行为统计合并（仅管理员）
 *
 * GET  ?sourceId=&targetId=          只读预览：来源库 → 目标库的待合并记录统计
 * POST { action: 'preview' | 'merge', sourceId?, targetId? }
 *
 * 默认来源为未活跃的备用库，目标为当前活跃库；两个库都必须是已启用的业务候选库。
 * 合并幂等，可重复执行；写入在目标库单事务内完成。
 */

import { NextRequest, NextResponse } from 'next/server'
import { authenticateRequest, isAuthorizedAdmin } from '@/lib/auth'
import { validateApiKeyWithExpiration } from '@/lib/cors'
import {
  BehaviorMergeError,
  applyBehaviorMerge,
  previewBehaviorMerge,
} from '@/lib/behavior-merge'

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

function errorStatus(error: unknown): number {
  return error instanceof BehaviorMergeError || (error as Error)?.name === 'BehaviorMergeError' ? 400 : 500
}

export async function GET(request: NextRequest) {
  if (!(await authorize(request))) {
    return NextResponse.json({ error: 'UNAUTHENTICATED' }, { status: 401, headers: NO_STORE })
  }
  const sp = request.nextUrl.searchParams
  try {
    const data = await previewBehaviorMerge({
      sourceId: sp.get('sourceId') || undefined,
      targetId: sp.get('targetId') || undefined,
    })
    return NextResponse.json({ success: true, data }, { headers: NO_STORE })
  } catch (error) {
    return NextResponse.json(
      { success: false, error: errorMessage(error) },
      { status: errorStatus(error), headers: NO_STORE }
    )
  }
}

export async function POST(request: NextRequest) {
  if (!(await authorize(request))) {
    return NextResponse.json({ error: 'UNAUTHENTICATED' }, { status: 401, headers: NO_STORE })
  }
  try {
    const body = await request.json().catch(() => ({}))
    const action = String(body?.action || 'preview')
    const input = {
      sourceId: body?.sourceId ? String(body.sourceId) : undefined,
      targetId: body?.targetId ? String(body.targetId) : undefined,
    }
    if (action === 'preview') {
      const data = await previewBehaviorMerge(input)
      return NextResponse.json({ success: true, data }, { headers: NO_STORE })
    }
    if (action === 'merge') {
      const data = await applyBehaviorMerge(input)
      return NextResponse.json({ success: true, data }, { headers: NO_STORE })
    }
    return NextResponse.json(
      { success: false, error: `不支持的操作：${action || '(空)'}` },
      { status: 400, headers: NO_STORE }
    )
  } catch (error) {
    return NextResponse.json(
      { success: false, error: errorMessage(error) },
      { status: errorStatus(error), headers: NO_STORE }
    )
  }
}
