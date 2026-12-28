import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import {
  ENTRANCE_COOKIE,
  ENTRANCE_TTL_SECONDS,
  createEntrancePassToken,
  getSecurityEntranceConfig,
  isEntranceCodeMatch,
  isEntrancePassTokenValid,
} from '@/lib/security-entrance'
import {
  TWO_FACTOR_COOKIE,
  isTwoFactorEnabled,
  verifyTwoFactorSessionToken,
} from '@/lib/two-factor-gate'

export async function updateSession(request: NextRequest) {
  const pathname = request.nextUrl.pathname
  const isProtectedPath = pathname.startsWith('/admin') || pathname.startsWith('/protected')
  const entranceQuery = request.nextUrl.searchParams.get('entrance')

  // 1) 安全入口：URL 中的入口码仅用于换发 httpOnly 签名 Cookie，随后 302 去掉查询串，
  //    避免入口码残留在浏览器历史、Referer 或服务端访问日志中。
  let entranceEnabled = false
  let entrancePassOk = true
  const needsEntranceCheck =
    Boolean(entranceQuery) ||
    isProtectedPath ||
    pathname.startsWith('/login') ||
    pathname.startsWith('/auth/login')

  if (needsEntranceCheck) {
    try {
      const config = await getSecurityEntranceConfig()
      entranceEnabled = config.enabled && Boolean(config.code)
      if (entranceEnabled) {
        if (entranceQuery && (await isEntranceCodeMatch(entranceQuery, config.code))) {
          const token = await createEntrancePassToken(config.code)
          const cleanUrl = request.nextUrl.clone()
          cleanUrl.searchParams.delete('entrance')
          const redirect = NextResponse.redirect(cleanUrl)
          redirect.cookies.set(ENTRANCE_COOKIE, token, {
            httpOnly: true,
            secure: process.env.NODE_ENV === 'production',
            sameSite: 'lax',
            path: '/',
            maxAge: ENTRANCE_TTL_SECONDS,
          })
          return redirect
        }
        const existingPass = request.cookies.get(ENTRANCE_COOKIE)?.value
        entrancePassOk = Boolean(
          existingPass && (await isEntrancePassTokenValid(existingPass, config.code))
        )
      }
    } catch (error) {
      console.warn('[Middleware] 安全入口校验异常:', error)
    }
  }

  let supabaseResponse = NextResponse.next({
    request,
  })

  // With Fluid compute, don't put this client in a global environment
  // variable. Always create a new one on each request.
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_OR_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
          supabaseResponse = NextResponse.next({
            request,
          })
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          )
        },
      },
    }
  )

  // Do not run code between createServerClient and
  // supabase.auth.getClaims(). A simple mistake could make it very hard to debug
  // issues with users being randomly logged out.

  // IMPORTANT: If you remove getClaims() and you use server-side rendering
  // with the Supabase client, your users may be randomly logged out.
  const { data } = await supabase.auth.getClaims()
  const user = data?.claims

  const redirectWithSessionCookies = (url: URL) => {
    const redirect = NextResponse.redirect(url)
    supabaseResponse.cookies.getAll().forEach((cookie) => {
      redirect.cookies.set(cookie)
    })
    return redirect
  }

  if (!user && isProtectedPath) {
    // 仿 1Panel 安全机制：安全入口开启且未通过时直接 302 回主页隐匿后台；
    // 已通过安全入口（或未启用安全入口）才导向登录页。
    const url = request.nextUrl.clone()
    url.search = ''
    if (entranceEnabled && !entrancePassOk) {
      url.pathname = '/'
    } else {
      url.pathname = '/login'
    }
    return redirectWithSessionCookies(url)
  }

  // 2) 2FA 门禁：启用 2FA 后，仅有通过动态口令校验并签发签名 Cookie 的会话可进入后台页面。
  //    防止“仅凭密码登录即拿到会话”后绕过前端 2FA 步骤直接访问 /admin。
  if (user && isProtectedPath) {
    try {
      if (await isTwoFactorEnabled()) {
        const token = request.cookies.get(TWO_FACTOR_COOKIE)?.value
        const userId = typeof user.sub === 'string' ? user.sub : ''
        const verified = await verifyTwoFactorSessionToken(token, userId)
        if (!verified) {
          const url = request.nextUrl.clone()
          url.pathname = '/login'
          url.search = ''
          return redirectWithSessionCookies(url)
        }
      }
    } catch (error) {
      console.warn('[Middleware] 2FA 门禁校验异常:', error)
    }
  }

  // IMPORTANT: You *must* return the supabaseResponse object as it is.
  // If you're creating a new response with NextResponse.next() make sure to:
  // 1. Pass the request in it, like so:
  //    const myNewResponse = NextResponse.next({ request })
  // 2. Copy over the cookies, like so:
  //    myNewResponse.cookies.setAll(supabaseResponse.cookies.getAll())
  // 3. Change the myNewResponse object to fit your needs, but avoid changing
  //    the cookies!
  // 4. Finally:
  //    return myNewResponse
  // If this is not done, you may be causing the browser and the server to go out
  // of sync and terminate the user's session prematurely!

  return supabaseResponse
}
