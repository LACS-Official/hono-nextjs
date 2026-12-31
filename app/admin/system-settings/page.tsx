'use client'

import React, { useState, useEffect } from 'react'
import {
  Settings,
  Database,
  Shield,
  FileText,
  Bell,
  RefreshCw,
  Plus,
  Trash2,
  Search,
  History,
  ShieldAlert,
  ShieldCheck,
  Monitor,
  Smartphone,
  Laptop,
  Globe,
  MoreHorizontal,
  Sliders,
  Mail,
  HardDrive,
  Activity,
  Layers,
  Cpu,
  CheckCircle2,
  AlertTriangle,
  Github,
  Copy,
  Check,
  ExternalLink,
  Key,
  KeyRound,
  QrCode,
  Terminal,
  Zap,
  Send,
  HeartPulse
} from 'lucide-react'

import NeonRealtimePanel from '@/components/NeonRealtimePanel'
import DbFailoverPanel from '@/components/DbFailoverPanel'
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { useToast } from "@/hooks/use-toast"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import dayjs from 'dayjs'

const categoryConfig: Record<string, { name: string; icon: React.ReactNode }> = {
  display: { name: '显示外观', icon: <Monitor className="h-4 w-4" /> },
  security: { name: '安全访问', icon: <Shield className="h-4 w-4" /> },
  api: { name: '网络API', icon: <Globe className="h-4 w-4" /> },
  notification: { name: '通知与 Webhook', icon: <Bell className="h-4 w-4" /> },
  database: { name: '数据维护', icon: <Database className="h-4 w-4" /> },
  system: { name: '系统配置', icon: <Settings className="h-4 w-4" /> },
  logging: { name: '日志配置', icon: <FileText className="h-4 w-4" /> },
  other: { name: '其他配置', icon: <Settings className="h-4 w-4" /> }
}

interface SystemSetting {
  id: string
  category: string
  key: string
  value: string
  description: string
  type: string
  isSecret: boolean
  isRequired: boolean
  validationRules: any
  createdAt: string
  updatedAt: string
  updatedBy: string
}

interface AuditLog {
  id: string
  settingId: string
  action: string
  oldValue: string
  newValue: string
  reason: string
  userId: string
  timestamp: string
  settingKey: string
  settingCategory: string
}

interface LoginLog {
  id: string
  userId: string
  email: string
  ipAddress: string
  userAgent: string
  loginTime: string
  isActive: boolean
  deviceInfo: {
    device: { type: string; model: string; vendor: string }
    os: { name: string; version: string }
    browser: { name: string; version: string }
  }
}

interface AppConfigState {
  compactMode: boolean
  enableAnimations: boolean
  defaultPageSize: string
  maskSensitiveData: boolean
  systemTitle: string

  enableApiKeyAuth: boolean
  enableRateLimiting: boolean
  enableStrictUserAgent: boolean
  enableRequestSignature: boolean
  apiKeyExpirationHours: string
  jwtExpirationHours: string

  // MCP 服务（本地 Agent 接入）总开关与访问密钥（存数据库）
  mcpEnabled: boolean
  mcpReadKey: string
  mcpWriteKey: string

  allowedOrigins: string[]

  // 1Panel 安全入口与登录防护
  securityEntranceEnabled: boolean
  securityEntranceCode: string

  // GitHub 与外部集成
  githubToken: string
  cronSecret: string

  // 夸克归档执行器（配置存数据库）
  quarkWorkerToken: string
  quarkCliPath: string
  quarkRootFid: string
  quarkDownloadDir: string
  quarkPollMinutes: string
  quarkShareTitlePrefix: string
  quarkTargetFolder: string
  quarkSyncRepos: string
  quarkFolderPrefix: string

  mailProvider: string
  resendApiKey: string
  resendFrom: string
  smtpHost: string
  smtpPort: string
  smtpSecure: boolean
  smtpUser: string
  smtpPass: string
  smtpFrom: string
  notifySuspiciousLogin: boolean
  notifyDailyDigest: boolean

  // Webhook 机器人与外部推送配置
  webhookEnabled: boolean
  webhookUrl: string
  webhookSecret: string
  webhookPlatform: string
  webhookEventSuspiciousLogin: boolean
  webhookEventVipActivation: boolean
  webhookEventSystemError: boolean

  autoCleanupExpiredCodes: boolean
  logRetentionDays: string
}

const defaultAppConfig: AppConfigState = {
  compactMode: false,
  enableAnimations: true,
  defaultPageSize: '20',
  maskSensitiveData: true,
  systemTitle: '玩机管家管理后台',

  securityEntranceEnabled: false,
  securityEntranceCode: '',

  enableApiKeyAuth: true,
  enableRateLimiting: true,
  enableStrictUserAgent: false,
  enableRequestSignature: false,
  apiKeyExpirationHours: '24',
  jwtExpirationHours: '24',

  mcpEnabled: true,
  mcpReadKey: '',
  mcpWriteKey: '',

  allowedOrigins: ['https://admin.lacs.cc', 'http://localhost:29351', 'http://localhost:3000'],

  githubToken: '',
  cronSecret: '',

  quarkWorkerToken: '',
  quarkCliPath: '',
  quarkRootFid: '0',
  quarkDownloadDir: '/tmp/admt-quark-sync',
  quarkPollMinutes: '10',
  quarkShareTitlePrefix: 'ADMT',
  quarkTargetFolder: '',
  quarkSyncRepos: '',
  quarkFolderPrefix: '',

  mailProvider: 'resend',
  resendApiKey: '',
  resendFrom: '玩机管家 <onboarding@resend.dev>',
  smtpHost: 'smtp.qq.com',
  smtpPort: '465',
  smtpSecure: true,
  smtpUser: '',
  smtpPass: '',
  smtpFrom: '',
  notifySuspiciousLogin: true,
  notifyDailyDigest: false,

  webhookEnabled: false,
  webhookUrl: '',
  webhookSecret: '',
  webhookPlatform: 'generic',
  webhookEventSuspiciousLogin: true,
  webhookEventVipActivation: true,
  webhookEventSystemError: true,

  autoCleanupExpiredCodes: true,
  logRetentionDays: '30'
}

export default function SystemSettingsPage() {
  const { toast } = useToast()
  const [settings, setSettings] = useState<SystemSetting[]>([])
  const [loading, setLoading] = useState(false)
  const [activeTab, setActiveTab] = useState('appearance')
  const validTabs = ['appearance', 'security', 'notifications', 'integrations', 'data', 'login-logs', 'audit', 'raw-settings']
  const [searchText, setSearchText] = useState('')
  const [selectedCategory, setSelectedCategory] = useState<string>('all')
  const [savingKey, setSavingKey] = useState<string | null>(null)
  const [dbHealthStatus, setDbHealthStatus] = useState<'checking' | 'healthy' | 'error'>('healthy')
  const [dbLatency, setDbLatency] = useState<number | null>(null)

  // 审计与登录日志
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([])
  const [auditLogsLoading, setAuditLogsLoading] = useState(false)
  const [loginLogs, setLoginLogs] = useState<LoginLog[]>([])
  const [loginLogsLoading, setLoginLogsLoading] = useState(false)
  
  // 对话框状态
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null)
  const [blockDialogOpen, setBlockDialogOpen] = useState(false)
  const [blockTarget, setBlockTarget] = useState<{ type: 'ip' | 'device'; value: string; label: string } | null>(null)
  const [blockReason, setBlockReason] = useState('')

  // 原始设置添加弹窗
  const [createModalOpen, setCreateModalOpen] = useState(false)
  const [newSettingKey, setNewSettingKey] = useState('')
  const [newSettingCategory, setNewSettingCategory] = useState('system')
  const [newSettingValue, setNewSettingValue] = useState('')
  const [newSettingDesc, setNewSettingDesc] = useState('')
  const [newSettingType, setNewSettingType] = useState('string')

  // UI 配置状态
  const [appConfig, setAppConfig] = useState<AppConfigState>(defaultAppConfig)
  const [newOriginInput, setNewOriginInput] = useState('')

  // GitHub 测试与同步状态
  const [testingGithubToken, setTestingGithubToken] = useState(false)
  const [githubQuota, setGithubQuota] = useState<{
    hasToken: boolean
    limit: number
    remaining: number
    resetTime: string | null
    user: string | null
  } | null>(null)
  const [triggeringSync, setTriggeringSync] = useState(false)
  const [copiedCommand, setCopiedCommand] = useState(false)
  const [copiedSecret, setCopiedSecret] = useState(false)
  const [copiedMcpConfig, setCopiedMcpConfig] = useState(false)
  const [mcpKeyVisible, setMcpKeyVisible] = useState({ read: false, write: false })
  const [testingCronSecret, setTestingCronSecret] = useState(false)
  const [currentOrigin, setCurrentOrigin] = useState('')

  // 面板自动任务状态
  const [triggeringKeepAlive, setTriggeringKeepAlive] = useState(false)
  const [keepAliveResult, setKeepAliveResult] = useState<{
    success: boolean
    timestamp: string
    authType?: string
    durationMs?: number
    probes?: Array<{ table: string; reachable: boolean; rowCount: number | null; durationMs: number; detail?: string }>
    error?: string
    alert?: { sent: boolean; reason?: string }
    auditCleanup?: { ok: boolean; deleted?: number; retentionDays?: number; cutoff?: string; via?: string; error?: string }
  } | null>(null)
  const [keepAliveLastRun, setKeepAliveLastRun] = useState<string | null>(null)

  useEffect(() => {
    if (typeof window !== 'undefined') {
      setCurrentOrigin(window.location.origin)
    }
  }, [])

  const handleTestGithubToken = async (tokenOverride?: string) => {
    setTestingGithubToken(true)
    try {
      const res = await fetch('/api/system-settings/test-github', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: tokenOverride !== undefined ? tokenOverride : appConfig.githubToken }),
      })
      const result = await res.json()
      if (result.success && result.data) {
        setGithubQuota(result.data)
        toast({
          title: "GitHub 配额检测成功",
          description: result.message || `当前剩余配额: ${result.data.remaining}/${result.data.limit}`,
        })
      } else {
        toast({
          variant: "destructive",
          title: "检测失败",
          description: result.error || "无法验证 GitHub Token",
        })
      }
    } catch (e: any) {
      toast({
        variant: "destructive",
        title: "请求异常",
        description: e.message || "无法连接 GitHub 验证服务",
      })
    } finally {
      setTestingGithubToken(false)
    }
  }

  const handleTestCronSecret = async () => {
    if (!appConfig.cronSecret) {
      toast({
        variant: "destructive",
        title: "请先配置或生成 Cron Secret",
        description: "密钥为空，无法进行鉴权有效性测试",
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
          title: "Cron 密钥鉴权检测通过",
          description: result.message || "密钥格式与运行时鉴权匹配成功，可安全用于 1Panel / Linux crontab 外部调度",
        })
      } else {
        toast({
          variant: "destructive",
          title: "Cron Secret 验证未通过",
          description: result.error || "未能通过密钥鉴权测试",
        })
      }
    } catch (e: any) {
      toast({
        variant: "destructive",
        title: "测试异常",
        description: e.message || "无法连接 Cron 鉴权测试接口",
      })
    } finally {
      setTestingCronSecret(false)
    }
  }

  const handleTriggerGithubSync = async () => {
    setTriggeringSync(true)
    try {
      const url = appConfig.cronSecret ? `/api/cron/github-sync?token=${encodeURIComponent(appConfig.cronSecret)}` : '/api/cron/github-sync'
      const res = await fetch(url)
      const result = await res.json()
      if (result.success) {
        const total = result.totalSoftware ?? result.total ?? 0
        const synced = result.syncedSoftware ?? result.successCount ?? 0
        const added = result.totalVersionsAdded ?? result.newVersionsCount ?? 0
        const authBadge = result.authType === 'cron_secret'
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
          variant: "destructive",
          title: "同步失败",
          description: result.error || "未能完成软件批量同步",
        })
      }
    } catch (e: any) {
      toast({
        variant: "destructive",
        title: "请求异常",
        description: e.message || "请求自动同步接口超时",
      })
    } finally {
      setTriggeringSync(false)
    }
  }

  /**
   * 手动触发面板自动任务（Supabase 保活 / 故障转移探测 / 每日备份 / 审计日志清理）
   * 复用系统设置中的 Cron Secret 作为鉴权凭证，行为与 1Panel 外部调度一致
   */
  const handleTriggerKeepAlive = async (sendTestAlert = false) => {
    setTriggeringKeepAlive(true)
    try {
      const secret = appConfig.cronSecret?.trim()
      const query = [
        secret ? `token=${encodeURIComponent(secret)}` : '',
        sendTestAlert ? 'alert=1' : '',
      ].filter(Boolean).join('&')
      const url = `/api/cron/keep-alive${query ? `?${query}` : ''}`
      const res = await fetch(url, { cache: 'no-store' })
      const result = await res.json()
      setKeepAliveResult(result)
      setKeepAliveLastRun(new Date().toLocaleString('zh-CN', { hour12: false }))

      if (result.success) {
        const reachable = result.probes?.filter((p: any) => p.reachable).length || 0
        const total = result.probes?.length || 0
        const cleanup = result.auditCleanup
        const cleanupHint =
          cleanup && cleanup.ok
            ? `审计日志清理 ${cleanup.deleted || 0} 条（保留 ${cleanup.retentionDays || 30} 天）。`
            : ''
        toast({
          title: `面板自动任务执行成功 · ${reachable}/${total} 项探针正常`,
          description: `耗时 ${result.durationMs}ms。${cleanupHint}${sendTestAlert ? ' 测试告警已尝试推送，请检查告警群。' : ''}`,
        })
      } else {
        toast({
          variant: "destructive",
          title: "面板自动任务探针失败",
          description: result.error || "无法连接 Supabase 数据库，请检查项目是否已被暂停。",
        })
      }
    } catch (e: any) {
      const errResult = { success: false, timestamp: new Date().toISOString(), error: e?.message || '请求异常' }
      setKeepAliveResult(errResult)
      setKeepAliveLastRun(new Date().toLocaleString('zh-CN', { hour12: false }))
      toast({
        variant: "destructive",
        title: "请求异常",
        description: e?.message || "无法连接面板自动任务接口",
      })
    } finally {
      setTriggeringKeepAlive(false)
    }
  }

  const handleGenerateCronSecret = () => {
    const chars = 'abcdefghijklmnopqrstuvwxyz0123456789'
    let randomStr = ''
    for (let i = 0; i < 24; i++) {
      randomStr += chars.charAt(Math.floor(Math.random() * chars.length))
    }
    const generated = `lacs_cron_${randomStr}`
    setAppConfig(prev => ({ ...prev, cronSecret: generated }))
    toast({
      title: "已生成随机 Secret",
      description: "请点击「保存」以持久化并生效",
    })
  }

  const handleGenerateQuarkToken = () => {
    const chars = 'abcdefghijklmnopqrstuvwxyz0123456789'
    let randomStr = ''
    for (let i = 0; i < 32; i++) {
      randomStr += chars.charAt(Math.floor(Math.random() * chars.length))
    }
    const generated = `lacs_quark_${randomStr}`
    setAppConfig(prev => ({ ...prev, quarkWorkerToken: generated }))
    toast({
      title: "已生成执行器 Token",
      description: "请保存并重新复制执行器配置",
    })
  }

  const handleCopyWorkerConfig = () => {
    if (!appConfig.quarkWorkerToken) {
      toast({ variant: "destructive", title: "请先生成并保存执行器 Token" })
      return
    }
    handleCopyText(
      JSON.stringify({
        apiBase: currentOrigin || window.location.origin,
        token: appConfig.quarkWorkerToken,
      }, null, 2),
      'secret'
    )
  }

  const handleCopyText = (text: string, type: 'command' | 'secret') => {
    if (!text) return
    navigator.clipboard.writeText(text)
    if (type === 'command') {
      setCopiedCommand(true)
      setTimeout(() => setCopiedCommand(false), 2000)
    }
    toast({ title: "已复制到剪贴板" })
  }

  const [copiedEntrance, setCopiedEntrance] = useState(false)

  const handleGenerateEntranceCode = () => {
    const chars = 'abcdefghijklmnopqrstuvwxyz0123456789'
    let randomStr = ''
    for (let i = 0; i < 10; i++) {
      randomStr += chars.charAt(Math.floor(Math.random() * chars.length))
    }
    const generated = `safe_${randomStr}`
    setAppConfig(prev => ({ ...prev, securityEntranceCode: generated }))
    persistSettingItem('security_entrance_code', generated, 'security', '1Panel 安全入口凭证代码', 'string')
    toast({
      title: "已生成新安全入口代码",
      description: `新入口标识: ${generated}，请务必记录并保存`,
    })
  }

  const handleCopyEntrance = (url: string) => {
    if (!url) return
    navigator.clipboard.writeText(url)
    setCopiedEntrance(true)
    setTimeout(() => setCopiedEntrance(false), 2000)
    toast({
      title: "安全入口链接已复制",
      description: "请将此链接添加到浏览器书签或妥善备份",
    })
  }

  // MCP 访问密钥：在浏览器端生成（服务端不保留明文之外的副本），存数据库
  const handleGenerateMcpKey = async (scope: 'read' | 'write') => {
    const bytes = new Uint8Array(24)
    crypto.getRandomValues(bytes)
    const key = `lacs-${scope}-${Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('')}`
    const configKey = scope === 'read' ? 'mcp_read_key' : 'mcp_write_key'
    const label = scope === 'read' ? 'MCP 只读 Key' : 'MCP 写权限 Key'
    await persistSettingItem(configKey, key, 'mcp', label, 'string', true)
    setMcpKeyVisible(prev => ({ ...prev, [scope]: true }))
    try { navigator.clipboard.writeText(key) } catch {}
    toast({
      title: `${label}已生成并复制`,
      description: `Key: ${key.slice(0, 12)}… ；旧 Key 最长 30 秒后失效，请同步更新本地 Agent 配置`,
    })
  }

  const handleClearMcpKey = async (scope: 'read' | 'write') => {
    const configKey = scope === 'read' ? 'mcp_read_key' : 'mcp_write_key'
    const label = scope === 'read' ? 'MCP 只读 Key' : 'MCP 写权限 Key'
    await persistSettingItem(configKey, '', 'mcp', label, 'string', true)
    toast({ title: `${label}已清除`, description: '使用该 Key 的 Agent 将立即失去访问权限' })
  }

  // 2FA TOTP 状态与配置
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
          variant: "destructive",
          title: "初始化 2FA 失败",
          description: data.error || "无法生成密钥",
        })
      }
    } catch (e: any) {
      toast({
        variant: "destructive",
        title: "请求异常",
        description: e.message || "无法连通 2FA 生成服务",
      })
    } finally {
      setBindingTwoFactor(false)
    }
  }

  const handleVerifyAndEnableTwoFactor = async () => {
    if (!twoFactorSetupData || !twoFactorSetupData.setupToken || !twoFactorConfirmCode.trim()) {
      toast({
        variant: "destructive",
        title: "请输入 6 位动态口令",
        description: "请在输入框中填入手机身份验证器生成的 6 位数字验证码",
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
          title: "2FA 双因子认证已成功启用！",
          description: data.message || "后续登录将受到动态验证码保护",
        })
        setShowTwoFactorSetupDialog(false)
        // 立即乐观更新本地状态，无需等待网络返回
        setTwoFactorStatus({
          enabled: true,
          bound: true,
          boundAt: new Date().toISOString(),
          backupCodesCount: twoFactorSetupData?.backupCodes?.length || 8,
        })
        setTimeout(() => fetchTwoFactorStatus(), 500)
      } else {
        toast({
          variant: "destructive",
          title: "验证未通过",
          description: data.error || "口令错误，请核对手机时间后重试",
        })
      }
    } catch (e: any) {
      toast({
        variant: "destructive",
        title: "请求异常",
        description: e.message || "网络错误，无法完成 2FA 绑定",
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
          title: "2FA 已成功停用",
          description: data.message || "已恢复常规密码登录保护",
        })
        setShowTwoFactorDisableDialog(false)
        setTwoFactorDisableCode('')
        // 立即乐观更新本地状态
        setTwoFactorStatus({
          enabled: false,
          bound: false,
          boundAt: null,
          backupCodesCount: 0,
        })
        setTimeout(() => fetchTwoFactorStatus(), 500)
      } else {
        toast({
          variant: "destructive",
          title: "停用失败",
          description: data.error || "动态验证码错误，无法解绑",
        })
      }
    } catch (e: any) {
      toast({
        variant: "destructive",
        title: "请求异常",
        description: e.message || "无法完成 2FA 解绑",
      })
    } finally {
      setDisablingTwoFactor(false)
    }
  }

  // 邮件测试与保存状态
  const [testEmailTarget, setTestEmailTarget] = useState('')
  const [testEmailSending, setTestEmailSending] = useState(false)
  const [savingEmailSettings, setSavingEmailSettings] = useState(false)

  // Webhook 测试与保存状态
  const [savingWebhookSettings, setSavingWebhookSettings] = useState(false)
  const [testWebhookSending, setTestWebhookSending] = useState(false)
  const [testWebhookResult, setTestWebhookResult] = useState<{ success: boolean; message: string; durationMs?: number } | null>(null)

  // 快捷预设填充
  const applySmtpPreset = (preset: 'qq' | '163' | 'gmail' | 'aliyun') => {
    switch (preset) {
      case 'qq':
        setAppConfig(prev => ({
          ...prev,
          smtpHost: 'smtp.qq.com',
          smtpPort: '465',
          smtpSecure: true,
        }))
        toast({ title: "已应用 QQ 邮箱参数预设", description: "主机: smtp.qq.com, 端口: 465, SSL 加密" })
        break
      case '163':
        setAppConfig(prev => ({
          ...prev,
          smtpHost: 'smtp.163.com',
          smtpPort: '465',
          smtpSecure: true,
        }))
        toast({ title: "已应用 163 邮箱参数预设", description: "主机: smtp.163.com, 端口: 465, SSL 加密" })
        break
      case 'gmail':
        setAppConfig(prev => ({
          ...prev,
          smtpHost: 'smtp.gmail.com',
          smtpPort: '465',
          smtpSecure: true,
        }))
        toast({ title: "已应用 Gmail 参数预设", description: "主机: smtp.gmail.com, 端口: 465, SSL 加密" })
        break
      case 'aliyun':
        setAppConfig(prev => ({
          ...prev,
          smtpHost: 'smtp.mxhichina.com',
          smtpPort: '465',
          smtpSecure: true,
        }))
        toast({ title: "已应用阿里云企业邮预设", description: "主机: smtp.mxhichina.com, 端口: 465, SSL 加密" })
        break
    }
  }

  // 批量保存所有邮件设置
  const handleSaveEmailSettings = async () => {
    setSavingEmailSettings(true)
    try {
      const itemsToSave = [
        { key: 'mail_provider', value: appConfig.mailProvider, desc: '发信通道模式', type: 'string' as const },
        { key: 'resend_api_key', value: appConfig.resendApiKey, desc: 'Resend API Key', type: 'string' as const },
        { key: 'resend_from', value: appConfig.resendFrom, desc: 'Resend 发件人', type: 'string' as const },
        { key: 'smtp_host', value: appConfig.smtpHost, desc: 'SMTP 主机', type: 'string' as const },
        { key: 'smtp_port', value: appConfig.smtpPort, desc: 'SMTP 端口', type: 'number' as const },
        { key: 'smtp_secure', value: String(appConfig.smtpSecure), desc: 'SMTP SSL加密', type: 'boolean' as const },
        { key: 'smtp_user', value: appConfig.smtpUser, desc: 'SMTP 账号', type: 'string' as const },
        { key: 'smtp_pass', value: appConfig.smtpPass, desc: 'SMTP 授权码', type: 'string' as const },
        { key: 'smtp_from', value: appConfig.smtpFrom, desc: 'SMTP 发信签名', type: 'string' as const },
        { key: 'notify_suspicious_login', value: String(appConfig.notifySuspiciousLogin), desc: '异地登录告警', type: 'boolean' as const },
      ]

      for (const item of itemsToSave) {
        await persistSettingItem(item.key, item.value, 'notification', item.desc, item.type)
      }

      toast({
        title: "邮件与通知设置已保存",
        description: "发信通道配置已成功更新并即时生效",
      })
    } catch (err: any) {
      toast({
        variant: "destructive",
        title: "保存失败",
        description: err.message || "未能完全保存邮件设置，请重试",
      })
    } finally {
      setSavingEmailSettings(false)
    }
  }

  const handleSendTestEmail = async () => {
    if (!testEmailTarget.trim() || !testEmailTarget.includes('@')) {
      toast({
        variant: "destructive",
        title: "邮箱格式错误",
        description: "请输入接收测试邮件的有效邮箱地址",
      })
      return
    }

    setTestEmailSending(true)
    try {
      const res = await fetch('/api/system-settings/test-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          toEmail: testEmailTarget.trim(),
          provider: appConfig.mailProvider,
          resendApiKey: appConfig.resendApiKey,
          resendFrom: appConfig.resendFrom,
          smtpHost: appConfig.smtpHost,
          smtpPort: appConfig.smtpPort,
          smtpSecure: appConfig.smtpSecure,
          smtpUser: appConfig.smtpUser,
          smtpPass: appConfig.smtpPass,
          smtpFrom: appConfig.smtpFrom,
        }),
      })
      const result = await res.json()

      if (result.success) {
        toast({
          title: "测试邮件发送成功！",
          description: result.message || "测试邮件已成功投递至您的收件箱",
        })
      } else {
        toast({
          variant: "destructive",
          title: "发信测试未通过",
          description: result.error || "发信失败，请检查通道密钥与发件人域名配置",
        })
      }
    } catch (err: any) {
      toast({
        variant: "destructive",
        title: "请求异常",
        description: err.message || "网络错误，无法连接发信测试服务",
      })
    } finally {
      setTestEmailSending(false)
    }
  }

  // 批量保存 Webhook 设置
  const handleSaveWebhookSettings = async () => {
    setSavingWebhookSettings(true)
    try {
      const activeEvents = [
        appConfig.webhookEventSuspiciousLogin ? 'suspicious_login' : null,
        appConfig.webhookEventVipActivation ? 'vip_activation' : null,
        appConfig.webhookEventSystemError ? 'system_error' : null,
      ].filter(Boolean).join(',')

      const itemsToSave = [
        { key: 'webhook_enabled', value: String(appConfig.webhookEnabled), desc: '启用 Webhook 外部推送', type: 'boolean' as const },
        { key: 'webhook_url', value: appConfig.webhookUrl, desc: 'Webhook 回调目标地址', type: 'string' as const },
        { key: 'webhook_secret', value: appConfig.webhookSecret, desc: 'Webhook 验签/加签密钥', type: 'string' as const },
        { key: 'webhook_platform', value: appConfig.webhookPlatform, desc: 'Webhook 推送平台模式', type: 'string' as const },
        { key: 'webhook_events', value: activeEvents, desc: 'Webhook 触发事件订阅列表', type: 'string' as const },
      ]

      for (const item of itemsToSave) {
        await persistSettingItem(item.key, item.value, 'notification', item.desc, item.type)
      }

      toast({
        title: "Webhook 通知配置已保存",
        description: "机器人与推送通道设置已即时生效",
      })
    } catch (err: any) {
      toast({
        variant: "destructive",
        title: "保存失败",
        description: err.message || "未能完全保存 Webhook 设置，请重试",
      })
    } finally {
      setSavingWebhookSettings(false)
    }
  }

  // 发送 Webhook 连通性测试
  const handleSendTestWebhook = async () => {
    if (!appConfig.webhookUrl.trim() || !appConfig.webhookUrl.startsWith('http')) {
      toast({
        variant: "destructive",
        title: "地址无效",
        description: "请输入以 http:// 或 https:// 开头的有效 Webhook 目标地址",
      })
      return
    }

    setTestWebhookSending(true)
    setTestWebhookResult(null)
    try {
      const res = await fetch('/api/system-settings/test-webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          webhookUrl: appConfig.webhookUrl.trim(),
          webhookPlatform: appConfig.webhookPlatform,
          webhookSecret: appConfig.webhookSecret.trim(),
        }),
      })
      const result = await res.json()

      if (result.success) {
        setTestWebhookResult({
          success: true,
          message: result.message || `测试消息已成功投递 (耗时 ${result.durationMs || 0}ms)`,
          durationMs: result.durationMs,
        })
        toast({
          title: "Webhook 测试成功！",
          description: result.message || "测试通知已成功推送到目标机器人/通道",
        })
      } else {
        setTestWebhookResult({
          success: false,
          message: result.error || "Webhook 推送未通过",
          durationMs: result.durationMs,
        })
        toast({
          variant: "destructive",
          title: "Webhook 测试失败",
          description: result.error || "推送失败，请检查 Webhook 地址与加签密钥",
        })
      }
    } catch (err: any) {
      setTestWebhookResult({
        success: false,
        message: err.message || "网络请求异常",
      })
      toast({
        variant: "destructive",
        title: "测试请求异常",
        description: err.message || "无法连通测试接口，请重试",
      })
    } finally {
      setTestWebhookSending(false)
    }
  }

  // 从 localStorage 与数据库同步初始配置
  useEffect(() => {
    try {
      const localCompact = localStorage.getItem('admin_compact_mode')
      const localAnim = localStorage.getItem('admin_enable_animations')
      const localPageSize = localStorage.getItem('admin_default_page_size')
      const localMask = localStorage.getItem('admin_mask_sensitive_data')
      const localTitle = localStorage.getItem('admin_system_title')

      setAppConfig(prev => ({
        ...prev,
        compactMode: localCompact !== null ? localCompact === 'true' : prev.compactMode,
        enableAnimations: localAnim !== null ? localAnim === 'true' : prev.enableAnimations,
        defaultPageSize: localPageSize || prev.defaultPageSize,
        maskSensitiveData: localMask !== null ? localMask === 'true' : prev.maskSensitiveData,
        systemTitle: localTitle || prev.systemTitle,
      }))
      fetchTwoFactorStatus()
    } catch {}
  }, [])

  // 数据库记录同步至 appConfig
  useEffect(() => {
    if (settings.length === 0) return

    setAppConfig(prev => {
      const next = { ...prev }
      settings.forEach(s => {
        switch (s.key) {
          case 'compact_mode':
            next.compactMode = s.value === 'true'
            break
          case 'enable_animations':
            next.enableAnimations = s.value === 'true'
            break
          case 'default_page_size':
            next.defaultPageSize = s.value || '20'
            break
          case 'mask_sensitive_data':
            next.maskSensitiveData = s.value === 'true'
            break
          case 'system_title':
            next.systemTitle = s.value || prev.systemTitle
            break
          case 'security_entrance_enabled':
            next.securityEntranceEnabled = s.value === 'true'
            break
          case 'security_entrance_code':
            next.securityEntranceCode = s.value || ''
            break
          case 'enable_api_key_auth':
            next.enableApiKeyAuth = s.value === 'true'
            break
          case 'enable_rate_limiting':
            next.enableRateLimiting = s.value === 'true'
            break
          case 'enable_strict_user_agent':
            next.enableStrictUserAgent = s.value === 'true'
            break
          case 'enable_request_signature':
            next.enableRequestSignature = s.value === 'true'
            break
          case 'api_key_expiration_hours':
            next.apiKeyExpirationHours = s.value || '24'
            break
          case 'jwt_expiration_hours':
            next.jwtExpirationHours = s.value || '24'
            break
          case 'mcp_enabled':
            // 与后端 toggle.ts 语义一致：只有显式 'false' 才算关闭
            next.mcpEnabled = s.value !== 'false'
            break
          case 'mcp_read_key':
            next.mcpReadKey = s.value || ''
            break
          case 'mcp_write_key':
            next.mcpWriteKey = s.value || ''
            break
          case 'allowed_origins':
            try {
              next.allowedOrigins = s.value ? s.value.split(',').map(v => v.trim()).filter(Boolean) : prev.allowedOrigins
            } catch {}
            break
          case 'mail_provider':
            next.mailProvider = s.value || 'resend'
            break
          case 'resend_api_key':
            next.resendApiKey = s.value || ''
            break
          case 'resend_from':
            next.resendFrom = s.value || '玩机管家 <onboarding@resend.dev>'
            break
          case 'smtp_host':
            next.smtpHost = s.value || 'smtp.qq.com'
            break
          case 'smtp_port':
            next.smtpPort = s.value || '465'
            break
          case 'smtp_secure':
            next.smtpSecure = s.value === 'true'
            break
          case 'smtp_user':
            next.smtpUser = s.value || ''
            break
          case 'smtp_pass':
            next.smtpPass = s.value || ''
            break
          case 'smtp_from':
            next.smtpFrom = s.value || ''
            break
          case 'notify_suspicious_login':
            next.notifySuspiciousLogin = s.value === 'true'
            break
          case 'notify_daily_digest':
            next.notifyDailyDigest = s.value === 'true'
            break
          case 'auto_cleanup_expired_codes':
            next.autoCleanupExpiredCodes = s.value === 'true'
            break
          case 'log_retention_days':
            next.logRetentionDays = s.value || '30'
            break
          case 'github_token':
            next.githubToken = s.value || ''
            break
          case 'cron_secret':
            next.cronSecret = s.value || ''
            break
          case 'quark_worker_token':
            next.quarkWorkerToken = s.value || ''
            break
          case 'quark_cli_path':
            next.quarkCliPath = s.value || ''
            break
          case 'quark_root_fid':
            next.quarkRootFid = s.value || '0'
            break
          case 'quark_download_dir':
            next.quarkDownloadDir = s.value || '/tmp/admt-quark-sync'
            break
          case 'quark_poll_interval_minutes':
            next.quarkPollMinutes = s.value || '10'
            break
          case 'quark_share_title_prefix':
            next.quarkShareTitlePrefix = s.value || 'ADMT'
            break
          case 'quark_target_folder':
            next.quarkTargetFolder = s.value || ''
            break
          case 'quark_sync_repos':
            next.quarkSyncRepos = s.value || ''
            break
          case 'quark_folder_prefix':
            next.quarkFolderPrefix = s.value || ''
            break
          case 'webhook_enabled':
            next.webhookEnabled = s.value === 'true'
            break
          case 'webhook_url':
            next.webhookUrl = s.value || ''
            break
          case 'webhook_secret':
            next.webhookSecret = s.value || ''
            break
          case 'webhook_platform':
            next.webhookPlatform = s.value || 'generic'
            break
          case 'webhook_events':
            if (s.value) {
              const evts = s.value.split(',').map((e: string) => e.trim())
              next.webhookEventSuspiciousLogin = evts.includes('suspicious_login')
              next.webhookEventVipActivation = evts.includes('vip_activation')
              next.webhookEventSystemError = evts.includes('system_error')
            }
            break
        }
      })
      return next
    })
  }, [settings])

  // 本地持久化与即时生效
  const applyFrontendSetting = (key: string, value: any) => {
    try {
      switch (key) {
        case 'compact_mode':
          localStorage.setItem('admin_compact_mode', String(value))
          window.dispatchEvent(new CustomEvent('admin_setting_change', { detail: { key: 'compact_mode', value } }))
          break
        case 'enable_animations':
          localStorage.setItem('admin_enable_animations', String(value))
          if (!value) {
            document.documentElement.classList.add('reduce-motion')
          } else {
            document.documentElement.classList.remove('reduce-motion')
          }
          break
        case 'default_page_size':
          localStorage.setItem('admin_default_page_size', String(value))
          break
        case 'mask_sensitive_data':
          localStorage.setItem('admin_mask_sensitive_data', String(value))
          break
        case 'system_title':
          localStorage.setItem('admin_system_title', String(value))
          document.title = String(value)
          window.dispatchEvent(new CustomEvent('admin_setting_change', { detail: { key: 'system_title', value } }))
          break
      }
    } catch {}
  }

  // 保存设置并即时同步到后端与运行时
  const persistSettingItem = async (
    key: string,
    value: string,
    category: string,
    description: string,
    type: 'string' | 'boolean' | 'number' = 'string',
    isSecret = false
  ) => {
    setSavingKey(key)
    applyFrontendSetting(key, value === 'true' ? true : value === 'false' ? false : value)

    try {
      const existing = settings.find(s => s.key === key)
      let res: Response

      if (existing) {
        res = await fetch(`/api/system-settings/${existing.id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            value,
            description: description || existing.description,
            type,
          })
        })
      } else {
        res = await fetch('/api/system-settings', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            category,
            key,
            value,
            description,
            type,
            isRequired: false,
            isSecret,
          })
        })
      }

      const result = await res.json()
      if (result.success) {
        toast({
          title: "配置已生效",
          description: `${description} 已更新并同步至系统`,
        })
        fetchSettings()
      } else {
        toast({
          variant: "destructive",
          title: "保存失败",
          description: result.error || "配置更新失败",
        })
      }
    } catch (err: any) {
      toast({
        variant: "destructive",
        title: "请求异常",
        description: "网络错误或后端数据库无响应",
      })
    } finally {
      setSavingKey(null)
    }
  }

  const fetchSettings = async () => {
    setLoading(true)
    try {
      let url = '/api/system-settings?page=1&limit=100'
      if (searchText) {
        url += '&search=' + encodeURIComponent(searchText)
      }
      if (selectedCategory && selectedCategory !== 'all') {
        url += '&category=' + encodeURIComponent(selectedCategory)
      }
      const response = await fetch(url)
      const result = await response.json()

      if (result.success) {
        setSettings(result.data.settings || [])
      }
    } catch (error) {
      console.error('获取系统设置失败:', error)
    } finally {
      setLoading(false)
    }
  }

  const fetchAuditLogs = async () => {
    setAuditLogsLoading(true)
    try {
      const response = await fetch('/api/system-settings/audit-log')
      const result = await response.json()
      if (result.success) {
        setAuditLogs(result.data.auditLogs || [])
      }
    } catch (error) {
      console.error('获取审计日志失败:', error)
    } finally {
      setAuditLogsLoading(false)
    }
  }

  const fetchLoginLogs = async () => {
    setLoginLogsLoading(true)
    try {
      const response = await fetch('/api/login-logs?page=1&limit=50')
      const result = await response.json()
      if (result.success) {
        setLoginLogs(result.data.logs || [])
      }
    } catch (error) {
      console.error('获取登录日志失败:', error)
    } finally {
      setLoginLogsLoading(false)
    }
  }

  const handleDeleteSetting = async (id: string) => {
    try {
      const response = await fetch(`/api/system-settings/${id}`, { method: 'DELETE' })
      const result = await response.json()
      if (result.success) {
        toast({ title: "删除成功", description: "配置项已移除" })
        fetchSettings()
      } else {
        toast({ variant: "destructive", title: "删除失败", description: result.error })
      }
    } catch {
      toast({ variant: "destructive", title: "请求失败", description: "服务器无响应" })
    }
  }

  const handleBlockAction = async () => {
    if (!blockTarget) return
    try {
      const response = await fetch('/api/system-settings/blocked-items', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: blockTarget.type,
          value: blockTarget.value,
          reason: blockReason || '管理员手动拉黑'
        })
      })
      const result = await response.json()
      if (result.success) {
        toast({
          title: "拉黑成功",
          description: `已拦截目标: ${blockTarget.label}`,
        })
        setBlockDialogOpen(false)
        setBlockTarget(null)
        setBlockReason('')
      } else {
        toast({ variant: "destructive", title: "拉黑失败", description: result.error })
      }
    } catch {
      toast({ variant: "destructive", title: "请求失败", description: "服务器无响应" })
    }
  }

  const handleCreateRawSetting = async () => {
    if (!newSettingKey.trim()) {
      toast({ variant: "destructive", title: "输入错误", description: "键名不能为空" })
      return
    }
    try {
      const res = await fetch('/api/system-settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category: newSettingCategory,
          key: newSettingKey.trim(),
          value: newSettingValue,
          description: newSettingDesc,
          type: newSettingType,
          isRequired: false,
          isSecret: false,
        })
      })
      const result = await res.json()
      if (result.success) {
        toast({ title: "已新增配置", description: newSettingKey })
        setCreateModalOpen(false)
        setNewSettingKey('')
        setNewSettingValue('')
        setNewSettingDesc('')
        fetchSettings()
      } else {
        toast({ variant: "destructive", title: "新增失败", description: result.error })
      }
    } catch (e: any) {
      toast({ variant: "destructive", title: "请求异常", description: e.message })
    }
  }

  const checkDatabaseHealth = async () => {
    setDbHealthStatus('checking')
    const start = Date.now()
    try {
      const res = await fetch('/api/system-settings?limit=1')
      const data = await res.json()
      const latency = Date.now() - start
      setDbLatency(latency)
      if (data.success) {
        setDbHealthStatus('healthy')
        toast({
          title: "数据库连通正常",
          description: `响应延迟: ${latency}ms`,
        })
      } else {
        setDbHealthStatus('error')
      }
    } catch {
      setDbHealthStatus('error')
    }
  }

  useEffect(() => {
    fetchSettings()
    fetchTwoFactorStatus()
  }, [])

  useEffect(() => {
    if (activeTab === 'audit' && auditLogs.length === 0) fetchAuditLogs()
    if (activeTab === 'login-logs' && loginLogs.length === 0) fetchLoginLogs()
  }, [activeTab])

  // 页签与 URL 同步：支持 /admin/system-settings?tab=security 直达，刷新/分享后保持当前页签
  useEffect(() => {
    try {
      const tab = new URLSearchParams(window.location.search).get('tab')
      if (tab && validTabs.includes(tab)) setActiveTab(tab)
    } catch {}
  }, [])

  useEffect(() => {
    try {
      const url = new URL(window.location.href)
      if (url.searchParams.get('tab') !== activeTab) {
        url.searchParams.set('tab', activeTab)
        window.history.replaceState(null, '', url.toString())
      }
    } catch {}
  }, [activeTab])

  const getDeviceIcon = (type: string) => {
    switch (type?.toLowerCase()) {
      case 'mobile': return <Smartphone className="h-4 w-4 text-blue-500" />
      case 'tablet': return <Laptop className="h-4 w-4 text-purple-500" />
      default: return <Monitor className="h-4 w-4 text-slate-500" />
    }
  }

  return (
    <div className="space-y-6 pb-20 max-w-[1400px] mx-auto">
      {/* 顶部导航 */}
      <Breadcrumb>
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink href="/admin">管理后台</BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbPage>系统设置</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      {/* 标题栏 */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-black/[0.05] dark:border-white/[0.08] pb-5">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-[#1d1d1f] dark:text-[#f5f5f7]">
            系统设置
          </h2>
          <p className="text-xs text-[#6e6e73] dark:text-[#a1a1a6] mt-1">
            管理界面显示、接口鉴权、安全防护、网络跨域及系统维护参数
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 text-xs font-medium border border-emerald-200 dark:border-emerald-800/60">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            配置即时同步
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={fetchSettings}
            disabled={loading}
            className="rounded-xl h-8 text-xs px-3"
          >
            <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            刷新
          </Button>
        </div>
      </div>

      {/* 主 Tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-6">
        <TabsList className="bg-black/[0.03] dark:bg-white/[0.05] p-1 rounded-2xl flex flex-wrap h-auto gap-1 border border-black/[0.03] dark:border-white/[0.05]">
          <TabsTrigger
            value="appearance"
            className="rounded-xl px-4 py-2 text-xs font-medium data-[state=active]:bg-white dark:data-[state=active]:bg-[#1e1e20] data-[state=active]:text-[#0071e3] dark:data-[state=active]:text-[#2997ff] data-[state=active]:shadow-sm"
          >
            <Monitor className="mr-1.5 h-3.5 w-3.5" />
            外观偏好
          </TabsTrigger>
          <TabsTrigger
            value="security"
            className="rounded-xl px-4 py-2 text-xs font-medium data-[state=active]:bg-white dark:data-[state=active]:bg-[#1e1e20] data-[state=active]:text-[#0071e3] dark:data-[state=active]:text-[#2997ff] data-[state=active]:shadow-sm"
          >
            <Shield className="mr-1.5 h-3.5 w-3.5" />
            安全与访问
          </TabsTrigger>
          <TabsTrigger
            value="notifications"
            className="rounded-xl px-4 py-2 text-xs font-medium data-[state=active]:bg-white dark:data-[state=active]:bg-[#1e1e20] data-[state=active]:text-[#0071e3] dark:data-[state=active]:text-[#2997ff] data-[state=active]:shadow-sm"
          >
            <Bell className="mr-1.5 h-3.5 w-3.5" />
            通知与推送
          </TabsTrigger>
          <TabsTrigger
            value="integrations"
            className="rounded-xl px-4 py-2 text-xs font-medium data-[state=active]:bg-white dark:data-[state=active]:bg-[#1e1e20] data-[state=active]:text-[#0071e3] dark:data-[state=active]:text-[#2997ff] data-[state=active]:shadow-sm"
          >
            <Terminal className="mr-1.5 h-3.5 w-3.5" />
            服务与集成
          </TabsTrigger>
          <TabsTrigger
            value="data"
            className="rounded-xl px-4 py-2 text-xs font-medium data-[state=active]:bg-white dark:data-[state=active]:bg-[#1e1e20] data-[state=active]:text-[#0071e3] dark:data-[state=active]:text-[#2997ff] data-[state=active]:shadow-sm"
          >
            <Database className="mr-1.5 h-3.5 w-3.5" />
            网络与数据
          </TabsTrigger>
          <TabsTrigger
            value="login-logs"
            className="rounded-xl px-4 py-2 text-xs font-medium data-[state=active]:bg-white dark:data-[state=active]:bg-[#1e1e20] data-[state=active]:text-[#0071e3] dark:data-[state=active]:text-[#2997ff] data-[state=active]:shadow-sm"
          >
            <ShieldAlert className="mr-1.5 h-3.5 w-3.5" />
            登录日志
          </TabsTrigger>
          <TabsTrigger
            value="audit"
            className="rounded-xl px-4 py-2 text-xs font-medium data-[state=active]:bg-white dark:data-[state=active]:bg-[#1e1e20] data-[state=active]:text-[#0071e3] dark:data-[state=active]:text-[#2997ff] data-[state=active]:shadow-sm"
          >
            <History className="mr-1.5 h-3.5 w-3.5" />
            审计日志
          </TabsTrigger>
          <TabsTrigger
            value="raw-settings"
            className="rounded-xl px-4 py-2 text-xs font-medium data-[state=active]:bg-white dark:data-[state=active]:bg-[#1e1e20] data-[state=active]:text-[#0071e3] dark:data-[state=active]:text-[#2997ff] data-[state=active]:shadow-sm"
          >
            <Layers className="mr-1.5 h-3.5 w-3.5" />
            底层键值表
          </TabsTrigger>
        </TabsList>

        {/* ========================================================================= */}
        {/* 分类 Tab 布局：每个分类独立页签展示对应设置卡片 */}
        {/* ========================================================================= */}
        <TabsContent value="appearance" className="space-y-6 outline-none">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
            {/* 卡片 1: 显示与界面外观 */}
            <Card className="rounded-2xl bg-white dark:bg-[#161618] border border-black/[0.06] dark:border-white/[0.08] shadow-sm">
              <CardHeader className="pb-3 border-b border-black/[0.05] dark:border-white/[0.06]">
                <div className="flex items-center gap-2.5">
                  <div className="p-1.5 rounded-lg bg-blue-500/10 text-blue-600 dark:text-blue-400">
                    <Monitor className="h-4 w-4" />
                  </div>
                  <div>
                    <CardTitle className="text-base font-semibold text-[#1d1d1f] dark:text-[#f5f5f7]">
                      显示与界面
                    </CardTitle>
                    <CardDescription className="text-xs text-[#6e6e73] dark:text-[#a1a1a6]">
                      调整页面信息密度、过渡动效与表格参数
                    </CardDescription>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="p-0 divide-y divide-black/[0.04] dark:divide-white/[0.05]">
                {/* 紧凑列表 */}
                <div className="flex items-center justify-between p-4">
                  <div className="space-y-0.5 pr-4">
                    <div className="text-xs font-medium text-[#1d1d1f] dark:text-[#f5f5f7]">紧凑布局模式</div>
                    <div className="text-[11px] text-[#6e6e73] dark:text-[#a1a1a6]">缩小表格行高与边距，增加单屏数据量</div>
                  </div>
                  <Switch
                    checked={appConfig.compactMode}
                    onCheckedChange={(val) => {
                      setAppConfig(prev => ({ ...prev, compactMode: val }))
                      persistSettingItem('compact_mode', String(val), 'display', '紧凑布局模式', 'boolean')
                    }}
                  />
                </div>

                {/* 界面动效 */}
                <div className="flex items-center justify-between p-4">
                  <div className="space-y-0.5 pr-4">
                    <div className="text-xs font-medium text-[#1d1d1f] dark:text-[#f5f5f7]">界面过渡动效</div>
                    <div className="text-[11px] text-[#6e6e73] dark:text-[#a1a1a6]">开启页面与弹窗微动效，关闭可减小图形负载</div>
                  </div>
                  <Switch
                    checked={appConfig.enableAnimations}
                    onCheckedChange={(val) => {
                      setAppConfig(prev => ({ ...prev, enableAnimations: val }))
                      persistSettingItem('enable_animations', String(val), 'display', '界面过渡动效', 'boolean')
                    }}
                  />
                </div>

                {/* 默认分页条数 */}
                <div className="flex items-center justify-between p-4">
                  <div className="space-y-0.5 pr-4">
                    <div className="text-xs font-medium text-[#1d1d1f] dark:text-[#f5f5f7]">默认每页条数</div>
                    <div className="text-[11px] text-[#6e6e73] dark:text-[#a1a1a6]">数据列表初次拉取的默认数量</div>
                  </div>
                  <Select
                    value={appConfig.defaultPageSize}
                    onValueChange={(val) => {
                      setAppConfig(prev => ({ ...prev, defaultPageSize: val }))
                      persistSettingItem('default_page_size', val, 'display', '默认每页条数', 'number')
                    }}
                  >
                    <SelectTrigger className="w-[110px] h-8 rounded-lg text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="rounded-xl">
                      <SelectItem value="10">10 条</SelectItem>
                      <SelectItem value="20">20 条</SelectItem>
                      <SelectItem value="50">50 条</SelectItem>
                      <SelectItem value="100">100 条</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {/* 敏感信息脱敏 */}
                <div className="flex items-center justify-between p-4">
                  <div className="space-y-0.5 pr-4">
                    <div className="text-xs font-medium text-[#1d1d1f] dark:text-[#f5f5f7]">敏感信息掩码</div>
                    <div className="text-[11px] text-[#6e6e73] dark:text-[#a1a1a6]">默认隐藏 API Key 与 Token 凭证</div>
                  </div>
                  <Switch
                    checked={appConfig.maskSensitiveData}
                    onCheckedChange={(val) => {
                      setAppConfig(prev => ({ ...prev, maskSensitiveData: val }))
                      persistSettingItem('mask_sensitive_data', String(val), 'display', '敏感信息掩码', 'boolean')
                    }}
                  />
                </div>

                {/* 系统标题 */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between p-4 gap-2.5">
                  <div className="space-y-0.5">
                    <div className="text-xs font-medium text-[#1d1d1f] dark:text-[#f5f5f7]">系统标识标题</div>
                    <div className="text-[11px] text-[#6e6e73] dark:text-[#a1a1a6]">后台导航与网页标签页标题</div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Input
                      value={appConfig.systemTitle}
                      onChange={(e) => setAppConfig(prev => ({ ...prev, systemTitle: e.target.value }))}
                      className="w-[160px] h-8 rounded-lg text-xs"
                      placeholder="系统标题"
                    />
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8 rounded-lg text-xs px-2.5"
                      onClick={() => persistSettingItem('system_title', appConfig.systemTitle, 'display', '系统标识标题', 'string')}
                      disabled={savingKey === 'system_title'}
                    >
                      保存
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>

          </div>
        </TabsContent>

        <TabsContent value="security" className="space-y-6 outline-none">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
            {/* 卡片 2: 安全与访问控制 */}
            <Card className="rounded-2xl bg-white dark:bg-[#161618] border border-black/[0.06] dark:border-white/[0.08] shadow-sm">
              <CardHeader className="pb-3 border-b border-black/[0.05] dark:border-white/[0.06]">
                <div className="flex items-center gap-2.5">
                  <div className="p-1.5 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                    <Shield className="h-4 w-4" />
                  </div>
                  <div>
                    <CardTitle className="text-base font-semibold text-[#1d1d1f] dark:text-[#f5f5f7]">
                      安全与访问控制
                    </CardTitle>
                    <CardDescription className="text-xs text-[#6e6e73] dark:text-[#a1a1a6]">
                      接口密钥鉴权、调用频率限制与防重放签名保护
                    </CardDescription>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="p-0 divide-y divide-black/[0.04] dark:divide-white/[0.05]">
                {/* API Key 鉴权 */}
                <div className="flex items-center justify-between p-4">
                  <div className="space-y-0.5 pr-4">
                    <div className="text-xs font-medium text-[#1d1d1f] dark:text-[#f5f5f7]">API Key 强制验证</div>
                    <div className="text-[11px] text-[#6e6e73] dark:text-[#a1a1a6]">生成激活码等写操作必须在 Header 携带有效 Key</div>
                  </div>
                  <Switch
                    checked={appConfig.enableApiKeyAuth}
                    onCheckedChange={(val) => {
                      setAppConfig(prev => ({ ...prev, enableApiKeyAuth: val }))
                      persistSettingItem('enable_api_key_auth', String(val), 'security', 'API Key 强制验证', 'boolean')
                    }}
                  />
                </div>

                {/* 速率限制 */}
                <div className="flex items-center justify-between p-4">
                  <div className="space-y-0.5 pr-4">
                    <div className="text-xs font-medium text-[#1d1d1f] dark:text-[#f5f5f7]">接口频率限制</div>
                    <div className="text-[11px] text-[#6e6e73] dark:text-[#a1a1a6]">限制单个 IP 每分钟的最高请求频次</div>
                  </div>
                  <Switch
                    checked={appConfig.enableRateLimiting}
                    onCheckedChange={(val) => {
                      setAppConfig(prev => ({ ...prev, enableRateLimiting: val }))
                      persistSettingItem('enable_rate_limiting', String(val), 'security', '接口频率限制', 'boolean')
                    }}
                  />
                </div>

                {/* 严格 User-Agent 校验 */}
                <div className="flex items-center justify-between p-4">
                  <div className="space-y-0.5 pr-4">
                    <div className="text-xs font-medium text-[#1d1d1f] dark:text-[#f5f5f7]">严格 User-Agent 校验</div>
                    <div className="text-[11px] text-[#6e6e73] dark:text-[#a1a1a6]">仅放行正版桌面客户端的 UA 请求</div>
                  </div>
                  <Switch
                    checked={appConfig.enableStrictUserAgent}
                    onCheckedChange={(val) => {
                      setAppConfig(prev => ({ ...prev, enableStrictUserAgent: val }))
                      persistSettingItem('enable_strict_user_agent', String(val), 'security', '严格 User-Agent 校验', 'boolean')
                    }}
                  />
                </div>

                {/* HMAC 请求签名 */}
                <div className="flex items-center justify-between p-4">
                  <div className="space-y-0.5 pr-4">
                    <div className="text-xs font-medium text-[#1d1d1f] dark:text-[#f5f5f7]">HMAC 请求签名验证</div>
                    <div className="text-[11px] text-[#6e6e73] dark:text-[#a1a1a6]">要求请求附带防重放时间戳及随机数验签</div>
                  </div>
                  <Switch
                    checked={appConfig.enableRequestSignature}
                    onCheckedChange={(val) => {
                      setAppConfig(prev => ({ ...prev, enableRequestSignature: val }))
                      persistSettingItem('enable_request_signature', String(val), 'security', 'HMAC 请求签名验证', 'boolean')
                    }}
                  />
                </div>

                {/* 会话有效时长 */}
                <div className="flex items-center justify-between p-4">
                  <div className="space-y-0.5 pr-4">
                    <div className="text-xs font-medium text-[#1d1d1f] dark:text-[#f5f5f7]">管理员登录会话时长</div>
                    <div className="text-[11px] text-[#6e6e73] dark:text-[#a1a1a6]">登录凭据 Token 的有效保持周期</div>
                  </div>
                  <Select
                    value={appConfig.jwtExpirationHours}
                    onValueChange={(val) => {
                      setAppConfig(prev => ({ ...prev, jwtExpirationHours: val }))
                      persistSettingItem('jwt_expiration_hours', val, 'security', '管理员登录会话时长', 'number')
                    }}
                  >
                    <SelectTrigger className="w-[110px] h-8 rounded-lg text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="rounded-xl">
                      <SelectItem value="12">12 小时</SelectItem>
                      <SelectItem value="24">24 小时</SelectItem>
                      <SelectItem value="72">3 天</SelectItem>
                      <SelectItem value="168">7 天</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {/* ======================================================= */}
                {/* 1Panel 安全入口机制 (仿 1Panel 核心安全策略) */}
                {/* ======================================================= */}
                <div className="p-4 space-y-3 bg-black/[0.015] dark:bg-white/[0.015]">
                  <div className="flex items-center justify-between">
                    <div className="space-y-0.5">
                      <div className="text-xs font-semibold text-[#1d1d1f] dark:text-[#f5f5f7] flex items-center gap-1.5">
                        <ShieldAlert className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                        1Panel 安全入口防护
                        {appConfig.securityEntranceEnabled ? (
                          <Badge variant="secondary" className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-[10px] border-0">
                            已启用 • 仅允许安全入口登录
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="text-[10px] text-zinc-500 border-zinc-300">
                            未启用 • 默认常规登录
                          </Badge>
                        )}
                      </div>
                      <div className="text-[11px] text-[#6e6e73] dark:text-[#a1a1a6]">
                        仿照 1Panel 面板机制：开启后只能通过指定安全入口登录面板，直接访问将返回 404 彻底隐藏后台
                      </div>
                    </div>
                    <Switch
                      checked={appConfig.securityEntranceEnabled}
                      onCheckedChange={(val) => {
                        let targetCode = appConfig.securityEntranceCode
                        if (val && !targetCode) {
                          const chars = 'abcdefghijklmnopqrstuvwxyz0123456789'
                          let randomStr = ''
                          for (let i = 0; i < 10; i++) {
                            randomStr += chars.charAt(Math.floor(Math.random() * chars.length))
                          }
                          targetCode = `safe_${randomStr}`
                          setAppConfig(prev => ({ ...prev, securityEntranceCode: targetCode, securityEntranceEnabled: val }))
                          persistSettingItem('security_entrance_code', targetCode, 'security', '1Panel 安全入口凭证代码', 'string')
                        } else {
                          setAppConfig(prev => ({ ...prev, securityEntranceEnabled: val }))
                        }
                        persistSettingItem('security_entrance_enabled', String(val), 'security', '1Panel 安全入口开关', 'boolean')
                        toast({
                          title: val ? "安全入口已开启" : "安全入口已关闭",
                          description: val ? "请务必妥善保存下方的安全入口链接！" : "已恢复常规登录入口",
                        })
                      }}
                    />
                  </div>

                  {/* 安全入口代码配置 */}
                  <div className="space-y-2 pt-1">
                    <div className="text-[11px] font-medium text-[#1d1d1f] dark:text-[#f5f5f7]">
                      安全入口识别代码 (Path / Token)
                    </div>
                    <div className="flex items-center gap-2">
                      <Input
                        type="text"
                        value={appConfig.securityEntranceCode}
                        onChange={(e) => setAppConfig(prev => ({ ...prev, securityEntranceCode: e.target.value }))}
                        placeholder="例如: safe_8k9x2p"
                        className="h-8 rounded-lg text-xs font-mono bg-white dark:bg-[#1a1a1c]"
                      />
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={handleGenerateEntranceCode}
                        className="h-8 rounded-lg text-xs px-2.5 whitespace-nowrap"
                      >
                        <RefreshCw className="mr-1 h-3 w-3" />
                        随机生成
                      </Button>
                      <Button
                        size="sm"
                        onClick={() => {
                          persistSettingItem('security_entrance_code', appConfig.securityEntranceCode, 'security', '1Panel 安全入口凭证代码', 'string')
                          toast({ title: "安全入口代码已保存" })
                        }}
                        className="h-8 rounded-lg text-xs px-3 whitespace-nowrap bg-blue-600 hover:bg-blue-500 text-white"
                      >
                        保存
                      </Button>
                    </div>
                  </div>

                  {/* 实际安全入口 URL 展示与一键复制 */}
                  <div className="rounded-xl border border-black/[0.06] dark:border-white/[0.08] bg-black/[0.02] dark:bg-white/[0.03] p-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <div className="text-[11px] font-medium text-[#1d1d1f] dark:text-[#f5f5f7] flex items-center gap-1.5">
                        <Key className="h-3.5 w-3.5 text-blue-500" />
                        <span>完整安全入口登录链接：</span>
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleCopyEntrance(`${currentOrigin || 'https://admin.lacs.cc'}/login?entrance=${appConfig.securityEntranceCode || 'safe_entrance'}`)}
                        className="h-6 rounded-md text-[11px] px-2"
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
                    <div className="font-mono text-xs text-blue-600 dark:text-blue-400 bg-white dark:bg-black/40 px-2.5 py-1.5 rounded-lg border border-black/[0.04] dark:border-white/[0.06] select-all break-all">
                      {`${currentOrigin || 'https://admin.lacs.cc'}/login?entrance=${appConfig.securityEntranceCode || 'safe_entrance'}`}
                    </div>
                    <div className="text-[10px] text-[#6e6e73] dark:text-[#a1a1a6] leading-relaxed">
                      💡 提示：开启安全入口后，直接访问 <code className="px-1 py-0.5 rounded bg-zinc-200 dark:bg-zinc-800 text-[10px]">/login</code> 或 <code className="px-1 py-0.5 rounded bg-zinc-200 dark:bg-zinc-800 text-[10px]">/admin</code> 将隐藏并返回 404；必须使用上方携带入口密钥的 URL 访问。
                    </div>
                  </div>

                  {/* 连续 3 次登录失败锁定策略提示 */}
                  <div className="rounded-xl border border-amber-500/20 bg-amber-500/5 p-3 flex items-start gap-2.5 text-amber-800 dark:text-amber-300">
                    <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                    <div className="text-[11px] leading-relaxed space-y-1">
                      <div className="font-semibold">防暴力破解防御机制已就绪：</div>
                      <div>
                        任何 IP 连续登录失败超过 <strong>3 次</strong>，系统将自动触发安全封禁，封锁该 IP <strong>15 分钟</strong> 并向机器人发送告警。被锁定的 IP 将在下方的「黑名单拦截」中展示，管理员可随时手动提前解封。
                      </div>
                    </div>
                  </div>

                  {/* 2FA 双因子身份认证 (TOTP 动态口令 + 应急备用码) */}
                  <div className="rounded-xl border border-black/[0.06] dark:border-white/[0.08] bg-black/[0.02] dark:bg-white/[0.03] p-4 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="space-y-0.5">
                        <div className="text-xs font-semibold text-[#1d1d1f] dark:text-[#f5f5f7] flex items-center gap-1.5">
                          <QrCode className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                          <span>双因子身份验证 (2FA / TOTP)</span>
                          {twoFactorStatus.enabled ? (
                            <Badge variant="secondary" className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-[10px] border-0">
                              <ShieldCheck className="mr-1 h-3 w-3" />
                              已启用 • 6 位动态口令保护
                            </Badge>
                          ) : (
                            <Badge variant="outline" className="text-[10px] text-zinc-500 border-zinc-300">
                              未开启 • 仅密码保护
                            </Badge>
                          )}
                        </div>
                        <div className="text-[11px] text-[#6e6e73] dark:text-[#a1a1a6]">
                          基于 RFC 6238 标准，支持 Google Authenticator、Microsoft Authenticator 等手机身份验证器离线 6 位动态口令
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {twoFactorStatus.enabled ? (
                          <>
                            <div className="text-[11px] text-zinc-500 dark:text-zinc-400 hidden sm:block">
                              剩余应急码: <span className="font-semibold text-emerald-600 dark:text-emerald-400">{twoFactorStatus.backupCodesCount}</span> 个
                            </div>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setTwoFactorDisableCode('')
                                setShowTwoFactorDisableDialog(true)
                              }}
                              className="h-8 rounded-lg text-xs px-3 border-red-200 dark:border-red-900/50 text-red-600 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/30"
                            >
                              停用 2FA
                            </Button>
                          </>
                        ) : (
                          <Button
                            size="sm"
                            onClick={handleStartTwoFactorSetup}
                            disabled={bindingTwoFactor}
                            className="h-8 rounded-lg text-xs px-3 bg-[#0071e3] hover:bg-[#0077ed] text-white"
                          >
                            <QrCode className={`mr-1.5 h-3.5 w-3.5 ${bindingTwoFactor ? 'animate-spin' : ''}`} />
                            配置并开启 2FA
                          </Button>
                        )}
                      </div>
                    </div>

                    {twoFactorStatus.enabled && twoFactorStatus.boundAt && (
                      <div className="text-[10px] text-emerald-600 dark:text-emerald-400/90 bg-emerald-50 dark:bg-emerald-950/30 px-3 py-1.5 rounded-lg border border-emerald-200/50 dark:border-emerald-800/40 flex items-center justify-between">
                        <span>绑定时间：{new Date(twoFactorStatus.boundAt).toLocaleString('zh-CN')}</span>
                        <span className="font-mono">备用恢复码可用: {twoFactorStatus.backupCodesCount} / 8</span>
                      </div>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>

          </div>
        </TabsContent>

        <TabsContent value="notifications" className="space-y-6 outline-none">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
            {/* 卡片 4: 邮件发信与通知 */}
            <Card className="rounded-2xl bg-white dark:bg-[#161618] border border-black/[0.06] dark:border-white/[0.08] shadow-sm">
              <CardHeader className="pb-3 border-b border-black/[0.05] dark:border-white/[0.06]">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="p-1.5 rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400">
                      <Mail className="h-4 w-4" />
                    </div>
                    <div>
                      <CardTitle className="text-base font-semibold text-[#1d1d1f] dark:text-[#f5f5f7]">
                        邮件发信与通知
                      </CardTitle>
                      <CardDescription className="text-xs text-[#6e6e73] dark:text-[#a1a1a6]">
                        配置验证码发信服务、SMTP 参数与通道测试
                      </CardDescription>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant="outline" className="text-[10px] font-mono">
                      {appConfig.mailProvider === 'smtp' ? 'SMTP 协议' : 'Resend API'}
                    </Badge>
                    <Button
                      size="sm"
                      onClick={handleSaveEmailSettings}
                      disabled={savingEmailSettings}
                      className="h-7 rounded-lg text-xs px-2.5 bg-[#0071e3] hover:bg-[#0077ed] text-white"
                    >
                      {savingEmailSettings ? (
                        <>
                          <RefreshCw className="mr-1 h-3 w-3 animate-spin" />
                          保存中
                        </>
                      ) : (
                        '保存配置'
                      )}
                    </Button>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="p-0 divide-y divide-black/[0.04] dark:divide-white/[0.05]">
                {/* 发信通道 */}
                <div className="flex items-center justify-between p-4">
                  <div className="space-y-0.5 pr-4">
                    <div className="text-xs font-medium text-[#1d1d1f] dark:text-[#f5f5f7]">发信通道模式</div>
                    <div className="text-[11px] text-[#6e6e73] dark:text-[#a1a1a6]">选择使用 HTTP 接口还是标准 SMTP 协议</div>
                  </div>
                  <Select
                    value={appConfig.mailProvider}
                    onValueChange={(val) => {
                      setAppConfig(prev => ({ ...prev, mailProvider: val }))
                      persistSettingItem('mail_provider', val, 'notification', '发信通道模式', 'string')
                    }}
                  >
                    <SelectTrigger className="w-[125px] h-8 rounded-lg text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="rounded-xl">
                      <SelectItem value="resend">Resend API</SelectItem>
                      <SelectItem value="smtp">标准 SMTP</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {/* Resend 模式下的配置 */}
                {appConfig.mailProvider === 'resend' && (
                  <>
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between p-4 gap-2.5">
                      <div className="space-y-0.5">
                        <div className="text-xs font-medium text-[#1d1d1f] dark:text-[#f5f5f7]">Resend API Key</div>
                        <div className="text-[11px] text-[#6e6e73] dark:text-[#a1a1a6]">格式如 re_xxxxxxxx</div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Input
                          type={appConfig.maskSensitiveData ? "password" : "text"}
                          value={appConfig.resendApiKey}
                          onChange={(e) => setAppConfig(prev => ({ ...prev, resendApiKey: e.target.value }))}
                          placeholder="re_..."
                          className="w-[170px] h-8 rounded-lg text-xs font-mono"
                        />
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-8 rounded-lg text-xs px-2.5"
                          onClick={() => persistSettingItem('resend_api_key', appConfig.resendApiKey, 'notification', 'Resend API Key', 'string')}
                          disabled={savingKey === 'resend_api_key'}
                        >
                          保存
                        </Button>
                      </div>
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-center justify-between p-4 gap-2.5">
                      <div className="space-y-0.5">
                        <div className="text-xs font-medium text-[#1d1d1f] dark:text-[#f5f5f7]">发件人地址</div>
                        <div className="text-[11px] text-[#6e6e73] dark:text-[#a1a1a6]">发信人名称与邮箱 (免费沙箱仅能使用 onboarding@resend.dev)</div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Input
                          value={appConfig.resendFrom}
                          onChange={(e) => setAppConfig(prev => ({ ...prev, resendFrom: e.target.value }))}
                          placeholder='玩机管家 <onboarding@resend.dev>'
                          className="w-[190px] h-8 rounded-lg text-xs"
                        />
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-8 rounded-lg text-xs px-2.5"
                          onClick={() => persistSettingItem('resend_from', appConfig.resendFrom, 'notification', 'Resend 发件人', 'string')}
                          disabled={savingKey === 'resend_from'}
                        >
                          保存
                        </Button>
                      </div>
                    </div>
                  </>
                )}

                {/* SMTP 模式下的配置 */}
                {appConfig.mailProvider === 'smtp' && (
                  <div className="p-4 space-y-3 bg-black/[0.01] dark:bg-white/[0.01]">
                    {/* 常用服务商预设 */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-1 gap-1.5">
                      <span className="text-[11px] font-medium text-[#6e6e73] dark:text-[#a1a1a6]">常用服务商预设</span>
                      <div className="flex flex-wrap gap-1">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-6 text-[11px] px-2 rounded-md"
                          onClick={() => applySmtpPreset('qq')}
                        >
                          QQ 邮箱
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-6 text-[11px] px-2 rounded-md"
                          onClick={() => applySmtpPreset('163')}
                        >
                          163 邮箱
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-6 text-[11px] px-2 rounded-md"
                          onClick={() => applySmtpPreset('gmail')}
                        >
                          Gmail
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-6 text-[11px] px-2 rounded-md"
                          onClick={() => applySmtpPreset('aliyun')}
                        >
                          阿里云
                        </Button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div className="space-y-1">
                        <label className="text-[11px] text-[#6e6e73] dark:text-[#a1a1a6]">SMTP 主机</label>
                        <Input
                          value={appConfig.smtpHost}
                          onChange={(e) => setAppConfig(prev => ({ ...prev, smtpHost: e.target.value }))}
                          placeholder="smtp.qq.com"
                          className="h-8 rounded-lg text-xs font-mono"
                          onBlur={() => persistSettingItem('smtp_host', appConfig.smtpHost, 'notification', 'SMTP 主机', 'string')}
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[11px] text-[#6e6e73] dark:text-[#a1a1a6]">端口号</label>
                        <Input
                          value={appConfig.smtpPort}
                          onChange={(e) => setAppConfig(prev => ({ ...prev, smtpPort: e.target.value }))}
                          placeholder="465"
                          className="h-8 rounded-lg text-xs font-mono"
                          onBlur={() => persistSettingItem('smtp_port', appConfig.smtpPort, 'notification', 'SMTP 端口', 'number')}
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div className="space-y-1">
                        <label className="text-[11px] text-[#6e6e73] dark:text-[#a1a1a6]">发信账号</label>
                        <Input
                          value={appConfig.smtpUser}
                          onChange={(e) => setAppConfig(prev => ({ ...prev, smtpUser: e.target.value }))}
                          placeholder="service@yourdomain.com"
                          className="h-8 rounded-lg text-xs font-mono"
                          onBlur={() => persistSettingItem('smtp_user', appConfig.smtpUser, 'notification', 'SMTP 账号', 'string')}
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[11px] text-[#6e6e73] dark:text-[#a1a1a6]">发信密码 / 授权码</label>
                        <Input
                          type={appConfig.maskSensitiveData ? "password" : "text"}
                          value={appConfig.smtpPass}
                          onChange={(e) => setAppConfig(prev => ({ ...prev, smtpPass: e.target.value }))}
                          placeholder="••••••••"
                          className="h-8 rounded-lg text-xs font-mono"
                          onBlur={() => persistSettingItem('smtp_pass', appConfig.smtpPass, 'notification', 'SMTP 授权码', 'string')}
                        />
                      </div>
                    </div>

                    <div className="space-y-1">
                      <label className="text-[11px] text-[#6e6e73] dark:text-[#a1a1a6]">自定义发信人 (可选)</label>
                      <Input
                        value={appConfig.smtpFrom}
                        onChange={(e) => setAppConfig(prev => ({ ...prev, smtpFrom: e.target.value }))}
                        placeholder='“玩机管家” <service@yourdomain.com>'
                        className="h-8 rounded-lg text-xs"
                        onBlur={() => persistSettingItem('smtp_from', appConfig.smtpFrom, 'notification', 'SMTP 发信签名', 'string')}
                      />
                    </div>

                    <div className="flex items-center justify-between pt-1">
                      <span className="text-xs text-[#1d1d1f] dark:text-[#f5f5f7]">启用 SSL / TLS 加密 (465端口推荐)</span>
                      <Switch
                        checked={appConfig.smtpSecure}
                        onCheckedChange={(val) => {
                          setAppConfig(prev => ({ ...prev, smtpSecure: val }))
                          persistSettingItem('smtp_secure', String(val), 'notification', 'SMTP SSL加密', 'boolean')
                        }}
                      />
                    </div>

                    <div className="p-2.5 rounded-xl bg-amber-500/5 border border-amber-500/10 text-[11px] text-amber-700 dark:text-amber-300 leading-relaxed">
                      提示：QQ 邮箱与网易 163 邮箱须在网页版邮箱设置中开启 POP3/SMTP 服务，并在发信密码中填入生成的 16 位专属授权码，不能直接填网页登录密码。
                    </div>
                  </div>
                )}

                {/* 异地登录提醒 */}
                <div className="flex items-center justify-between p-4">
                  <div className="space-y-0.5 pr-4">
                    <div className="text-xs font-medium text-[#1d1d1f] dark:text-[#f5f5f7]">异地登录告警</div>
                    <div className="text-[11px] text-[#6e6e73] dark:text-[#a1a1a6]">检测到陌生 IP 或新设备登录时发送提醒邮件</div>
                  </div>
                  <Switch
                    checked={appConfig.notifySuspiciousLogin}
                    onCheckedChange={(val) => {
                      setAppConfig(prev => ({ ...prev, notifySuspiciousLogin: val }))
                      persistSettingItem('notify_suspicious_login', String(val), 'notification', '异地登录告警', 'boolean')
                    }}
                  />
                </div>

                {/* 测试发信功能 */}
                <div className="p-4 bg-amber-500/5 space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="text-xs font-medium text-[#1d1d1f] dark:text-[#f5f5f7]">发信通道连通测试</div>
                    <span className="text-[10px] text-muted-foreground">校验当前配置是否能真实投递邮件</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Input
                      value={testEmailTarget}
                      onChange={(e) => setTestEmailTarget(e.target.value)}
                      placeholder="输入测试收件邮箱 (如 test@qq.com)"
                      className="h-8 rounded-lg text-xs flex-1"
                    />
                    <Button
                      size="sm"
                      onClick={handleSendTestEmail}
                      disabled={testEmailSending}
                      className="h-8 rounded-lg text-xs px-3 bg-[#0071e3] hover:bg-[#0077ed] text-white"
                    >
                      {testEmailSending ? (
                        <>
                          <RefreshCw className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                          发送中
                        </>
                      ) : (
                        <>
                          <Mail className="mr-1.5 h-3.5 w-3.5" />
                          发送测试
                        </>
                      )}
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* 卡片: Webhook 机器人通知与外部推送 */}
            <Card className="rounded-2xl bg-white dark:bg-[#161618] border border-black/[0.06] dark:border-white/[0.08] shadow-sm">
              <CardHeader className="pb-3 border-b border-black/[0.05] dark:border-white/[0.06]">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="p-1.5 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                      <Zap className="h-4 w-4" />
                    </div>
                    <div>
                      <CardTitle className="text-base font-semibold text-[#1d1d1f] dark:text-[#f5f5f7]">
                        Webhook 机器人与实时推送
                      </CardTitle>
                      <CardDescription className="text-xs text-[#6e6e73] dark:text-[#a1a1a6]">
                        支持企业微信、钉钉、飞书机器人、Discord、Slack 及自定义 HTTP POST
                      </CardDescription>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant={appConfig.webhookEnabled ? "default" : "outline"} className="text-[10px] font-mono">
                      {appConfig.webhookEnabled ? '已启用推送' : '未启用'}
                    </Badge>
                    <Badge variant="outline" className="text-[10px] font-mono uppercase">
                      {appConfig.webhookPlatform}
                    </Badge>
                    <Button
                      size="sm"
                      onClick={handleSaveWebhookSettings}
                      disabled={savingWebhookSettings}
                      className="h-7 rounded-lg text-xs px-2.5 bg-[#0071e3] hover:bg-[#0077ed] text-white"
                    >
                      {savingWebhookSettings ? (
                        <>
                          <RefreshCw className="mr-1 h-3 w-3 animate-spin" />
                          保存中
                        </>
                      ) : (
                        '保存配置'
                      )}
                    </Button>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="p-0 divide-y divide-black/[0.04] dark:divide-white/[0.05]">
                {/* 启用开关 */}
                <div className="flex items-center justify-between p-4">
                  <div className="space-y-0.5 pr-4">
                    <div className="text-xs font-medium text-[#1d1d1f] dark:text-[#f5f5f7]">启用 Webhook 外部推送</div>
                    <div className="text-[11px] text-[#6e6e73] dark:text-[#a1a1a6]">开启后，系统在发生关键事件时将自动向配置的目标机器人发送通知</div>
                  </div>
                  <Switch
                    checked={appConfig.webhookEnabled}
                    onCheckedChange={(val) => {
                      setAppConfig(prev => ({ ...prev, webhookEnabled: val }))
                      persistSettingItem('webhook_enabled', String(val), 'notification', '启用 Webhook 外部推送', 'boolean')
                    }}
                  />
                </div>

                {/* 平台选择 */}
                <div className="flex items-center justify-between p-4">
                  <div className="space-y-0.5 pr-4">
                    <div className="text-xs font-medium text-[#1d1d1f] dark:text-[#f5f5f7]">推送平台模式</div>
                    <div className="text-[11px] text-[#6e6e73] dark:text-[#a1a1a6]">系统将自动格式化为对应平台的专属富文本或卡片样式</div>
                  </div>
                  <Select
                    value={appConfig.webhookPlatform}
                    onValueChange={(val) => {
                      setAppConfig(prev => ({ ...prev, webhookPlatform: val }))
                      persistSettingItem('webhook_platform', val, 'notification', 'Webhook 推送平台模式', 'string')
                    }}
                  >
                    <SelectTrigger className="w-[155px] h-8 rounded-lg text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="rounded-xl">
                      <SelectItem value="generic">通用 HTTP POST</SelectItem>
                      <SelectItem value="wecom">企业微信群机器人</SelectItem>
                      <SelectItem value="dingtalk">钉钉群自定义机器人</SelectItem>
                      <SelectItem value="feishu">飞书自定义机器人</SelectItem>
                      <SelectItem value="discord">Discord Webhook</SelectItem>
                      <SelectItem value="slack">Slack Webhook</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {/* Webhook 目标地址 */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between p-4 gap-2.5">
                  <div className="space-y-0.5">
                    <div className="text-xs font-medium text-[#1d1d1f] dark:text-[#f5f5f7]">Webhook 目标地址 (URL)</div>
                    <div className="text-[11px] text-[#6e6e73] dark:text-[#a1a1a6]">
                      {appConfig.webhookPlatform === 'wecom' && '企业微信群机器人 Webhook (https://qyapi.weixin.qq.com/...)'}
                      {appConfig.webhookPlatform === 'dingtalk' && '钉钉机器人 Webhook (https://oapi.dingtalk.com/...)'}
                      {appConfig.webhookPlatform === 'feishu' && '飞书机器人 Webhook (https://open.feishu.cn/...)'}
                      {appConfig.webhookPlatform === 'discord' && 'Discord Webhook (https://discord.com/api/webhooks/...)'}
                      {appConfig.webhookPlatform === 'slack' && 'Slack Incoming Webhook (https://hooks.slack.com/...)'}
                      {appConfig.webhookPlatform === 'generic' && '接收 POST JSON 的自定义 Webhook 服务端接口'}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 flex-1 max-w-md justify-end">
                    <Input
                      value={appConfig.webhookUrl}
                      onChange={(e) => setAppConfig(prev => ({ ...prev, webhookUrl: e.target.value }))}
                      placeholder={
                        appConfig.webhookPlatform === 'wecom' ? 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=...' :
                        appConfig.webhookPlatform === 'dingtalk' ? 'https://oapi.dingtalk.com/robot/send?access_token=...' :
                        appConfig.webhookPlatform === 'feishu' ? 'https://open.feishu.cn/open-apis/bot/v2/hook/...' :
                        'https://your-server.com/api/webhook'
                      }
                      className="h-8 rounded-lg text-xs font-mono w-full"
                      onBlur={() => persistSettingItem('webhook_url', appConfig.webhookUrl, 'notification', 'Webhook 目标地址', 'string')}
                    />
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8 rounded-lg text-xs px-2.5 shrink-0"
                      onClick={() => persistSettingItem('webhook_url', appConfig.webhookUrl, 'notification', 'Webhook 目标地址', 'string')}
                      disabled={savingKey === 'webhook_url'}
                    >
                      保存
                    </Button>
                  </div>
                </div>

                {/* 签名密钥 / Secret */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between p-4 gap-2.5">
                  <div className="space-y-0.5">
                    <div className="text-xs font-medium text-[#1d1d1f] dark:text-[#f5f5f7]">加签密钥 / Secret (可选)</div>
                    <div className="text-[11px] text-[#6e6e73] dark:text-[#a1a1a6]">
                      {appConfig.webhookPlatform === 'dingtalk' && '钉钉机器人加签密钥 (SEC 开头)'}
                      {appConfig.webhookPlatform === 'feishu' && '飞书机器人加签安全密钥'}
                      {appConfig.webhookPlatform === 'generic' && 'HMAC-SHA256 签名密钥，将在请求头中带入 X-Webhook-Signature'}
                      {appConfig.webhookPlatform !== 'dingtalk' && appConfig.webhookPlatform !== 'feishu' && appConfig.webhookPlatform !== 'generic' && '可选的安全验证密钥或 Token'}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Input
                      type={appConfig.maskSensitiveData ? "password" : "text"}
                      value={appConfig.webhookSecret}
                      onChange={(e) => setAppConfig(prev => ({ ...prev, webhookSecret: e.target.value }))}
                      placeholder="SEC... 或自定义签名密钥"
                      className="w-[200px] h-8 rounded-lg text-xs font-mono"
                      onBlur={() => persistSettingItem('webhook_secret', appConfig.webhookSecret, 'notification', 'Webhook 验签/加签密钥', 'string')}
                    />
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8 rounded-lg text-xs px-2.5"
                      onClick={() => persistSettingItem('webhook_secret', appConfig.webhookSecret, 'notification', 'Webhook 验签/加签密钥', 'string')}
                      disabled={savingKey === 'webhook_secret'}
                    >
                      保存
                    </Button>
                  </div>
                </div>

                {/* 触发事件订阅 */}
                <div className="p-4 space-y-3 bg-black/[0.01] dark:bg-white/[0.01]">
                  <div className="text-xs font-medium text-[#1d1d1f] dark:text-[#f5f5f7]">触发推送事件订阅</div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="flex items-center justify-between p-3 rounded-xl border border-black/[0.06] dark:border-white/[0.08] bg-white dark:bg-[#1c1c1e]">
                      <div className="space-y-0.5 pr-2">
                        <div className="text-xs font-medium text-[#1d1d1f] dark:text-[#f5f5f7]">异地/新设备登录</div>
                        <div className="text-[10px] text-[#6e6e73] dark:text-[#a1a1a6]">陌生 IP 或设备访问告警</div>
                      </div>
                      <Switch
                        checked={appConfig.webhookEventSuspiciousLogin}
                        onCheckedChange={(val) => {
                          setAppConfig(prev => ({ ...prev, webhookEventSuspiciousLogin: val }))
                        }}
                      />
                    </div>

                    <div className="flex items-center justify-between p-3 rounded-xl border border-black/[0.06] dark:border-white/[0.08] bg-white dark:bg-[#1c1c1e]">
                      <div className="space-y-0.5 pr-2">
                        <div className="text-xs font-medium text-[#1d1d1f] dark:text-[#f5f5f7]">VIP 卡密兑换</div>
                        <div className="text-[10px] text-[#6e6e73] dark:text-[#a1a1a6]">激活码核销成功即时推送</div>
                      </div>
                      <Switch
                        checked={appConfig.webhookEventVipActivation}
                        onCheckedChange={(val) => {
                          setAppConfig(prev => ({ ...prev, webhookEventVipActivation: val }))
                        }}
                      />
                    </div>

                    <div className="flex items-center justify-between p-3 rounded-xl border border-black/[0.06] dark:border-white/[0.08] bg-white dark:bg-[#1c1c1e]">
                      <div className="space-y-0.5 pr-2">
                        <div className="text-xs font-medium text-[#1d1d1f] dark:text-[#f5f5f7]">系统严重异常</div>
                        <div className="text-[10px] text-[#6e6e73] dark:text-[#a1a1a6]">关键错误与崩溃告警</div>
                      </div>
                      <Switch
                        checked={appConfig.webhookEventSystemError}
                        onCheckedChange={(val) => {
                          setAppConfig(prev => ({ ...prev, webhookEventSystemError: val }))
                        }}
                      />
                    </div>
                  </div>
                </div>

                {/* 测试 Webhook 推送功能 */}
                <div className="p-4 bg-emerald-500/5 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div className="text-xs font-medium text-[#1d1d1f] dark:text-[#f5f5f7]">Webhook 通道连通性测试</div>
                    <span className="text-[10px] text-muted-foreground">校验机器人地址与签名配置是否能真实接收消息</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Input
                      value={appConfig.webhookUrl}
                      onChange={(e) => setAppConfig(prev => ({ ...prev, webhookUrl: e.target.value }))}
                      placeholder="请先在上方输入 Webhook URL 地址"
                      className="h-8 rounded-lg text-xs flex-1 font-mono"
                    />
                    <Button
                      size="sm"
                      onClick={handleSendTestWebhook}
                      disabled={testWebhookSending || !appConfig.webhookUrl}
                      className="h-8 rounded-lg text-xs px-3 bg-[#0071e3] hover:bg-[#0077ed] text-white shrink-0"
                    >
                      {testWebhookSending ? (
                        <>
                          <RefreshCw className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                          推送中
                        </>
                      ) : (
                        <>
                          <Send className="mr-1.5 h-3.5 w-3.5" />
                          发送测试通知
                        </>
                      )}
                    </Button>
                  </div>
                  {testWebhookResult && (
                    <div className={`text-[11px] p-2.5 rounded-xl border ${testWebhookResult.success ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-700 dark:text-emerald-300' : 'bg-red-500/10 border-red-500/20 text-red-700 dark:text-red-300'} flex items-center justify-between`}>
                      <span>{testWebhookResult.message}</span>
                      {testWebhookResult.durationMs !== undefined && (
                        <span className="font-mono text-[10px] opacity-80">耗时: {testWebhookResult.durationMs}ms</span>
                      )}
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>

          </div>
        </TabsContent>

        <TabsContent value="integrations" className="space-y-6 outline-none">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
            {/* 卡片 2.5: MCP 服务（本地 Agent 接入） */}
            <Card className="rounded-2xl bg-white dark:bg-[#161618] border border-black/[0.06] dark:border-white/[0.08] shadow-sm">
              <CardHeader className="pb-3 border-b border-black/[0.05] dark:border-white/[0.06]">
                <div className="flex items-center gap-2.5">
                  <div className="p-1.5 rounded-lg bg-blue-500/10 text-blue-600 dark:text-blue-400">
                    <Terminal className="h-4 w-4" />
                  </div>
                  <div>
                    <CardTitle className="text-base font-semibold text-[#1d1d1f] dark:text-[#f5f5f7]">
                      MCP 服务（本地 Agent 接入）
                    </CardTitle>
                    <CardDescription className="text-xs text-[#6e6e73] dark:text-[#a1a1a6]">
                      开启后本地 AI Agent 可通过 MCP 查询与管理公告、版本、软件信息等数据；关闭后端点拒绝所有请求
                    </CardDescription>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="p-0 divide-y divide-black/[0.04] dark:divide-white/[0.05]">
                {/* 总开关 */}
                <div className="flex items-center justify-between p-4">
                  <div className="space-y-0.5 pr-4">
                    <div className="text-xs font-medium text-[#1d1d1f] dark:text-[#f5f5f7]">启用 MCP 端点</div>
                    <div className="text-[11px] text-[#6e6e73] dark:text-[#a1a1a6]">
                      总开关存于系统配置（mcp_enabled），关闭后 <code className="px-1 py-0.5 rounded bg-zinc-200 dark:bg-zinc-800 text-[10px]">/api/mcp</code> 立即返回 503（30 秒内全实例生效）
                    </div>
                  </div>
                  <Switch
                    checked={appConfig.mcpEnabled}
                    onCheckedChange={(val) => {
                      setAppConfig(prev => ({ ...prev, mcpEnabled: val }))
                      persistSettingItem('mcp_enabled', String(val), 'security', 'MCP 服务开关', 'boolean')
                    }}
                  />
                </div>

                {/* 访问密钥（存数据库，面板生成与管理） */}
                <div className="p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="text-xs font-medium text-[#1d1d1f] dark:text-[#f5f5f7] flex items-center gap-1.5">
                      <KeyRound className="h-3.5 w-3.5 text-blue-500" />
                      访问密钥（存数据库，不再使用环境变量）
                    </div>
                    <div className="text-[10px] text-[#6e6e73] dark:text-[#a1a1a6]">
                      两者都未配置时 /api/mcp 返回 503（fail-closed）
                    </div>
                  </div>

                  {(['read', 'write'] as const).map((scope) => {
                    const key = scope === 'read' ? appConfig.mcpReadKey : appConfig.mcpWriteKey
                    const label = scope === 'read' ? '只读 Key' : '写权限 Key'
                    const configKey = scope === 'read' ? 'mcp_read_key' : 'mcp_write_key'
                    return (
                      <div key={scope} className="rounded-xl border border-black/[0.06] dark:border-white/[0.08] bg-black/[0.02] dark:bg-white/[0.03] p-3 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[11px] font-semibold text-[#1d1d1f] dark:text-[#f5f5f7]">{label}</span>
                            {key ? (
                              <Badge variant="secondary" className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-[10px] border-0">已配置</Badge>
                            ) : (
                              <Badge variant="outline" className="text-[10px] text-zinc-500 border-zinc-300">未配置</Badge>
                            )}
                          </div>
                          <div className="flex gap-1.5">
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={!key}
                              onClick={() => {
                                navigator.clipboard.writeText(key)
                                toast({ title: `${label}已复制` })
                              }}
                              className="h-6 rounded-md text-[10px] px-2"
                            >
                              <Copy className="mr-1 h-3 w-3" />复制
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={!key}
                              onClick={() => setMcpKeyVisible(prev => ({ ...prev, [scope]: !prev[scope] }))}
                              className="h-6 rounded-md text-[10px] px-2"
                            >
                              {mcpKeyVisible[scope] ? '隐藏' : '显示'}
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={!key}
                              onClick={() => handleClearMcpKey(scope)}
                              className="h-6 rounded-md text-[10px] px-2 border-red-200 dark:border-red-900/50 text-red-600 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/30"
                            >
                              清除
                            </Button>
                            <Button
                              size="sm"
                              onClick={() => handleGenerateMcpKey(scope)}
                              className="h-6 rounded-md text-[10px] px-2 bg-blue-600 hover:bg-blue-500 text-white"
                            >
                              <RefreshCw className="mr-1 h-3 w-3" />{key ? '轮换' : '生成'}
                            </Button>
                          </div>
                        </div>
                        <div className="font-mono text-[11px] text-[#1d1d1f] dark:text-[#f5f5f7] bg-white dark:bg-black/40 px-2.5 py-1.5 rounded-lg border border-black/[0.04] dark:border-white/[0.06] break-all select-all">
                          {!key ? '尚未生成' : mcpKeyVisible[scope] ? key : `${key.slice(0, 12)}${'•'.repeat(12)}${key.slice(-6)}`}
                        </div>
                        <div className="text-[10px] text-[#6e6e73] dark:text-[#a1a1a6]">
                          存于系统配置（{configKey}，敏感标记）。{scope === 'read' ? '可调用查询类工具。' : '额外允许写工具，仍需 confirmToken 二次确认。'}
                        </div>
                      </div>
                    )
                  })}

                  <div className="flex flex-wrap gap-1.5">
                    <Badge variant="secondary" className="bg-blue-500/10 text-blue-600 dark:text-blue-400 text-[10px] border-0">读 Key：查询软件 / 版本 / 公告 / 统计</Badge>
                    <Badge variant="secondary" className="bg-amber-500/10 text-amber-600 dark:text-amber-400 text-[10px] border-0">写 Key：公告与版本增删改 / 生成卡密 / 处理崩溃</Badge>
                  </div>
                </div>

                {/* 本地 Agent 接入配置 */}
                <div className="p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="text-xs font-medium text-[#1d1d1f] dark:text-[#f5f5f7] flex items-center gap-1.5">
                      <Terminal className="h-3.5 w-3.5 text-blue-500" />
                      本地 Agent 接入配置
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        const snippetKey = appConfig.mcpReadKey || appConfig.mcpWriteKey || '<上方生成的 Key>'
                        const snippet = `{
  "mcpServers": {
    "lacs-admin": {
      "url": "${currentOrigin || 'https://api-g.lacs.cc'}/api/mcp",
      "headers": { "Authorization": "Bearer ${snippetKey}" }
    }
  }
}`
                        navigator.clipboard.writeText(snippet)
                        setCopiedMcpConfig(true)
                        setTimeout(() => setCopiedMcpConfig(false), 2000)
                        toast({ title: "接入配置已复制", description: "粘贴到 Cursor / Claude Desktop 等 Agent 的 MCP 配置中" })
                      }}
                      className="h-6 rounded-md text-[11px] px-2"
                    >
                      {copiedMcpConfig ? (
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
                  <div className="font-mono text-[11px] text-[#1d1d1f] dark:text-[#f5f5f7] bg-black/[0.02] dark:bg-white/[0.04] px-2.5 py-2 rounded-lg border border-black/[0.04] dark:border-white/[0.06] select-all overflow-x-auto">
{`{
  "mcpServers": {
    "lacs-admin": {
      "url": "${currentOrigin || 'https://api-g.lacs.cc'}/api/mcp",
      "headers": { "Authorization": "Bearer ${appConfig.mcpReadKey || appConfig.mcpWriteKey || '<上方生成的 Key>'}" }
    }
  }
}`}
                  </div>
                  <div className="text-[10px] text-[#6e6e73] dark:text-[#a1a1a6] leading-relaxed">
                    Cursor / Claude Desktop / Windsurf 等支持 MCP Streamable HTTP 的 Agent 均可接入。
                    写操作需使用写权限 Key，并先调用 <code className="px-1 py-0.5 rounded bg-zinc-200 dark:bg-zinc-800 text-[10px]">lacs_request_confirmation</code> 申请一次性确认令牌。
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* 卡片 3: GitHub 凭证与自动化同步 */}
            <Card className="rounded-2xl bg-white dark:bg-[#161618] border border-black/[0.06] dark:border-white/[0.08] shadow-sm">
              <CardHeader className="pb-3 border-b border-black/[0.05] dark:border-white/[0.06]">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="p-1.5 rounded-lg bg-zinc-900/10 dark:bg-white/10 text-zinc-900 dark:text-white">
                      <Github className="h-4 w-4" />
                    </div>
                    <div>
                      <CardTitle className="text-base font-semibold text-[#1d1d1f] dark:text-[#f5f5f7]">
                        GitHub 同步与自动化
                      </CardTitle>
                      <CardDescription className="text-xs text-[#6e6e73] dark:text-[#a1a1a6]">
                        配置 GitHub API 访问令牌与 1Panel 计划任务密钥
                      </CardDescription>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {githubQuota && (
                      <Badge variant="secondary" className="text-[10px] font-mono bg-black/[0.04] dark:bg-white/[0.06] border-0">
                        {githubQuota.hasToken ? `配额: ${githubQuota.remaining}/${githubQuota.limit}` : `匿名: ${githubQuota.remaining}/60`}
                      </Badge>
                    )}
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleTestGithubToken()}
                      disabled={testingGithubToken}
                      className="h-7 rounded-lg text-xs px-2.5"
                    >
                      <Activity className={`mr-1 h-3 w-3 ${testingGithubToken ? 'animate-spin' : ''}`} />
                      检测配额
                    </Button>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="p-0 divide-y divide-black/[0.04] dark:divide-white/[0.05]">
                {/* GitHub 访问令牌 (Personal Access Token) */}
                <div className="p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="space-y-0.5">
                      <div className="text-xs font-medium text-[#1d1d1f] dark:text-[#f5f5f7] flex items-center gap-1.5">
                        GitHub API 访问令牌 (Token)
                        {appConfig.githubToken ? (
                          <Badge variant="secondary" className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-[10px] border-0">
                            已配置
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="text-[10px] text-amber-600 dark:text-amber-400 border-amber-300">
                            未配置 (限额 60次/h)
                          </Badge>
                        )}
                      </div>
                      <div className="text-[11px] text-[#6e6e73] dark:text-[#a1a1a6]">
                        用于拉取软件版本 Releases 与安装包。未配置限 60 次/小时，配置后达 5000 次/小时
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 pt-1">
                    <Input
                      type={appConfig.maskSensitiveData ? "password" : "text"}
                      value={appConfig.githubToken}
                      onChange={(e) => setAppConfig(prev => ({ ...prev, githubToken: e.target.value }))}
                      placeholder="ghp_... 或 github_pat_..."
                      className="h-8 rounded-lg text-xs font-mono flex-1"
                    />
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8 rounded-lg text-xs px-2.5"
                      onClick={() => persistSettingItem('github_token', appConfig.githubToken, 'api', 'GitHub 访问令牌', 'string')}
                      disabled={savingKey === 'github_token'}
                    >
                      保存
                    </Button>
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-[#6e6e73] dark:text-[#a1a1a6] pt-0.5">
                    <a
                      href="https://github.com/settings/tokens/new?description=LACS-Software-Manager&scopes=public_repo"
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[#0071e3] hover:underline"
                    >
                      前往 GitHub 创建 Token (公有仓库无需勾选私有权限)
                      <ExternalLink className="h-3 w-3" />
                    </a>
                    {githubQuota && githubQuota.resetTime && (
                      <span className="font-mono text-[10px]">配额重置: {githubQuota.resetTime}</span>
                    )}
                  </div>
                </div>

                {/* 定时同步密钥 (Cron Secret) */}
                <div className="p-4 space-y-2">
                  <div className="space-y-0.5">
                    <div className="text-xs font-medium text-[#1d1d1f] dark:text-[#f5f5f7]">
                      计划任务同步密钥 (Cron Secret)
                    </div>
                    <div className="text-[11px] text-[#6e6e73] dark:text-[#a1a1a6]">
                      用于 1Panel、Linux crontab 等外部定时任务触发 `/api/cron/github-sync` 的安全鉴权凭据
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 pt-1">
                    <Input
                      type={appConfig.maskSensitiveData ? "password" : "text"}
                      value={appConfig.cronSecret}
                      onChange={(e) => setAppConfig(prev => ({ ...prev, cronSecret: e.target.value }))}
                      placeholder="例如 lacs_cron_xxxxxxxx"
                      className="h-8 rounded-lg text-xs font-mono flex-1"
                    />
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8 rounded-lg text-xs px-2"
                      onClick={handleGenerateCronSecret}
                      title="生成随机高强度密钥"
                    >
                      随机生成
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8 rounded-lg text-xs px-2"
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
                      className="h-8 rounded-lg text-xs px-2"
                      onClick={() => handleCopyText(appConfig.cronSecret, 'secret')}
                      disabled={!appConfig.cronSecret}
                    >
                      {copiedSecret ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8 rounded-lg text-xs px-2.5"
                      onClick={() => persistSettingItem('cron_secret', appConfig.cronSecret, 'security', '定时同步密钥 (Cron Secret)', 'string')}
                      disabled={savingKey === 'cron_secret'}
                    >
                      保存
                    </Button>
                  </div>
                </div>

                {/* 夸克归档执行器：全部配置存于系统设置数据库 */}
                <div className="p-4 space-y-3 border-t border-black/[0.05] dark:border-white/[0.06]">
                  <div className="space-y-0.5">
                    <div className="text-xs font-medium text-[#1d1d1f] dark:text-[#f5f5f7] flex items-center gap-1.5">
                      夸克归档执行器（配置存数据库）
                      {appConfig.quarkCliPath ? (
                        <Badge variant="secondary" className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-[10px] border-0">
                          已配置
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="text-[10px] text-amber-600 dark:text-amber-400 border-amber-300">
                          未配置
                        </Badge>
                      )}
                    </div>
                    <div className="text-[11px] text-[#6e6e73] dark:text-[#a1a1a6]">
                      自建服务器只需一份含 apiBase 与 token 的本地引导 JSON；CLI 路径、轮询间隔等全部从这里读取，保存后下一轮自动生效。
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="text-[11px] text-[#6e6e73] dark:text-[#a1a1a6]">执行器 Token（仅服务器本地保存）</div>
                    <div className="flex items-center gap-1.5">
                      <Input
                        type={appConfig.maskSensitiveData ? "password" : "text"}
                        value={appConfig.quarkWorkerToken}
                        onChange={(e) => setAppConfig(prev => ({ ...prev, quarkWorkerToken: e.target.value }))}
                        placeholder="lacs_quark_..."
                        className="h-8 rounded-lg text-xs font-mono flex-1"
                      />
                      <Button size="sm" variant="outline" className="h-8 rounded-lg text-xs px-2" onClick={handleGenerateQuarkToken}>生成</Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-8 rounded-lg text-xs px-2"
                        onClick={() => handleCopyText(appConfig.quarkWorkerToken, 'secret')}
                        disabled={!appConfig.quarkWorkerToken}
                      >
                        {copiedSecret ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-8 rounded-lg text-xs px-2.5"
                        onClick={() => persistSettingItem('quark_worker_token', appConfig.quarkWorkerToken, 'quark_sync', '夸克归档执行器 Token', 'string')}
                        disabled={savingKey === 'quark_worker_token'}
                      >
                        保存
                      </Button>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <Input
                      value={appConfig.quarkCliPath}
                      onChange={(e) => setAppConfig(prev => ({ ...prev, quarkCliPath: e.target.value }))}
                      placeholder="服务器上的 quark-drive.cjs 绝对路径，例如 /opt/quark-drive/quark-drive.cjs"
                      className="h-8 rounded-lg text-xs font-mono flex-1"
                    />
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8 rounded-lg text-xs px-2.5"
                      onClick={() => persistSettingItem('quark_cli_path', appConfig.quarkCliPath, 'quark_sync', '夸克 CLI 路径', 'string')}
                      disabled={savingKey === 'quark_cli_path'}
                    >
                      保存路径
                    </Button>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    <div className="space-y-1">
                      <div className="text-[11px] text-[#6e6e73] dark:text-[#a1a1a6]">轮询间隔（分钟）</div>
                      <div className="flex gap-1.5">
                        <Input
                          type="number"
                          min="1"
                          value={appConfig.quarkPollMinutes}
                          onChange={(e) => setAppConfig(prev => ({ ...prev, quarkPollMinutes: e.target.value }))}
                          className="h-8 rounded-lg text-xs flex-1"
                        />
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-8 rounded-lg text-xs px-2"
                          onClick={() => persistSettingItem('quark_poll_interval_minutes', appConfig.quarkPollMinutes, 'quark_sync', '夸克归档轮询间隔（分钟）', 'number')}
                          disabled={savingKey === 'quark_poll_interval_minutes'}
                        >保存</Button>
                      </div>
                    </div>
                    <div className="space-y-1">
                      <div className="text-[11px] text-[#6e6e73] dark:text-[#a1a1a6]">网盘根目录 FID</div>
                      <div className="flex gap-1.5">
                        <Input
                          value={appConfig.quarkRootFid}
                          onChange={(e) => setAppConfig(prev => ({ ...prev, quarkRootFid: e.target.value }))}
                          className="h-8 rounded-lg text-xs font-mono flex-1"
                        />
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-8 rounded-lg text-xs px-2"
                          onClick={() => persistSettingItem('quark_root_fid', appConfig.quarkRootFid, 'quark_sync', '夸克网盘根目录 FID', 'string')}
                          disabled={savingKey === 'quark_root_fid'}
                        >保存</Button>
                      </div>
                    </div>
                    <div className="space-y-1">
                      <div className="text-[11px] text-[#6e6e73] dark:text-[#a1a1a6]">分享标题前缀</div>
                      <div className="flex gap-1.5">
                        <Input
                          value={appConfig.quarkShareTitlePrefix}
                          onChange={(e) => setAppConfig(prev => ({ ...prev, quarkShareTitlePrefix: e.target.value }))}
                          className="h-8 rounded-lg text-xs flex-1"
                        />
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-8 rounded-lg text-xs px-2"
                          onClick={() => persistSettingItem('quark_share_title_prefix', appConfig.quarkShareTitlePrefix, 'quark_sync', '夸克分享标题前缀', 'string')}
                          disabled={savingKey === 'quark_share_title_prefix'}
                        >保存</Button>
                      </div>
                    </div>
                    <div className="space-y-1">
                      <div className="text-[11px] text-[#6e6e73] dark:text-[#a1a1a6]">网盘一级目录名</div>
                      <div className="flex gap-1.5">
                        <Input
                          value={appConfig.quarkFolderPrefix}
                          onChange={(e) => setAppConfig(prev => ({ ...prev, quarkFolderPrefix: e.target.value }))}
                          placeholder="留空用软件名"
                          className="h-8 rounded-lg text-xs flex-1"
                        />
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-8 rounded-lg text-xs px-2"
                          onClick={() => persistSettingItem('quark_folder_prefix', appConfig.quarkFolderPrefix, 'quark_sync', '夸克网盘一级目录名', 'string')}
                          disabled={savingKey === 'quark_folder_prefix'}
                        >保存</Button>
                      </div>
                    </div>
                    <div className="space-y-1 col-span-2">
                      <div className="text-[11px] text-[#6e6e73] dark:text-[#a1a1a6]">
                        归档目标目录（从根目录算起，用 / 分隔；留空则用「分享标题前缀/版本号」放在默认目录）
                      </div>
                      <div className="flex gap-1.5">
                        <Input
                          value={appConfig.quarkTargetFolder}
                          onChange={(e) => setAppConfig(prev => ({ ...prev, quarkTargetFolder: e.target.value }))}
                          placeholder="领创工作室分享/玩机管家"
                          className="h-8 rounded-lg text-xs font-mono flex-1"
                        />
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-8 rounded-lg text-xs px-2"
                          onClick={() => persistSettingItem('quark_target_folder', appConfig.quarkTargetFolder, 'quark_sync', '夸克归档目标目录', 'string')}
                          disabled={savingKey === 'quark_target_folder'}
                        >保存</Button>
                      </div>
                      <div className="text-[10px] text-[#8e8e93] dark:text-[#8e8e93]">
                        版本目录会自动建在该路径下，例如填「领创工作室分享/玩机管家」→ 安装包存到 .../玩机管家/1.5.7
                      </div>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="text-[11px] text-[#6e6e73] dark:text-[#a1a1a6]">归档仓库白名单（逗号分隔，留空处理全部）</div>
                    <div className="flex items-center gap-1.5">
                      <Input
                        value={appConfig.quarkSyncRepos}
                        onChange={(e) => setAppConfig(prev => ({ ...prev, quarkSyncRepos: e.target.value }))}
                        placeholder="LACS-Official/admt"
                        className="h-8 rounded-lg text-xs font-mono flex-1"
                      />
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-8 rounded-lg text-xs px-2.5"
                        onClick={() => persistSettingItem('quark_sync_repos', appConfig.quarkSyncRepos, 'quark_sync', '夸克归档仓库白名单', 'string')}
                        disabled={savingKey === 'quark_sync_repos'}
                      >保存</Button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="text-[11px] text-[#6e6e73] dark:text-[#a1a1a6]">下载临时目录（留空使用 /tmp/admt-quark-sync）</div>
                    <div className="flex items-center gap-1.5">
                      <Input
                        value={appConfig.quarkDownloadDir}
                        onChange={(e) => setAppConfig(prev => ({ ...prev, quarkDownloadDir: e.target.value }))}
                        className="h-8 rounded-lg text-xs font-mono flex-1"
                      />
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-8 rounded-lg text-xs px-2.5"
                        onClick={() => persistSettingItem('quark_download_dir', appConfig.quarkDownloadDir, 'quark_sync', '夸克归档下载临时目录', 'string')}
                        disabled={savingKey === 'quark_download_dir'}
                      >保存</Button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <div className="text-[11px] text-[#6e6e73] dark:text-[#a1a1a6]">
                      复制引导 JSON，在服务器保存为 quark-sync-worker.config.json
                    </div>
                    <Button size="sm" variant="outline" className="h-8 rounded-lg text-xs px-2.5" onClick={handleCopyWorkerConfig}>
                      <Copy className="h-3.5 w-3.5 mr-1" />
                      复制执行器配置
                    </Button>
                  </div>
                </div>

                {/* 1Panel 定时任务指令指南 */}
                <div className="p-4 space-y-2 bg-black/[0.01] dark:bg-white/[0.01]">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium text-[#1d1d1f] dark:text-[#f5f5f7] flex items-center gap-1.5">
                      <Terminal className="h-3.5 w-3.5 text-slate-500" />
                      1Panel 计划任务配置
                    </span>
                    <span className="text-[10px] text-muted-foreground">任务类型：Shell 脚本</span>
                  </div>

                  <div className="p-2.5 rounded-xl bg-black/[0.04] dark:bg-white/[0.05] border border-black/[0.05] dark:border-white/[0.06] text-[11px] font-mono break-all flex items-center justify-between gap-2">
                    <span className="text-[#333] dark:text-[#ccc]">
                      curl -s "{currentOrigin || 'https://admin.lacs.cc'}/api/cron/github-sync?token={appConfig.cronSecret || 'YOUR_CRON_SECRET'}"
                    </span>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-6 px-2 text-[10px] shrink-0 hover:bg-black/[0.05] dark:hover:bg-white/[0.08]"
                      onClick={() => handleCopyText(`curl -s "${currentOrigin || 'https://admin.lacs.cc'}/api/cron/github-sync?token=${appConfig.cronSecret || 'YOUR_CRON_SECRET'}"`, 'command')}
                    >
                      {copiedCommand ? (
                        <span className="text-emerald-500 flex items-center gap-1">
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

                {/* 手动全量同步触发 */}
                <div className="p-4 flex items-center justify-between bg-black/[0.02] dark:bg-white/[0.02]">
                  <div className="space-y-0.5 pr-4">
                    <div className="text-xs font-medium text-[#1d1d1f] dark:text-[#f5f5f7]">全量同步测试</div>
                    <div className="text-[11px] text-[#6e6e73] dark:text-[#a1a1a6]">立即对所有已关联 GitHub 的软件执行一次同步拉取</div>
                  </div>
                  <Button
                    size="sm"
                    onClick={handleTriggerGithubSync}
                    disabled={triggeringSync}
                    className="h-8 rounded-lg text-xs px-3 bg-[#0071e3] hover:bg-[#0077ed] text-white shrink-0"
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
              </CardContent>
            </Card>

            {/* 卡片 3.4: Neon Realtime 实时订阅 */}
            <NeonRealtimePanel />

            {/* 卡片 3.4.1: 多数据库自动故障转移 */}
            <Card className="rounded-2xl bg-white dark:bg-[#161618] border border-black/[0.06] dark:border-white/[0.08] shadow-sm">
              <CardHeader className="pb-3 border-b border-black/[0.05] dark:border-white/[0.06]">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50 dark:bg-blue-500/10">
                      <RefreshCw className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                    </div>
                    <div>
                      <CardTitle className="text-sm font-semibold">多数据库自动故障转移</CardTitle>
                      <p className="text-[11px] text-gray-500">主库 402 / 断连自动切换备库，恢复后自动回切</p>
                    </div>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="pt-4">
                <DbFailoverPanel />
              </CardContent>
            </Card>

            {/* 卡片 3.5: 面板自动任务（原 Supabase 保活监控，路由不变） */}
            <Card className="rounded-2xl bg-white dark:bg-[#161618] border border-black/[0.06] dark:border-white/[0.08] shadow-sm">
              <CardHeader className="pb-3 border-b border-black/[0.05] dark:border-white/[0.06]">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="p-1.5 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                      <HeartPulse className="h-4 w-4" />
                    </div>
                    <div>
                      <CardTitle className="text-base font-semibold text-[#1d1d1f] dark:text-[#f5f5f7]">
                        面板自动任务
                      </CardTitle>
                      <CardDescription className="text-xs text-[#6e6e73] dark:text-[#a1a1a6]">
                        定时保活 Supabase、探测主备数据库、每日自动备份并清理 30 天前审计日志
                      </CardDescription>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {keepAliveResult ? (
                      <Badge
                        variant="secondary"
                        className={`text-[10px] font-mono border-0 ${
                          keepAliveResult.success
                            ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                            : 'bg-red-500/10 text-red-600 dark:text-red-400'
                        }`}
                      >
                        {keepAliveResult.success ? '运行正常' : '探针异常'}
                      </Badge>
                    ) : (
                      <Badge variant="outline" className="text-[10px] text-muted-foreground">未检测</Badge>
                    )}
                    <Button
                      size="sm"
                      onClick={() => handleTriggerKeepAlive()}
                      disabled={triggeringKeepAlive}
                      className="h-7 rounded-lg text-xs px-2.5 bg-[#0071e3] hover:bg-[#0077ed] text-white"
                    >
                      <HeartPulse className={`mr-1 h-3 w-3 ${triggeringKeepAlive ? 'animate-pulse' : ''}`} />
                      {triggeringKeepAlive ? '探测中...' : '立即探测'}
                    </Button>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="p-0 divide-y divide-black/[0.04] dark:divide-white/[0.05]">
                {/* 探针结果 */}
                <div className="p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="space-y-0.5">
                      <div className="text-xs font-medium text-[#1d1d1f] dark:text-[#f5f5f7]">数据库探针状态</div>
                      <div className="text-[11px] text-[#6e6e73] dark:text-[#a1a1a6]">
                        通过 PostgREST 发起真实查询，只要数据库响应即视为有效活动
                      </div>
                    </div>
                    {keepAliveLastRun && (
                      <span className="text-[10px] font-mono text-muted-foreground shrink-0">{keepAliveLastRun}</span>
                    )}
                  </div>

                  {keepAliveResult?.probes && keepAliveResult.probes.length > 0 ? (
                    <div className="space-y-1.5 pt-1">
                      {keepAliveResult.probes.map((probe) => (
                        <div
                          key={probe.table}
                          className="flex items-center justify-between p-2 rounded-lg bg-black/[0.02] dark:bg-white/[0.03]"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            {probe.reachable ? (
                              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                            ) : (
                              <AlertTriangle className="h-3.5 w-3.5 text-red-500 shrink-0" />
                            )}
                            <span className="text-[11px] font-mono text-[#333] dark:text-[#ccc]">{probe.table}</span>
                            {probe.rowCount !== null && (
                              <span className="text-[10px] text-muted-foreground">{probe.rowCount} 行</span>
                            )}
                          </div>
                          <span className="text-[10px] font-mono text-muted-foreground shrink-0">{probe.durationMs}ms</span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="p-3 rounded-lg bg-black/[0.02] dark:bg-white/[0.03] text-[11px] text-muted-foreground">
                      {keepAliveResult?.error ? (
                        <span className="text-red-500">{keepAliveResult.error}</span>
                      ) : (
                        '点击「立即探测」验证 Supabase 项目活跃状态'
                      )}
                    </div>
                  )}

                  {keepAliveResult?.auditCleanup && (
                    <div className="flex items-center justify-between pt-1 text-[10px] text-muted-foreground">
                      <span>
                        审计日志自动清理（保留 {keepAliveResult.auditCleanup.retentionDays || 30} 天）：
                        {keepAliveResult.auditCleanup.ok
                          ? `已删除 ${keepAliveResult.auditCleanup.deleted || 0} 条`
                          : `失败 - ${keepAliveResult.auditCleanup.error || '未知错误'}`}
                      </span>
                    </div>
                  )}
                </div>

                {/* 1Panel / crontab 命令 */}
                <div className="p-4 space-y-2 bg-black/[0.01] dark:bg-white/[0.01]">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium text-[#1d1d1f] dark:text-[#f5f5f7] flex items-center gap-1.5">
                      <Terminal className="h-3.5 w-3.5 text-slate-500" />
                      1Panel 面板自动任务命令
                    </span>
                    <span className="text-[10px] text-muted-foreground">建议每 6 小时一次</span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-black/[0.04] dark:bg-white/[0.05] border border-black/[0.05] dark:border-white/[0.06] text-[11px] font-mono break-all flex items-center justify-between gap-2">
                    <span className="text-[#333] dark:text-[#ccc]">
                      curl -s "{currentOrigin || 'https://admin.lacs.cc'}/api/cron/keep-alive?token={appConfig.cronSecret || 'YOUR_CRON_SECRET'}"
                    </span>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-6 px-2 text-[10px] shrink-0 hover:bg-black/[0.05] dark:hover:bg-white/[0.08]"
                      onClick={() => handleCopyText(`curl -s "${currentOrigin || 'https://admin.lacs.cc'}/api/cron/keep-alive?token=${appConfig.cronSecret || 'YOUR_CRON_SECRET'}"`, 'command')}
                    >
                      {copiedCommand ? (
                        <span className="text-emerald-500 flex items-center gap-1"><Check className="h-3 w-3" /> 已复制</span>
                      ) : (
                        <span className="flex items-center gap-1"><Copy className="h-3 w-3" /> 复制命令</span>
                      )}
                    </Button>
                  </div>
                  <div className="text-[10px] text-muted-foreground">
                    每 6 小时执行 1 次（每天 4 次）即可避免免费版暂停；同时会顺带执行故障转移探测、每日自动备份与超过 30 天的审计日志清理。路由与命令格式保持不变。
                  </div>
                </div>

                {/* 告警通道测试 */}
                <div className="p-4 flex items-center justify-between bg-black/[0.02] dark:bg-white/[0.02]">
                  <div className="space-y-0.5 pr-4">
                    <div className="text-xs font-medium text-[#1d1d1f] dark:text-[#f5f5f7]">告警通道测试</div>
                    <div className="text-[11px] text-[#6e6e73] dark:text-[#a1a1a6]">主动推送一条测试通知，验证 Webhook 机器人是否可达</div>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => handleTriggerKeepAlive(true)}
                    disabled={triggeringKeepAlive}
                    className="h-8 rounded-lg text-xs px-3 shrink-0"
                  >
                    <Send className="mr-1.5 h-3.5 w-3.5" />
                    发送测试告警
                  </Button>
                </div>
              </CardContent>
            </Card>

          </div>
        </TabsContent>

        <TabsContent value="data" className="space-y-6 outline-none">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
            {/* 卡片 5: 网络与跨域白名单 */}
            <Card className="rounded-2xl bg-white dark:bg-[#161618] border border-black/[0.06] dark:border-white/[0.08] shadow-sm">
              <CardHeader className="pb-3 border-b border-black/[0.05] dark:border-white/[0.06]">
                <div className="flex items-center gap-2.5">
                  <div className="p-1.5 rounded-lg bg-purple-500/10 text-purple-600 dark:text-purple-400">
                    <Globe className="h-4 w-4" />
                  </div>
                  <div>
                    <CardTitle className="text-base font-semibold text-[#1d1d1f] dark:text-[#f5f5f7]">
                      网络与跨域来源 (CORS)
                    </CardTitle>
                    <CardDescription className="text-xs text-[#6e6e73] dark:text-[#a1a1a6]">
                      配置允许跨域调用后台接口的前端与客户端域名白名单
                    </CardDescription>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="p-4 space-y-4">
                <div className="space-y-2">
                  <div className="text-xs font-medium text-[#6e6e73] dark:text-[#a1a1a6]">已允许的来源列表</div>
                  <div className="flex flex-wrap gap-1.5">
                    {appConfig.allowedOrigins.map((origin, idx) => (
                      <Badge
                        key={idx}
                        variant="secondary"
                        className="rounded-lg px-2.5 py-1 text-xs font-mono flex items-center gap-1.5 bg-black/[0.04] dark:bg-white/[0.06] border-0"
                      >
                        {origin}
                        <button
                          onClick={() => {
                            const updated = appConfig.allowedOrigins.filter((_, i) => i !== idx)
                            setAppConfig(prev => ({ ...prev, allowedOrigins: updated }))
                            persistSettingItem('allowed_origins', updated.join(','), 'api', '跨域来源白名单', 'string')
                          }}
                          className="text-muted-foreground hover:text-red-500 transition-colors ml-0.5"
                        >
                          ×
                        </button>
                      </Badge>
                    ))}
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <Input
                    value={newOriginInput}
                    onChange={(e) => setNewOriginInput(e.target.value)}
                    placeholder="https://example.com 或 http://localhost:3000"
                    className="h-8 rounded-lg text-xs flex-1"
                  />
                  <Button
                    size="sm"
                    onClick={() => {
                      const trimmed = newOriginInput.trim()
                      if (!trimmed) return
                      if (appConfig.allowedOrigins.includes(trimmed)) {
                        toast({ title: "该域名已在列表中" })
                        return
                      }
                      const updated = [...appConfig.allowedOrigins, trimmed]
                      setAppConfig(prev => ({ ...prev, allowedOrigins: updated }))
                      setNewOriginInput('')
                      persistSettingItem('allowed_origins', updated.join(','), 'api', '跨域来源白名单', 'string')
                    }}
                    className="h-8 rounded-lg text-xs px-3 bg-[#0071e3] hover:bg-[#0077ed] text-white"
                  >
                    添加
                  </Button>
                </div>
              </CardContent>
            </Card>

            {/* 卡片 6: 数据库与系统维护 */}
            <Card className="rounded-2xl bg-white dark:bg-[#161618] border border-black/[0.06] dark:border-white/[0.08] shadow-sm">
              <CardHeader className="pb-3 border-b border-black/[0.05] dark:border-white/[0.06]">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="p-1.5 rounded-lg bg-cyan-500/10 text-cyan-600 dark:text-cyan-400">
                      <HardDrive className="h-4 w-4" />
                    </div>
                    <div>
                      <CardTitle className="text-base font-semibold text-[#1d1d1f] dark:text-[#f5f5f7]">
                        数据库与系统维护
                      </CardTitle>
                      <CardDescription className="text-xs text-[#6e6e73] dark:text-[#a1a1a6]">
                        连接可用性监测、数据清理策略与运行时规格
                      </CardDescription>
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={checkDatabaseHealth}
                    className="h-8 rounded-lg text-xs px-2.5"
                  >
                    <Activity className={`mr-1 h-3.5 w-3.5 ${dbHealthStatus === 'checking' ? 'animate-spin' : ''}`} />
                    测试延迟
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="p-0 divide-y divide-black/[0.04] dark:divide-white/[0.05]">
                {/* 数据库健康状态 */}
                <div className="flex items-center justify-between p-4">
                  <div className="space-y-0.5 pr-4">
                    <div className="text-xs font-medium text-[#1d1d1f] dark:text-[#f5f5f7] flex items-center gap-1.5">
                      数据库连通状态
                      {dbHealthStatus === 'healthy' && (
                        <Badge variant="secondary" className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-[10px] border-0">
                          {dbLatency !== null ? `${dbLatency}ms` : '正常'}
                        </Badge>
                      )}
                      {dbHealthStatus === 'error' && (
                        <Badge variant="destructive" className="text-[10px]">异常</Badge>
                      )}
                    </div>
                    <div className="text-[11px] text-[#6e6e73] dark:text-[#a1a1a6]">Neon (主数据) + Supabase (系统配置)</div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-emerald-500" />
                    <span className="text-xs font-mono text-muted-foreground">Connected</span>
                  </div>
                </div>

                {/* 自动清理未核销临时激活码 */}
                <div className="flex items-center justify-between p-4">
                  <div className="space-y-0.5 pr-4">
                    <div className="text-xs font-medium text-[#1d1d1f] dark:text-[#f5f5f7]">自动清理未用激活码</div>
                    <div className="text-[11px] text-[#6e6e73] dark:text-[#a1a1a6]">自动清除生成超过 5 分钟未使用的临时记录</div>
                  </div>
                  <Switch
                    checked={appConfig.autoCleanupExpiredCodes}
                    onCheckedChange={(val) => {
                      setAppConfig(prev => ({ ...prev, autoCleanupExpiredCodes: val }))
                      persistSettingItem('auto_cleanup_expired_codes', String(val), 'database', '自动清理未用激活码', 'boolean')
                    }}
                  />
                </div>

                {/* 日志保留天数 */}
                <div className="flex items-center justify-between p-4">
                  <div className="space-y-0.5 pr-4">
                    <div className="text-xs font-medium text-[#1d1d1f] dark:text-[#f5f5f7]">日志保留时长</div>
                    <div className="text-[11px] text-[#6e6e73] dark:text-[#a1a1a6]">登录及审计日志的最长保存时间</div>
                  </div>
                  <Select
                    value={appConfig.logRetentionDays}
                    onValueChange={(val) => {
                      setAppConfig(prev => ({ ...prev, logRetentionDays: val }))
                      persistSettingItem('log_retention_days', val, 'database', '日志保留时长', 'number')
                    }}
                  >
                    <SelectTrigger className="w-[110px] h-8 rounded-lg text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="rounded-xl">
                      <SelectItem value="7">7 天</SelectItem>
                      <SelectItem value="30">30 天</SelectItem>
                      <SelectItem value="90">90 天</SelectItem>
                      <SelectItem value="180">180 天</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {/* 系统运行环境规格 */}
                <div className="p-4 space-y-2 bg-black/[0.01] dark:bg-white/[0.01]">
                  <div className="text-[11px] font-medium text-[#6e6e73] dark:text-[#a1a1a6] pb-1">系统运行时规格</div>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="space-y-0.5">
                      <div className="text-[10px] text-muted-foreground">核心框架</div>
                      <div className="font-mono text-[11px]">Next.js 14 + Hono</div>
                    </div>
                    <div className="space-y-0.5">
                      <div className="text-[10px] text-muted-foreground">数据访问</div>
                      <div className="font-mono text-[11px]">Drizzle ORM</div>
                    </div>
                    <div className="space-y-0.5">
                      <div className="text-[10px] text-muted-foreground">动态生效配置</div>
                      <div className="font-mono text-[11px]">{settings.length} 项实时生效</div>
                    </div>
                    <div className="space-y-0.5">
                      <div className="text-[10px] text-muted-foreground">数据库架构</div>
                      <div className="font-mono text-[11px]">Neon + Supabase</div>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>

          </div>
        </TabsContent>

        {/* ========================================================================= */}
        {/* 2. 登录日志 Tab */}
        {/* ========================================================================= */}
        <TabsContent value="login-logs" className="space-y-4 outline-none">
          <Card className="rounded-2xl bg-white dark:bg-[#161618] border border-black/[0.06] dark:border-white/[0.08] shadow-sm overflow-hidden">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-4 border-b border-black/[0.05] dark:border-white/[0.06]">
              <div>
                <CardTitle className="text-base font-semibold text-[#1d1d1f] dark:text-[#f5f5f7]">
                  登录行为记录
                </CardTitle>
                <CardDescription className="text-xs text-[#6e6e73] dark:text-[#a1a1a6]">
                  监控用户登录 IP、设备型号及浏览器系统环境
                </CardDescription>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={fetchLoginLogs}
                disabled={loginLogsLoading}
                className="h-8 rounded-lg text-xs"
              >
                <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${loginLogsLoading ? 'animate-spin' : ''}`} />
                刷新
              </Button>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent border-black/[0.05] dark:border-white/[0.06]">
                    <TableHead className="text-xs font-medium">用户</TableHead>
                    <TableHead className="text-xs font-medium">IP 地址</TableHead>
                    <TableHead className="text-xs font-medium">设备型号</TableHead>
                    <TableHead className="text-xs font-medium">操作系统</TableHead>
                    <TableHead className="text-xs font-medium">浏览器</TableHead>
                    <TableHead className="text-xs font-medium">时间</TableHead>
                    <TableHead className="w-[80px] text-right pr-4">操作</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {loginLogsLoading ? (
                    <TableRow>
                      <TableCell colSpan={7} className="text-center py-10 text-xs text-[#6e6e73]">
                        <RefreshCw className="h-5 w-5 animate-spin mx-auto text-[#0071e3] mb-1.5" />
                        正在加载登录记录...
                      </TableCell>
                    </TableRow>
                  ) : loginLogs.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={7} className="text-center py-10 text-xs text-[#6e6e73]">
                        暂无登录日志
                      </TableCell>
                    </TableRow>
                  ) : (
                    loginLogs.map((log) => (
                      <TableRow key={log.id} className="hover:bg-black/[0.01] dark:hover:bg-white/[0.01] border-black/[0.04] dark:border-white/[0.05]">
                        <TableCell>
                          <div className="font-medium text-xs">{log.email}</div>
                          <div className="text-[10px] text-muted-foreground font-mono truncate max-w-[130px]">{log.userId}</div>
                        </TableCell>
                        <TableCell className="font-mono text-xs">{log.ipAddress}</TableCell>
                        <TableCell>
                          <div className="flex items-center gap-1.5 text-xs">
                            {getDeviceIcon(log.deviceInfo?.device?.type || 'unknown')}
                            <span>{log.deviceInfo?.device?.model && log.deviceInfo?.device?.model !== 'Unknown' ? log.deviceInfo.device.model : '标准终端'}</span>
                          </div>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">{log.deviceInfo?.os?.name || '未知'}</TableCell>
                        <TableCell className="text-xs text-muted-foreground">{log.deviceInfo?.browser?.name || '未知'}</TableCell>
                        <TableCell className="text-xs text-muted-foreground">{dayjs(log.loginTime).format('MM-DD HH:mm')}</TableCell>
                        <TableCell className="text-right pr-4">
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button variant="ghost" size="sm" className="h-7 w-7 p-0 rounded-full">
                                <MoreHorizontal className="h-3.5 w-3.5" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="rounded-xl text-xs">
                              <DropdownMenuItem
                                onClick={() => {
                                  setBlockTarget({ type: 'ip', value: log.ipAddress, label: log.ipAddress })
                                  setBlockDialogOpen(true)
                                }}
                                className="text-orange-600"
                              >
                                <ShieldAlert className="mr-1.5 h-3.5 w-3.5" />
                                拉黑此 IP
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                onClick={() => {
                                  const osName = log.deviceInfo?.os?.name || '未知系统'
                                  const browserName = log.deviceInfo?.browser?.name || '未知浏览器'
                                  setBlockTarget({ type: 'device', value: log.userAgent || 'unknown', label: `${osName} / ${browserName}` })
                                  setBlockDialogOpen(true)
                                }}
                                className="text-red-600"
                              >
                                <ShieldAlert className="mr-1.5 h-3.5 w-3.5" />
                                拉黑此设备指纹
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        {/* ========================================================================= */}
        {/* 3. 审计日志 Tab */}
        {/* ========================================================================= */}
        <TabsContent value="audit" className="space-y-4 outline-none">
          <Card className="rounded-2xl bg-white dark:bg-[#161618] border border-black/[0.06] dark:border-white/[0.08] shadow-sm overflow-hidden">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-4 border-b border-black/[0.05] dark:border-white/[0.06]">
              <div>
                <CardTitle className="text-base font-semibold text-[#1d1d1f] dark:text-[#f5f5f7]">
                  系统设置变更记录
                </CardTitle>
                <CardDescription className="text-xs text-[#6e6e73] dark:text-[#a1a1a6]">
                  记录各项设置的历史修改记录与变更前数值
                </CardDescription>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={fetchAuditLogs}
                disabled={auditLogsLoading}
                className="h-8 rounded-lg text-xs"
              >
                <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${auditLogsLoading ? 'animate-spin' : ''}`} />
                刷新
              </Button>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent border-black/[0.05] dark:border-white/[0.06]">
                    <TableHead className="text-xs font-medium">时间</TableHead>
                    <TableHead className="text-xs font-medium">键名</TableHead>
                    <TableHead className="text-xs font-medium">分类</TableHead>
                    <TableHead className="text-xs font-medium">操作</TableHead>
                    <TableHead className="text-xs font-medium">旧值</TableHead>
                    <TableHead className="text-xs font-medium">新值</TableHead>
                    <TableHead className="text-xs font-medium">修改说明</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {auditLogsLoading ? (
                    <TableRow>
                      <TableCell colSpan={7} className="text-center py-10 text-xs text-[#6e6e73]">
                        <RefreshCw className="h-5 w-5 animate-spin mx-auto text-[#0071e3] mb-1.5" />
                        正在加载审计日志...
                      </TableCell>
                    </TableRow>
                  ) : auditLogs.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={7} className="text-center py-10 text-xs text-[#6e6e73]">
                        暂无审计日志
                      </TableCell>
                    </TableRow>
                  ) : (
                    auditLogs.map((log) => (
                      <TableRow key={log.id} className="hover:bg-black/[0.01] dark:hover:bg-white/[0.01] border-black/[0.04] dark:border-white/[0.05]">
                        <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                          {dayjs(log.timestamp).format('MM-DD HH:mm')}
                        </TableCell>
                        <TableCell className="font-mono text-xs font-medium">{log.settingKey}</TableCell>
                        <TableCell>
                          <Badge variant="outline" className="text-[10px] rounded-md font-normal">
                            {categoryConfig[log.settingCategory]?.name || log.settingCategory}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={log.action === 'delete' ? 'destructive' : 'default'}
                            className="text-[9px] uppercase px-1.5 py-0"
                          >
                            {log.action}
                          </Badge>
                        </TableCell>
                        <TableCell className="max-w-[120px] truncate text-xs font-mono text-muted-foreground">{log.oldValue || '-'}</TableCell>
                        <TableCell className="max-w-[120px] truncate text-xs font-mono text-emerald-600 dark:text-emerald-400">{log.newValue || '-'}</TableCell>
                        <TableCell className="max-w-[120px] truncate text-xs text-muted-foreground">{log.reason || '即时生效保存'}</TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        {/* ========================================================================= */}
        {/* 4. 底层键值表 Tab */}
        {/* ========================================================================= */}
        <TabsContent value="raw-settings" className="space-y-4 outline-none">
          <Card className="rounded-2xl bg-white dark:bg-[#161618] border border-black/[0.06] dark:border-white/[0.08] shadow-sm overflow-hidden">
            <CardHeader className="pb-4 border-b border-black/[0.05] dark:border-white/[0.06]">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <CardTitle className="text-base font-semibold text-[#1d1d1f] dark:text-[#f5f5f7]">
                    底层数据库键值表
                  </CardTitle>
                  <CardDescription className="text-xs text-[#6e6e73] dark:text-[#a1a1a6]">
                    直接管理 system_settings 数据库表中的原始键值记录
                  </CardDescription>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
                    <Input
                      placeholder="搜索键名..."
                      value={searchText}
                      onChange={(e) => setSearchText(e.target.value)}
                      className="pl-7 w-[160px] h-8 text-xs rounded-lg"
                    />
                  </div>
                  <Select value={selectedCategory} onValueChange={setSelectedCategory}>
                    <SelectTrigger className="w-[110px] h-8 text-xs rounded-lg">
                      <SelectValue placeholder="全部分类" />
                    </SelectTrigger>
                    <SelectContent className="rounded-xl">
                      <SelectItem value="all">全部分类</SelectItem>
                      {Object.entries(categoryConfig).map(([key, config]) => (
                        <SelectItem key={key} value={key}>{config.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button
                    size="sm"
                    onClick={() => setCreateModalOpen(true)}
                    className="h-8 rounded-lg text-xs px-3 bg-[#0071e3] hover:bg-[#0077ed] text-white"
                  >
                    <Plus className="mr-1 h-3.5 w-3.5" />
                    新增
                  </Button>
                </div>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent border-black/[0.05] dark:border-white/[0.06]">
                    <TableHead className="text-xs font-medium">分类</TableHead>
                    <TableHead className="text-xs font-medium">键名 (Key)</TableHead>
                    <TableHead className="text-xs font-medium">存储值 (Value)</TableHead>
                    <TableHead className="text-xs font-medium">功能说明</TableHead>
                    <TableHead className="w-[70px] text-right pr-4">操作</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {loading ? (
                    <TableRow>
                      <TableCell colSpan={5} className="text-center py-10 text-xs text-[#6e6e73]">
                        正在拉取数据...
                      </TableCell>
                    </TableRow>
                  ) : settings.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={5} className="text-center py-10 text-xs text-[#6e6e73]">
                        暂无键值记录
                      </TableCell>
                    </TableRow>
                  ) : (
                    settings.map((setting) => (
                      <TableRow key={setting.id} className="hover:bg-black/[0.01] dark:hover:bg-white/[0.01] border-black/[0.04] dark:border-white/[0.05]">
                        <TableCell>
                          <Badge variant="outline" className="text-[10px] rounded-md font-normal">
                            {categoryConfig[setting.category]?.name || setting.category}
                          </Badge>
                        </TableCell>
                        <TableCell className="font-mono text-xs font-medium">{setting.key}</TableCell>
                        <TableCell className="max-w-[200px] truncate text-xs font-mono">
                          {setting.isSecret ? '******' : setting.value}
                        </TableCell>
                        <TableCell className="max-w-[180px] truncate text-xs text-muted-foreground">{setting.description}</TableCell>
                        <TableCell className="text-right pr-4">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              setDeleteTarget(setting.id)
                              setDeleteDialogOpen(true)
                            }}
                            className="h-7 w-7 p-0 rounded-full hover:text-red-600"
                          >
                            <Trash2 className="h-3.5 w-3.5 text-red-500" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* 删除确认对话框 */}
      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent className="rounded-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-base">确认删除配置项？</AlertDialogTitle>
            <AlertDialogDescription className="text-xs">
              此操作将直接从数据库中删除该记录。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-lg text-xs">取消</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (deleteTarget) handleDeleteSetting(deleteTarget)
                setDeleteDialogOpen(false)
                setDeleteTarget(null)
              }}
              className="rounded-lg text-xs bg-red-600 hover:bg-red-700 text-white"
            >
              删除
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* 拉黑确认对话框 */}
      <AlertDialog open={blockDialogOpen} onOpenChange={setBlockDialogOpen}>
        <AlertDialogContent className="rounded-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-1.5 text-red-600 text-base">
              <ShieldAlert className="h-4 w-4" />
              确认执行安全拉黑拦截？
            </AlertDialogTitle>
            <AlertDialogDescription className="space-y-2 text-xs pt-1">
              <div>
                正在拦截: 
                <span className="font-mono font-bold ml-1 text-foreground px-1 py-0.5 bg-slate-100 dark:bg-slate-800 rounded">
                  {blockTarget?.label}
                </span>
              </div>
              <div className="space-y-1 pt-1">
                <label className="text-xs font-medium text-foreground">拉黑理由 (可选)</label>
                <Input
                  placeholder="例如：异常频繁扫描"
                  value={blockReason}
                  onChange={(e) => setBlockReason(e.target.value)}
                  className="rounded-lg text-xs h-8"
                />
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setBlockReason('')} className="rounded-lg text-xs">
              取消
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={handleBlockAction}
              className="rounded-lg text-xs bg-red-600 hover:bg-red-700 text-white"
            >
              确认拉黑
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* 新增底层键值弹窗 */}
      <Dialog open={createModalOpen} onOpenChange={setCreateModalOpen}>
        <DialogContent className="rounded-2xl max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-sm font-semibold">新增系统配置</DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              直接向 system_settings 写入配置记录
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2.5 py-1 text-xs">
            <div className="space-y-1">
              <label className="font-medium">分类</label>
              <Select value={newSettingCategory} onValueChange={setNewSettingCategory}>
                <SelectTrigger className="rounded-lg text-xs h-8">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="rounded-xl">
                  {Object.entries(categoryConfig).map(([k, c]) => (
                    <SelectItem key={k} value={k}>{c.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <label className="font-medium">键名 (Key)</label>
              <Input
                placeholder="例如: custom_key"
                value={newSettingKey}
                onChange={(e) => setNewSettingKey(e.target.value)}
                className="rounded-lg text-xs h-8 font-mono"
              />
            </div>
            <div className="space-y-1">
              <label className="font-medium">配置值 (Value)</label>
              <Input
                placeholder="例如: true 或 字符串"
                value={newSettingValue}
                onChange={(e) => setNewSettingValue(e.target.value)}
                className="rounded-lg text-xs h-8 font-mono"
              />
            </div>
            <div className="space-y-1">
              <label className="font-medium">功能说明</label>
              <Input
                placeholder="简要说明此配置的作用"
                value={newSettingDesc}
                onChange={(e) => setNewSettingDesc(e.target.value)}
                className="rounded-lg text-xs h-8"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateModalOpen(false)} className="rounded-lg text-xs h-8">
              取消
            </Button>
            <Button onClick={handleCreateRawSetting} className="rounded-lg text-xs h-8 bg-[#0071e3] hover:bg-[#0077ed] text-white">
              新增
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 2FA 绑定激活弹窗 */}
      <Dialog open={showTwoFactorSetupDialog} onOpenChange={setShowTwoFactorSetupDialog}>
        <DialogContent className="rounded-2xl max-w-md sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-base font-semibold flex items-center gap-2">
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
              <div className="rounded-xl border border-black/[0.06] dark:border-white/[0.08] bg-black/[0.02] dark:bg-white/[0.03] p-3.5 space-y-3">
                <div className="font-semibold text-xs text-[#1d1d1f] dark:text-[#f5f5f7] flex items-center gap-1.5">
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-blue-600 text-[10px] text-white font-bold">1</span>
                  <span>使用手机验证器 App 扫码</span>
                </div>
                <div className="flex flex-col sm:flex-row items-center gap-4">
                  <div className="p-2 bg-white rounded-xl shadow-sm border border-zinc-200 shrink-0">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={twoFactorSetupData.qrCodeDataUrl}
                      alt="TOTP 2FA 二维码"
                      className="w-36 h-36"
                    />
                  </div>
                  <div className="space-y-2 text-[11px] text-zinc-600 dark:text-zinc-400 leading-relaxed">
                    <p>支持 <strong>Google Authenticator</strong>、<strong>Microsoft Authenticator</strong>、<strong>1Password</strong>、<strong>Bitwarden</strong> 等所有主流 TOTP 客户端。</p>
                    <div className="pt-1">
                      <div className="text-[10px] text-zinc-500 font-medium mb-1">若无法扫码，可手动录入 Base32 密钥：</div>
                      <div className="flex items-center gap-1.5">
                        <code className="px-2 py-1 bg-white dark:bg-black/50 border border-black/10 dark:border-white/10 rounded font-mono text-[10px] select-all break-all text-blue-600 dark:text-blue-400">
                          {twoFactorSetupData.secret}
                        </code>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-6 w-6 p-0 shrink-0"
                          onClick={() => {
                            navigator.clipboard.writeText(twoFactorSetupData.secret)
                            setCopiedTwoFactorSecret(true)
                            setTimeout(() => setCopiedTwoFactorSecret(false), 2000)
                            toast({ title: "2FA 密钥已复制" })
                          }}
                        >
                          {copiedTwoFactorSecret ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                        </Button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* 步骤 2: 妥善保存应急备用码 */}
              <div className="rounded-xl border border-amber-500/20 bg-amber-500/5 p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <div className="font-semibold text-xs text-amber-900 dark:text-amber-300 flex items-center gap-1.5">
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-amber-600 text-[10px] text-white font-bold">2</span>
                    <span>妥善保存应急备用码 (重要)</span>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-6 text-[10px] px-2 border-amber-300 dark:border-amber-700/60 text-amber-800 dark:text-amber-300"
                    onClick={() => {
                      navigator.clipboard.writeText(twoFactorSetupData.backupCodes.join('\n'))
                      setCopiedBackupCodes(true)
                      setTimeout(() => setCopiedBackupCodes(false), 2000)
                      toast({ title: "8 个应急备用码已复制到剪贴板" })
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
                <div className="text-[10px] text-amber-800 dark:text-amber-300/90 leading-relaxed">
                  若手机遗失或无法接收验证码，每个备用码可作为一次性通行证应急登录后台（每个备用码仅限使用一次）。
                </div>
                <div className="grid grid-cols-4 gap-1.5 pt-1">
                  {twoFactorSetupData.backupCodes.map((code, idx) => (
                    <div
                      key={idx}
                      className="px-2 py-1 text-center font-mono text-[11px] font-semibold bg-white/80 dark:bg-black/40 border border-amber-300/40 dark:border-amber-700/40 rounded select-all text-amber-900 dark:text-amber-200"
                    >
                      {code}
                    </div>
                  ))}
                </div>
              </div>

              {/* 步骤 3: 输入 6 位动态口令激活 */}
              <div className="rounded-xl border border-black/[0.06] dark:border-white/[0.08] bg-black/[0.02] dark:bg-white/[0.03] p-3.5 space-y-2">
                <div className="font-semibold text-xs text-[#1d1d1f] dark:text-[#f5f5f7] flex items-center gap-1.5">
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-600 text-[10px] text-white font-bold">3</span>
                  <span>输入 App 当前显示的 6 位验证码以确认</span>
                </div>
                <div className="flex items-center gap-2 pt-1">
                  <Input
                    type="text"
                    maxLength={6}
                    placeholder="例如: 123456"
                    value={twoFactorConfirmCode}
                    onChange={(e) => setTwoFactorConfirmCode(e.target.value.replace(/\D/g, ''))}
                    className="h-10 text-center font-mono text-base tracking-[0.3em] font-bold rounded-xl"
                    autoFocus
                  />
                  <Button
                    type="button"
                    onClick={handleVerifyAndEnableTwoFactor}
                    disabled={bindingTwoFactor || twoFactorConfirmCode.length !== 6}
                    className="h-10 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-medium text-xs whitespace-nowrap"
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
              className="rounded-xl text-xs h-8"
            >
              取消
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 2FA 停用确认弹窗 */}
      <Dialog open={showTwoFactorDisableDialog} onOpenChange={setShowTwoFactorDisableDialog}>
        <DialogContent className="rounded-2xl max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-base font-semibold text-red-600 dark:text-red-400 flex items-center gap-2">
              <ShieldAlert className="h-5 w-5" />
              停用双因子认证 (2FA)
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground leading-relaxed">
              停用后将仅使用账号密码登录后台，降低账户防御能力。为确认管理员身份，请输入当前验证器中的 6 位动态口令。
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2 text-xs">
            <div className="space-y-1.5">
              <label className="font-medium text-xs text-[#1d1d1f] dark:text-[#f5f5f7]">
                6 位动态口令
              </label>
              <Input
                type="text"
                maxLength={6}
                placeholder="6 位数字口令"
                value={twoFactorDisableCode}
                onChange={(e) => setTwoFactorDisableCode(e.target.value.replace(/\D/g, ''))}
                className="h-10 text-center font-mono text-base tracking-[0.25em] font-bold rounded-xl"
                autoFocus
              />
            </div>
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setShowTwoFactorDisableDialog(false)}
              className="rounded-xl text-xs h-8"
            >
              取消
            </Button>
            <Button
              onClick={handleDisableTwoFactor}
              disabled={disablingTwoFactor || twoFactorDisableCode.length !== 6}
              className="rounded-xl text-xs h-8 bg-red-600 hover:bg-red-700 text-white"
            >
              {disablingTwoFactor ? '停用中...' : '确认停用 2FA'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}