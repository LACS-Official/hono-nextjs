'use client'

import { useRouter, usePathname } from 'next/navigation'
import Link from 'next/link'
import {
  Home,
  FileText,
  User,
  LogOut,
  Settings,
  Key,
  AppWindow,
  Bell,
  Menu,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Heart,
  Globe,
  BarChart,
  Info,
  BookOpen,
  BadgeInfo,
  History,
  Timer
} from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { ThemeToggle } from '@/components/ThemeToggle'
import { useState, useEffect, useCallback } from 'react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Sheet, SheetContent, SheetTrigger, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { ScrollArea } from '@/components/ui/scroll-area'
import { AccountDialog } from '@/components/AccountDialog'

interface NavigationProps {
  className?: string
  collapsed: boolean
  setCollapsed: (collapsed: boolean) => void
  isMobile: boolean
}

interface NavItem {
  href: string
  icon: typeof Home
  label: string
}

interface NavGroup {
  id: string
  title: string
  items: NavItem[]
}

// 分组导航配置：概览 / 内容 / 运营 / 系统 / 帮助
const NAV_GROUPS: NavGroup[] = [
  {
    id: 'overview',
    title: '概览',
    items: [{ href: '/admin', icon: Home, label: '仪表板' }],
  },
  {
    id: 'content',
    title: '内容',
    items: [
      { href: '/admin/software', icon: AppWindow, label: '软件管理' },
      { href: '/admin/websites', icon: Globe, label: '网站管理' },
      { href: '/admin/announcements', icon: Bell, label: '公告中心' },
      { href: '/admin/activation-codes', icon: Key, label: '激活码管理' },
      { href: '/admin/info-management', icon: Info, label: '前台内容 · 关于页' },
    ],
  },
  {
    id: 'ops',
    title: '运营',
    items: [
      { href: '/admin/user-behavior', icon: BarChart, label: '用户行为统计' },
      { href: '/admin/login-logs', icon: FileText, label: '登录日志' },
      { href: '/admin/audit-logs', icon: History, label: '审计日志' },
      { href: '/admin/donors', icon: Heart, label: '捐赠人员管理' },
    ],
  },
  {
    id: 'system',
    title: '系统',
    items: [
      { href: '/admin/system-settings', icon: Settings, label: '系统设置' },
      { href: '/admin/auto-task', icon: Timer, label: '面板自动任务' },
      { href: '/admin/alerts', icon: Bell, label: '告警中心' },
    ],
  },
  {
    id: 'help',
    title: '帮助',
    items: [
      { href: '/admin/api-docs', icon: BookOpen, label: 'API 文档' },
      { href: '/admin/about', icon: BadgeInfo, label: '关于系统' },
    ],
  },
]

const COLLAPSED_GROUPS_STORAGE_KEY = 'admin_nav_collapsed_groups'

// 判断链接是否处于激活状态
function isLinkActive(pathname: string, href: string) {
  if (href === '/admin' && pathname === '/admin') return true
  if (href !== '/admin' && (pathname === href || pathname.startsWith(`${href}/`))) return true
  return false
}

interface NavListProps {
  collapsed: boolean
  isMobile: boolean
  pathname: string
  onNavigate?: () => void
}

/**
 * 桌面侧边栏与移动端抽屉共用的导航列表。
 * - 展开态：分组标题 + 可折叠菜单项（折叠状态写入 localStorage，当前所在分组始终展开）
 * - 图标态（桌面折叠）：仅显示图标，分组之间以分隔线隔开
 */
function NavList({ collapsed, isMobile, pathname, onNavigate }: NavListProps) {
  const [closedGroups, setClosedGroups] = useState<string[]>([])

  useEffect(() => {
    try {
      const raw = localStorage.getItem(COLLAPSED_GROUPS_STORAGE_KEY)
      if (raw) {
        const parsed = JSON.parse(raw)
        if (Array.isArray(parsed)) {
          setClosedGroups(parsed.filter((v): v is string => typeof v === 'string'))
        }
      }
    } catch {
      /* 忽略存储读取异常 */
    }
  }, [])

  const toggleGroup = useCallback((id: string) => {
    setClosedGroups((prev) => {
      const next = prev.includes(id) ? prev.filter((g) => g !== id) : [...prev, id]
      try {
        localStorage.setItem(COLLAPSED_GROUPS_STORAGE_KEY, JSON.stringify(next))
      } catch {
        /* 忽略存储写入异常 */
      }
      return next
    })
  }, [])

  const activeGroupId = NAV_GROUPS.find((g) => g.items.some((i) => isLinkActive(pathname, i.href)))?.id

  const linkClass = (active: boolean) =>
    cn(
      'flex items-center gap-3 rounded-md transition-colors text-sm font-medium',
      active ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
      collapsed ? 'justify-center px-2 py-2' : isMobile ? 'px-3 py-3' : 'px-3 py-2'
    )

  // 图标态：平铺图标 + 分组分隔线
  if (collapsed && !isMobile) {
    return (
      <nav className="space-y-1 px-2">
        {NAV_GROUPS.map((group, index) => (
          <div key={group.id} className={cn(index > 0 && 'pt-2 mt-2 border-t border-border/60')}>
            {group.items.map((item) => {
              const active = isLinkActive(pathname, item.href)
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  title={`${group.title} · ${item.label}`}
                  className={cn(linkClass(active), 'mt-1')}
                >
                  <item.icon className={cn('h-5 w-5 flex-shrink-0', active && 'text-primary')} />
                </Link>
              )
            })}
          </div>
        ))}
      </nav>
    )
  }

  return (
    <nav className="px-2 space-y-3">
      {NAV_GROUPS.map((group) => {
        const groupActive = activeGroupId === group.id
        const isClosed = closedGroups.includes(group.id) && !groupActive
        return (
          <div key={group.id}>
            <button
              type="button"
              onClick={() => toggleGroup(group.id)}
              aria-expanded={!isClosed}
              className="flex w-full items-center justify-between px-3 pb-1 pt-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground/80 hover:text-foreground transition-colors"
            >
              <span>{group.title}</span>
              <ChevronDown
                className={cn('h-3.5 w-3.5 transition-transform', isClosed && '-rotate-90')}
              />
            </button>
            {!isClosed && (
              <div className="space-y-1">
                {group.items.map((item) => {
                  const active = isLinkActive(pathname, item.href)
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={onNavigate}
                      className={linkClass(active)}
                    >
                      <item.icon className={cn('h-5 w-5 flex-shrink-0', active && 'text-primary')} />
                      <span className="truncate">{item.label}</span>
                    </Link>
                  )
                })}
              </div>
            )}
          </div>
        )
      })}
    </nav>
  )
}

export default function Navigation({ className, collapsed, setCollapsed, isMobile }: NavigationProps) {
  const router = useRouter()
  const pathname = usePathname()
  const { user, logout } = useAuth()
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [accountOpen, setAccountOpen] = useState(false)

  const handleLogout = async () => {
    await logout()
  }

  // Sidebar component for reuse
  const SidebarContent = () => (
    <div className="flex flex-col h-full bg-background border-r">
      {/* Logo Area */}
      <div className={cn(
        "h-16 flex items-center px-4 border-b",
        collapsed ? "justify-center px-2" : "justify-between"
      )}>
        <Link href="/admin" className="flex items-center gap-2 overflow-hidden">
          {!collapsed ? (
            <div className="flex items-center gap-2 overflow-hidden">
              <span className="text-xl font-bold text-foreground truncate">
                领创全栈管理平台
              </span>
              <span className="text-[10px] font-mono font-medium px-1.5 py-0.5 rounded-full bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20 shrink-0">
                v1.7.0
              </span>
            </div>
          ) : (
             <span className="text-xl font-bold text-foreground">LACS</span>
          )}
        </Link>
        
        {!collapsed && !isMobile && (
          <div className="flex items-center gap-1">
             <Button 
              variant="ghost" 
              size="icon" 
              onClick={() => setCollapsed(true)}
              title="折叠侧边栏"
              className="h-8 w-8"
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <ThemeToggle />
          </div>
        )}
      </div>

      {/* Navigation Links */}
      <ScrollArea className="flex-1 py-4">
        <NavList collapsed={collapsed} isMobile={isMobile} pathname={pathname} />
      </ScrollArea>

      {/* User Footer */}
      <div className="p-4 border-t bg-background">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" className={cn(
              "w-full flex items-center gap-3 p-2 h-auto hover:bg-muted",
              collapsed ? "justify-center" : "justify-start"
            )}>
              <Avatar className="h-8 w-8">
                <AvatarImage src={user?.avatar_url} alt={user?.name || 'User'} />
                <AvatarFallback><User className="h-4 w-4" /></AvatarFallback>
              </Avatar>
              
              {!collapsed && (
                <div className="flex flex-col items-start overflow-hidden text-left">
                  <span className="text-sm font-medium truncate w-full">{user?.name || '管理员'}</span>
                  <span className="text-xs text-muted-foreground truncate w-full">{user?.email}</span>
                </div>
              )}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuLabel>我的账户</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => setAccountOpen(true)}>
              <User className="mr-2 h-4 w-4" />
              <span>账户与资料</span>
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => router.push('/admin/system-settings')}>
              <Settings className="mr-2 h-4 w-4" />
              <span>系统设置</span>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={handleLogout} className="text-destructive focus:text-destructive">
              <LogOut className="mr-2 h-4 w-4" />
              <span>退出登录</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* Expand Button (Collapsed Mode) */}
      {collapsed && !isMobile && (
        <div className="py-2 flex justify-center border-t">
          <Button 
            variant="ghost" 
            size="icon" 
            onClick={() => setCollapsed(false)}
            title="展开侧边栏"
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      )}
    </div>
  )

  return (
    <>
      {/* Desktop Sidebar */}
      {!isMobile && (
        <aside
          className={cn(
            "fixed inset-y-0 left-0 z-50 bg-background border-r transition-all duration-300",
            collapsed ? "w-[80px]" : "w-[240px]",
            className
          )}
        >
          <SidebarContent />
        </aside>
      )}

      {/* Mobile Top Bar */}
      {isMobile && (
        <header className="fixed top-0 left-0 right-0 h-16 bg-background border-b z-50 flex items-center justify-between px-4">
          <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon">
                <Menu className="h-6 w-6" />
                <span className="sr-only">打开菜单</span>
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="p-0 w-[280px]">
              <SheetHeader className="sr-only">
                <SheetTitle>导航菜单</SheetTitle>
              </SheetHeader>
               {/* Mobile Sidebar Content */}
               <div className="flex flex-col h-full bg-background">
                 <div className="h-16 flex items-center px-6 border-b">
                     <span className="text-xl font-bold text-foreground">LACS Admin</span>
                 </div>
                 <ScrollArea className="flex-1 py-4">
                    <NavList
                      collapsed={false}
                      isMobile
                      pathname={pathname}
                      onNavigate={() => setMobileMenuOpen(false)}
                    />
                 </ScrollArea>
                 <div className="p-4 border-t bg-background">
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false)
                        setAccountOpen(true)
                      }}
                      className="flex items-center gap-3 mb-4 px-2 py-1.5 w-full rounded-lg text-left hover:bg-muted transition-colors"
                    >
                         <Avatar className="h-9 w-9">
                            <AvatarImage src={user?.avatar_url} />
                            <AvatarFallback><User className="h-4 w-4" /></AvatarFallback>
                          </Avatar>
                          <div className="flex flex-col overflow-hidden">
                            <span className="text-sm font-medium truncate">{user?.name || '管理员'}</span>
                            <span className="text-xs text-muted-foreground truncate">{user?.email}</span>
                          </div>
                          <ChevronRight className="ml-auto h-4 w-4 text-muted-foreground" />
                    </button>
                    <Button variant="outline" className="w-full justify-start text-destructive" onClick={handleLogout}>
                       <LogOut className="mr-2 h-4 w-4" />
                       退出登录
                    </Button>
                 </div>
               </div>
            </SheetContent>
          </Sheet>
          
          <span className="text-lg font-bold text-foreground">LACS Admin</span>
          
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <Button variant="ghost" size="icon" aria-label="通知中心" onClick={() => router.push('/admin/announcements')}>
              <Bell className="h-5 w-5" />
            </Button>
          </div>
        </header>
      )}

      <AccountDialog open={accountOpen} onOpenChange={setAccountOpen} />
    </>
  )
}
