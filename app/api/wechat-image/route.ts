/**
 * 微信图片代理
 * GET /api/wechat-image?url=<微信 CDN 图片地址>
 *
 * 背景：mmbiz.qpic.cn 等微信 CDN 开启防盗链，站外 <img> 引用会显示
 * "此图片来自微信公众平台 未经允许不可引用" 占位图。
 * 服务端拉取（不带 Referer 即可正常获取）后转发，并带长缓存头。
 *
 * 安全：仅代理微信域名白名单，防止被当作通用开放代理滥用。
 */

import { NextRequest, NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'

const ALLOWED_HOST_PATTERN = /(^|\.)qpic\.cn$/i
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

export async function GET(request: NextRequest) {
  const raw = request.nextUrl.searchParams.get('url')
  if (!raw) {
    return NextResponse.json({ success: false, error: '缺少 url 参数' }, { status: 400 })
  }

  let target: URL
  try {
    target = new URL(raw)
  } catch {
    return NextResponse.json({ success: false, error: 'url 参数格式错误' }, { status: 400 })
  }

  if (!/^https?:$/.test(target.protocol) || !ALLOWED_HOST_PATTERN.test(target.hostname)) {
    return NextResponse.json(
      { success: false, error: `仅允许代理微信 CDN 图片（*.qpic.cn），当前：${target.hostname}` },
      { status: 403 }
    )
  }

  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 15000)
    const upstream = await fetch(target.toString(), {
      headers: {
        'User-Agent': UA,
        Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
        // 故意不带 Referer：微信防盗链仅拦站外页面引用，服务端直取可用
      },
      signal: controller.signal,
    })
    clearTimeout(timer)

    if (!upstream.ok || !upstream.body) {
      return NextResponse.json(
        { success: false, error: `微信图片拉取失败（HTTP ${upstream.status}）` },
        { status: 502 }
      )
    }

    const contentType = upstream.headers.get('content-type') || 'image/jpeg'
    if (!contentType.startsWith('image/')) {
      return NextResponse.json(
        { success: false, error: '目标地址不是图片' },
        { status: 502 }
      )
    }

    return new NextResponse(upstream.body, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Cache-Control': 'public, max-age=31536000, s-maxage=31536000, immutable',
        'Access-Control-Allow-Origin': '*',
      },
    })
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      return NextResponse.json({ success: false, error: '微信图片拉取超时（15 秒）' }, { status: 504 })
    }
    return NextResponse.json(
      { success: false, error: `微信图片代理失败：${err?.message || '未知错误'}` },
      { status: 502 }
    )
  }
}
