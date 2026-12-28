import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/utils/supabase/server'
import { TWO_FACTOR_COOKIE, twoFactorCookieOptions } from '@/lib/two-factor-gate'

// 标记为动态路由，避免静态生成
export const dynamic = 'force-dynamic'

export async function POST(_request: NextRequest) {
  try {
    const response = NextResponse.json({
      success: true,
      message: '已成功登出'
    })

    // 1) 清除服务端登录会话（如果调用方持有 Cookie 会话）
    try {
      const supabase = await createClient()
      await supabase.auth.signOut()
    } catch (e) {
      console.warn('[Logout] Supabase signOut 异常:', e)
    }

    // 2) 清除 2FA 通过凭证，防止旧 Cookie 在会话重建后被复用
    response.cookies.set(TWO_FACTOR_COOKIE, '', { ...twoFactorCookieOptions(0) })

    return response
  } catch (error) {
    console.error('Logout error:', error)
    return NextResponse.json({
      success: false,
      error: '登出失败'
    }, { status: 500 })
  }
}

// 支持 GET 请求用于简单的登出链接
export async function GET(request: NextRequest) {
  return POST(request)
}
