'use client'

import React, { useMemo, useState } from 'react'
import {
  Github,
  Activity,
  RefreshCw,
  Copy,
  Check,
  ShieldCheck,
  Zap,
  Terminal,
  ExternalLink,
  KeyRound,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { useToast } from '@/hooks/use-toast'
import { useSettings, type AppConfigState, type SettingValueType } from './settings-context'
import { SettingCard, RowGroup, SavedHint, DirtyBadge } from './setting-ui'

const QUARK_FIELDS: Array<{
  field: keyof AppConfigState
  key: string
  desc: string
  type: SettingValueType
}> = [
  { field: 'quarkWorkerToken', key: 'quark_worker_token', desc: '夸克归档执行器 Token', type: 'string' },
  { field: 'quarkCliPath', key: 'quark_cli_path', desc: '夸克 CLI 路径', type: 'string' },
  { field: 'quarkPollMinutes', key: 'quark_poll_interval_minutes', desc: '夸克归档轮询间隔（分钟）', type: 'number' },
  { field: 'quarkRootFid', key: 'quark_root_fid', desc: '夸克网盘根目录 FID', type: 'string' },
  { field: 'quarkShareTitlePrefix', key: 'quark_share_title_prefix', desc: '夸克分享标题前缀', type: 'string' },
  { field: 'quarkFolderPrefix', key: 'quark_folder_prefix', desc: '夸克网盘一级目录名', type: 'string' },
  { field: 'quarkTargetFolder', key: 'quark_target_folder', desc: '夸克归档目标目录', type: 'string' },
  { field: 'quarkSyncRepos', key: 'quark_sync_repos', desc: '夸克归档仓库白名单', type: 'string' },
  { field: 'quarkDownloadDir', key: 'quark_download_dir', desc: '夸克归档下载临时目录', type: 'string' },
]

export default function GithubCard() {
  const { appConfig, dbConfig, updateConfig, persistSettingItem, savingKey, savedKey, refreshSettings, currentOrigin, copyText } =
    useSettings()
  const { toast } = useToast()

  const [testingGithubToken, setTestingGithubToken] = useState(false)
  const [githubQuota, setGithubQuota] = useState<{
    hasToken: boolean
    limit: number
    remaining: number
    resetTime: string | null
    user: string | null
  } | null>(null)
  const [triggeringSync, setTriggeringSync] = useState(false)
  const [testingCronSecret, setTestingCronSecret] = useState(false)
  const [copiedCommand, setCopiedCommand] = useState(false)
  const [copiedSecret, setCopiedSecret] = useState(false)
  const [savingQuark, setSavingQuark] = useState(false)

  const quarkDirty = useMemo(
    () => QUARK_FIELDS.filter((f) => String(appConfig[f.field]) !== String(dbConfig[f.field])).length,
    [appConfig, dbConfig]
  )

  const githubSyncCommand = `curl -s "${currentOrigin || 'https://admin.lacs.cc'}/api/cron/github-sync?token=${
    appConfig.cronSecret || 'YOUR_CRON_SECRET'
  }"`

  const handleTestGithubToken = async () => {
    setTestingGithubToken(true)
    try {
      const res = await fetch('/api/system-settings/test-github', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: appConfig.githubToken }),
      })
      const result = await res.json()
      if (result.success && result.data) {
        setGithubQuota(result.data)
        toast({
          title: 'GitHub 配额检测成功',
          description: result.message || `当前剩余配额: ${result.data.remaining}/${result.data.limit}`,
        })
      } else {
        toast({
          variant: 'destructive',
          title: '检测失败',
          description: result.error || '无法验证 GitHub Token',
        })
      }
    } catch (e: any) {
      toast({
        variant: 'destructive',
        title: '请求异常',
        description: e.message || '无法连接 GitHub 验证服务',
      })
    } finally {
      setTestingGithubToken(false)
    }
  }

  const handleTestCronSecret = async () => {
    if (!appConfig.cronSecret) {
      toast({
        variant: 'destructive',
        title: '请先配置或生成 Cron Secret',
        description: '密钥为空，无法进行鉴权有效性测试',
      })
      return
    }
    setTestingCronSecret(true)
    try {
      const res = await fetch('/api/system-settings/test-cron-secret', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cronSecret: appConfig.cronSecret }),
      })
      const result = await res.json()
      if (result.success) {
        toast({
          title: 'Cron 密钥鉴权检测通过',
          description: result.message || '密钥格式与运行时鉴权匹配成功，可安全用于 1Panel / Linux crontab 外部调度',
        })
      } else {
        toast({
          variant: 'destructive',
          title: 'Cron Secret 验证未通过',
          description: result.error || '未能通过密钥鉴权测试',
        })
      }
    } catch (e: any) {
      toast({
        variant: 'destructive',
        title: '测试异常',
        description: e.message || '无法连接 Cron 鉴权测试接口',
      })
    } finally {
      setTestingCronSecret(false)
    }
  }

  const handleTriggerGithubSync = async () => {
    setTriggeringSync(true)
    try {
      const url = appConfig.cronSecret
        ? `/api/cron/github-sync?token=${encodeURIComponent(appConfig.cronSecret)}`
        : '/api/cron/github-sync'
      const res = await fetch(url)
      const result = await res.json()
      if (result.success) {
        const total = result.totalSoftware ?? result.total ?? 0
        const synced = result.syncedSoftware ?? result.successCount ?? 0
        const added = result.totalVersionsAdded ?? result.newVersionsCount ?? 0
        const authBadge =
          result.authType === 'cron_secret'
            ? ' [鉴权通过: 计划任务密钥]'
            : result.authType === 'admin_session'
              ? ' [鉴权通过: 管理员会话]'
              : ''
        toast({
          title: `GitHub 批量同步执行完成${authBadge}`,
          description: result.authNotice
            ? `${result.authNotice} 扫描 ${total} 款软件，已同步 ${synced} 款，入库 ${added} 个新版本`
            : `扫描 ${total} 款关联 GitHub 的软件，已同步 ${synced} 款，入库 ${added} 个新版本`,
        })
      } else {
        toast({
          variant: 'destructive',
          title: '同步失败',
          description: result.error || '未能完成软件批量同步',
        })
      }
    } catch (e: any) {
      toast({
        variant: 'destructive',
        title: '请求异常',
        description: e.message || '请求自动同步接口超时',
      })
    } finally {
      setTriggeringSync(false)
    }
  }

  const handleGenerateCronSecret = () => {
    const chars = 'abcdefghijklmnopqrstuvwxyz0123456789'
    let randomStr = ''
    for (let i = 0; i < 24; i++) randomStr += chars.charAt(Math.floor(Math.random() * chars.length))
    const generated = `lacs_cron_${randomStr}`
    updateConfig({ cronSecret: generated })
    toast({ title: '已生成随机 Secret', description: '请点击「保存」以持久化并生效' })
  }

  const handleSaveQuark = async () => {
    setSavingQuark(true)
    try {
      let failed = 0
      for (const item of QUARK_FIELDS) {
        const value = String(appConfig[item.field] ?? '')
        const ok = await persistSettingItem(item.key, value, 'quark_sync', item.desc, item.type, false, {
          silent: true,
          skipRefresh: true,
        })
        if (!ok) failed++
      }
      await refreshSettings({ silent: true })
      if (failed > 0) {
        toast({ variant: 'destructive', title: `有 ${failed} 项保存失败`, description: '请检查网络后重试' })
      } else {
        toast({ title: '夸克归档配置已保存', description: '保存后下一轮归档任务自动生效' })
      }
    } finally {
      setSavingQuark(false)
    }
  }

  const handleCopyWorkerConfig = async () => {
    if (!appConfig.quarkWorkerToken) {
      toast({ variant: 'destructive', title: '请先生成并保存执行器 Token' })
      return
    }
    const ok = await copyText(
      JSON.stringify(
        {
          apiBase: currentOrigin || window.location.origin,
          token: appConfig.quarkWorkerToken,
        },
        null,
        2
      )
    )
    if (ok) toast({ title: '已复制到剪贴板' })
  }

  return (
    <SettingCard
      icon={Github}
      tone="zinc"
      title="GitHub 同步与自动化"
      description="配置 GitHub API 访问令牌、计划任务密钥、夸克归档执行器与全量同步"
      actions={
        <>
          {githubQuota && (
            <Badge variant="secondary" className="border-0 bg-muted font-mono text-[10px]">
              {githubQuota.hasToken
                ? `配额: ${githubQuota.remaining}/${githubQuota.limit}`
                : `匿名: ${githubQuota.remaining}/60`}
            </Badge>
          )}
          <Button
            size="sm"
            variant="outline"
            onClick={handleTestGithubToken}
            disabled={testingGithubToken}
            className="h-7 rounded-lg px-2.5 text-xs"
          >
            <Activity className={`mr-1 h-3 w-3 ${testingGithubToken ? 'animate-spin' : ''}`} />
            检测配额
          </Button>
        </>
      }
    >
      <RowGroup>
        {/* GitHub Token */}
        <div className="space-y-2 p-4">
          <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
            <KeyRound className="h-3.5 w-3.5 text-muted-foreground" />
            GitHub API 访问令牌 (Token)
            {appConfig.githubToken ? (
              <Badge
                variant="secondary"
                className="border-0 bg-emerald-500/10 text-[10px] text-emerald-600 dark:text-emerald-400"
              >
                已配置
              </Badge>
            ) : (
              <Badge
                variant="outline"
                className="border-amber-300 text-[10px] text-amber-600 dark:text-amber-400"
              >
                未配置 (限额 60次/h)
              </Badge>
            )}
          </div>
          <div className="text-[11px] leading-relaxed text-muted-foreground">
            用于拉取软件版本 Releases 与安装包。未配置限 60 次/小时，配置后达 5000 次/小时
          </div>
          <div className="flex items-center gap-1.5 pt-1">
            <Input
              type={appConfig.maskSensitiveData ? 'password' : 'text'}
              value={appConfig.githubToken}
              onChange={(e) => updateConfig({ githubToken: e.target.value })}
              placeholder="ghp_... 或 github_pat_..."
              className="h-8 flex-1 rounded-lg font-mono text-xs"
            />
            <Button
              size="sm"
              variant="outline"
              className="h-8 rounded-lg px-2.5 text-xs"
              onClick={() =>
                persistSettingItem('github_token', appConfig.githubToken, 'api', 'GitHub 访问令牌', 'string')
              }
              disabled={savingKey === 'github_token'}
            >
              保存
            </Button>
          </div>
          <div className="flex items-center justify-between pt-0.5 text-[11px] text-muted-foreground">
            <a
              href="https://github.com/settings/tokens/new?description=LACS-Software-Manager&scopes=public_repo"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-primary hover:underline"
            >
              前往 GitHub 创建 Token（公有仓库无需勾选私有权限）
              <ExternalLink className="h-3 w-3" />
            </a>
            {githubQuota?.resetTime && (
              <span className="font-mono text-[10px]">配额重置: {githubQuota.resetTime}</span>
            )}
          </div>
        </div>

        {/* Cron Secret */}
        <div className="space-y-2 p-4">
          <div className="space-y-0.5">
            <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
              计划任务同步密钥 (Cron Secret)
              <SavedHint saving={savingKey === 'cron_secret'} saved={savedKey === 'cron_secret'} />
            </div>
            <div className="text-[11px] leading-relaxed text-muted-foreground">
              用于 1Panel、Linux crontab 等外部定时任务触发 <code className="text-[10px]">/api/cron/github-sync</code>{' '}
              与面板自动任务的安全鉴权凭据
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <Input
              type={appConfig.maskSensitiveData ? 'password' : 'text'}
              value={appConfig.cronSecret}
              onChange={(e) => updateConfig({ cronSecret: e.target.value })}
              placeholder="例如 lacs_cron_xxxxxxxx"
              className="h-8 min-w-[200px] flex-1 rounded-lg font-mono text-xs"
            />
            <Button
              size="sm"
              variant="outline"
              className="h-8 rounded-lg px-2 text-xs"
              onClick={handleGenerateCronSecret}
              title="生成随机高强度密钥"
            >
              随机生成
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="h-8 rounded-lg px-2 text-xs"
              onClick={handleTestCronSecret}
              disabled={testingCronSecret || !appConfig.cronSecret}
              title="测试外部 Cron 密钥鉴权机制是否生效"
            >
              {testingCronSecret ? (
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ShieldCheck className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
              )}
              <span className="ml-1">测试鉴权</span>
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="h-8 rounded-lg px-2 text-xs"
              onClick={async () => {
                const ok = await copyText(appConfig.cronSecret)
                if (ok) {
                  setCopiedSecret(true)
                  setTimeout(() => setCopiedSecret(false), 2000)
                  toast({ title: '已复制到剪贴板' })
                }
              }}
              disabled={!appConfig.cronSecret}
            >
              {copiedSecret ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="h-8 rounded-lg px-2.5 text-xs"
              onClick={() =>
                persistSettingItem('cron_secret', appConfig.cronSecret, 'security', '定时同步密钥 (Cron Secret)', 'string')
              }
              disabled={savingKey === 'cron_secret'}
            >
              保存
            </Button>
          </div>
        </div>

        {/* 夸克归档执行器 */}
        <div className="space-y-3 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-0.5">
              <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                夸克归档执行器（配置存数据库）
                {appConfig.quarkCliPath ? (
                  <Badge
                    variant="secondary"
                    className="border-0 bg-emerald-500/10 text-[10px] text-emerald-600 dark:text-emerald-400"
                  >
                    已配置
                  </Badge>
                ) : (
                  <Badge
                    variant="outline"
                    className="border-amber-300 text-[10px] text-amber-600 dark:text-amber-400"
                  >
                    未配置
                  </Badge>
                )}
              </div>
              <div className="text-[11px] leading-relaxed text-muted-foreground">
                自建服务器只需一份含 apiBase 与 token 的本地引导 JSON；CLI 路径、轮询间隔等全部从这里读取
              </div>
            </div>
            <div className="flex items-center gap-2">
              <DirtyBadge count={quarkDirty} />
              <Button
                size="sm"
                onClick={handleSaveQuark}
                disabled={savingQuark}
                className="h-7 rounded-lg px-2.5 text-xs"
              >
                {savingQuark ? (
                  <>
                    <RefreshCw className="mr-1 h-3 w-3 animate-spin" />
                    保存中
                  </>
                ) : (
                  '保存归档配置'
                )}
              </Button>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="text-[11px] text-muted-foreground">执行器 Token（仅服务器本地保存）</div>
            <div className="flex items-center gap-1.5">
              <Input
                type={appConfig.maskSensitiveData ? 'password' : 'text'}
                value={appConfig.quarkWorkerToken}
                onChange={(e) => updateConfig({ quarkWorkerToken: e.target.value })}
                placeholder="lacs_quark_..."
                className="h-8 flex-1 rounded-lg font-mono text-xs"
              />
              <Button
                size="sm"
                variant="outline"
                className="h-8 rounded-lg px-2 text-xs"
                onClick={() => {
                  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789'
                  let randomStr = ''
                  for (let i = 0; i < 32; i++) randomStr += chars.charAt(Math.floor(Math.random() * chars.length))
                  updateConfig({ quarkWorkerToken: `lacs_quark_${randomStr}` })
                  toast({ title: '已生成执行器 Token', description: '请保存归档配置并重新复制执行器配置' })
                }}
              >
                生成
              </Button>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="text-[11px] text-muted-foreground">CLI 路径</div>
            <Input
              value={appConfig.quarkCliPath}
              onChange={(e) => updateConfig({ quarkCliPath: e.target.value })}
              placeholder="服务器上的 quark-drive.cjs 绝对路径，例如 /opt/quark-drive/quark-drive.cjs"
              className="h-8 w-full rounded-lg font-mono text-xs"
            />
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div className="space-y-1">
              <div className="text-[11px] text-muted-foreground">轮询间隔（分钟）</div>
              <Input
                type="number"
                min="1"
                value={appConfig.quarkPollMinutes}
                onChange={(e) => updateConfig({ quarkPollMinutes: e.target.value })}
                className="h-8 rounded-lg text-xs"
              />
            </div>
            <div className="space-y-1">
              <div className="text-[11px] text-muted-foreground">网盘根目录 FID</div>
              <Input
                value={appConfig.quarkRootFid}
                onChange={(e) => updateConfig({ quarkRootFid: e.target.value })}
                className="h-8 rounded-lg font-mono text-xs"
              />
            </div>
            <div className="space-y-1">
              <div className="text-[11px] text-muted-foreground">分享标题前缀</div>
              <Input
                value={appConfig.quarkShareTitlePrefix}
                onChange={(e) => updateConfig({ quarkShareTitlePrefix: e.target.value })}
                className="h-8 rounded-lg text-xs"
              />
            </div>
            <div className="space-y-1">
              <div className="text-[11px] text-muted-foreground">网盘一级目录名</div>
              <Input
                value={appConfig.quarkFolderPrefix}
                onChange={(e) => updateConfig({ quarkFolderPrefix: e.target.value })}
                placeholder="留空用软件名"
                className="h-8 rounded-lg text-xs"
              />
            </div>
            <div className="space-y-1 sm:col-span-2">
              <div className="text-[11px] text-muted-foreground">
                归档目标目录（从根目录算起，用 / 分隔；留空则用「分享标题前缀/版本号」放在默认目录）
              </div>
              <Input
                value={appConfig.quarkTargetFolder}
                onChange={(e) => updateConfig({ quarkTargetFolder: e.target.value })}
                placeholder="领创工作室分享/玩机管家"
                className="h-8 w-full rounded-lg font-mono text-xs"
              />
              <div className="text-[10px] text-muted-foreground/80">
                版本目录会自动建在该路径下，例如填「领创工作室分享/玩机管家」→ 安装包存到 .../玩机管家/1.5.7
              </div>
            </div>
            <div className="space-y-1 sm:col-span-2">
              <div className="text-[11px] text-muted-foreground">归档仓库白名单（逗号分隔，留空处理全部）</div>
              <Input
                value={appConfig.quarkSyncRepos}
                onChange={(e) => updateConfig({ quarkSyncRepos: e.target.value })}
                placeholder="LACS-Official/admt"
                className="h-8 w-full rounded-lg font-mono text-xs"
              />
            </div>
            <div className="space-y-1 sm:col-span-2">
              <div className="text-[11px] text-muted-foreground">下载临时目录（留空使用 /tmp/admt-quark-sync）</div>
              <Input
                value={appConfig.quarkDownloadDir}
                onChange={(e) => updateConfig({ quarkDownloadDir: e.target.value })}
                className="h-8 w-full rounded-lg font-mono text-xs"
              />
            </div>
          </div>

          <div className="flex flex-col justify-between gap-2 pt-0.5 sm:flex-row sm:items-center">
            <div className="text-[11px] text-muted-foreground">
              复制引导 JSON，在服务器保存为 quark-sync-worker.config.json
            </div>
            <Button size="sm" variant="outline" className="h-8 rounded-lg px-2.5 text-xs" onClick={handleCopyWorkerConfig}>
              <Copy className="mr-1 h-3.5 w-3.5" />
              复制执行器配置
            </Button>
          </div>
        </div>

        {/* 1Panel 计划任务配置 */}
        <div className="space-y-2 bg-muted/30 p-4">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[11px] font-medium text-foreground">
              <Terminal className="h-3.5 w-3.5 text-muted-foreground" />
              1Panel 计划任务配置
            </span>
            <span className="text-[10px] text-muted-foreground">任务类型：Shell 脚本</span>
          </div>
          <div className="flex items-center justify-between gap-2 rounded-xl border border-border/60 bg-muted/50 p-2.5 font-mono text-[11px] break-all">
            <span className="text-foreground/80">{githubSyncCommand}</span>
            <Button
              size="sm"
              variant="ghost"
              className="h-6 shrink-0 px-2 text-[10px]"
              onClick={async () => {
                if (await copyText(githubSyncCommand)) {
                  setCopiedCommand(true)
                  setTimeout(() => setCopiedCommand(false), 2000)
                  toast({ title: '已复制到剪贴板' })
                }
              }}
            >
              {copiedCommand ? (
                <span className="flex items-center gap-1 text-emerald-500">
                  <Check className="h-3 w-3" /> 已复制
                </span>
              ) : (
                <span className="flex items-center gap-1">
                  <Copy className="h-3 w-3" /> 复制命令
                </span>
              )}
            </Button>
          </div>
          <div className="text-[10px] text-muted-foreground">
            提示：在 1Panel 计划任务中设置执行周期为「每 2 小时」或「每天凌晨 3:00」，实现软件全自动入库。
          </div>
        </div>

        {/* 手动全量同步 */}
        <div className="flex items-center justify-between gap-4 bg-muted/20 p-4">
          <div className="space-y-0.5">
            <div className="text-xs font-medium text-foreground">全量同步测试</div>
            <div className="text-[11px] text-muted-foreground">立即对所有已关联 GitHub 的软件执行一次同步拉取</div>
          </div>
          <Button
            size="sm"
            onClick={handleTriggerGithubSync}
            disabled={triggeringSync}
            className="h-8 shrink-0 rounded-lg px-3 text-xs"
          >
            {triggeringSync ? (
              <>
                <RefreshCw className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                同步中...
              </>
            ) : (
              <>
                <Zap className="mr-1.5 h-3.5 w-3.5" />
                立即执行同步
              </>
            )}
          </Button>
        </div>
      </RowGroup>
    </SettingCard>
  )
}
