'use client'

import React, { useEffect, useState } from 'react'
import Link from 'next/link'
import {
  Shield,
  ShieldAlert,
  ShieldCheck,
  QrCode,
  Key,
  RefreshCw,
  Copy,
  Check,
  History,
  FileText,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { useToast } from '@/hooks/use-toast'
import { useSettings } from './settings-context'
import { SettingCard, SettingRow, RowGroup, SavedHint, Notice, Code } from './setting-ui'

function LoginLogLinks() {
  return (
    <div className="flex flex-wrap gap-2">
      <Button asChild size="sm" variant="outline" className="h-8 rounded-lg text-xs">
        <Link href="/admin/login-logs">
          <FileText className="mr-1.5 h-3.5 w-3.5" />
          登录日志
        </Link>
      </Button>
      <Button asChild size="sm" variant="outline" className="h-8 rounded-lg text-xs">
        <Link href="/admin/audit-logs">
          <History className="mr-1.5 h-3.5 w-3.5" />
          审计日志
        </Link>
      </Button>
    </div>
  )
}

export default function SecurityTab() {
  const { appConfig, updateConfig, persistSettingItem, savingKey, savedKey, currentOrigin, copyText } =
    useSettings()
  const { toast } = useToast()
  const [copiedEntrance, setCopiedEntrance] = useState(false)

  // ---- 2FA 状态与配置 ----
  const [twoFactorStatus, setTwoFactorStatus] = useState<{
    enabled: boolean
    bound: boolean
    boundAt?: string | null
    backupCodesCount: number
  }>({ enabled: false, bound: false, backupCodesCount: 0 })
  const [showTwoFactorSetupDialog, setShowTwoFactorSetupDialog] = useState(false)
  const [twoFactorSetupData, setTwoFactorSetupData] = useState<{
    secret: string
    otpauthUrl: string
    qrCodeDataUrl: string
    backupCodes: string[]
    setupToken: string
  } | null>(null)
  const [twoFactorConfirmCode, setTwoFactorConfirmCode] = useState('')
  const [bindingTwoFactor, setBindingTwoFactor] = useState(false)
  const [copiedTwoFactorSecret, setCopiedTwoFactorSecret] = useState(false)
  const [copiedBackupCodes, setCopiedBackupCodes] = useState(false)
  const [showTwoFactorDisableDialog, setShowTwoFactorDisableDialog] = useState(false)
  const [twoFactorDisableCode, setTwoFactorDisableCode] = useState('')
  const [disablingTwoFactor, setDisablingTwoFactor] = useState(false)

  const fetchTwoFactorStatus = async () => {
    try {
      const res = await fetch(`/api/auth/2fa/status?_t=${Date.now()}`, {
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache' },
      })
      const data = await res.json()
      if (data.success) {
        setTwoFactorStatus({
          enabled: Boolean(data.enabled),
          bound: Boolean(data.bound),
          boundAt: data.boundAt,
          backupCodesCount: data.backupCodesCount || 0,
        })
      }
    } catch (e) {
      console.warn('获取 2FA 状态异常:', e)
    }
  }

  useEffect(() => {
    fetchTwoFactorStatus()
  }, [])

  const handleStartTwoFactorSetup = async () => {
    setBindingTwoFactor(true)
    try {
      const res = await fetch('/api/auth/2fa/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      })
      const data = await res.json()
      if (data.success) {
        setTwoFactorSetupData(data)
        setTwoFactorConfirmCode('')
        setShowTwoFactorSetupDialog(true)
      } else {
        toast({
          variant: 'destructive',
          title: '初始化 2FA 失败',
          description: data.error || '无法生成密钥',
        })
      }
    } catch (e: any) {
      toast({
        variant: 'destructive',
        title: '请求异常',
        description: e.message || '无法连通 2FA 生成服务',
      })
    } finally {
      setBindingTwoFactor(false)
    }
  }

  const handleVerifyAndEnableTwoFactor = async () => {
    if (!twoFactorSetupData || !twoFactorSetupData.setupToken || !twoFactorConfirmCode.trim()) {
      toast({
        variant: 'destructive',
        title: '请输入 6 位动态口令',
        description: '请在输入框中填入手机身份验证器生成的 6 位数字验证码',
      })
      return
    }
    setBindingTwoFactor(true)
    try {
      const res = await fetch('/api/auth/2fa/verify-binding', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          setupToken: twoFactorSetupData.setupToken,
          code: twoFactorConfirmCode.trim(),
        }),
      })
      const data = await res.json()
      if (data.success) {
        toast({
          title: '2FA 双因子认证已成功启用！',
          description: data.message || '后续登录将受到动态验证码保护',
        })
        setShowTwoFactorSetupDialog(false)
        setTwoFactorStatus({
          enabled: true,
          bound: true,
          boundAt: new Date().toISOString(),
          backupCodesCount: twoFactorSetupData?.backupCodes?.length || 8,
        })
        setTimeout(() => fetchTwoFactorStatus(), 500)
      } else {
        toast({
          variant: 'destructive',
          title: '验证未通过',
          description: data.error || '口令错误，请核对手机时间后重试',
        })
      }
    } catch (e: any) {
      toast({
        variant: 'destructive',
        title: '请求异常',
        description: e.message || '网络错误，无法完成 2FA 绑定',
      })
    } finally {
      setBindingTwoFactor(false)
    }
  }

  const handleDisableTwoFactor = async () => {
    setDisablingTwoFactor(true)
    try {
      const res = await fetch('/api/auth/2fa/disable', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: twoFactorDisableCode.trim() }),
      })
      const data = await res.json()
      if (data.success) {
        toast({
          title: '2FA 已成功停用',
          description: data.message || '已恢复常规密码登录保护',
        })
        setShowTwoFactorDisableDialog(false)
        setTwoFactorDisableCode('')
        setTwoFactorStatus({ enabled: false, bound: false, boundAt: null, backupCodesCount: 0 })
        setTimeout(() => fetchTwoFactorStatus(), 500)
      } else {
        toast({
          variant: 'destructive',
          title: '停用失败',
          description: data.error || '动态验证码错误，无法解绑',
        })
      }
    } catch (e: any) {
      toast({
        variant: 'destructive',
        title: '请求异常',
        description: e.message || '无法完成 2FA 解绑',
      })
    } finally {
      setDisablingTwoFactor(false)
    }
  }

  // ---- 安全入口 ----
  const generateEntranceCode = () => {
    const chars = 'abcdefghijklmnopqrstuvwxyz0123456789'
    let randomStr = ''
    for (let i = 0; i < 10; i++) randomStr += chars.charAt(Math.floor(Math.random() * chars.length))
    return `safe_${randomStr}`
  }

  const handleGenerateEntranceCode = () => {
    const generated = generateEntranceCode()
    updateConfig({ securityEntranceCode: generated })
    persistSettingItem('security_entrance_code', generated, 'security', '1Panel 安全入口凭证代码', 'string')
    toast({
      title: '已生成新安全入口代码',
      description: `新入口标识: ${generated}，请务必记录并保存`,
    })
  }

  const handleToggleEntrance = (val: boolean) => {
    const prevEnabled = appConfig.securityEntranceEnabled
    const prevCode = appConfig.securityEntranceCode
    updateConfig({ securityEntranceEnabled: val })
    if (val && !appConfig.securityEntranceCode) {
      const targetCode = generateEntranceCode()
      updateConfig({ securityEntranceCode: targetCode })
      persistSettingItem('security_entrance_code', targetCode, 'security', '1Panel 安全入口凭证代码', 'string', false, {
        silent: true,
        rollback: () => updateConfig({ securityEntranceCode: prevCode }),
      })
    }
    persistSettingItem('security_entrance_enabled', String(val), 'security', '1Panel 安全入口开关', 'boolean', false, {
      silent: true,
      rollback: () => updateConfig({ securityEntranceEnabled: prevEnabled }),
    })
    toast({
      title: val ? '安全入口已开启' : '安全入口已关闭',
      description: val ? '请务必妥善保存下方的安全入口链接！' : '已恢复常规登录入口',
    })
  }

  const entranceUrl = `${currentOrigin || 'https://admin.lacs.cc'}/login?entrance=${
    appConfig.securityEntranceCode || 'safe_entrance'
  }`

  const handleCopyEntrance = async (url: string) => {
    const ok = await copyText(url)
    if (!ok) return
    setCopiedEntrance(true)
    setTimeout(() => setCopiedEntrance(false), 2000)
    toast({ title: '安全入口链接已复制', description: '请将此链接添加到浏览器书签或妥善备份' })
  }

  const toggleAccess = (
    field: 'enableApiKeyAuth' | 'enableRateLimiting' | 'enableStrictUserAgent' | 'enableRequestSignature',
    key: string,
    desc: string
  ) => (val: boolean) => {
    const prev = appConfig[field]
    updateConfig({ [field]: val } as any)
    persistSettingItem(key, String(val), 'security', desc, 'boolean', false, {
      silent: true,
      rollback: () => updateConfig({ [field]: prev } as any),
    })
  }

  return (
    <div className="grid grid-cols-1 gap-5 items-start xl:grid-cols-2">
      {/* 接口与访问控制 */}
      <SettingCard
        icon={Shield}
        tone="emerald"
        title="接口与访问控制"
        description="接口密钥鉴权、调用频率限制、防重放签名与登录会话有效期"
      >
        <RowGroup>
          <SettingRow
            title="API Key 强制验证"
            description="生成激活码等写操作必须在 Header 携带有效 Key"
          >
            <div className="flex items-center gap-2.5">
              <SavedHint saving={savingKey === 'enable_api_key_auth'} saved={savedKey === 'enable_api_key_auth'} />
              <Switch
                checked={appConfig.enableApiKeyAuth}
                onCheckedChange={toggleAccess('enableApiKeyAuth', 'enable_api_key_auth', 'API Key 强制验证')}
              />
            </div>
          </SettingRow>

          <SettingRow title="接口频率限制" description="限制单个 IP 每分钟的最高请求频次">
            <div className="flex items-center gap-2.5">
              <SavedHint saving={savingKey === 'enable_rate_limiting'} saved={savedKey === 'enable_rate_limiting'} />
              <Switch
                checked={appConfig.enableRateLimiting}
                onCheckedChange={toggleAccess('enableRateLimiting', 'enable_rate_limiting', '接口频率限制')}
              />
            </div>
          </SettingRow>

          <SettingRow title="严格 User-Agent 校验" description="仅放行正版桌面客户端的 UA 请求">
            <div className="flex items-center gap-2.5">
              <SavedHint
                saving={savingKey === 'enable_strict_user_agent'}
                saved={savedKey === 'enable_strict_user_agent'}
              />
              <Switch
                checked={appConfig.enableStrictUserAgent}
                onCheckedChange={toggleAccess('enableStrictUserAgent', 'enable_strict_user_agent', '严格 User-Agent 校验')}
              />
            </div>
          </SettingRow>

          <SettingRow title="HMAC 请求签名验证" description="要求请求附带防重放时间戳及随机数验签">
            <div className="flex items-center gap-2.5">
              <SavedHint
                saving={savingKey === 'enable_request_signature'}
                saved={savedKey === 'enable_request_signature'}
              />
              <Switch
                checked={appConfig.enableRequestSignature}
                onCheckedChange={toggleAccess('enableRequestSignature', 'enable_request_signature', 'HMAC 请求签名验证')}
              />
            </div>
          </SettingRow>

          <SettingRow title="管理员登录会话时长" description="登录凭据 Token 的有效保持周期">
            <Select
              value={appConfig.jwtExpirationHours}
              onValueChange={(val) => {
                const prev = appConfig.jwtExpirationHours
                updateConfig({ jwtExpirationHours: val })
                persistSettingItem('jwt_expiration_hours', val, 'security', '管理员登录会话时长', 'number', false, {
                  silent: true,
                  rollback: () => updateConfig({ jwtExpirationHours: prev }),
                })
              }}
            >
              <SelectTrigger className="h-8 w-[110px] rounded-lg text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="rounded-xl">
                <SelectItem value="12">12 小时</SelectItem>
                <SelectItem value="24">24 小时</SelectItem>
                <SelectItem value="72">3 天</SelectItem>
                <SelectItem value="168">7 天</SelectItem>
              </SelectContent>
            </Select>
          </SettingRow>

          <SettingRow title="API Key 有效期" description="接口鉴权密钥签发后的有效时长">
            <Select
              value={appConfig.apiKeyExpirationHours}
              onValueChange={(val) => {
                const prev = appConfig.apiKeyExpirationHours
                updateConfig({ apiKeyExpirationHours: val })
                persistSettingItem('api_key_expiration_hours', val, 'security', 'API Key 有效期（小时）', 'number', false, {
                  silent: true,
                  rollback: () => updateConfig({ apiKeyExpirationHours: prev }),
                })
              }}
            >
              <SelectTrigger className="h-8 w-[110px] rounded-lg text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="rounded-xl">
                <SelectItem value="1">1 小时</SelectItem>
                <SelectItem value="6">6 小时</SelectItem>
                <SelectItem value="24">24 小时</SelectItem>
                <SelectItem value="72">3 天</SelectItem>
              </SelectContent>
            </Select>
          </SettingRow>

          <SettingRow
            title="登录与审计日志"
            description="登录行为与设置变更记录已独立成页，可在日志页拉黑 IP / 设备指纹"
          >
            <LoginLogLinks />
          </SettingRow>
        </RowGroup>
      </SettingCard>

      {/* 登录入口与双因子 */}
      <SettingCard
        icon={ShieldAlert}
        tone="blue"
        title="登录入口与双因子"
        description="1Panel 风格安全入口、防暴力破解锁定与 TOTP 双因子身份认证"
        actions={
          appConfig.securityEntranceEnabled ? (
            <Badge variant="secondary" className="border-0 bg-emerald-500/10 text-[10px] text-emerald-600 dark:text-emerald-400">
              安全入口已启用
            </Badge>
          ) : (
            <Badge variant="outline" className="text-[10px] text-muted-foreground">
              常规登录
            </Badge>
          )
        }
      >
        <RowGroup>
          {/* 1Panel 安全入口 */}
          <RowGroup className="divide-y divide-border/60">
            <SettingRow
              title={
                <span className="flex items-center gap-1.5">
                  <ShieldAlert className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                  1Panel 安全入口防护
                </span>
              }
              description="开启后只能通过指定安全入口登录面板，直接访问 /login 或 /admin 返回 404 隐藏后台"
            >
              <Switch
                checked={appConfig.securityEntranceEnabled}
                onCheckedChange={handleToggleEntrance}
              />
            </SettingRow>

            <SettingRow
              title="安全入口识别代码 (Path / Token)"
              description={
                <span>
                  可直接使用下方完整链接登录，也可将 <Code>?entrance=</Code> 参数替换为自定义值
                </span>
              }
              stacked
            >
              <div className="flex items-center gap-2">
                <Input
                  type="text"
                  value={appConfig.securityEntranceCode}
                  onChange={(e) => updateConfig({ securityEntranceCode: e.target.value })}
                  placeholder="例如: safe_8k9x2p"
                  className="h-8 flex-1 rounded-lg font-mono text-xs"
                />
                <Button
                  size="sm"
                  variant="outline"
                  onClick={handleGenerateEntranceCode}
                  className="h-8 whitespace-nowrap rounded-lg px-2.5 text-xs"
                >
                  <RefreshCw className="mr-1 h-3 w-3" />
                  随机生成
                </Button>
                <Button
                  size="sm"
                  onClick={() =>
                    persistSettingItem(
                      'security_entrance_code',
                      appConfig.securityEntranceCode,
                      'security',
                      '1Panel 安全入口凭证代码',
                      'string'
                    )
                  }
                  disabled={savingKey === 'security_entrance_code'}
                  className="h-8 whitespace-nowrap rounded-lg px-3 text-xs"
                >
                  保存
                </Button>
              </div>
            </SettingRow>

            <div className="space-y-2 p-4">
              <div className="rounded-xl border border-border/70 bg-muted/30 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-[11px] font-medium text-foreground">
                    <Key className="h-3.5 w-3.5 text-blue-500" />
                    <span>完整安全入口登录链接</span>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => handleCopyEntrance(entranceUrl)}
                    className="h-6 rounded-md px-2 text-[11px]"
                  >
                    {copiedEntrance ? (
                      <>
                        <Check className="mr-1 h-3 w-3 text-emerald-500" />
                        已复制
                      </>
                    ) : (
                      <>
                        <Copy className="mr-1 h-3 w-3" />
                        复制链接
                      </>
                    )}
                  </Button>
                </div>
                <div className="select-all break-all rounded-lg border border-border/60 bg-card px-2.5 py-1.5 font-mono text-xs text-blue-600 dark:text-blue-400">
                  {entranceUrl}
                </div>
                <div className="text-[10px] leading-relaxed text-muted-foreground">
                  提示：开启安全入口后，直接访问 <Code>/login</Code> 或 <Code>/admin</Code> 将隐藏并返回 404，
                  必须使用上方携带入口密钥的 URL 访问。
                </div>
              </div>

              <Notice tone="amber" icon={ShieldAlert}>
                <div className="font-semibold">防暴力破解防御机制已就绪</div>
                <div>
                  任何 IP 连续登录失败超过 <strong>3 次</strong>，系统将自动封禁该 IP <strong>15 分钟</strong>{' '}
                  并通过 Webhook 推送告警，可在登录日志中手动提前解封。
                </div>
              </Notice>
            </div>
          </RowGroup>

          {/* 2FA */}
          <div className="space-y-3 p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-0.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                  <QrCode className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                  <span>双因子身份验证 (2FA / TOTP)</span>
                  {twoFactorStatus.enabled ? (
                    <Badge
                      variant="secondary"
                      className="border-0 bg-emerald-500/10 text-[10px] text-emerald-600 dark:text-emerald-400"
                    >
                      <ShieldCheck className="mr-1 h-3 w-3" />
                      已启用
                    </Badge>
                  ) : (
                    <Badge variant="outline" className="text-[10px] text-muted-foreground">
                      未开启
                    </Badge>
                  )}
                </div>
                <div className="text-[11px] leading-relaxed text-muted-foreground">
                  基于 RFC 6238 标准，支持 Google Authenticator、Microsoft Authenticator 等离线 6 位动态口令
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                {twoFactorStatus.enabled ? (
                  <>
                    <span className="hidden text-[11px] text-muted-foreground sm:block">
                      剩余应急码:{' '}
                      <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                        {twoFactorStatus.backupCodesCount}
                      </span>{' '}
                      个
                    </span>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setTwoFactorDisableCode('')
                        setShowTwoFactorDisableDialog(true)
                      }}
                      className="h-8 rounded-lg border-rose-200 px-3 text-xs text-rose-600 hover:bg-rose-50 hover:text-rose-700 dark:border-rose-900/50 dark:hover:bg-rose-950/30"
                    >
                      停用 2FA
                    </Button>
                  </>
                ) : (
                  <Button
                    size="sm"
                    onClick={handleStartTwoFactorSetup}
                    disabled={bindingTwoFactor}
                    className="h-8 rounded-lg px-3 text-xs"
                  >
                    <QrCode className={`mr-1.5 h-3.5 w-3.5 ${bindingTwoFactor ? 'animate-spin' : ''}`} />
                    配置并开启 2FA
                  </Button>
                )}
              </div>
            </div>

            {twoFactorStatus.enabled && twoFactorStatus.boundAt && (
              <Notice tone="emerald" className="flex items-center justify-between">
                <span>绑定时间：{new Date(twoFactorStatus.boundAt).toLocaleString('zh-CN')}</span>
                <span className="font-mono">备用恢复码可用: {twoFactorStatus.backupCodesCount} / 8</span>
              </Notice>
            )}
          </div>
        </RowGroup>
      </SettingCard>

      {/* 2FA 绑定激活弹窗 */}
      <Dialog open={showTwoFactorSetupDialog} onOpenChange={setShowTwoFactorSetupDialog}>
        <DialogContent className="max-w-md rounded-2xl sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-semibold">
              <QrCode className="h-5 w-5 text-blue-600 dark:text-blue-400" />
              配置 TOTP 双因子身份验证 (2FA)
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              使用手机身份验证器扫描二维码，输入 6 位验证码以完成安全绑定
            </DialogDescription>
          </DialogHeader>

          {twoFactorSetupData && (
            <div className="space-y-4 py-2 text-xs">
              {/* 步骤 1: 扫描二维码 */}
              <div className="space-y-3 rounded-xl border border-border/70 bg-muted/30 p-3.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-blue-600 text-[10px] font-bold text-white">
                    1
                  </span>
                  <span>使用手机验证器 App 扫码</span>
                </div>
                <div className="flex flex-col items-center gap-4 sm:flex-row">
                  <div className="shrink-0 rounded-xl border border-border bg-white p-2 shadow-sm">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={twoFactorSetupData.qrCodeDataUrl} alt="TOTP 2FA 二维码" className="h-36 w-36" />
                  </div>
                  <div className="space-y-2 text-[11px] leading-relaxed text-muted-foreground">
                    <p>
                      支持 <strong>Google Authenticator</strong>、<strong>Microsoft Authenticator</strong>、
                      <strong>1Password</strong>、<strong>Bitwarden</strong> 等主流 TOTP 客户端。
                    </p>
                    <div className="pt-1">
                      <div className="mb-1 text-[10px] font-medium text-muted-foreground">
                        若无法扫码，可手动录入 Base32 密钥：
                      </div>
                      <div className="flex items-center gap-1.5">
                        <code className="select-all break-all rounded border border-border bg-card px-2 py-1 font-mono text-[10px] text-blue-600 dark:text-blue-400">
                          {twoFactorSetupData.secret}
                        </code>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-6 w-6 shrink-0 p-0"
                          onClick={async () => {
                            await copyText(twoFactorSetupData.secret)
                            setCopiedTwoFactorSecret(true)
                            setTimeout(() => setCopiedTwoFactorSecret(false), 2000)
                            toast({ title: '2FA 密钥已复制' })
                          }}
                        >
                          {copiedTwoFactorSecret ? (
                            <Check className="h-3 w-3 text-emerald-600" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                        </Button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* 步骤 2: 应急备用码 */}
              <div className="space-y-2 rounded-xl border border-amber-500/20 bg-amber-500/5 p-3.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-900 dark:text-amber-300">
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-amber-600 text-[10px] font-bold text-white">
                      2
                    </span>
                    <span>妥善保存应急备用码 (重要)</span>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-6 border-amber-300 px-2 text-[10px] text-amber-800 dark:border-amber-700/60 dark:text-amber-300"
                    onClick={async () => {
                      await copyText(twoFactorSetupData.backupCodes.join('\n'))
                      setCopiedBackupCodes(true)
                      setTimeout(() => setCopiedBackupCodes(false), 2000)
                      toast({ title: '8 个应急备用码已复制到剪贴板' })
                    }}
                  >
                    {copiedBackupCodes ? (
                      <>
                        <Check className="mr-1 h-3 w-3 text-emerald-600" />
                        已复制备用码
                      </>
                    ) : (
                      <>
                        <Copy className="mr-1 h-3 w-3" />
                        一键复制备用码
                      </>
                    )}
                  </Button>
                </div>
                <div className="text-[10px] leading-relaxed text-amber-800 dark:text-amber-300/90">
                  若手机遗失或无法接收验证码，每个备用码可作为一次性通行证应急登录后台（每个备用码仅限使用一次）。
                </div>
                <div className="grid grid-cols-4 gap-1.5 pt-1">
                  {twoFactorSetupData.backupCodes.map((code, idx) => (
                    <div
                      key={idx}
                      className="select-all rounded border border-amber-300/40 bg-card px-2 py-1 text-center font-mono text-[11px] font-semibold text-amber-900 dark:border-amber-700/40 dark:text-amber-200"
                    >
                      {code}
                    </div>
                  ))}
                </div>
              </div>

              {/* 步骤 3: 输入 6 位动态口令 */}
              <div className="space-y-2 rounded-xl border border-border/70 bg-muted/30 p-3.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-600 text-[10px] font-bold text-white">
                    3
                  </span>
                  <span>输入 App 当前显示的 6 位验证码以确认</span>
                </div>
                <div className="flex items-center gap-2 pt-1">
                  <Input
                    type="text"
                    maxLength={6}
                    placeholder="例如: 123456"
                    value={twoFactorConfirmCode}
                    onChange={(e) => setTwoFactorConfirmCode(e.target.value.replace(/\D/g, ''))}
                    className="h-10 rounded-xl text-center font-mono text-base font-bold tracking-[0.3em]"
                    autoFocus
                  />
                  <Button
                    type="button"
                    onClick={handleVerifyAndEnableTwoFactor}
                    disabled={bindingTwoFactor || twoFactorConfirmCode.length !== 6}
                    className="h-10 whitespace-nowrap rounded-xl bg-emerald-600 px-5 text-xs font-medium text-white hover:bg-emerald-500"
                  >
                    {bindingTwoFactor ? '验证中...' : '验证并启用'}
                  </Button>
                </div>
              </div>
            </div>
          )}

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setShowTwoFactorSetupDialog(false)}
              className="h-8 rounded-xl text-xs"
            >
              取消
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 2FA 停用确认弹窗 */}
      <Dialog open={showTwoFactorDisableDialog} onOpenChange={setShowTwoFactorDisableDialog}>
        <DialogContent className="max-w-sm rounded-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-semibold text-rose-600 dark:text-rose-400">
              <ShieldAlert className="h-5 w-5" />
              停用双因子认证 (2FA)
            </DialogTitle>
            <DialogDescription className="text-xs leading-relaxed text-muted-foreground">
              停用后将仅使用账号密码登录后台，降低账户防御能力。为确认管理员身份，请输入当前验证器中的 6 位动态口令。
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2 text-xs">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-foreground">6 位动态口令</label>
              <Input
                type="text"
                maxLength={6}
                placeholder="6 位数字口令"
                value={twoFactorDisableCode}
                onChange={(e) => setTwoFactorDisableCode(e.target.value.replace(/\D/g, ''))}
                className="h-10 rounded-xl text-center font-mono text-base font-bold tracking-[0.25em]"
                autoFocus
              />
            </div>
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setShowTwoFactorDisableDialog(false)}
              className="h-8 rounded-xl text-xs"
            >
              取消
            </Button>
            <Button
              onClick={handleDisableTwoFactor}
              disabled={disablingTwoFactor || twoFactorDisableCode.length !== 6}
              className="h-8 rounded-xl bg-rose-600 text-xs text-white hover:bg-rose-700"
            >
              {disablingTwoFactor ? '停用中...' : '确认停用 2FA'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
