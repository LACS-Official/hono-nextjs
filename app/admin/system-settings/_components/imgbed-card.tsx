'use client'

/**
 * 图床服务设置卡片（CloudFlare ImgBed）
 * 配置存 system_settings（category=imgbed）：imgbed_base_url / imgbed_token / imgbed_default_folder
 * 官网动态封面转存、软件图标上传等均使用此配置；支持保存前/保存后的上传测试。
 */

import React, { useCallback, useEffect, useState } from 'react'
import { ImageUp, Loader2, PlugZap, Save } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useToast } from '@/hooks/use-toast'
import { SettingCard } from './setting-ui'

interface ImgbedConfig {
  imgbed_base_url: string
  imgbed_token: string
  imgbed_default_folder: string
}

const DEFAULTS: ImgbedConfig = {
  imgbed_base_url: 'https://cfbed.sanyue.de',
  imgbed_token: '',
  imgbed_default_folder: '',
}

export default function ImgbedCard() {
  const { toast } = useToast()
  const [config, setConfig] = useState<ImgbedConfig>(DEFAULTS)
  const [ids, setIds] = useState<Partial<Record<keyof ImgbedConfig, string>>>({})
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null)

  const loadSettings = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/system-settings?category=imgbed&limit=100', { cache: 'no-store' })
      const json = await res.json()
      const next = { ...DEFAULTS }
      const idMap: Partial<Record<keyof ImgbedConfig, string>> = {}
      for (const s of json?.data?.settings || []) {
        if (s.key in next) {
          const masked = typeof s.value === 'string' && s.value.includes('****')
          if (!masked) (next as any)[s.key] = s.value || ''
          idMap[s.key as keyof ImgbedConfig] = s.id
        }
      }
      setConfig(next)
      setIds(idMap)
    } catch {
      toast({ variant: 'destructive', title: '图床设置读取失败', description: '请刷新页面重试' })
    } finally {
      setLoading(false)
    }
  }, [toast])

  useEffect(() => {
    loadSettings()
  }, [loadSettings])

  const saveSetting = async (key: keyof ImgbedConfig, value: string) => {
    const existingId = ids[key]
    const payload = {
      category: 'imgbed',
      key,
      value,
      description: '图床服务配置（封面转存、软件图标上传等使用）',
      type: 'string',
      isSecret: key === 'imgbed_token',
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
    if (!existingId && json?.data?.id) setIds((prev) => ({ ...prev, [key]: json.data.id }))
  }

  const handleSave = async () => {
    setSaving(true)
    let lastError: string | null = null
    try {
      const labels: Record<keyof ImgbedConfig, string> = {
        imgbed_base_url: '部署地址',
        imgbed_token: '访问令牌',
        imgbed_default_folder: '默认上传路径',
      }
      for (const key of ['imgbed_base_url', 'imgbed_token', 'imgbed_default_folder'] as const) {
        try {
          await saveSetting(key, config[key])
        } catch (err: any) {
          lastError = `${labels[key]}：${err?.message || '保存失败'}`
        }
      }
      if (lastError) {
        toast({ variant: 'destructive', title: '图床设置保存失败', description: lastError })
      } else {
        toast({ title: '图床设置已保存', description: '可点击「测试上传」验证可用性' })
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
      const res = await fetch('/api/system-settings/test-imgbed', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          baseUrl: config.imgbed_base_url || undefined,
          token: config.imgbed_token || undefined,
          defaultFolder: config.imgbed_default_folder,
        }),
      })
      const json = await res.json()
      if (json?.success) {
        const folder = json.data?.uploadFolder ? ` · 目录 ${json.data.uploadFolder}` : ''
        setTestResult({
          ok: true,
          message: `上传测试成功 · ${json.data.latencyMs} ms${folder}（不影响业务数据）`,
        })
      } else {
        setTestResult({ ok: false, message: json?.error || '上传测试失败' })
      }
    } catch (err: any) {
      setTestResult({ ok: false, message: err?.message || '测试请求失败' })
    } finally {
      setTesting(false)
    }
  }

  return (
    <SettingCard
      icon={ImageUp}
      tone="cyan"
      title="图床服务"
      description="CloudFlare ImgBed 配置，用于官网动态封面转存、软件图标等图片上传"
      contentClassName="p-4 space-y-4"
    >
      {loading ? (
        <div className="flex items-center justify-center py-6">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <>
          <div className="space-y-1.5">
            <Label htmlFor="imgbed-base-url" className="text-sm">
              部署地址
            </Label>
            <Input
              id="imgbed-base-url"
              value={config.imgbed_base_url}
              placeholder="https://cfbed.sanyue.de"
              onChange={(e) => setConfig((prev) => ({ ...prev, imgbed_base_url: e.target.value }))}
            />
            <p className="text-xs text-muted-foreground">上传端点为该地址下的 /upload</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="imgbed-token" className="text-sm">
              访问令牌
            </Label>
            <Input
              id="imgbed-token"
              type="password"
              value={config.imgbed_token}
              placeholder="imgb_..."
              autoComplete="off"
              onChange={(e) => setConfig((prev) => ({ ...prev, imgbed_token: e.target.value }))}
            />
            <p className="text-xs text-muted-foreground">未填写时回退使用服务器环境变量 IMGBED_TOKEN</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="imgbed-default-folder" className="text-sm">
              默认上传路径
            </Label>
            <Input
              id="imgbed-default-folder"
              value={config.imgbed_default_folder}
              placeholder="如 lacs（留空则上传到图床根目录）"
              onChange={(e) => setConfig((prev) => ({ ...prev, imgbed_default_folder: e.target.value }))}
            />
            <p className="text-xs text-muted-foreground">
              作为所有上传的统一目录前缀，业务子目录（如 news-covers）置于其下；留空保持不变
            </p>
          </div>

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
              测试上传
            </Button>
          </div>
        </>
      )}
    </SettingCard>
  )
}
