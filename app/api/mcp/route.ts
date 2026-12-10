/**
 * LACS API 的 MCP 端点（Streamable HTTP 的 JSON 响应模式）。
 *
 * 客户端配置示例（Cursor / Claude Desktop / Windsurf 等）：
 *   {
 *     "mcpServers": {
 *       "lacs-admin": {
 *         "url": "https://<你的域名>/api/mcp",
 *         "headers": { "Authorization": "Bearer <管理面板生成的 Key>" }
 *       }
 *     }
 *   }
 *
 * 安全要点见 lib/mcp/security.ts；写工具还必须先调用 lacs_request_confirmation。
 * 访问密钥与总开关都存数据库（system_settings），在管理面板「系统设置 → MCP 服务」配置。
 * 未配置任何 Key 或总开关关闭时端点返回 503（fail-closed），不会退回匿名或复用 API_KEY。
 */

import { NextRequest } from 'next/server'
import { findTool, describeTools } from '@/lib/mcp/tools'
import {
  MCP_PROTOCOL_VERSION,
  renderInitialize,
  renderToolsList,
  renderToolCallError,
} from '@/lib/mcp/protocol'
import {
  audit,
  checkRateLimit,
  clientIp,
  consumeConfirmation,
  extractApiKey,
  fingerprint,
  isIpAllowed,
  keyMatches,
} from '@/lib/mcp/security'
import { getMcpRuntimeConfig } from '@/lib/mcp/toggle'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const MAX_BODY_BYTES = 512 * 1024

interface JsonRpcRequest {
  jsonrpc?: string
  id?: string | number | null
  method?: string
  params?: any
}

function jsonRpcResult(id: any, result: unknown) {
  return { jsonrpc: '2.0', id: id ?? null, result }
}

function jsonRpcError(id: any, code: number, message: string, data?: unknown) {
  return { jsonrpc: '2.0', id: id ?? null, error: { code, message, ...(data ? { data } : {}) } }
}

function corsHeaders(request: NextRequest): Record<string, string> {
  const allowed = (process.env.MCP_ALLOWED_ORIGINS || '')
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean)
  const origin = request.headers.get('origin') || ''
  if (origin && allowed.includes(origin)) {
    return {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Headers': 'authorization, content-type, x-api-key, mcp-protocol-version',
      'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
      'Access-Control-Max-Age': '86400',
      Vary: 'Origin',
    }
  }
  return { Vary: 'Origin' }
}

function respond(
  request: NextRequest,
  body: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {}
) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...corsHeaders(request),
      ...extraHeaders,
    },
  })
}

export async function OPTIONS(request: NextRequest) {
  return new Response(null, { status: 204, headers: corsHeaders(request) })
}

/** GET 不提供 SSE 长连接，明确告诉客户端只支持 POST（符合规范：不支持则 405） */
export async function GET(request: NextRequest) {
  return respond(
    request,
    {
      jsonrpc: '2.0',
      id: null,
      error: {
        code: -32000,
        message: '该 MCP 端点仅支持 Streamable HTTP 的 POST 模式（无 SSE 长连接）。',
      },
    },
    405,
    { Allow: 'POST, OPTIONS' }
  )
}

export async function POST(request: NextRequest) {
  const started = Date.now()
  const ip = clientIp(request)
  const ua = request.headers.get('user-agent') || 'unknown'

  const config = await getMcpRuntimeConfig()
  if (!config.switchEnabled) {
    audit({ action: 'rejected', error: '管理面板已关闭 MCP 开关', ip, ua })
    return respond(
      request,
      jsonRpcError(null, -32000, 'MCP 端点已在管理面板关闭（系统设置 → MCP 服务）'),
      503
    )
  }
  if (config.readKeys.length === 0 && config.writeKeys.length === 0) {
    audit({ action: 'rejected', error: '管理面板未配置 MCP 访问 Key', ip, ua })
    return respond(
      request,
      jsonRpcError(null, -32000, 'MCP 端点未启用：请先在管理面板「MCP 服务」生成访问 Key'),
      503
    )
  }

  if (!isIpAllowed(ip)) {
    audit({ action: 'rejected', error: 'IP 不在白名单', ip, ua })
    return respond(request, jsonRpcError(null, -32000, '来源 IP 不在 MCP_ALLOWED_IPS 白名单内'), 403)
  }

  const apiKey = extractApiKey(request)
  const keyId = apiKey ? fingerprint(apiKey) : undefined
  let scope: 'read' | 'write' | null = null
  if (apiKey) {
    if (keyMatches(apiKey, config.writeKeys)) scope = 'write'
    else if (keyMatches(apiKey, config.readKeys)) scope = 'read'
  }

  if (!scope) {
    audit({ action: 'auth', ok: false, keyId, ip, ua, error: 'Key 无效或缺失' })
    return respond(
      request,
      jsonRpcError(null, -32000, '未授权：请在 Authorization: Bearer 或 X-API-Key 中提供管理面板生成的有效 Key'),
      401,
      { 'WWW-Authenticate': 'Bearer realm="lacs-mcp"' }
    )
  }

  if (!checkRateLimit(keyId!, 60, 60_000)) {
    audit({ action: 'rate_limited', keyId, scope, ip, ua })
    return respond(request, jsonRpcError(null, -32000, '请求过于频繁，请稍后重试'), 429, {
      'Retry-After': '60',
    })
  }

  const declaredLength = Number(request.headers.get('content-length') || 0)
  if (declaredLength > MAX_BODY_BYTES) {
    return respond(request, jsonRpcError(null, -32600, '请求体过大（上限 512KB）'), 413)
  }

  let raw: string
  try {
    raw = await request.text()
  } catch {
    return respond(request, jsonRpcError(null, -32700, '无法读取请求体'), 400)
  }
  if (raw.length > MAX_BODY_BYTES) {
    return respond(request, jsonRpcError(null, -32600, '请求体过大（上限 512KB）'), 413)
  }

  let payload: any
  try {
    payload = JSON.parse(raw)
  } catch {
    return respond(request, jsonRpcError(null, -32700, 'JSON 解析失败'), 400)
  }

  const principal = { scope, keyId: keyId!, ip }

  // 批量请求
  if (Array.isArray(payload)) {
    if (payload.length === 0) {
      return respond(request, jsonRpcError(null, -32600, '批量请求为空'), 400)
    }
    if (payload.length > 20) {
      return respond(request, jsonRpcError(null, -32600, '单次批量请求不能超过 20 条'), 400)
    }
    const results = []
    for (const item of payload) {
      const res = await handleOne(item, principal, ua)
      if (res) results.push(res)
    }
    if (results.length === 0) {
      return new Response(null, { status: 202, headers: corsHeaders(request) })
    }
    return respond(request, results, 200)
  }

  const result = await handleOne(payload, principal, ua, started)
  if (!result) {
    // 通知（notifications/initialized 等）无需响应
    return new Response(null, { status: 202, headers: corsHeaders(request) })
  }
  return respond(request, result, 200)
}

async function handleOne(
  req: JsonRpcRequest,
  principal: { scope: 'read' | 'write'; keyId: string; ip: string },
  ua: string,
  started = Date.now()
): Promise<unknown | null> {
  if (!req || typeof req !== 'object' || typeof req.method !== 'string') {
    return jsonRpcError(req?.id ?? null, -32600, '不是合法的 JSON-RPC 2.0 请求')
  }

  const isNotification = req.id === undefined
  const id = req.id ?? null

  switch (req.method) {
    case 'initialize':
      audit({ action: 'auth', ok: true, keyId: principal.keyId, scope: principal.scope, ip: principal.ip, ua })
      return jsonRpcResult(id, renderInitialize())

    case 'notifications/initialized':
    case 'notifications/cancelled':
      return null

    case 'ping':
      return jsonRpcResult(id, {})

    case 'tools/list': {
      audit({ action: 'tools/list', keyId: principal.keyId, scope: principal.scope, ip: principal.ip, ua })
      const tools = describeTools().filter((tool) => {
        const def = findTool(tool.name)
        if (!def) return false
        return def.scope === 'read' || principal.scope === 'write'
      })
      return jsonRpcResult(id, renderToolsList(tools))
    }

    case 'tools/call': {
      const name = req.params?.name
      const args = req.params?.arguments ?? {}
      if (typeof name !== 'string') {
        return jsonRpcError(id, -32602, '缺少工具名 name')
      }
      const tool = findTool(name)
      if (!tool) {
        return jsonRpcError(id, -32601, `未知工具：${name}`)
      }
      if (tool.scope === 'write' && principal.scope !== 'write') {
        audit({
          action: 'rejected',
          keyId: principal.keyId,
          scope: principal.scope,
          tool: name,
          ip: principal.ip,
          ua,
          error: '只读 Key 调用了写工具',
        })
        return jsonRpcError(id, -32602, `工具 ${name} 需要写权限 Key（请在管理面板生成写 Key）`)
      }

      const parsed = tool.schema.safeParse(args)
      if (!parsed.success) {
        return jsonRpcError(
          id,
          -32602,
          `参数校验失败：${parsed.error.issues
            .map((issue) => `${issue.path.join('.') || 'arguments'}: ${issue.message}`)
            .join('; ')}`
        )
      }

      if (tool.scope === 'write') {
        const problem = consumeConfirmation(
          (parsed.data as any).confirmToken,
          tool.name,
          stripConfirmToken(parsed.data as Record<string, unknown>)
        )
        if (problem) {
          audit({
            action: 'rejected',
            keyId: principal.keyId,
            scope: principal.scope,
            tool: name,
            ip: principal.ip,
            ua,
            error: problem,
          })
          return jsonRpcResult(id, renderToolCallError(problem))
        }
      }

      try {
        const result = await tool.handler(parsed.data)
        audit({
          action: 'tools/call',
          keyId: principal.keyId,
          scope: principal.scope,
          tool: name,
          ok: !result.isError,
          ip: principal.ip,
          ua,
          durationMs: Date.now() - started,
          argKeys: Object.keys(parsed.data as Record<string, unknown>),
          error: result.isError ? result.text.slice(0, 200) : undefined,
        })
        return jsonRpcResult(id, {
          content: [{ type: 'text', text: result.text }],
          ...(result.isError ? { isError: true } : {}),
        })
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        audit({
          action: 'tools/call',
          keyId: principal.keyId,
          scope: principal.scope,
          tool: name,
          ok: false,
          ip: principal.ip,
          ua,
          durationMs: Date.now() - started,
          argKeys: Object.keys(parsed.data as Record<string, unknown>),
          error: message.slice(0, 300),
        })
        return jsonRpcResult(id, renderToolCallError(`工具执行失败：${message}`))
      }
    }

    case 'resources/list':
      return jsonRpcResult(id, { resources: [] })

    case 'prompts/list':
      return jsonRpcResult(id, { prompts: [] })

    default:
      if (isNotification) return null
      return jsonRpcError(id, -32601, `不支持的方法：${req.method}`)
  }
}

function stripConfirmToken(args: Record<string, unknown>): Record<string, unknown> {
  const { confirmToken, ...rest } = args as Record<string, unknown>
  return rest
}

export const _protocolVersion = MCP_PROTOCOL_VERSION
