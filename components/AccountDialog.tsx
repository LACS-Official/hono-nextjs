'use client'

import { useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import {
  Check,
  Copy,
  KeyRound,
  Loader2,
  LogOut,
  Mail,
  ShieldCheck,
  ShieldAlert,
  User as UserIcon,
} from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { createClient } from '@/utils/supabase/client'
import { useToast } from '@/hooks/use-toast'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'

interface AccountDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

interface TwoFactorStatus {
  enabled: boolean
  bound: boolean
  boundAt?: string | null
  backupCodesCount: number
}

/** 密码强度：至少 8 位，且同时包含字母与数字 */
function validatePassword(pwd: string): string | null {
  if (pwd.length < 8) return '密码至少需要 8 位'
  if (!/[A-Za-z]/.test(pwd) || !/\d/.test(pwd)) return '密码需同时包含字母和数字'
  return null
}

export function AccountDialog({ open, onOpenChange }: AccountDialogProps) {
  const { user, logout } = useAuth()
  const router = useRouter()
  const { toast } = useToast()
  const supabase = useMemo(() => createClient(), [])

  const [tab, setTab] = useState('profile')

  // 资料
  const [name, setName] = useState('')
  const [savingName, setSavingName] = useState(false)
  const [copiedId, setCopiedId] = useState(false)

  // 密码
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [savingPassword, setSavingPassword] = useState(false)
  const [passwordError, setPasswordError] = useState<string | null>(null)

  // 2FA
  const [twoFactor, setTwoFactor] = useState<TwoFactorStatus | null>(null)
  const [loadingTwoFactor, setLoadingTwoFactor] = useState(false)
  const [loggingOut, setLoggingOut] = useState(false)

  const displayName = user?.name || user?.email?.split('@')[0] || '管理员'
  const initial = displayName.trim().charAt(0).toUpperCase() || 'A'

  useEffect(() => {
    if (!open) return
    setName(user?.name || '')
    setTab('profile')
    setPasswordError(null)
    setNewPassword('')
    setConfirmPassword('')
  }, [open, user?.name])

  // 打开「密码与安全」时拉取 2FA 状态
  useEffect(() => {
    if (!open || tab !== 'security') return
    let cancelled = false
    setLoadingTwoFactor(true)
    fetch(`/api/auth/2fa/status?_t=${Date.now()}`, {
      cache: 'no-store',
      headers: { 'Cache-Control': 'no-cache' },
    })
      .then((res) => res.json())
      .then((data) => {
        if (cancelled) return
        if (data?.success) {
          setTwoFactor({
            enabled: Boolean(data.enabled),
            bound: Boolean(data.bound),
            boundAt: data.boundAt || null,
            backupCodesCount: data.backupCodesCount || 0,
          })
        }
      })
      .catch(() => {
        if (!cancelled) setTwoFactor(null)
      })
      .finally(() => {
        if (!cancelled) setLoadingTwoFactor(false)
      })
    return () => {
      cancelled = true
    }
  }, [open, tab])

  const handleSaveName = async () => {
    const next = name.trim()
    if (!next) {
      toast({ variant: 'destructive', title: '显示名称不能为空' })
      return
    }
    if (next.length > 32) {
      toast({ variant: 'destructive', title: '显示名称过长', description: '最多 32 个字符' })
      return
    }
    if (next === (user?.name || '')) {
      toast({ title: '没有需要保存的改动' })
      return
    }
    setSavingName(true)
    try {
      const { error } = await supabase.auth.updateUser({ data: { full_name: next } })
      if (error) throw error
      toast({ title: '资料已更新', description: `显示名称已改为「${next}」` })
    } catch (e: any) {
      toast({
        variant: 'destructive',
        title: '保存失败',
        description: e?.message || '无法更新账户资料，请稍后重试',
      })
    } finally {
      setSavingName(false)
    }
  }

  const handleCopyId = async () => {
    if (!user?.id) return
    try {
      await navigator.clipboard.writeText(user.id)
      setCopiedId(true)
      setTimeout(() => setCopiedId(false), 1600)
    } catch {
      toast({ variant: 'destructive', title: '复制失败', description: '请手动选择用户 ID 复制' })
    }
  }

  const handleChangePassword = async () => {
    const invalid = validatePassword(newPassword)
    if (invalid) {
      setPasswordError(invalid)
      return
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('两次输入的新密码不一致')
      return
    }
    setPasswordError(null)
    setSavingPassword(true)
    try {
      const { error } = await supabase.auth.updateUser({ password: newPassword })
      if (error) throw error
      setNewPassword('')
      setConfirmPassword('')
      toast({
        title: '密码已更新',
        description: '下次登录请使用新密码，其他设备上的会话可能需要重新登录。',
      })
    } catch (e: any) {
      setPasswordError(e?.message || '密码更新失败，请稍后重试')
    } finally {
      setSavingPassword(false)
    }
  }

  const handleLogout = async () => {
    setLoggingOut(true)
    try {
      onOpenChange(false)
      await logout()
    } finally {
      setLoggingOut(false)
    }
  }

  const goTwoFactor = () => {
    onOpenChange(false)
    router.push('/admin/system-settings?tab=security')
  }

  const passwordTooShort = newPassword.length > 0 && newPassword.length < 8
  const passwordsMismatch = confirmPassword.length > 0 && newPassword !== confirmPassword

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl p-0 overflow-hidden gap-0 rounded-2xl border-border bg-card text-foreground">
        <DialogHeader className="px-6 pt-6 pb-4 border-b border-border">
          <DialogTitle className="text-base font-semibold">账户与资料</DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            管理显示名称、登录密码与两步验证状态
          </DialogDescription>
        </DialogHeader>

        <div className="px-6 pt-5 pb-6 space-y-5 max-h-[70vh] overflow-y-auto">
          {/* 身份卡 */}
          <div className="flex items-center gap-4 rounded-xl border border-border bg-muted/40 p-4">
            <div className="h-14 w-14 shrink-0 rounded-full bg-primary/10 text-primary flex items-center justify-center text-xl font-semibold">
              {initial}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-sm font-semibold truncate">{displayName}</span>
                <Badge variant="secondary" className="text-[10px] font-medium px-1.5 py-0">
                  管理员
                </Badge>
              </div>
              <div className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                <Mail className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{user?.email || '未绑定邮箱'}</span>
              </div>
            </div>
          </div>

          <Tabs value={tab} onValueChange={setTab} className="space-y-4">
            <TabsList className="bg-muted/60 p-1 rounded-xl h-auto gap-1 w-full grid grid-cols-2">
              <TabsTrigger
                value="profile"
                className="rounded-lg py-1.5 text-xs font-medium data-[state=active]:bg-card data-[state=active]:text-primary data-[state=active]:shadow-sm"
              >
                <UserIcon className="mr-1.5 h-3.5 w-3.5" />
                个人资料
              </TabsTrigger>
              <TabsTrigger
                value="security"
                className="rounded-lg py-1.5 text-xs font-medium data-[state=active]:bg-card data-[state=active]:text-primary data-[state=active]:shadow-sm"
              >
                <KeyRound className="mr-1.5 h-3.5 w-3.5" />
                密码与安全
              </TabsTrigger>
            </TabsList>

            {/* 个人资料 */}
            <TabsContent value="profile" className="space-y-4 outline-none mt-0">
              <div className="grid gap-2">
                <Label htmlFor="account-display-name" className="text-xs font-medium text-muted-foreground">
                  显示名称
                </Label>
                <div className="flex gap-2">
                  <Input
                    id="account-display-name"
                    value={name}
                    maxLength={32}
                    placeholder="用于侧边栏与操作记录展示"
                    onChange={(e) => setName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !savingName) handleSaveName()
                    }}
                  />
                  <Button
                    onClick={handleSaveName}
                    disabled={savingName || name.trim() === (user?.name || '')}
                    className="shrink-0"
                  >
                    {savingName ? <Loader2 className="h-4 w-4 animate-spin" /> : '保存'}
                  </Button>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  仅影响管理面板内的称呼，不影响登录邮箱。
                </p>
              </div>

              <div className="grid gap-2">
                <Label className="text-xs font-medium text-muted-foreground">登录邮箱</Label>
                <div
                  className="flex items-center justify-between rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm text-muted-foreground"
                  aria-readonly
                >
                  <span className="truncate">{user?.email || '未绑定邮箱'}</span>
                  <span className="ml-2 shrink-0 text-[10px]">不可修改</span>
                </div>
              </div>

              <div className="grid gap-2">
                <Label className="text-xs font-medium text-muted-foreground">用户 ID</Label>
                <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2">
                  <code className="text-xs font-mono text-muted-foreground truncate">{user?.id || '-'}</code>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2 text-xs shrink-0"
                    onClick={handleCopyId}
                    disabled={!user?.id}
                  >
                    {copiedId ? (
                      <>
                        <Check className="mr-1 h-3.5 w-3.5 text-emerald-600" />
                        已复制
                      </>
                    ) : (
                      <>
                        <Copy className="mr-1 h-3.5 w-3.5" />
                        复制
                      </>
                    )}
                  </Button>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  用户 ID 用于审计日志、Webhook 推送与 MCP 访问密钥关联，对外分享时请注意隐私。
                </p>
              </div>
            </TabsContent>

            {/* 密码与安全 */}
            <TabsContent value="security" className="space-y-5 outline-none mt-0">
              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <KeyRound className="h-4 w-4 text-muted-foreground" />
                  <span className="text-sm font-medium">修改登录密码</span>
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="account-new-password" className="text-xs text-muted-foreground">
                    新密码
                  </Label>
                  <Input
                    id="account-new-password"
                    type="password"
                    autoComplete="new-password"
                    value={newPassword}
                    placeholder="至少 8 位，包含字母与数字"
                    onChange={(e) => {
                      setNewPassword(e.target.value)
                      setPasswordError(null)
                    }}
                  />
                  {passwordTooShort && (
                    <p className="text-[11px] text-amber-600 dark:text-amber-400">密码至少需要 8 位</p>
                  )}
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="account-confirm-password" className="text-xs text-muted-foreground">
                    确认新密码
                  </Label>
                  <Input
                    id="account-confirm-password"
                    type="password"
                    autoComplete="new-password"
                    value={confirmPassword}
                    placeholder="再次输入新密码"
                    onChange={(e) => {
                      setConfirmPassword(e.target.value)
                      setPasswordError(null)
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !savingPassword) handleChangePassword()
                    }}
                  />
                  {passwordsMismatch && (
                    <p className="text-[11px] text-amber-600 dark:text-amber-400">两次输入的新密码不一致</p>
                  )}
                </div>
                {passwordError && <p className="text-[11px] text-destructive">{passwordError}</p>}
                <div className="flex items-center justify-between gap-3 pt-1">
                  <p className="text-[11px] text-muted-foreground leading-relaxed">
                    修改后其余设备上的登录会话可能失效，需用新密码重新登录。
                  </p>
                  <Button
                    onClick={handleChangePassword}
                    disabled={savingPassword || !newPassword || !confirmPassword}
                    className="shrink-0"
                  >
                    {savingPassword ? <Loader2 className="h-4 w-4 animate-spin" /> : '更新密码'}
                  </Button>
                </div>
              </div>

              <div className="h-px bg-border" />

              {/* 两步验证状态 */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    {twoFactor?.enabled ? (
                      <ShieldCheck className="h-4 w-4 text-emerald-600" />
                    ) : (
                      <ShieldAlert className="h-4 w-4 text-amber-600" />
                    )}
                    <span className="text-sm font-medium">两步验证（2FA）</span>
                  </div>
                  {loadingTwoFactor ? (
                    <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                  ) : twoFactor?.enabled ? (
                    <Badge className="bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20 hover:bg-emerald-500/10">
                      已启用
                    </Badge>
                  ) : twoFactor?.bound ? (
                    <Badge className="bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20 hover:bg-amber-500/10">
                      已绑定未启用
                    </Badge>
                  ) : (
                    <Badge variant="secondary">未启用</Badge>
                  )}
                </div>
                <p className="text-[11px] text-muted-foreground leading-relaxed">
                  {twoFactor?.enabled
                    ? `登录后台需输入验证器动态口令${twoFactor.backupCodesCount ? `，当前剩余 ${twoFactor.backupCodesCount} 个备用码` : ''}。`
                    : '启用后每次登录后台都需要输入验证器动态口令，可显著提升账户安全性。'}
                </p>
                <div className="flex items-center gap-2 pt-1">
                  <Button variant="outline" size="sm" className="h-8 text-xs" onClick={goTwoFactor}>
                    {twoFactor?.enabled ? '管理两步验证' : '前往设置两步验证'}
                  </Button>
                </div>
              </div>

              <div className="h-px bg-border" />

              <div className="flex items-center justify-between gap-3 rounded-xl border border-destructive/20 bg-destructive/5 p-3">
                <div>
                  <div className="text-sm font-medium">退出当前账户</div>
                  <div className="text-[11px] text-muted-foreground mt-0.5">
                    将清除本机会话与 2FA 通过凭证，需重新登录。
                  </div>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 text-xs shrink-0 text-destructive border-destructive/30 hover:bg-destructive/10"
                  onClick={handleLogout}
                  disabled={loggingOut}
                >
                  {loggingOut ? <Loader2 className="h-4 w-4 animate-spin" /> : (
                    <>
                      <LogOut className="mr-1.5 h-3.5 w-3.5" />
                      退出登录
                    </>
                  )}
                </Button>
              </div>
            </TabsContent>
          </Tabs>
        </div>
      </DialogContent>
    </Dialog>
  )
}

export default AccountDialog
