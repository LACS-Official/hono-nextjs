import { NextRequest, NextResponse } from 'next/server'
import {
  generateTOTPSecret,
  generateOtpauthUrl,
  generateQRCodeDataUrl,
  generateBackupCodes,
} from '@/lib/totp'
import { authenticateRequest, isAuthorizedAdmin } from '@/lib/auth'
import { getTwoFactorConfig, clear2FACache } from '@/lib/totp-service'
import { signToken } from '@/lib/security-token'

export const dynamic = 'force-dynamic'

const SETUP_TOKEN_PURPOSE = 'lacs-2fa-setup'
const SETUP_TOKEN_TTL_SECONDS = 10 * 60
const NO_STORE = { 'Cache-Control': 'private, no-store' }

export async function POST(request: NextRequest) {
  try {
    // 仅管理员可生成 2FA 绑定信息（密钥、二维码、备用码）
    const authResult = await authenticateRequest(request)
    if (!authResult.success || !authResult.user || !isAuthorizedAdmin(authResult.user)) {
      return NextResponse.json(
        { success: false, error: '未授权访问：需要管理员权限' },
        { status: 401, headers: NO_STORE }
      )
    }

    // 已启用状态下禁止重新生成绑定信息，避免会话劫持者静默替换绑定
    const currentConfig = await getTwoFactorConfig(true)
    if (currentConfig.enabled) {
      return NextResponse.json(
        { success: false, error: '2FA 已启用，如需重新绑定请先停用当前 2FA' },
        { status: 409, headers: NO_STORE }
      )
    }

    const accountEmail = authResult.user.email || 'admin@lacs.cc'
    const secret = generateTOTPSecret(20)
    const otpauthUrl = generateOtpauthUrl(secret, accountEmail, 'LACS Admin')
    const qrCodeDataUrl = await generateQRCodeDataUrl(otpauthUrl)
    const backupCodes = generateBackupCodes(8)

    // 服务端签发绑定令牌：客户端提交验证码时必须回传该令牌，
    // 服务端只接受自己生成的 secret / backupCodes，彻底杜绝“自选密钥覆盖绑定”。
    const setupToken = await signToken(
      SETUP_TOKEN_PURPOSE,
      { uid: authResult.user.id, secret, backupCodes },
      SETUP_TOKEN_TTL_SECONDS
    )

    return NextResponse.json(
      {
        success: true,
        secret,
        otpauthUrl,
        qrCodeDataUrl,
        backupCodes,
        setupToken,
        expiresInSeconds: SETUP_TOKEN_TTL_SECONDS,
      },
      { headers: NO_STORE }
    )
  } catch (error: any) {
    clear2FACache()
    console.error('[2FA Setup Error]:', error)
    return NextResponse.json(
      { success: false, error: error.message || '生成 2FA 绑定信息失败' },
      { status: 500, headers: NO_STORE }
    )
  }
}
