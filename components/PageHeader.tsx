import * as React from 'react'
import type { LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

interface PageHeaderProps {
  /** 页面标题 */
  title: string
  /** 标题下方的说明文字 */
  description?: string
  /** 可选标题图标 */
  icon?: LucideIcon
  /** 右侧操作区（按钮、筛选器等） */
  actions?: React.ReactNode
  className?: string
}

/**
 * 后台页面统一页头：标题 + 说明 + 右侧操作区。
 * 所有 /admin 页面共用，保证字号、间距、响应式行为一致。
 */
export function PageHeader({ title, description, icon: Icon, actions, className }: PageHeaderProps) {
  return (
    <div
      className={cn(
        'flex flex-col gap-4 md:flex-row md:items-center md:justify-between',
        className
      )}
    >
      <div className="min-w-0 space-y-1">
        <h1 className="flex items-center gap-2.5 text-2xl font-bold tracking-tight text-foreground md:text-3xl">
          {Icon && <Icon className="h-6 w-6 shrink-0 text-primary md:h-7 md:w-7" />}
          <span className="truncate">{title}</span>
        </h1>
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

export default PageHeader
