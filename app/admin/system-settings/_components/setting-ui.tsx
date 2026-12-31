'use client'

/**
 * 设置页通用视觉组件
 *
 * 统一卡片外壳（SettingCard）、设置行（SettingRow）、行组（RowGroup）
 * 与保存状态反馈（SavedHint / DirtyBadge），全部使用语义化颜色 token，
 * 不再逐处手写 #1d1d1f / dark: 补丁。
 */

import React from 'react'
import { Check, Loader2 } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'

export type Tone = 'blue' | 'emerald' | 'amber' | 'violet' | 'cyan' | 'zinc' | 'rose'

const toneStyles: Record<Tone, string> = {
  blue: 'bg-blue-500/10 text-blue-600 dark:text-blue-400',
  emerald: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
  amber: 'bg-amber-500/10 text-amber-600 dark:text-amber-400',
  violet: 'bg-violet-500/10 text-violet-600 dark:text-violet-400',
  cyan: 'bg-cyan-500/10 text-cyan-600 dark:text-cyan-400',
  zinc: 'bg-foreground/10 text-foreground',
  rose: 'bg-rose-500/10 text-rose-600 dark:text-rose-400',
}

interface SettingCardProps {
  icon?: React.ComponentType<{ className?: string }>
  tone?: Tone
  title: React.ReactNode
  description?: React.ReactNode
  actions?: React.ReactNode
  children: React.ReactNode
  className?: string
  contentClassName?: string
}

/** 设置卡片外壳：图标 + 标题 + 说明 + 右侧操作区，内容区默认无内边距（由行组件控制） */
export function SettingCard({
  icon: Icon,
  tone = 'blue',
  title,
  description,
  actions,
  children,
  className,
  contentClassName,
}: SettingCardProps) {
  return (
    <Card className={cn('rounded-2xl border-border/70 bg-card shadow-sm overflow-hidden', className)}>
      <CardHeader className="pb-3 border-b border-border/60">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            {Icon && (
              <div className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-lg', toneStyles[tone])}>
                <Icon className="h-4 w-4" />
              </div>
            )}
            <div className="min-w-0">
              <CardTitle className="text-sm font-semibold text-foreground">{title}</CardTitle>
              {description && (
                <CardDescription className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                  {description}
                </CardDescription>
              )}
            </div>
          </div>
          {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
        </div>
      </CardHeader>
      <CardContent className={cn('p-0', contentClassName)}>{children}</CardContent>
    </Card>
  )
}

/** 行组：统一分隔线 */
export function RowGroup({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn('divide-y divide-border/60', className)}>{children}</div>
}

interface SettingRowProps {
  title: React.ReactNode
  description?: React.ReactNode
  children?: React.ReactNode
  className?: string
  /** 内容换行显示在标题下方（适合长输入框 / 多行内容） */
  stacked?: boolean
  /** 是否给整个行加底色（用于子区块） */
  muted?: boolean
}

/** 设置行：左侧标题 + 说明，右侧控件 */
export function SettingRow({ title, description, children, className, stacked, muted }: SettingRowProps) {
  return (
    <div
      className={cn(
        'flex gap-4 px-4 py-3.5',
        stacked ? 'flex-col' : 'flex-col sm:flex-row sm:items-center sm:justify-between',
        muted && 'bg-muted/30',
        className
      )}
    >
      <div className="min-w-0 space-y-0.5">
        <div className="text-xs font-medium text-foreground">{title}</div>
        {description && (
          <div className="text-[11px] leading-relaxed text-muted-foreground">{description}</div>
        )}
      </div>
      {children !== undefined && (
        <div className={cn(stacked ? 'w-full' : 'shrink-0')}>{children}</div>
      )}
    </div>
  )
}

/** 行内「保存中 / 已保存」微反馈 */
export function SavedHint({
  saving,
  saved,
  className,
}: {
  saving?: boolean
  saved?: boolean
  className?: string
}) {
  if (!saving && !saved) return null
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 text-[10px] font-medium',
        saving ? 'text-muted-foreground' : 'text-emerald-600 dark:text-emerald-400',
        className
      )}
    >
      {saving ? (
        <>
          <Loader2 className="h-3 w-3 animate-spin" />
          保存中
        </>
      ) : (
        <>
          <Check className="h-3 w-3" />
          已保存
        </>
      )}
    </span>
  )
}

/** 「有 N 项未保存」徽标 */
export function DirtyBadge({ count, className }: { count: number; className?: string }) {
  if (!count) return null
  return (
    <Badge
      variant="outline"
      className={cn(
        'border-amber-300 bg-amber-500/10 text-[10px] font-medium text-amber-700 dark:border-amber-700/60 dark:text-amber-300',
        className
      )}
    >
      {count} 项未保存
    </Badge>
  )
}

/** 等宽小代码片段 */
export function Code({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <code
      className={cn(
        'rounded bg-muted px-1 py-0.5 font-mono text-[10px] text-foreground',
        className
      )}
    >
      {children}
    </code>
  )
}

/** 提示条 */
export function Notice({
  tone = 'amber',
  icon: Icon,
  children,
  className,
}: {
  tone?: 'amber' | 'blue' | 'emerald' | 'rose'
  icon?: React.ComponentType<{ className?: string }>
  children: React.ReactNode
  className?: string
}) {
  const styles: Record<string, string> = {
    amber:
      'border-amber-500/20 bg-amber-500/5 text-amber-800 dark:text-amber-300',
    blue: 'border-blue-500/20 bg-blue-500/5 text-blue-800 dark:text-blue-300',
    emerald:
      'border-emerald-500/20 bg-emerald-500/5 text-emerald-800 dark:text-emerald-300',
    rose: 'border-rose-500/20 bg-rose-500/5 text-rose-800 dark:text-rose-300',
  }
  return (
    <div
      className={cn(
        'flex items-start gap-2.5 rounded-xl border p-3 text-[11px] leading-relaxed',
        styles[tone],
        className
      )}
    >
      {Icon && <Icon className="mt-0.5 h-4 w-4 shrink-0" />}
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  )
}
