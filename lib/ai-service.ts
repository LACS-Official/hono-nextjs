/**
 * AI 功能模块（OpenAI 兼容接口）
 *
 * 配置存储在 system_settings 表（category = 'ai'）：
 *   - ai_api_key  ：API 密钥（isSecret）
 *   - ai_base_url ：接口地址，OpenAI 兼容（如 https://api.openai.com/v1、https://api.deepseek.com/v1）
 *   - ai_model    ：模型名（如 gpt-4o-mini、deepseek-chat、glm-4-flash 等）
 *
 * 任何失败都会抛出带明确中文提示的 Error，供路由直接返回给前端。
 */

import { SupabaseSystemSettingsService } from './supabase-system-settings'
import { systemSettingsDb, systemSettings, ensureSystemSettingsTables, safeQuery } from './system-settings-db'
import { and, eq } from 'drizzle-orm'
import '@/lib/dev-proxy'

export interface AiSettings {
  apiKey: string
  baseUrl: string
  model: string
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

const DEFAULT_BASE_URL = 'https://api.openai.com/v1'
const DEFAULT_MODEL = 'gpt-4o-mini'

/** 从 system_settings 读取 AI 配置（Supabase REST 优先，失败回退 SQL） */
export async function getAiSettings(): Promise<AiSettings> {
  const map: Record<string, string> = {}

  try {
    const result = await SupabaseSystemSettingsService.getSettings({ category: 'ai', limit: 100 })
    for (const s of result.settings || []) {
      if (!s) continue
      map[s.key] = s.value || ''
    }
  } catch (err: any) {
    console.warn('[AI Service] Supabase REST 读取 AI 设置失败，回退 SQL:', err?.message)
    await ensureSystemSettingsTables()
    const rows = await safeQuery(() =>
      systemSettingsDb.select().from(systemSettings).where(eq(systemSettings.category, 'ai'))
    )
    for (const row of rows) {
      map[row.key] = row.value || ''
    }
  }

  return {
    apiKey: (map.ai_api_key || '').trim(),
    baseUrl: (map.ai_base_url || DEFAULT_BASE_URL).trim().replace(/\/+$/, ''),
    model: (map.ai_model || DEFAULT_MODEL).trim(),
  }
}

/** 校验 AI 配置是否完整可用 */
export function validateAiSettings(settings: AiSettings): string | null {
  if (!settings.apiKey) return 'AI 功能未配置：请先在「系统设置 → 集成服务 → AI 服务」中填写 API Key'
  if (!/^https?:\/\//i.test(settings.baseUrl)) {
    return `AI 接口地址无效：${settings.baseUrl}（应以 http(s):// 开头，例如 ${DEFAULT_BASE_URL}）`
  }
  if (!settings.model) return 'AI 模型未配置：请先在「系统设置 → 集成服务 → AI 服务」中选择模型'
  return null
}

export interface ChatCompletionOptions {
  messages: ChatMessage[]
  temperature?: number
  maxTokens?: number
  timeoutMs?: number
}

/** 将底层 fetch/HTTP 错误翻译为明确的中文提示 */
function translateAiError(status: number, bodyText: string): string {
  let detail = ''
  try {
    const j = JSON.parse(bodyText)
    detail = j?.error?.message || j?.message || ''
  } catch {
    detail = bodyText.slice(0, 200)
  }

  switch (status) {
    case 401:
    case 403:
      return `AI 认证失败（HTTP ${status}）：API Key 无效或无权限。${detail}`
    case 404:
      return `AI 接口或模型不存在（HTTP 404）：请检查接口地址与模型名称是否正确。${detail}`
    case 429:
      return `AI 调用触发限流（HTTP 429）：请稍后重试或更换模型。${detail}`
    case 400:
      return `AI 请求被拒绝（HTTP 400）：模型名称可能不正确。${detail}`
    default:
      if (status >= 500) return `AI 服务端错误（HTTP ${status}）：服务商暂不可用，请稍后重试。${detail}`
      return `AI 调用失败（HTTP ${status}）。${detail}`
  }
}

/** OpenAI 兼容 chat/completions 调用 */
export async function chatCompletion(
  settings: AiSettings,
  options: ChatCompletionOptions
): Promise<string> {
  const configError = validateAiSettings(settings)
  if (configError) throw new Error(configError)

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), options.timeoutMs || 60000)

  try {
    const res = await fetch(`${settings.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${settings.apiKey}`,
      },
      body: JSON.stringify({
        model: settings.model,
        messages: options.messages,
        temperature: options.temperature ?? 0.3,
        max_tokens: options.maxTokens ?? 2048,
      }),
      signal: controller.signal,
    })

    const text = await res.text()

    if (!res.ok) {
      throw new Error(translateAiError(res.status, text))
    }

    let data: any
    try {
      data = JSON.parse(text)
    } catch {
      throw new Error('AI 返回了无法解析的响应（非 JSON），请检查接口地址是否为 OpenAI 兼容端点')
    }

    const choice = data?.choices?.[0]
    const message = choice?.message
    let content = typeof message?.content === 'string' ? message.content.trim() : ''

    // 推理模型兼容（如 deepseek-flash / deepseek-reasoner）：
    // 回答可能落在 reasoning_content，或因 max_tokens 不足被截断在思考阶段
    if (!content && typeof message?.reasoning_content === 'string' && message.reasoning_content.trim()) {
      const reasoning = message.reasoning_content.trim()
      const reason = choice?.finish_reason
      if (reason === 'length') {
        console.warn('[AI Service] 推理内容因 max_tokens 截断，返回截断文本兜底')
      }
      content = reasoning
    }

    if (!content) {
      const reason = choice?.finish_reason || 'unknown'
      throw new Error(
        `AI 未返回有效内容（finish_reason=${reason}）。若为推理模型请增大 max_tokens，或更换为非推理模型（如 deepseek-chat）后重试`
      )
    }
    return content
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      throw new Error(`AI 调用超时（${Math.round((options.timeoutMs || 60000) / 1000)} 秒）：服务商响应过慢或网络不通`)
    }
    if (err?.cause?.code === 'ENOTFOUND' || String(err?.message).includes('fetch failed')) {
      throw new Error(`无法连接 AI 服务（${settings.baseUrl}）：请检查接口地址与服务器网络`)
    }
    throw err
  } finally {
    clearTimeout(timer)
  }
}

/** 连通性测试：返回耗时毫秒，失败抛出明确错误 */
export async function testAiConnection(settings: AiSettings): Promise<number> {
  const started = Date.now()
  const reply = await chatCompletion(settings, {
    messages: [{ role: 'user', content: '请只回复两个字：正常' }],
    maxTokens: 1024,
    timeoutMs: 30000,
  })
  if (!reply) throw new Error('AI 连接测试失败：服务返回了空响应')
  return Date.now() - started
}

/**
 * 从 AI 回复中稳健提取 JSON 对象（容忍 ```json 包裹、前后缀文字）
 */
export function extractJsonFromAiReply(reply: string): Record<string, unknown> | null {
  const fenced = reply.match(/```(?:json)?\s*([\s\S]*?)```/i)
  const candidates = [fenced?.[1], reply]
  for (const raw of candidates) {
    if (!raw) continue
    const start = raw.indexOf('{')
    const end = raw.lastIndexOf('}')
    if (start < 0 || end <= start) continue
    try {
      const parsed = JSON.parse(raw.slice(start, end + 1))
      if (parsed && typeof parsed === 'object') return parsed
    } catch {
      // 尝试下一个候选
    }
  }
  return null
}
