/**
 * 公众号文章链接解析
 *
 * POST /api/info-management/news/parse  { url: string }
 * 流程：校验链接 → 服务端抓取 HTML → 确定性提取 og:meta / 微信页面变量
 *      → AI 提炼摘要（已配置 AI 时）→ 返回结构化数据
 * 每个阶段失败都返回明确的中文错误提示。
 */

import { NextRequest, NextResponse } from 'next/server'
import { authenticateRequest, isAuthorizedAdmin } from '@/lib/auth'
import { handleOptions } from '@/lib/cors'
import { getAiSettings, chatCompletion, extractJsonFromAiReply } from '@/lib/ai-service'
import { getImgbedSettings, joinUploadFolder } from '@/lib/imgbed-config'

export const dynamic = 'force-dynamic'

export async function OPTIONS(request: NextRequest) {
  const origin = request.headers.get('Origin')
  const userAgent = request.headers.get('User-Agent')
  return handleOptions(origin, userAgent)
}

const FETCH_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

export interface ParsedArticle {
  title: string
  digest: string
  cover: string
  date: string
  source: string
  url: string
}

interface ExtractResult {
  data: Partial<ParsedArticle>
  blocked: boolean
}

function decodeEntities(s: string): string {
  return s
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
}

/** 确定性提取：og:meta + 微信文章页内嵌 JS 变量 */
function extractFromHtml(html: string): ExtractResult {
  const blocked = /环境异常|完成验证后即可继续访问|操作频繁|该内容暂时无法访问/.test(html)

  const meta = (prop: string) => {
    const m =
      html.match(new RegExp(`<meta[^>]+property=["']${prop}["'][^>]+content=["']([^"']+)["']`, 'i')) ||
      html.match(new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+property=["']${prop}["']`, 'i'))
    return m ? decodeEntities(m[1]) : ''
  }

  const jsVar = (name: string) => {
    const m = html.match(new RegExp(`var ${name}\\s*=\\s*["']([\\s\\S]*?)["']\\s*[;,]`, 'i'))
    return m ? decodeEntities(m[1]) : ''
  }

  const title = meta('og:title') || jsVar('msg_title') || ''
  const digest = meta('description') || meta('og:description') || jsVar('msg_desc') || ''
  const cover = meta('og:image') || meta('twitter:image') || jsVar('msg_cdn_url') || ''

  // 发布时间：ct（unix 秒）/ createTime / publish_time
  let date = ''
  const ct = html.match(/var ct\s*=\s*["']?(\d{9,13})["']?/i) || html.match(/"ct"\s*:\s*"?(\d{9,13})"?/)
  const publishTime = html.match(/var publish_time\s*=\s*["']?(\d{9,13})["']?/i)
  const createTime = html.match(/var createTime\s*=\s*["'](\d{4}-\d{2}-\d{2})["']/i)
  const ts = publishTime?.[1] || ct?.[1]
  if (ts) {
    const num = Number(ts)
    const ms = ts.length === 13 ? num : num * 1000
    const d = new Date(ms)
    if (!Number.isNaN(d.getTime())) {
      date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    }
  } else if (createTime?.[1]) {
    date = createTime[1]
  }

  return {
    data: {
      title: title.trim(),
      digest: digest.trim(),
      cover: cover.trim(),
      date,
      source: '微信公众号',
    },
    blocked,
  }
}

/** 提取正文纯文本（供 AI 提炼） */
function htmlToText(html: string): string {
  return decodeEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
  ).trim()
}

function isValidDate(s: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(s)
}

// 微信图片代理路由的公网地址（honoapi 生产域名）
const WECHAT_IMAGE_PROXY_BASE = (process.env.WECHAT_IMAGE_PROXY_BASE || 'https://api-g.lacs.cc/api').replace(/\/+$/, '')

/** 生成微信 CDN 图片的本站代理 URL（绕过防盗链） */
function wechatProxyUrl(cover: string): string {
  return `${WECHAT_IMAGE_PROXY_BASE}/wechat-image?url=${encodeURIComponent(cover)}`
}
/**
 * 微信 CDN 图片防盗链：mmbiz.qpic.cn 外链到站外会显示"未经允许不可引用"占位图。
 * 优先转存到自有图床（永久外链）；图床不可用时降级为 /api/wechat-image 代理 URL。
 */
async function rehostWechatCover(cover: string): Promise<{ url: string; error?: string }> {
  if (!cover) return { url: cover }
  try {
    const u = new URL(cover)
    const isWechatCdn = /(^|\.)qpic\.cn$/.test(u.hostname) || /(^|\.)qq\.com$/.test(u.hostname)
    if (!isWechatCdn) return { url: cover }

    // 降级路径始终可用：本站代理路由
    const proxyUrl = wechatProxyUrl(cover)

    // 图床配置：system_settings（category=imgbed）优先，环境变量回退
    const imgbed = await getImgbedSettings()
    const token = imgbed.token
    const bedBase = imgbed.baseUrl
    if (!token) {
      return { url: proxyUrl, error: '图床令牌未配置（可在「系统设置 → 服务与集成 → 图床服务」填写），已使用站内代理展示封面' }
    }

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 15000)
    const imgRes = await fetch(cover, {
      headers: {
        'User-Agent': FETCH_UA,
        Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
        // 故意不带 Referer：微信防盗链仅拦站外引用，服务端直取可用
      },
      signal: controller.signal,
    })
    clearTimeout(timer)
    if (!imgRes.ok) {
      return { url: proxyUrl, error: `下载封面失败（HTTP ${imgRes.status}），已改用站内代理` }
    }
    const buf = Buffer.from(await imgRes.arrayBuffer())
    if (buf.length < 1000) {
      return { url: proxyUrl, error: '下载封面内容异常（文件过小），已改用站内代理' }
    }

    const ext = (cover.match(/\.(jpe?g|png|webp|gif)(?=$|\?)/i)?.[1] || 'jpg').toLowerCase()
    const formData = new FormData()
    formData.append('file', new Blob([new Uint8Array(buf)], { type: `image/${ext === 'jpg' ? 'jpeg' : ext}` }), `wechat-cover.${ext}`)
    const uploadFolder = joinUploadFolder(imgbed.defaultFolder, 'news-covers')
    if (uploadFolder) formData.append('uploadFolder', uploadFolder)

    const uploadRes = await fetch(`${bedBase}/upload`, {
      method: 'POST',
      headers: { Authorization: token.startsWith('Bearer ') ? token : `Bearer ${token}` },
      body: formData,
    })
    if (!uploadRes.ok) {
      const errText = await uploadRes.text().catch(() => '')
      return { url: proxyUrl, error: `图床上传失败（HTTP ${uploadRes.status}），已改用站内代理。${errText.slice(0, 80)}` }
    }
    const result = await uploadRes.json()
    const src = Array.isArray(result) && result[0]?.src
    if (!src) {
      return { url: proxyUrl, error: '图床返回格式异常，已改用站内代理' }
    }
    return { url: `${bedBase}${src}` }
  } catch (err: any) {
    if (err?.name === 'AbortError') return { url: wechatProxyUrl(cover), error: '下载封面超时（15 秒），已改用站内代理' }
    return { url: wechatProxyUrl(cover), error: `封面转存失败（${err?.message || '未知错误'}），已改用站内代理` }
  }
}

export async function POST(request: NextRequest) {
  // 认证：与动态管理其他写操作一致，仅限管理员
  const authResult = await authenticateRequest(request)
  if (!authResult.success || !authResult.user || !isAuthorizedAdmin(authResult.user)) {
    return NextResponse.json(
      { success: false, error: authResult.error || '未授权访问：需要管理员权限' },
      { status: 401 }
    )
  }

  let target = ''
  try {
    const body = await request.json()
    target = String(body?.url || '').trim()
  } catch {
    return NextResponse.json({ success: false, error: '请求体格式错误：需要 JSON { url }' }, { status: 400 })
  }

  if (!target) {
    return NextResponse.json({ success: false, error: '请输入公众号文章链接后再解析' }, { status: 400 })
  }

  // 只允许 http(s)，且仅解析微信域名（防止 SSRF）
  let parsedUrl: URL
  try {
    parsedUrl = new URL(target)
  } catch {
    return NextResponse.json({ success: false, error: '链接格式不正确：请粘贴完整的文章链接（以 https:// 开头）' }, { status: 400 })
  }
  if (!/^https?:$/.test(parsedUrl.protocol)) {
    return NextResponse.json({ success: false, error: '仅支持 http/https 链接' }, { status: 400 })
  }
  const host = parsedUrl.hostname.toLowerCase()
  if (host !== 'mp.weixin.qq.com' && !host.endsWith('.weixin.qq.com')) {
    return NextResponse.json(
      { success: false, error: `暂只支持微信公众号文章链接（mp.weixin.qq.com），当前域名：${host}` },
      { status: 400 }
    )
  }

  // 1) 抓取文章 HTML
  let html = ''
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 15000)
    const res = await fetch(parsedUrl.toString(), {
      headers: {
        'User-Agent': FETCH_UA,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'zh-CN,zh;q=0.9',
      },
      redirect: 'follow',
      signal: controller.signal,
    })
    clearTimeout(timer)
    if (!res.ok) {
      return NextResponse.json(
        { success: false, error: `文章抓取失败（HTTP ${res.status}）：链接可能已失效或被删除` },
        { status: 502 }
      )
    }
    html = await res.text()
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      return NextResponse.json({ success: false, error: '文章抓取超时（15 秒）：微信服务器响应过慢，请稍后重试' }, { status: 504 })
    }
    return NextResponse.json({ success: false, error: '文章抓取失败：无法连接微信服务器，请检查网络后重试' }, { status: 502 })
  }

  if (!html || html.length < 500) {
    return NextResponse.json({ success: false, error: '文章页面内容为空：链接可能已失效' }, { status: 502 })
  }

  // 2) 确定性提取
  const extracted = extractFromHtml(html)
  if (extracted.blocked && !extracted.data.title) {
    return NextResponse.json(
      { success: false, error: '微信返回了风控验证页（环境异常）：请稍后重试，或改用文章标题/摘要手动填写' },
      { status: 422 }
    )
  }

  const result: ParsedArticle = {
    title: extracted.data.title || '',
    digest: extracted.data.digest || '',
    cover: extracted.data.cover || '',
    date: isValidDate(extracted.data.date || '') ? extracted.data.date! : '',
    source: '微信公众号',
    url: parsedUrl.toString(),
  }

  // 3) AI 提炼：补齐/优化摘要与标题，兜底日期
  let aiUsed = false
  let aiWarning = ''
  if (!result.title || !result.digest || !result.date) {
    try {
      const aiSettings = await getAiSettings()
      const content = htmlToText(html).slice(0, 6000)
      const reply = await chatCompletion(aiSettings, {
        messages: [
          {
            role: 'system',
            content:
              '你是微信公众号文章解析助手。根据用户提供的文章内容，输出 JSON（不要输出任何其他文字），格式：{"title":"文章标题","digest":"80字以内的中文摘要","date":"YYYY-MM-DD 发布日期（无法确定则留空）"}。title 用文章原标题；digest 提炼文章核心内容。',
          },
          { role: 'user', content: `文章链接：${result.url}\n\n文章内容：\n${content}` },
        ],
        temperature: 0.2,
        maxTokens: 2000,
        timeoutMs: 60000,
      })
      const parsed = extractJsonFromAiReply(reply)
      if (parsed) {
        aiUsed = true
        if (!result.title && typeof parsed.title === 'string' && parsed.title.trim()) result.title = parsed.title.trim()
        if (!result.digest && typeof parsed.digest === 'string' && parsed.digest.trim()) result.digest = parsed.digest.trim()
        if (!result.date && isValidDate(String(parsed.date || ''))) result.date = String(parsed.date)
      } else {
        aiWarning = 'AI 返回内容无法解析为结构化数据，已退回页面元信息'
      }
    } catch (err: any) {
      aiWarning = `AI 提炼失败：${err?.message || '未知错误'}（已退回页面元信息）`
    }
  }

  if (!result.title) {
    return NextResponse.json(
      {
        success: false,
        error:
          '解析失败：未能从页面提取到文章标题。该链接可能需要微信客户端内访问（如需验证的合集页/付费文章），请手动填写标题与摘要',
      },
      { status: 422 }
    )
  }

  // 4) 微信封面防盗链：转存到自有图床
  const rehost = await rehostWechatCover(result.cover)
  result.cover = rehost.url
  const coverWarning = rehost.error ? `封面转存失败（${rehost.error}），已保留微信原始链接，该链接在站外会显示防盗链占位图` : ''

  return NextResponse.json({
    success: true,
    data: result,
    aiUsed,
    ...(aiWarning ? { warning: aiWarning } : {}),
    ...(coverWarning ? { coverWarning } : {}),
  })
}
