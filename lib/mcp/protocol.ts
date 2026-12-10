/**
 * MCP 协议常量与响应包装（Streamable HTTP，JSON 响应模式）。
 * 只实现 tools 能力：本服务不提供 resources / prompts / sampling。
 */

export const MCP_PROTOCOL_VERSION = '2025-06-18'

export const SUPPORTED_PROTOCOL_VERSIONS = [
  '2025-06-18',
  '2025-03-26',
  '2024-11-05',
] as const

export const SERVER_INFO = {
  name: 'lacs-admin-mcp',
  title: 'LACS API 管理端 MCP',
  version: '1.0.0',
}

/** initialize 响应：声明只提供 tools，且工具清单固定 */
export function renderInitialize() {
  return {
    protocolVersion: MCP_PROTOCOL_VERSION,
    capabilities: {
      tools: { listChanged: false },
    },
    serverInfo: SERVER_INFO,
    instructions:
      '这是 LACS API 的管理端工具集。只读工具可直接调用；写工具需要先调用 lacs_request_confirmation 取得一次性 confirmToken（2 分钟有效、绑定参数、只能用一次），再作为参数传给对应工具。卡密等敏感数据只在生成时返回一次。',
  }
}

export function renderToolsList(tools: unknown[]) {
  return { tools }
}

export function renderToolCallError(message: string) {
  return {
    content: [{ type: 'text', text: message }],
    isError: true,
  }
}
