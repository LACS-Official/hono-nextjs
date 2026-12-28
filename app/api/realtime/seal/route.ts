/**
 * Neon Realtime sealed query 签发端点。
 * 受管理员会话或 API Key 保护；sealed query 是 bearer token，禁止缓存。
 */
import { NextRequest, NextResponse } from 'next/server'
import { authenticateRequest, isAuthorizedAdmin } from '@/lib/auth'
import { validateApiKeyWithExpiration } from '@/lib/cors'
import { getRealtimeUrl, sealSoftwareLiveQuery } from '@/lib/neon-realtime'

const NO_STORE = { 'Cache-Control': 'private, no-store' }

export async function POST(request: NextRequest) {
  // 1) 管理员会话鉴权
  let authorized = false
  try {
    const auth = await authenticateRequest(request)
    authorized = Boolean(auth.success && auth.user && isAuthorizedAdmin(auth.user))
  } catch {
    authorized = false
  }

  // 2) 服务端 API Key 鉴权（供受信任客户端/服务端调用）
  if (!authorized) {
    try {
      authorized = validateApiKeyWithExpiration(request).isValid
    } catch {
      authorized = false
    }
  }

  if (!authorized) {
    return NextResponse.json({ error: 'UNAUTHENTICATED' }, { status: 401, headers: NO_STORE })
  }

  try {
    const [sealedQuery, url] = await Promise.all([sealSoftwareLiveQuery(), Promise.resolve(getRealtimeUrl())])
    return NextResponse.json({ sealedQuery, url }, { headers: NO_STORE })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return NextResponse.json(
      { error: 'SEAL_FAILED', message: message.slice(0, 200) },
      { status: 500, headers: NO_STORE }
    )
  }
}
