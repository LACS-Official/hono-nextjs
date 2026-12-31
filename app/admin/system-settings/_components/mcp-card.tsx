'use client'

import React, { useState } from 'react'
import { Terminal, KeyRound, Copy, Check, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Switch } from '@/components/ui/switch'
import { useToast } from '@/hooks/use-toast'
import { useSettings } from './settings-context'
import { SettingCard, SettingRow, RowGroup, SavedHint, Code } from './setting-ui'

export default function McpCard() {
  const { appConfig, updateConfig, persistSettingItem, savingKey, savedKey, currentOrigin, copyText } =
    useSettings()
  const { toast } = useToast()
  const [copiedConfig, setCopiedConfig] = useState(false)
  const [keyVisible, setKeyVisible] = useState({ read: false, write: false })

  const snippetKey = appConfig.mcpReadKey || appConfig.mcpWriteKey || '<上方生成的 Key>'
  const configSnippet = `{
  "mcpServers": {
    "lacs-admin": {
      "url": "${currentOrigin || 'https://api-g.lacs.cc'}/api/mcp",
      "headers": { "Authorization": "Bearer ${snippetKey}" }
    }
  }
}`

  const handleGenerateKey = async (scope: 'read' | 'write') => {
    const bytes = new Uint8Array(24)
    crypto.getRandomValues(bytes)
    const key = `lacs-${scope}-${Array.from(bytes)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')}`
    const configKey = scope === 'read' ? 'mcp_read_key' : 'mcp_write_key'
    const label = scope === 'read' ? 'MCP 只读 Key' : 'MCP 写权限 Key'
    await persistSettingItem(configKey, key, 'mcp', label, 'string', true, { silent: true })
    setKeyVisible((prev) => ({ ...prev, [scope]: true }))
    await copyText(key)
    toast({
      title: `${label}已生成并复制`,
      description: `Key: ${key.slice(0, 12)}… ；旧 Key 最长 30 秒后失效，请同步更新本地 Agent 配置`,
    })
  }

  const handleClearKey = async (scope: 'read' | 'write') => {
    const configKey = scope === 'read' ? 'mcp_read_key' : 'mcp_write_key'
    const label = scope === 'read' ? 'MCP 只读 Key' : 'MCP 写权限 Key'
    await persistSettingItem(configKey, '', 'mcp', label, 'string', true, { silent: true })
    toast({ title: `${label}已清除`, description: '使用该 Key 的 Agent 将立即失去访问权限' })
  }

  return (
    <SettingCard
      icon={Terminal}
      tone="blue"
      title="MCP 服务（本地 Agent 接入）"
      description="开启后本地 AI Agent 可通过 MCP 查询与管理公告、版本、软件信息等数据；关闭后端点拒绝所有请求"
    >
      <RowGroup>
        {/* 总开关 */}
        <SettingRow
          title="启用 MCP 端点"
          description={
            <>
              总开关存于系统配置（mcp_enabled），关闭后 <Code>/api/mcp</Code> 立即返回 503（30 秒内全实例生效）
            </>
          }
        >
          <div className="flex items-center gap-2.5">
            <SavedHint saving={savingKey === 'mcp_enabled'} saved={savedKey === 'mcp_enabled'} />
            <Switch
              checked={appConfig.mcpEnabled}
              onCheckedChange={(val) => {
                const prev = appConfig.mcpEnabled
                updateConfig({ mcpEnabled: val })
                persistSettingItem('mcp_enabled', String(val), 'security', 'MCP 服务开关', 'boolean', false, {
                  silent: true,
                  rollback: () => updateConfig({ mcpEnabled: prev }),
                })
              }}
            />
          </div>
        </SettingRow>

        {/* 访问密钥 */}
        <div className="space-y-3 p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
              <KeyRound className="h-3.5 w-3.5 text-blue-500" />
              访问密钥（存数据库，不再使用环境变量）
            </div>
            <div className="text-[10px] text-muted-foreground">
              两者都未配置时 /api/mcp 返回 503（fail-closed）
            </div>
          </div>

          {(['read', 'write'] as const).map((scope) => {
            const key = scope === 'read' ? appConfig.mcpReadKey : appConfig.mcpWriteKey
            const label = scope === 'read' ? '只读 Key' : '写权限 Key'
            const configKey = scope === 'read' ? 'mcp_read_key' : 'mcp_write_key'
            return (
              <div
                key={scope}
                className="space-y-2 rounded-xl border border-border/70 bg-muted/30 p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] font-semibold text-foreground">{label}</span>
                    {key ? (
                      <Badge
                        variant="secondary"
                        className="border-0 bg-emerald-500/10 text-[10px] text-emerald-600 dark:text-emerald-400"
                      >
                        已配置
                      </Badge>
                    ) : (
                      <Badge variant="outline" className="text-[10px] text-muted-foreground">
                        未配置
                      </Badge>
                    )}
                  </div>
                  <div className="flex gap-1.5">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!key}
                      onClick={async () => {
                        await copyText(key)
                        toast({ title: `${label}已复制` })
                      }}
                      className="h-6 rounded-md px-2 text-[10px]"
                    >
                      <Copy className="mr-1 h-3 w-3" />
                      复制
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!key}
                      onClick={() => setKeyVisible((prev) => ({ ...prev, [scope]: !prev[scope] }))}
                      className="h-6 rounded-md px-2 text-[10px]"
                    >
                      {keyVisible[scope] ? '隐藏' : '显示'}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!key}
                      onClick={() => handleClearKey(scope)}
                      className="h-6 rounded-md border-rose-200 px-2 text-[10px] text-rose-600 hover:bg-rose-50 hover:text-rose-700 dark:border-rose-900/50 dark:hover:bg-rose-950/30"
                    >
                      清除
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => handleGenerateKey(scope)}
                      className="h-6 rounded-md px-2 text-[10px]"
                    >
                      <RefreshCw className="mr-1 h-3 w-3" />
                      {key ? '轮换' : '生成'}
                    </Button>
                  </div>
                </div>
                <div className="select-all break-all rounded-lg border border-border/60 bg-card px-2.5 py-1.5 font-mono text-[11px] text-foreground">
                  {!key
                    ? '尚未生成'
                    : keyVisible[scope]
                      ? key
                      : `${key.slice(0, 12)}${'•'.repeat(12)}${key.slice(-6)}`}
                </div>
                <div className="text-[10px] text-muted-foreground">
                  存于系统配置（{configKey}，敏感标记）。
                  {scope === 'read' ? '可调用查询类工具。' : '额外允许写工具，仍需 confirmToken 二次确认。'}
                </div>
              </div>
            )
          })}

          <div className="flex flex-wrap gap-1.5">
            <Badge variant="secondary" className="border-0 bg-blue-500/10 text-[10px] text-blue-600 dark:text-blue-400">
              读 Key：查询软件 / 版本 / 公告 / 统计
            </Badge>
            <Badge variant="secondary" className="border-0 bg-amber-500/10 text-[10px] text-amber-600 dark:text-amber-400">
              写 Key：公告与版本增删改 / 生成卡密等
            </Badge>
          </div>
        </div>

        {/* 本地 Agent 接入配置 */}
        <div className="space-y-2 p-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
              <Terminal className="h-3.5 w-3.5 text-blue-500" />
              本地 Agent 接入配置
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={async () => {
                await copyText(configSnippet)
                setCopiedConfig(true)
                setTimeout(() => setCopiedConfig(false), 2000)
                toast({ title: '接入配置已复制', description: '粘贴到 Cursor / Claude Desktop 等 Agent 的 MCP 配置中' })
              }}
              className="h-6 rounded-md px-2 text-[11px]"
            >
              {copiedConfig ? (
                <>
                  <Check className="mr-1 h-3 w-3 text-emerald-500" />
                  已复制
                </>
              ) : (
                <>
                  <Copy className="mr-1 h-3 w-3" />
                  复制配置
                </>
              )}
            </Button>
          </div>
          <pre className="select-all overflow-x-auto rounded-lg border border-border/60 bg-muted/40 px-2.5 py-2 font-mono text-[11px] text-foreground">
            {configSnippet}
          </pre>
          <div className="text-[10px] leading-relaxed text-muted-foreground">
            Cursor / Claude Desktop / Windsurf 等支持 MCP Streamable HTTP 的 Agent 均可接入。写操作需使用写权限
            Key，并先调用 <Code>lacs_request_confirmation</Code> 申请一次性确认令牌。
          </div>
        </div>
      </RowGroup>
    </SettingCard>
  )
}
