/**
 * 图床上传测试
 * POST /api/system-settings/test-imgbed
 * body 可选：{ baseUrl?, token?, defaultFolder? } —— 传入则用传入值测试（保存前测试），
 * 未传则读取已保存的图床设置。上传一张 1x1 PNG 到 {默认路径}/imgbed-test 目录验证链路。
 */

import { NextRequest, NextResponse } from 'next/server'
import { authenticateRequest, isAuthorizedAdmin } from '@/lib/auth'
import { handleOptions } from '@/lib/cors'
import { getImgbedSettings, joinUploadFolder } from '@/lib/imgbed-config'

export const dynamic = 'force-dynamic'

// 1x1 透明 PNG
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64'
)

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

  let override: { baseUrl?: string; token?: string; defaultFolder?: string } = {}
  try {
    const body = await request.json()
    override = {
      ...(body?.baseUrl ? { baseUrl: String(body.baseUrl).trim() } : {}),
      ...(body?.token ? { token: String(body.token).trim() } : {}),
      ...(body?.defaultFolder !== undefined ? { defaultFolder: String(body.defaultFolder) } : {}),
    }
  } catch {
    override = {}
  }

  const saved = await getImgbedSettings()
  const baseUrl = (override.baseUrl || saved.baseUrl).replace(/\/+$/, '')
  const token = override.token || saved.token
  const defaultFolder = override.defaultFolder !== undefined ? joinUploadFolder(override.defaultFolder) : saved.defaultFolder
  const uploadFolder = joinUploadFolder(defaultFolder, 'imgbed-test')

  if (!/^https?:\/\//i.test(baseUrl)) {
    return NextResponse.json(
      { success: false, error: `部署地址无效：${baseUrl}（应以 http(s):// 开头）` },
      { status: 400 }
    )
  }
  if (!token) {
    return NextResponse.json(
      { success: false, error: '访问令牌未填写（且服务器环境变量 IMGBED_TOKEN 也未配置）' },
      { status: 400 }
    )
  }

  const started = Date.now()
  try {
    const formData = new FormData()
    formData.append('file', new Blob([new Uint8Array(TINY_PNG)], { type: 'image/png' }), 'imgbed-test.png')
    if (uploadFolder) formData.append('uploadFolder', uploadFolder)

    const res = await fetch(`${baseUrl}/upload`, {
      method: 'POST',
      headers: { Authorization: token.startsWith('Bearer ') ? token : `Bearer ${token}` },
      body: formData,
    })
    const latency = Date.now() - started

    if (!res.ok) {
      const errText = await res.text().catch(() => '')
      const is404 = res.status === 404
      return NextResponse.json(
        {
          success: false,
          error: `上传失败（HTTP ${res.status}）${is404 ? '：上传端点不存在，请确认部署地址是否正确' : ''}。${errText.slice(0, 120)}`,
        },
        { status: 400 }
      )
    }

    const result = await res.json()
    const src = Array.isArray(result) && result[0]?.src
    if (!src) {
      return NextResponse.json(
        { success: false, error: '上传端点返回格式异常（未包含文件 src），请确认该地址为 CloudFlare ImgBed 部署' },
        { status: 400 }
      )
    }
    return NextResponse.json({ success: true, data: { latencyMs: latency, baseUrl, uploadFolder } })
  } catch (err: any) {
    if (err?.name === 'AbortError' || String(err?.message).includes('timeout')) {
      return NextResponse.json({ success: false, error: '上传测试超时：图床服务响应过慢或网络不通' }, { status: 400 })
    }
    return NextResponse.json(
      { success: false, error: `无法连接图床（${baseUrl}）：${err?.message || '网络错误'}` },
      { status: 400 }
    )
  }
}
