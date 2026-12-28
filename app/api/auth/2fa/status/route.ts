import { NextRequest, NextResponse } from 'next/server'
import { getTwoFactorConfig } from '@/lib/totp-service'
import { authenticateRequest, isAuthorizedAdmin } from '@/lib/auth'

export const dynamic = 'force-dynamic'
export const revalidate = 0

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0',
  Pragma: 'no-cache',
  Expires: '0',
}

export async function GET(request: NextRequest) {
  try {
    // 2FA 状态属于管理面信息，仅管理员会话可读
    const authResult = await authenticateRequest(request)
    if (!authResult.success || !authResult.user || !isAuthorizedAdmin(authResult.user)) {
      return NextResponse.json(
        { success: false, error: '未授权访问：需要管理员权限' },
        { status: 401, headers: NO_STORE_HEADERS }
      )
    }

    const config = await getTwoFactorConfig(true)
    return NextResponse.json(
      {
        success: true,
        enabled: config.enabled,
        bound: Boolean(config.secret),
        boundAt: config.boundAt,
        backupCodesCount: config.backupCodes ? config.backupCodes.length : 0,
      },
      { headers: NO_STORE_HEADERS }
    )
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || '获取 2FA 状态异常' },
      { status: 500, headers: NO_STORE_HEADERS }
    )
  }
}
