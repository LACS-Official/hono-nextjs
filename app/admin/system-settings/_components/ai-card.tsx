'use client'

/**
 * AI 服务设置卡片（OpenAI 兼容）
 * 配置存 system_settings（category=ai）：ai_api_key / ai_base_url / ai_model
 * 供「公众号文章链接解析」等 AI 能力使用；支持保存前/保存后的连接测试。
 */

import React, { useCallback, useEffect, useState } from 'react'
import { Bot, Loader2, PlugZap, Save } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useToast } from '@/hooks/use-toast'
import { SettingCard } from './setting-ui'

interface AiConfig {
  ai_api_key: string
  ai_base_url: string
  ai_model: string
}

const FIELDS: Array<{
  key: keyof AiConfig
  label: string
  placeholder: string
  secret?: boolean
  hint?: string
}> = [
  {
    key: 'ai_api_key',
    label: 'API Key',
    placeholder: 'sk-...',
    secret: true,
    hint: '服务商密钥，仅存数据库，不会回传到前端明文展示以外的位置',
  },
  {
    key: 'ai_base_url',
    label: '接口地址（OpenAI 兼容）',
    placeholder: 'https://api.openai.com/v1',
    hint: '兼容 OpenAI / DeepSeek / 智谱 / 通义等 OpenAI 格式端点',
  },
  {
    key: 'ai_model',
    label: '模型',
    placeholder: 'gpt-4o-mini / deepseek-chat / glm-4-flash',
    hint: 'DeepSeek 常用：deepseek-chat（快）、deepseek-flash / deepseek-reasoner（推理模型，已兼容其思考输出）',
  },
]

const DEFAULTS: AiConfig = { ai_api_key: '', ai_base_url: 'https://api.openai.com/v1', ai_model: 'gpt-4o-mini' }

export default function AiCard() {
  const { toast } = useToast()
  const [config, setConfig] = useState<AiConfig>(DEFAULTS)
  const [ids, setIds] = useState<Partial<Record<keyof AiConfig, string>>>({})
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null)

  const loadSettings = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/system-settings?category=ai&limit=100', { cache: 'no-store' })
      const json = await res.json()
      const next = { ...DEFAULTS }
      const idMap: Partial<Record<keyof AiConfig, string>> = {}
      for (const s of json?.data?.settings || []) {
        if (s.key in next) {
          // isSecret 项后端可能返回掩码：仅在返回真实值时覆盖
          const masked = typeof s.value === 'string' && s.value.includes('****')
          if (!masked) (next as any)[s.key] = s.value || ''
          idMap[s.key as keyof AiConfig] = s.id
        }
      }
      setConfig(next)
      setIds(idMap)
    } catch {
      toast({ variant: 'destructive', title: 'AI 设置读取失败', description: '请刷新页面重试' })
    } finally {
      setLoading(false)
    }
  }, [toast])

  useEffect(() => {
    loadSettings()
  }, [loadSettings])

  const saveSetting = async (key: keyof AiConfig, value: string, isSecret: boolean) => {
    const existingId = ids[key]
    const payload = {
      category: 'ai',
      key,
      value,
      description: 'AI 服务配置（公众号文章解析等能力使用）',
      type: isSecret || key === 'ai_api_key' ? 'string' : 'string',
      isSecret: isSecret || key === 'ai_api_key',
    }
    const res = existingId
      ? await fetch(`/api/system-settings/${existingId}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        })
      : await fetch('/api/system-settings', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        })
    const json = await res.json()
    if (!json?.success) throw new Error(json?.error || '保存失败')
    // 记录/更新 id，便于下次走 PUT
    if (!existingId && json?.data?.id) setIds((prev) => ({ ...prev, [key]: json.data.id }))
  }

  const handleSave = async () => {
    setSaving(true)
    let lastError: string | null = null
    try {
      for (const f of FIELDS) {
        try {
          await saveSetting(f.key, config[f.key], Boolean(f.secret))
        } catch (err: any) {
          lastError = `${f.label}：${err?.message || '保存失败'}`
        }
      }
      if (lastError) {
        toast({ variant: 'destructive', title: 'AI 设置保存失败', description: lastError })
      } else {
        toast({ title: 'AI 设置已保存', description: '可点击「测试连接」验证可用性' })
        setTestResult(null)
      }
    } finally {
      setSaving(false)
    }
  }

  const handleTest = async () => {
    setTesting(true)
    setTestResult(null)
    try {
      const res = await fetch('/api/system-settings/test-ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          apiKey: config.ai_api_key || undefined,
          baseUrl: config.ai_base_url || undefined,
          model: config.ai_model || undefined,
        }),
      })
      const json = await res.json()
      if (json?.success) {
        setTestResult({
          ok: true,
          message: `连接正常 · 模型 ${json.data.model} · 延迟 ${json.data.latencyMs} ms`,
        })
      } else {
        setTestResult({ ok: false, message: json?.error || '连接测试失败' })
      }
    } catch (err: any) {
      setTestResult({ ok: false, message: err?.message || '连接测试请求失败' })
    } finally {
      setTesting(false)
    }
  }

  return (
    <SettingCard
      icon={Bot}
      tone="violet"
      title="AI 服务"
      description="OpenAI 兼容接口配置，用于官网动态管理的公众号文章链接解析等 AI 能力"
      contentClassName="p-4 space-y-4"
    >
      {loading ? (
        <div className="flex items-center justify-center py-6">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <>
          {FIELDS.map((f) => (
            <div key={f.key} className="space-y-1.5">
              <Label htmlFor={`ai-${f.key}`} className="text-sm">
                {f.label}
              </Label>
              <Input
                id={`ai-${f.key}`}
                type={f.secret ? 'password' : 'text'}
                value={config[f.key]}
                placeholder={f.placeholder}
                autoComplete="off"
                onChange={(e) => setConfig((prev) => ({ ...prev, [f.key]: e.target.value }))}
              />
              {f.hint && <p className="text-xs text-muted-foreground">{f.hint}</p>}
            </div>
          ))}

          {testResult && (
            <p
              className={`text-xs leading-relaxed rounded-md px-2.5 py-2 ${
                testResult.ok
                  ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                  : 'bg-red-500/10 text-red-600 dark:text-red-400'
              }`}
            >
              {testResult.message}
            </p>
          )}

          <div className="flex gap-2">
            <Button size="sm" onClick={handleSave} disabled={saving}>
              {saving ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <Save className="h-4 w-4 mr-1.5" />}
              保存
            </Button>
            <Button size="sm" variant="outline" onClick={handleTest} disabled={testing}>
              {testing ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <PlugZap className="h-4 w-4 mr-1.5" />}
              测试连接
            </Button>
          </div>
        </>
      )}
    </SettingCard>
  )
}
