'use client'

/**
 * 系统设置页共享状态层
 *
 * 职责：
 *   - 拉取 system_settings 全量配置并映射为前端 AppConfigState
 *   - 即时保存（persistSettingItem）：开关类改动后立即落库，并给出「已保存 / 保存失败回滚」反馈
 *   - 脏数据检测：表单类（邮件 / Webhook 等）未保存修改数，供页头与卡片展示
 *   - 前端本地偏好（localStorage + 事件）即时生效
 */

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { useToast } from '@/hooks/use-toast'

export interface SystemSetting {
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

export interface AuditLog {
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

export interface LoginLog {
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

export interface AppConfigState {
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

  // 告警邮件通道
  alertEmailEnabled: boolean
  alertEmailTo: string

  autoCleanupExpiredCodes: boolean
  logRetentionDays: string
  activationNotifyDays: string
  activationGraceDays: string
}

export const defaultAppConfig: AppConfigState = {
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

  alertEmailEnabled: false,
  alertEmailTo: '',

  autoCleanupExpiredCodes: true,
  logRetentionDays: '30',
  activationNotifyDays: '3',
  activationGraceDays: '0',
}

export const CATEGORY_LABELS: Record<string, string> = {
  display: '显示外观',
  security: '安全访问',
  api: '网络API',
  notification: '通知与 Webhook',
  database: '数据维护',
  system: '系统配置',
  logging: '日志配置',
  mcp: 'MCP 服务',
  quark_sync: '夸克归档',
  other: '其他配置',
}

export type SettingValueType = 'string' | 'boolean' | 'number'

export interface PersistOptions {
  /** 成功时不弹全局 toast（用于开关类即时保存，改由行内「已保存」微反馈） */
  silent?: boolean
  /** 跳过内部刷新（批量保存时统一刷新，避免重复请求） */
  skipRefresh?: boolean
  /** 保存失败后回滚本地状态的函数 */
  rollback?: () => void
}

interface SettingsContextValue {
  settings: SystemSetting[]
  loading: boolean
  appConfig: AppConfigState
  /** 数据库中的当前配置快照，用于脏数据对比 */
  dbConfig: AppConfigState
  updateConfig: (patch: Partial<AppConfigState>) => void
  savingKey: string | null
  savedKey: string | null
  persistSettingItem: (
    key: string,
    value: string,
    category: string,
    description: string,
    type?: SettingValueType,
    isSecret?: boolean,
    opts?: PersistOptions
  ) => Promise<boolean>
  refreshSettings: (opts?: { silent?: boolean }) => Promise<void>
  /**
   * 按条件查询原始键值表（不受全量配置刷新影响）
   */
  querySettings: (params?: { search?: string; category?: string }) => Promise<SystemSetting[]>
  currentOrigin: string
  dirtyCount: number
  resetLocalChanges: () => void
  copyText: (text: string) => Promise<boolean>
}

const SettingsContext = createContext<SettingsContextValue | null>(null)

export function useSettings(): SettingsContextValue {
  const ctx = useContext(SettingsContext)
  if (!ctx) throw new Error('useSettings 必须在 SettingsProvider 内使用')
  return ctx
}

function applySettingToConfig(next: AppConfigState, s: { key: string; value: string }) {
  const v = s.value ?? ''
  switch (s.key) {
    case 'compact_mode':
      next.compactMode = v === 'true'
      break
    case 'enable_animations':
      next.enableAnimations = v === 'true'
      break
    case 'default_page_size':
      next.defaultPageSize = v || '20'
      break
    case 'mask_sensitive_data':
      next.maskSensitiveData = v === 'true'
      break
    case 'system_title':
      next.systemTitle = v || defaultAppConfig.systemTitle
      break
    case 'security_entrance_enabled':
      next.securityEntranceEnabled = v === 'true'
      break
    case 'security_entrance_code':
      next.securityEntranceCode = v || ''
      break
    case 'enable_api_key_auth':
      next.enableApiKeyAuth = v === 'true'
      break
    case 'enable_rate_limiting':
      next.enableRateLimiting = v === 'true'
      break
    case 'enable_strict_user_agent':
      next.enableStrictUserAgent = v === 'true'
      break
    case 'enable_request_signature':
      next.enableRequestSignature = v === 'true'
      break
    case 'api_key_expiration_hours':
      next.apiKeyExpirationHours = v || '24'
      break
    case 'jwt_expiration_hours':
      next.jwtExpirationHours = v || '24'
      break
    case 'mcp_enabled':
      // 与后端 toggle.ts 语义一致：只有显式 'false' 才算关闭
      next.mcpEnabled = v !== 'false'
      break
    case 'mcp_read_key':
      next.mcpReadKey = v || ''
      break
    case 'mcp_write_key':
      next.mcpWriteKey = v || ''
      break
    case 'allowed_origins': {
      next.allowedOrigins = v
        ? v
            .split(',')
            .map((item) => item.trim())
            .filter(Boolean)
        : []
      break
    }
    case 'mail_provider':
      next.mailProvider = v || 'resend'
      break
    case 'resend_api_key':
      next.resendApiKey = v || ''
      break
    case 'resend_from':
      next.resendFrom = v || defaultAppConfig.resendFrom
      break
    case 'smtp_host':
      next.smtpHost = v || 'smtp.qq.com'
      break
    case 'smtp_port':
      next.smtpPort = v || '465'
      break
    case 'smtp_secure':
      next.smtpSecure = v === 'true'
      break
    case 'smtp_user':
      next.smtpUser = v || ''
      break
    case 'smtp_pass':
      next.smtpPass = v || ''
      break
    case 'smtp_from':
      next.smtpFrom = v || ''
      break
    case 'notify_suspicious_login':
      next.notifySuspiciousLogin = v === 'true'
      break
    case 'notify_daily_digest':
      next.notifyDailyDigest = v === 'true'
      break
    case 'auto_cleanup_expired_codes':
      next.autoCleanupExpiredCodes = v === 'true'
      break
    case 'log_retention_days':
      next.logRetentionDays = v || '30'
      break
    case 'github_token':
      next.githubToken = v || ''
      break
    case 'cron_secret':
      next.cronSecret = v || ''
      break
    case 'quark_worker_token':
      next.quarkWorkerToken = v || ''
      break
    case 'quark_cli_path':
      next.quarkCliPath = v || ''
      break
    case 'quark_root_fid':
      next.quarkRootFid = v || '0'
      break
    case 'quark_download_dir':
      next.quarkDownloadDir = v || '/tmp/admt-quark-sync'
      break
    case 'quark_poll_interval_minutes':
      next.quarkPollMinutes = v || '10'
      break
    case 'quark_share_title_prefix':
      next.quarkShareTitlePrefix = v || 'ADMT'
      break
    case 'quark_target_folder':
      next.quarkTargetFolder = v || ''
      break
    case 'quark_sync_repos':
      next.quarkSyncRepos = v || ''
      break
    case 'quark_folder_prefix':
      next.quarkFolderPrefix = v || ''
      break
    case 'webhook_enabled':
      next.webhookEnabled = v === 'true'
      break
    case 'webhook_url':
      next.webhookUrl = v || ''
      break
    case 'webhook_secret':
      next.webhookSecret = v || ''
      break
    case 'webhook_platform':
      next.webhookPlatform = v || 'generic'
      break
    case 'webhook_events':
      if (v) {
        const evts = v.split(',').map((e) => e.trim())
        next.webhookEventSuspiciousLogin = evts.includes('suspicious_login')
        next.webhookEventVipActivation = evts.includes('vip_activation')
        next.webhookEventSystemError = evts.includes('system_error')
      }
      break
    case 'alert_email_enabled':
      next.alertEmailEnabled = v === 'true'
      break
    case 'alert_email_to':
      next.alertEmailTo = v || ''
      break
    case 'activation_expiry_notify_days':
      if (v !== undefined && v !== null && String(v).trim() !== '') next.activationNotifyDays = String(v)
      break
    case 'activation_grace_days':
      if (v !== undefined && v !== null && String(v).trim() !== '') next.activationGraceDays = String(v)
      break
  }
}

function applyFrontendSetting(key: string, value: any) {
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

function isSameValue(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) || Array.isArray(b)) return JSON.stringify(a) === JSON.stringify(b)
  return a === b
}

export function SettingsProvider({ children }: { children: React.ReactNode }) {
  const { toast } = useToast()
  const [settings, setSettings] = useState<SystemSetting[]>([])
  const [loading, setLoading] = useState(false)
  const [savingKey, setSavingKey] = useState<string | null>(null)
  const [savedKey, setSavedKey] = useState<string | null>(null)
  const [appConfig, setAppConfig] = useState<AppConfigState>(() => ({
    ...defaultAppConfig,
    allowedOrigins: [...defaultAppConfig.allowedOrigins],
  }))
  const [currentOrigin, setCurrentOrigin] = useState('')

  const settingsRef = useRef<SystemSetting[]>([])
  settingsRef.current = settings
  const prevDbRef = useRef<Record<string, string>>({})
  const savedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const flashSaved = useCallback((key: string) => {
    setSavedKey(key)
    if (savedTimerRef.current) clearTimeout(savedTimerRef.current)
    savedTimerRef.current = setTimeout(() => {
      setSavedKey((cur) => (cur === key ? null : cur))
    }, 2000)
  }, [])

  const updateConfig = useCallback((patch: Partial<AppConfigState>) => {
    setAppConfig((prev) => ({ ...prev, ...patch }))
  }, [])

  const refreshSettings = useCallback(async (opts: { silent?: boolean } = {}) => {
    if (!opts.silent) setLoading(true)
    try {
      const res = await fetch('/api/system-settings?page=1&limit=100', { cache: 'no-store' })
      const result = await res.json()
      if (result.success) {
        setSettings(result.data?.settings || [])
      }
    } catch (error) {
      console.error('获取系统设置失败:', error)
    } finally {
      if (!opts.silent) setLoading(false)
    }
  }, [])

  const querySettings = useCallback(async (params: { search?: string; category?: string } = {}) => {
    let url = '/api/system-settings?page=1&limit=100'
    if (params.search) url += '&search=' + encodeURIComponent(params.search)
    if (params.category && params.category !== 'all') url += '&category=' + encodeURIComponent(params.category)
    try {
      const res = await fetch(url, { cache: 'no-store' })
      const result = await res.json()
      if (result.success) return (result.data?.settings || []) as SystemSetting[]
    } catch (error) {
      console.error('查询系统设置失败:', error)
    }
    return []
  }, [])

  // 初始化：本地偏好 + 远端配置
  useEffect(() => {
    try {
      const localCompact = localStorage.getItem('admin_compact_mode')
      const localAnim = localStorage.getItem('admin_enable_animations')
      const localPageSize = localStorage.getItem('admin_default_page_size')
      const localMask = localStorage.getItem('admin_mask_sensitive_data')
      const localTitle = localStorage.getItem('admin_system_title')
      setAppConfig((prev) => ({
        ...prev,
        compactMode: localCompact !== null ? localCompact === 'true' : prev.compactMode,
        enableAnimations: localAnim !== null ? localAnim === 'true' : prev.enableAnimations,
        defaultPageSize: localPageSize || prev.defaultPageSize,
        maskSensitiveData: localMask !== null ? localMask === 'true' : prev.maskSensitiveData,
        systemTitle: localTitle || prev.systemTitle,
      }))
    } catch {}
    if (typeof window !== 'undefined') setCurrentOrigin(window.location.origin)
    refreshSettings()
  }, [refreshSettings])

  // 数据库记录同步至 appConfig：仅覆盖「数据库中实际发生变化」的键，避免刷新时冲掉表单里未保存的编辑
  useEffect(() => {
    if (settings.length === 0) return
    const prevMap = prevDbRef.current
    const nextMap: Record<string, string> = {}
    for (const s of settings) nextMap[s.key] = s.value ?? ''

    const changed = settings.filter((s) => prevMap[s.key] === undefined || prevMap[s.key] !== (s.value ?? ''))
    if (changed.length > 0) {
      setAppConfig((cur) => {
        const draft: AppConfigState = { ...cur, allowedOrigins: [...cur.allowedOrigins] }
        for (const s of changed) applySettingToConfig(draft, s)
        return draft
      })
    }
    prevDbRef.current = nextMap
  }, [settings])

  // 数据库快照（用于脏数据对比）
  const dbConfig = useMemo(() => {
    const next: AppConfigState = {
      ...defaultAppConfig,
      allowedOrigins: [...defaultAppConfig.allowedOrigins],
    }
    for (const s of settings) applySettingToConfig(next, s)
    return next
  }, [settings])

  const dirtyCount = useMemo(() => {
    const keys = Object.keys(defaultAppConfig) as (keyof AppConfigState)[]
    return keys.filter((k) => !isSameValue(appConfig[k], dbConfig[k])).length
  }, [appConfig, dbConfig])

  const resetLocalChanges = useCallback(() => {
    setAppConfig({ ...dbConfig, allowedOrigins: [...dbConfig.allowedOrigins] })
  }, [dbConfig])

  const persistSettingItem = useCallback<SettingsContextValue['persistSettingItem']>(
    async (key, value, category, description, type = 'string', isSecret = false, opts = {}) => {
      setSavingKey(key)
      applyFrontendSetting(key, value === 'true' ? true : value === 'false' ? false : value)

      try {
        const existing = settingsRef.current.find((s) => s.key === key)
        let res: Response
        if (existing) {
          res = await fetch(`/api/system-settings/${existing.id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              value,
              description: description || existing.description,
              type,
              reason: `设置页：${description}`,
            }),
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
            }),
          })
        }

        const result = await res.json()
        if (result.success) {
          flashSaved(key)
          // 乐观更新本地 settings，避免等待刷新期间重复以「新增」方式提交
          setSettings((prev) => {
            const next = [...prev]
            const item = next.find((s) => s.key === key)
            if (item) {
              next[next.indexOf(item)] = { ...item, value, description: description || item.description, type }
            } else {
              next.push({
                id: result.data?.id || `local_${key}`,
                category,
                key,
                value,
                description,
                type,
                isSecret,
                isRequired: false,
                validationRules: null,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
                updatedBy: 'admin',
              })
            }
            prevDbRef.current = { ...prevDbRef.current, [key]: value }
            return next
          })
          if (!opts.skipRefresh) await refreshSettings({ silent: true })
          if (!opts.silent) {
            toast({ title: '配置已生效', description: `${description} 已更新并同步至系统` })
          }
          return true
        }

        toast({
          variant: 'destructive',
          title: '保存失败',
          description: result.error || '配置更新失败',
        })
        opts.rollback?.()
        return false
      } catch {
        toast({
          variant: 'destructive',
          title: '请求异常',
          description: '网络错误或后端数据库无响应',
        })
        opts.rollback?.()
        return false
      } finally {
        setSavingKey((cur) => (cur === key ? null : cur))
      }
    },
    [flashSaved, refreshSettings, toast]
  )

  const copyText = useCallback(async (text: string) => {
    if (!text) return false
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      return false
    }
  }, [])

  useEffect(() => {
    return () => {
      if (savedTimerRef.current) clearTimeout(savedTimerRef.current)
    }
  }, [])

  const value = useMemo<SettingsContextValue>(
    () => ({
      settings,
      loading,
      appConfig,
      dbConfig,
      updateConfig,
      savingKey,
      savedKey,
      persistSettingItem,
      refreshSettings,
      querySettings,
      currentOrigin,
      dirtyCount,
      resetLocalChanges,
      copyText,
    }),
    [
      settings,
      loading,
      appConfig,
      dbConfig,
      updateConfig,
      savingKey,
      savedKey,
      persistSettingItem,
      refreshSettings,
      querySettings,
      currentOrigin,
      dirtyCount,
      resetLocalChanges,
      copyText,
    ]
  )

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>
}
