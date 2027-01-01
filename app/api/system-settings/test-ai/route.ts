/**
 * AI 连接测试
 * POST /api/system-settings/test-ai
 * body 可选：{ apiKey?, baseUrl?, model? } —— 传入则用传入值测试（保存前测试），
 * 未传则读取已保存的 AI 设置。失败返回明确中文错误。
 */

import { NextRequest, NextResponse } from 'next/server'
import { authenticateRequest, isAuthorizedAdmin } from '@/lib/auth'
import { handleOptions } from '@/lib/cors'
import { getAiSettings, testAiConnection, type AiSettings } from '@/lib/ai-service'

export const dynamic = 'force-dynamic'

export async function OPTIONS(request: NextRequest) {
  const origin = request.headers.get('Origin')
  const userAgent = request.headers.get('User-Agent')
  return handleOptions(origin, userAgent)
}

export async function POST(request: NextRequest) {
  const authResult = await authenticateRequest(request)
  if (!authResult.success || !authResult.user || !isAuthorizedAdmin(authResult.user)) {
    return NextResponse.json(
      { success: false, error: authResult.error || '未授权访问：需要管理员权限' },
      { status: 401 }
    )
  }

  let override: Partial<AiSettings> = {}
  try {
    const body = await request.json()
    override = {
      ...(body?.apiKey ? { apiKey: String(body.apiKey).trim() } : {}),
      ...(body?.baseUrl ? { baseUrl: String(body.baseUrl).trim() } : {}),
      ...(body?.model ? { model: String(body.model).trim() } : {}),
    }
  } catch {
    override = {}
  }

  const saved = await getAiSettings()
  const settings: AiSettings = {
    apiKey: override.apiKey ?? saved.apiKey,
    baseUrl: override.baseUrl ?? saved.baseUrl,
    model: override.model ?? saved.model,
  }

  try {
    const latency = await testAiConnection(settings)
    return NextResponse.json({
      success: true,
      data: { latencyMs: latency, model: settings.model, baseUrl: settings.baseUrl },
    })
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err?.message || 'AI 连接测试失败' }, { status: 400 })
  }
}
