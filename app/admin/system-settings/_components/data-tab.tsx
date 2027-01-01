'use client'

import React, { useCallback, useEffect, useState } from 'react'
import {
  Globe,
  HardDrive,
  Activity,
  Layers,
  Plus,
  Search,
  Trash2,
  RefreshCw,
  ChevronDown,
  ChevronRight,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Card, CardContent } from '@/components/ui/card'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { useToast } from '@/hooks/use-toast'
import { useSettings, CATEGORY_LABELS, type SystemSetting } from './settings-context'
import { SettingCard, SettingRow, RowGroup, SavedHint, Notice } from './setting-ui'
import DbFailoverPanel from '@/components/DbFailoverPanel'

function NetworkCard() {
  const { appConfig, updateConfig, persistSettingItem } = useSettings()
  const { toast } = useToast()
  const [newOriginInput, setNewOriginInput] = useState('')

  const saveOrigins = (origins: string[], rollback: () => void) => {
    updateConfig({ allowedOrigins: origins })
    persistSettingItem('allowed_origins', origins.join(','), 'api', '跨域来源白名单', 'string', false, {
      silent: true,
      rollback,
    })
  }

  const handleAdd = () => {
    const trimmed = newOriginInput.trim()
    if (!trimmed) return
    if (appConfig.allowedOrigins.includes(trimmed)) {
      toast({ title: '该域名已在列表中' })
      return
    }
    const prev = [...appConfig.allowedOrigins]
    setNewOriginInput('')
    saveOrigins([...prev, trimmed], () => updateConfig({ allowedOrigins: prev }))
  }

  const handleRemove = (idx: number) => {
    const prev = [...appConfig.allowedOrigins]
    saveOrigins(
      prev.filter((_, i) => i !== idx),
      () => updateConfig({ allowedOrigins: prev })
    )
  }

  return (
    <SettingCard
      icon={Globe}
      tone="violet"
      title="网络与跨域来源 (CORS)"
      description="配置允许跨域调用后台接口的前端与客户端域名白名单"
    >
      <div className="space-y-4 p-4">
        <div className="space-y-2">
          <div className="text-xs font-medium text-muted-foreground">已允许的来源列表</div>
          <div className="flex flex-wrap gap-1.5">
            {appConfig.allowedOrigins.map((origin, idx) => (
              <Badge
                key={idx}
                variant="secondary"
                className="flex items-center gap-1.5 rounded-lg border-0 bg-muted px-2.5 py-1 font-mono text-xs"
              >
                {origin}
                <button
                  onClick={() => handleRemove(idx)}
                  className="ml-0.5 text-muted-foreground transition-colors hover:text-rose-500"
                  aria-label={`移除 ${origin}`}
                >
                  ×
                </button>
              </Badge>
            ))}
            {appConfig.allowedOrigins.length === 0 && (
              <span className="text-[11px] text-muted-foreground">尚未配置任何来源</span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 pt-1">
          <Input
            value={newOriginInput}
            onChange={(e) => setNewOriginInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleAdd()
            }}
            placeholder="https://example.com 或 http://localhost:3000"
            className="h-8 flex-1 rounded-lg text-xs"
          />
          <Button size="sm" onClick={handleAdd} className="h-8 rounded-lg px-3 text-xs">
            添加
          </Button>
        </div>
      </div>
    </SettingCard>
  )
}

function MaintenanceCard() {
  const { appConfig, updateConfig, persistSettingItem, savingKey, savedKey, settings } = useSettings()
  const { toast } = useToast()
  const [dbHealthStatus, setDbHealthStatus] = useState<'checking' | 'healthy' | 'error'>('healthy')
  const [dbLatency, setDbLatency] = useState<number | null>(null)

  const checkDatabaseHealth = async () => {
    setDbHealthStatus('checking')
    const start = Date.now()
    try {
      const res = await fetch('/api/system-settings?limit=1', { cache: 'no-store' })
      const data = await res.json()
      const latency = Date.now() - start
      setDbLatency(latency)
      if (data.success) {
        setDbHealthStatus('healthy')
        toast({ title: '数据库连通正常', description: `响应延迟: ${latency}ms` })
      } else {
        setDbHealthStatus('error')
      }
    } catch {
      setDbHealthStatus('error')
    }
  }

  return (
    <SettingCard
      icon={HardDrive}
      tone="cyan"
      title="数据库与系统维护"
      description="连接可用性监测、数据清理策略与运行时规格"
      actions={
        <Button
          size="sm"
          variant="outline"
          onClick={checkDatabaseHealth}
          className="h-8 rounded-lg px-2.5 text-xs"
        >
          <Activity className={`mr-1 h-3.5 w-3.5 ${dbHealthStatus === 'checking' ? 'animate-spin' : ''}`} />
          测试延迟
        </Button>
      }
    >
      <RowGroup>
        <SettingRow
          title={
            <span className="flex items-center gap-1.5">
              数据库连通状态
              {dbHealthStatus === 'healthy' && (
                <Badge
                  variant="secondary"
                  className="border-0 bg-emerald-500/10 text-[10px] text-emerald-600 dark:text-emerald-400"
                >
                  {dbLatency !== null ? `${dbLatency}ms` : '正常'}
                </Badge>
              )}
              {dbHealthStatus === 'error' && (
                <Badge variant="destructive" className="text-[10px]">
                  异常
                </Badge>
              )}
            </span>
          }
          description="Neon（业务数据主库）+ Supabase（Auth 与系统配置）"
        >
          <div className="flex items-center gap-1.5">
            <span
              className={`h-2 w-2 rounded-full ${
                dbHealthStatus === 'error' ? 'bg-rose-500' : 'bg-emerald-500'
              }`}
            />
            <span className="font-mono text-xs text-muted-foreground">
              {dbHealthStatus === 'error' ? 'Error' : 'Connected'}
            </span>
          </div>
        </SettingRow>

        <SettingRow
          title="自动清理未用激活码"
          description="自动清除生成超过 5 分钟未使用的临时记录"
        >
          <div className="flex items-center gap-2.5">
            <SavedHint
              saving={savingKey === 'auto_cleanup_expired_codes'}
              saved={savedKey === 'auto_cleanup_expired_codes'}
            />
            <Switch
              checked={appConfig.autoCleanupExpiredCodes}
              onCheckedChange={(val) => {
                const prev = appConfig.autoCleanupExpiredCodes
                updateConfig({ autoCleanupExpiredCodes: val })
                persistSettingItem(
                  'auto_cleanup_expired_codes',
                  String(val),
                  'database',
                  '自动清理未用激活码',
                  'boolean',
                  false,
                  { silent: true, rollback: () => updateConfig({ autoCleanupExpiredCodes: prev }) }
                )
              }}
            />
          </div>
        </SettingRow>

        <SettingRow title="激活码到期提醒" description="未使用激活码到期前多少天发送提醒（0 关闭，1-30）">
          <div className="flex items-center gap-2">
            <SavedHint
              saving={savingKey === 'activation_expiry_notify_days'}
              saved={savedKey === 'activation_expiry_notify_days'}
            />
            <Input
              type="number"
              min={0}
              max={30}
              value={appConfig.activationNotifyDays}
              onChange={(e) => updateConfig({ activationNotifyDays: e.target.value })}
              onBlur={() => {
                const val = String(Math.min(30, Math.max(0, parseInt(appConfig.activationNotifyDays || '0', 10) || 0)))
                if (val === appConfig.activationNotifyDays.trim()) return
                updateConfig({ activationNotifyDays: val })
                persistSettingItem('activation_expiry_notify_days', val, 'database', '激活码到期前提醒天数', 'number', false, {
                  silent: true,
                })
              }}
              className="h-8 w-[90px] rounded-lg text-xs"
            />
          </div>
        </SettingRow>

        <SettingRow title="激活码宽限期" description="激活码过期后仍可激活的天数（0 关闭，1-30）">
          <div className="flex items-center gap-2">
            <SavedHint
              saving={savingKey === 'activation_grace_days'}
              saved={savedKey === 'activation_grace_days'}
            />
            <Input
              type="number"
              min={0}
              max={30}
              value={appConfig.activationGraceDays}
              onChange={(e) => updateConfig({ activationGraceDays: e.target.value })}
              onBlur={() => {
                const val = String(Math.min(30, Math.max(0, parseInt(appConfig.activationGraceDays || '0', 10) || 0)))
                if (val === appConfig.activationGraceDays.trim()) return
                updateConfig({ activationGraceDays: val })
                persistSettingItem('activation_grace_days', val, 'database', '激活码过期宽限期（天）', 'number', false, {
                  silent: true,
                })
              }}
              className="h-8 w-[90px] rounded-lg text-xs"
            />
          </div>
        </SettingRow>

        <SettingRow title="日志保留时长" description="登录及审计日志的最长保存时间">
          <Select
            value={appConfig.logRetentionDays}
            onValueChange={(val) => {
              const prev = appConfig.logRetentionDays
              updateConfig({ logRetentionDays: val })
              persistSettingItem('log_retention_days', val, 'database', '日志保留时长', 'number', false, {
                silent: true,
                rollback: () => updateConfig({ logRetentionDays: prev }),
              })
            }}
          >
            <SelectTrigger className="h-8 w-[110px] rounded-lg text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="rounded-xl">
              <SelectItem value="7">7 天</SelectItem>
              <SelectItem value="30">30 天</SelectItem>
              <SelectItem value="90">90 天</SelectItem>
              <SelectItem value="180">180 天</SelectItem>
            </SelectContent>
          </Select>
        </SettingRow>

        <div className="space-y-2 bg-muted/20 p-4">
          <div className="pb-1 text-[11px] font-medium text-muted-foreground">系统运行时规格</div>
          <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
            {[
              ['核心框架', 'Next.js 14 + Hono'],
              ['数据访问', 'Drizzle ORM'],
              ['动态生效配置', `${settings.length} 项实时生效`],
              ['数据库架构', 'Neon + Supabase'],
            ].map(([label, value]) => (
              <div key={label} className="space-y-0.5">
                <div className="text-[10px] text-muted-foreground">{label}</div>
                <div className="font-mono text-[11px] text-foreground">{value}</div>
              </div>
            ))}
          </div>
        </div>
      </RowGroup>
    </SettingCard>
  )
}

function RawSettingsCard() {
  const { refreshSettings, querySettings } = useSettings()
  const { toast } = useToast()
  const [expanded, setExpanded] = useState(false)
  const [rows, setRows] = useState<SystemSetting[]>([])
  const [loading, setLoading] = useState(false)
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('all')

  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null)

  const [createOpen, setCreateOpen] = useState(false)
  const [newKey, setNewKey] = useState('')
  const [newCategory, setNewCategory] = useState('system')
  const [newValue, setNewValue] = useState('')
  const [newDesc, setNewDesc] = useState('')
  const [newType, setNewType] = useState('string')

  const load = useCallback(async () => {
    setLoading(true)
    const list = await querySettings({ search: search.trim(), category })
    setRows(list)
    setLoading(false)
  }, [querySettings, search, category])

  useEffect(() => {
    if (expanded) load()
  }, [expanded, load])

  const handleDelete = async (id: string) => {
    try {
      const res = await fetch(`/api/system-settings/${id}`, { method: 'DELETE' })
      const result = await res.json()
      if (result.success) {
        toast({ title: '删除成功', description: '配置项已移除' })
        await load()
        await refreshSettings()
      } else {
        toast({ variant: 'destructive', title: '删除失败', description: result.error })
      }
    } catch {
      toast({ variant: 'destructive', title: '请求失败', description: '服务器无响应' })
    }
  }

  const handleCreate = async () => {
    if (!newKey.trim()) {
      toast({ variant: 'destructive', title: '输入错误', description: '键名不能为空' })
      return
    }
    try {
      const res = await fetch('/api/system-settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category: newCategory,
          key: newKey.trim(),
          value: newValue,
          description: newDesc,
          type: newType,
          isRequired: false,
          isSecret: false,
        }),
      })
      const result = await res.json()
      if (result.success) {
        toast({ title: '已新增配置', description: newKey })
        setCreateOpen(false)
        setNewKey('')
        setNewValue('')
        setNewDesc('')
        await load()
        await refreshSettings()
      } else {
        toast({ variant: 'destructive', title: '新增失败', description: result.error })
      }
    } catch (e: any) {
      toast({ variant: 'destructive', title: '请求异常', description: e.message })
    }
  }

  return (
    <>
      <Card className="rounded-2xl border-border/70 bg-card shadow-sm overflow-hidden">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-muted/30"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-foreground/10 text-foreground">
              <Layers className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-semibold text-foreground">高级 · 底层键值表</div>
              <div className="mt-0.5 text-xs text-muted-foreground">
                直接管理 system_settings 表中的原始键值记录，误操作可能影响线上功能
              </div>
            </div>
          </div>
          <span className="flex shrink-0 items-center gap-1.5 text-[11px] text-muted-foreground">
            {expanded ? '收起' : '展开'}
            {expanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
          </span>
        </button>

        {expanded && (
          <CardContent className="border-t border-border/60 p-0">
            <div className="flex flex-col gap-3 border-b border-border/60 p-4 md:flex-row md:items-center md:justify-between">
              <Notice tone="amber" className="py-2 md:flex-1">
                危险的底层操作区：新增、删除会直接改写数据库记录并记入审计日志。
              </Notice>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
                  <Input
                    placeholder="搜索键名..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="h-8 w-[160px] rounded-lg pl-7 text-xs"
                  />
                </div>
                <Select value={category} onValueChange={setCategory}>
                  <SelectTrigger className="h-8 w-[120px] rounded-lg text-xs">
                    <SelectValue placeholder="全部分类" />
                  </SelectTrigger>
                  <SelectContent className="rounded-xl">
                    <SelectItem value="all">全部分类</SelectItem>
                    {Object.entries(CATEGORY_LABELS).map(([key, name]) => (
                      <SelectItem key={key} value={key}>
                        {name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={load}
                  disabled={loading}
                  className="h-8 rounded-lg px-2.5 text-xs"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                </Button>
                <Button size="sm" onClick={() => setCreateOpen(true)} className="h-8 rounded-lg px-3 text-xs">
                  <Plus className="mr-1 h-3.5 w-3.5" />
                  新增
                </Button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="border-border/60 hover:bg-transparent">
                    <TableHead className="text-xs font-medium">分类</TableHead>
                    <TableHead className="text-xs font-medium">键名 (Key)</TableHead>
                    <TableHead className="text-xs font-medium">存储值 (Value)</TableHead>
                    <TableHead className="text-xs font-medium">功能说明</TableHead>
                    <TableHead className="w-[70px] pr-4 text-right text-xs font-medium">操作</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {loading ? (
                    <TableRow>
                      <TableCell colSpan={5} className="py-10 text-center text-xs text-muted-foreground">
                        正在拉取数据...
                      </TableCell>
                    </TableRow>
                  ) : rows.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={5} className="py-10 text-center text-xs text-muted-foreground">
                        暂无键值记录
                      </TableCell>
                    </TableRow>
                  ) : (
                    rows.map((setting) => (
                      <TableRow key={setting.id} className="border-border/50 hover:bg-muted/30">
                        <TableCell>
                          <Badge variant="outline" className="rounded-md text-[10px] font-normal">
                            {CATEGORY_LABELS[setting.category] || setting.category}
                          </Badge>
                        </TableCell>
                        <TableCell className="font-mono text-xs font-medium">{setting.key}</TableCell>
                        <TableCell className="max-w-[200px] truncate font-mono text-xs">
                          {setting.isSecret ? '******' : setting.value}
                        </TableCell>
                        <TableCell className="max-w-[180px] truncate text-xs text-muted-foreground">
                          {setting.description}
                        </TableCell>
                        <TableCell className="pr-4 text-right">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              setDeleteTarget(setting.id)
                              setDeleteOpen(true)
                            }}
                            className="h-7 w-7 rounded-full p-0 hover:text-rose-600"
                          >
                            <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        )}
      </Card>

      {/* 删除确认 */}
      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent className="rounded-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-base">确认删除配置项？</AlertDialogTitle>
            <AlertDialogDescription className="text-xs">
              此操作将直接从数据库中删除该记录，依赖该键名的功能可能立即失效。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-lg text-xs">取消</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (deleteTarget) handleDelete(deleteTarget)
                setDeleteOpen(false)
                setDeleteTarget(null)
              }}
              className="rounded-lg bg-rose-600 text-xs text-white hover:bg-rose-700"
            >
              删除
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* 新增弹窗 */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-sm rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-sm font-semibold">新增系统配置</DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              直接向 system_settings 写入配置记录
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2.5 py-1 text-xs">
            <div className="space-y-1">
              <label className="font-medium">分类</label>
              <Select value={newCategory} onValueChange={setNewCategory}>
                <SelectTrigger className="h-8 rounded-lg text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="rounded-xl">
                  {Object.entries(CATEGORY_LABELS).map(([k, name]) => (
                    <SelectItem key={k} value={k}>
                      {name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <label className="font-medium">键名 (Key)</label>
              <Input
                placeholder="例如: custom_key"
                value={newKey}
                onChange={(e) => setNewKey(e.target.value)}
                className="h-8 rounded-lg font-mono text-xs"
              />
            </div>
            <div className="space-y-1">
              <label className="font-medium">配置值 (Value)</label>
              <Input
                placeholder="例如: true 或 字符串"
                value={newValue}
                onChange={(e) => setNewValue(e.target.value)}
                className="h-8 rounded-lg font-mono text-xs"
              />
            </div>
            <div className="space-y-1">
              <label className="font-medium">功能说明</label>
              <Input
                placeholder="简要说明此配置的作用"
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                className="h-8 rounded-lg text-xs"
              />
            </div>
            <div className="space-y-1">
              <label className="font-medium">数据类型</label>
              <Select value={newType} onValueChange={setNewType}>
                <SelectTrigger className="h-8 rounded-lg text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="rounded-xl">
                  <SelectItem value="string">字符串</SelectItem>
                  <SelectItem value="boolean">布尔值</SelectItem>
                  <SelectItem value="number">数字</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)} className="h-8 rounded-lg text-xs">
              取消
            </Button>
            <Button onClick={handleCreate} className="h-8 rounded-lg text-xs">
              新增
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

export default function DataTab() {
  return (
    <div className="space-y-5">
      {/* 多数据库自动故障转移：核心运维面板，占满整行 */}
      <SettingCard
        icon={RefreshCw}
        tone="blue"
        title="多数据库自动故障转移"
        description="主库 402 / 断连自动切换备库，恢复后自动回切；Supabase 仅用于 Auth 与系统设置，不参与业务数据"
        contentClassName="p-4"
      >
        <DbFailoverPanel />
      </SettingCard>

      <div className="grid grid-cols-1 gap-5 items-start xl:grid-cols-2">
        <NetworkCard />
        <MaintenanceCard />
      </div>
      <RawSettingsCard />
    </div>
  )
}
