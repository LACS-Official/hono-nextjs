'use client'

import React, { useState, useEffect } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  Plus,
  Trash2,
  Edit,
  Eye,
  RefreshCw,
  Search,
  Filter,
  Grid,
  List as ListIcon,
  Download,
  Home,
  Layers,
  BarChart2,
  MoreHorizontal,
  ArrowUpDown
} from 'lucide-react'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription
} from "@/components/ui/card"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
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
    Pagination,
    PaginationContent,
    PaginationEllipsis,
    PaginationItem,
    PaginationLink,
    PaginationNext,
    PaginationPrevious,
} from "@/components/ui/pagination"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { useToast } from "@/hooks/use-toast"
import ResponsiveSoftwareGrid from '@/components/ResponsiveSoftwareGrid'
import { SoftwareManagementSkeleton } from '@/components/SkeletonScreen'
import ErrorBoundaryWrapper from '@/components/ErrorBoundaryWrapper'
import type { Software } from '@/utils/software-api'
import { exportToCsv } from '@/utils/export-csv'
import { PageHeader } from '@/components/PageHeader'

interface SoftwareStats {
  total: number
  active: number
  inactive: number
  totalViews: number
  averageViews: number
  categories: { [key: string]: number }
}

interface PaginationState {
  current: number
  pageSize: number
  total: number
}

interface Filters {
  search: string
  category: string
  isActive: string
}

const SORT_OPTIONS = [
  { value: 'sortOrder:asc', label: '默认排序' },
  { value: 'updatedAt:desc', label: '更新时间 新→旧' },
  { value: 'updatedAt:asc', label: '更新时间 旧→新' },
  { value: 'createdAt:desc', label: '创建时间 新→旧' },
  { value: 'createdAt:asc', label: '创建时间 旧→新' },
  { value: 'viewCount:desc', label: '访问量 高→低' },
  { value: 'viewCount:asc', label: '访问量 低→高' },
  { value: 'name:asc', label: '名称 A→Z' },
  { value: 'name:desc', label: '名称 Z→A' },
]

function formatUpdatedAt(value?: string | Date | null) {
  if (!value) return '-'
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return '-'
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export default function SoftwareManagement() {
  const router = useRouter()
  const { toast } = useToast()
  const [loading, setLoading] = useState(false)
  const [software, setSoftware] = useState<Software[]>([])
  const [stats, setStats] = useState<SoftwareStats | null>(null)
  const [pagination, setPagination] = useState<PaginationState>({
    current: 1,
    pageSize: 10,
    total: 0
  })
  const [filters, setFilters] = useState<Filters>({
    search: '',
    category: '',
    isActive: ''
  })
  const [sortValue, setSortValue] = useState('sortOrder:asc')
  const [selectedRowKeys, setSelectedRowKeys] = useState<number[]>([])
  const [viewMode, setViewMode] = useState<'table' | 'card'>('table')
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false)
  const [batchDeleteDialogOpen, setBatchDeleteDialogOpen] = useState(false)
  const [softwareToDelete, setSoftwareToDelete] = useState<number | null>(null)
  const [syncingAllGithub, setSyncingAllGithub] = useState(false)

  // 根据屏幕尺寸自动切换视图模式
  useEffect(() => {
    const handleResize = () => {
      if (window.innerWidth < 768 && viewMode === 'table') {
        setViewMode('card')
      }
      // 不自动切换回表格，让用户自己决定
    }
    handleResize()
    window.addEventListener('resize', handleResize)
    return () => window.removeEventListener('resize', handleResize)
  }, [viewMode])

  const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL

  // 获取软件统计信息
  const fetchStats = async () => {
    try {
      const response = await fetch(`${API_BASE_URL}/software?limit=1000`)
      const data = await response.json()

      if (data.success && data.data.software) {
        const allSoftware = data.data.software
        const totalViews = allSoftware.reduce((sum: number, s: Software) => sum + (s.viewCount || 0), 0)
        const stats: SoftwareStats = {
          total: allSoftware.length,
          active: allSoftware.filter((s: Software) => s.isActive).length,
          inactive: allSoftware.filter((s: Software) => !s.isActive).length,
          totalViews,
          averageViews: allSoftware.length > 0 ? Math.round(totalViews / allSoftware.length) : 0,
          categories: {}
        }

        allSoftware.forEach((s: Software) => {
          if (s.category) {
            stats.categories[s.category] = (stats.categories[s.category] || 0) + 1
          }
        })

        setStats(stats)
      }
    } catch (error) {
      console.error('Error fetching stats:', error)
    }
  }

  // 获取软件列表
  const fetchSoftware = async (page = pagination.current, pageSize = pagination.pageSize) => {
    setLoading(true)
    try {
      const [sortBy, sortOrder] = sortValue.split(':')
      const params = new URLSearchParams({
        page: page.toString(),
        limit: pageSize.toString(),
        sortBy,
        sortOrder,
        ...(filters.search && { search: filters.search }),
        ...(filters.category && { category: filters.category }),
        ...(filters.isActive && { isActive: filters.isActive })
      })

      const response = await fetch(`${API_BASE_URL}/software?${params}`)
      const data = await response.json()

      if (data.success) {
        setSoftware(data.data?.software || [])
        // 兼容 pagination 位于 data 内或顶层的两种响应结构
        const pg = data.data?.pagination || data.pagination || {}
        setPagination({
          current: pg.page || 1,
          pageSize: pg.limit || 20,
          total: pg.total || 0
        })
      } else {
        toast({ title: '获取软件列表失败', variant: 'destructive' })
      }
    } catch (error) {
      console.error('Error fetching software:', error)
      toast({ title: '获取软件列表失败', description: '请稍后重试', variant: 'destructive' })
    } finally {
      setLoading(false)
    }
  }

  // 处理每页数量变化
  const handlePageSizeChange = (newPageSize: number) => {
    fetchSoftware(1, newPageSize)
  }

  // 删除软件
  const handleDelete = async () => {
    if (!softwareToDelete) return
    try {
      const response = await fetch(`${API_BASE_URL}/software/id/${softwareToDelete}`, {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json'
        }
      })

      const data = await response.json()

      if (data.success) {
        toast({ title: '删除成功' })
        fetchSoftware(pagination.current, pagination.pageSize)
        fetchStats()
      } else {
        toast({ title: data.error || '删除失败', variant: 'destructive' })
      }
    } catch (error) {
      console.error('Error deleting software:', error)
      toast({ title: '删除失败', description: '请稍后重试', variant: 'destructive' })
    } finally {
        setDeleteDialogOpen(false)
        setSoftwareToDelete(null)
    }
  }

  const confirmDelete = (id: number) => {
      setSoftwareToDelete(id)
      setDeleteDialogOpen(true)
  }

  // 批量删除
  const handleBatchDelete = async () => {
    if (selectedRowKeys.length === 0) {
      toast({ title: '请选择要删除的软件', variant: 'destructive' })
      return
    }

    try {
      const promises = selectedRowKeys.map(id =>
        fetch(`${API_BASE_URL}/software/id/${id}`, {
          method: 'DELETE',
          headers: {
            'Content-Type': 'application/json'
          }
        })
      )

      await Promise.all(promises)
      toast({ title: `成功删除 ${selectedRowKeys.length} 个软件` })
      setSelectedRowKeys([])
      fetchSoftware(pagination.current, pagination.pageSize)
      fetchStats()
    } catch (error) {
      console.error('Error batch deleting:', error)
      toast({ title: '批量删除失败', variant: 'destructive' })
    } finally {
        setBatchDeleteDialogOpen(false)
    }
  }

  // 搜索处理
  const handleSearch = () => {
      // 实际上 Input 的 onChange 已经更新了 filters.search，
      // 这里只需要触发 fetchSoftware
      // 但是为了避免频繁请求，通常配合 useEffect 或者 debounce，这里简单处理
      fetchSoftware(1, pagination.pageSize)
  }

  // 筛选处理
  const handleFilterChange = (key: keyof Filters, value: string) => {
    const newFilters = { ...filters, [key]: value === 'all' ? '' : value }
    setFilters(newFilters)
    // 需要在这里立即触发fetch，因为setState是异步的，或者用useEffect监听filters变化
    // 为了简单，我们手动传递新的filters给fetchSoftware，但 fetchSoftware 目前读取的是 state
    // 所以由于闭包问题，这里最简单的办法是利用 useEffect 监听 filters 变化自动请求，或者重构 fetchSoftware 接收 filters 参数
    // 这里采用: 更新 state -> 在 useEffect 中触发 (下面添加 useEffect)
  }

  // 监听筛选与排序变化自动刷新
  useEffect(() => {
      fetchSoftware(1, pagination.pageSize)
  }, [filters.category, filters.isActive, sortValue])


  // 刷新数据
  const handleRefresh = () => {
    fetchSoftware(pagination.current, pagination.pageSize)
    fetchStats()
  }

  // 导出数据
  const handleExport = () => {
    if (!software || software.length === 0) {
      toast({
        variant: "destructive",
        title: "暂无数据可导出",
        description: "当前软件列表为空",
      })
      return
    }

    const headers = [
      'ID',
      '软件名称',
      '英文名',
      '分类',
      '当前版本',
      '文件类型',
      '状态',
      '浏览量',
      '官方网站',
      '开源/包名标识',
      '创建时间',
      '更新时间',
    ]

    const rows = software.map(s => [
      s.id,
      s.name,
      s.nameEn || '',
      s.category || '',
      s.currentVersion || '',
      s.filetype || '',
      s.isActive ? '启用' : '禁用',
      s.viewCount || 0,
      s.officialWebsite || '',
      s.openname || '',
      s.createdAt || '',
      s.updatedAt || '',
    ])

    const now = new Date()
    const dateStr = now.toISOString().slice(0, 10).replace(/-/g, '')
    exportToCsv({
      filename: `软件列表_${dateStr}.csv`,
      headers,
      rows,
    })

    toast({
      title: "导出成功",
      description: `已成功导出 ${software.length} 款软件记录至 CSV 文件`,
    })
  }

  // 一键全量同步所有关联 GitHub 的软件
  const handleSyncAllGithub = async () => {
    setSyncingAllGithub(true)
    try {
      const res = await fetch('/api/cron/github-sync', { method: 'POST' })
      const data = await res.json()
      if (data.success) {
        toast({
          title: 'GitHub 软件全量同步完成',
          description: `共扫描 ${data.total} 款软件，成功同步 ${data.successCount} 款，新增 ${data.newVersionsCount} 个版本。`,
        })
        fetchSoftware(pagination.current, pagination.pageSize)
        fetchStats()
      } else {
        toast({
          variant: 'destructive',
          title: '同步失败',
          description: data.error || '未能完成同步，请检查网络连接',
        })
      }
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: '同步异常',
        description: err.message || '网络请求超时或异常',
      })
    } finally {
      setSyncingAllGithub(false)
    }
  }

  const handleSoftwareAction = {
    view: (software: Software) => router.push(`/admin/software/${software.id}`),
    edit: (software: Software) => router.push(`/admin/software/${software.id}/edit`),
    delete: (id: number) => confirmDelete(id),
    viewStats: (software: Software) => router.push(`/admin/software/analytics?softwareId=${software.id}`)
  }

  useEffect(() => {
    fetchSoftware(1, pagination.pageSize)
    fetchStats()
  }, [])

  const totalPages = Math.ceil(pagination.total / pagination.pageSize)

  return (
    <ErrorBoundaryWrapper
      onError={(error, errorInfo) => {
        console.error('Software page error:', error, errorInfo)
      }}
    >
      <div className="space-y-6">
          {/* 面包屑导航 */}
          <Breadcrumb>
            <BreadcrumbList>
                <BreadcrumbItem>
                    <BreadcrumbLink href="/admin">管理后台</BreadcrumbLink>
                </BreadcrumbItem>
                <BreadcrumbSeparator />
                <BreadcrumbItem>
                    <BreadcrumbPage>软件管理</BreadcrumbPage>
                </BreadcrumbItem>
            </BreadcrumbList>
          </Breadcrumb>

          {/* 页面标题 */}
          <PageHeader
            title="软件管理"
            description="管理系统中的所有软件信息，包括版本控制和下载链接管理"
            actions={
              <>
                <Button
                  variant="outline"
                  onClick={handleSyncAllGithub}
                  disabled={syncingAllGithub}
                  className="rounded-lg text-xs h-9 px-3"
                >
                  <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${syncingAllGithub ? 'animate-spin' : ''}`} />
                  {syncingAllGithub ? '正在全量同步...' : '一键同步 GitHub'}
                </Button>
                <Link href="/admin/software/new">
                  <Button className="rounded-lg text-xs h-9 px-3">
                    <Plus className="mr-1.5 h-3.5 w-3.5" />
                    新增软件
                  </Button>
                </Link>
              </>
            }
          />

          {/* 统计卡片 */}
          {loading && !stats ? (
            <SoftwareManagementSkeleton viewMode={viewMode} />
          ) : stats && ( // 只要有stats就显示，loading时可以用骨架屏覆盖下面的列表，或者局部loading
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                    <CardTitle className="text-sm font-medium">软件总数</CardTitle>
                    <Layers className="h-4 w-4 text-muted-foreground" />
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold">{stats.total}</div>
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                    <CardTitle className="text-sm font-medium">启用软件</CardTitle>
                    <div className="h-4 w-4 rounded-full bg-green-500/20" />
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold text-green-600">{stats.active}</div>
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                    <CardTitle className="text-sm font-medium">总访问量</CardTitle>
                    <Eye className="h-4 w-4 text-orange-500" />
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold text-orange-600">{stats.totalViews}</div>
                  </CardContent>
                </Card>
                <Card>
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <CardTitle className="text-sm font-medium">平均访问量</CardTitle>
                        <BarChart2 className="h-4 w-4 text-purple-500" />
                    </CardHeader>
                    <CardContent>
                        <div className="text-2xl font-bold text-purple-600">{stats.averageViews}</div>
                    </CardContent>
                </Card>
            </div>
          )}

          {/* 操作栏 */}
          <div className="flex flex-col md:flex-row gap-4 items-center justify-between bg-card p-4 rounded-lg border">
              <div className="flex flex-wrap gap-2 w-full md:w-auto items-center">
                  <div className="relative w-full sm:w-[250px]">
                      <Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
                      <Input
                          placeholder="搜索软件名称或描述"
                          className="pl-8"
                          value={filters.search}
                          onChange={(e) => setFilters({ ...filters, search: e.target.value })}
                          onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
                      />
                  </div>
                  <Select
                      value={filters.category}
                      onValueChange={(value) => handleFilterChange('category', value)}
                  >
                      <SelectTrigger className="w-[150px]">
                          <SelectValue placeholder="选择分类" />
                      </SelectTrigger>
                      <SelectContent>
                          <SelectItem value="all">全部分类</SelectItem>
                          <SelectItem value="开发工具">开发工具</SelectItem>
                          <SelectItem value="浏览器">浏览器</SelectItem>
                          <SelectItem value="图像处理">图像处理</SelectItem>
                          <SelectItem value="社交通讯">社交通讯</SelectItem>
                          <SelectItem value="办公软件">办公软件</SelectItem>
                          <SelectItem value="系统工具">系统工具</SelectItem>
                          <SelectItem value="多媒体">多媒体</SelectItem>
                          <SelectItem value="游戏">游戏</SelectItem>
                      </SelectContent>
                  </Select>
                  <Select
                      value={filters.isActive}
                      onValueChange={(value) => handleFilterChange('isActive', value)}
                  >
                        <SelectTrigger className="w-[120px]">
                          <SelectValue placeholder="选择状态" />
                      </SelectTrigger>
                      <SelectContent>
                          <SelectItem value="all">全部状态</SelectItem>
                          <SelectItem value="true">启用</SelectItem>
                          <SelectItem value="false">禁用</SelectItem>
                      </SelectContent>
                  </Select>
                  <Select value={sortValue} onValueChange={setSortValue}>
                      <SelectTrigger className="w-[160px]">
                          <ArrowUpDown className="mr-1 h-3.5 w-3.5 text-muted-foreground" />
                          <SelectValue placeholder="排序方式" />
                      </SelectTrigger>
                      <SelectContent>
                          {SORT_OPTIONS.map((option) => (
                              <SelectItem key={option.value} value={option.value}>
                                  {option.label}
                              </SelectItem>
                          ))}
                      </SelectContent>
                  </Select>
                   <Button variant="ghost" size="icon" onClick={() => fetchSoftware(1, pagination.pageSize)}>
                        <Search className="h-4 w-4" />
                   </Button>
              </div>

              <div className="flex gap-2 w-full md:w-auto justify-end">
                   <ToggleGroup type="single" value={viewMode} onValueChange={(v) => v && setViewMode(v as 'table' | 'card')}>
                        <ToggleGroupItem value="card" aria-label="Card View">
                            <Grid className="h-4 w-4" />
                        </ToggleGroupItem>
                        <ToggleGroupItem value="table" aria-label="Table View">
                            <ListIcon className="h-4 w-4" />
                        </ToggleGroupItem>
                   </ToggleGroup>
                   
                   {selectedRowKeys.length > 0 && (
                        <Button variant="destructive" size="sm" onClick={() => setBatchDeleteDialogOpen(true)}>
                            <Trash2 className="mr-2 h-4 w-4" />
                            批量删除 ({selectedRowKeys.length})
                        </Button>
                   )}

                   <Button variant="outline" size="icon" onClick={handleRefresh}>
                       <RefreshCw className={loading ? "animate-spin" : ""} />
                   </Button>
                   <Button variant="outline" size="icon" onClick={handleExport}>
                       <Download className="h-4 w-4" />
                   </Button>
              </div>
          </div>

          <div className="bg-card rounded-lg border">
            {viewMode === 'table' ? (
                // 表格视图
                <div className="p-4">
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead className="w-[80px]">ID</TableHead>
                                <TableHead>软件名称</TableHead>
                                <TableHead>描述</TableHead>
                                <TableHead>分类</TableHead>
                                <TableHead>详情</TableHead>
                                <TableHead className="text-center">访问量</TableHead>
                                <TableHead>更新时间</TableHead>
                                <TableHead>状态</TableHead>
                                <TableHead className="text-right">操作</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {loading ? (
                                Array(5).fill(0).map((_, i) => (
                                    <TableRow key={i}>
                                        <TableCell colSpan={9} className="h-12 text-center">
                                            <div className="h-4 bg-muted animate-pulse rounded" />
                                        </TableCell>
                                    </TableRow>
                                ))
                            ) : software.length === 0 ? (
                                <TableRow>
                                    <TableCell colSpan={9} className="h-24 text-center text-muted-foreground">
                                        暂无数据
                                    </TableCell>
                                </TableRow>
                            ) : (
                                software.map((item) => (
                                    <TableRow key={item.id}>
                                        <TableCell>
                                            <Badge variant="outline">#{item.id}</Badge>
                                        </TableCell>
                                        <TableCell>
                                            <div className="font-medium">{item.name}</div>
                                            {item.nameEn && <div className="text-xs text-muted-foreground">{item.nameEn}</div>}
                                        </TableCell>
                                        <TableCell>
                                            <div className="max-w-[200px] truncate text-muted-foreground" title={item.description}>
                                                {item.description || "暂无描述"}
                                            </div>
                                        </TableCell>
                                        <TableCell>
                                            <Badge variant="secondary">{item.category || "未分类"}</Badge>
                                        </TableCell>
                                        <TableCell>
                                            <div className="flex flex-col gap-1">
                                                <div className="text-xs">
                                                    <span className="font-semibold">当前:</span> {item.currentVersion}
                                                </div>
                                                {item.filetype && (
                                                     <div className="text-xs text-muted-foreground">
                                                        类型: {item.filetype}
                                                     </div>
                                                )}
                                            </div>
                                        </TableCell>
                                        <TableCell className="text-center">
                                            <div className="font-bold text-orange-500">{item.viewCount}</div>
                                        </TableCell>
                                        <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                                            {formatUpdatedAt(item.updatedAt)}
                                        </TableCell>
                                        <TableCell>
                                            <Badge variant={item.isActive ? "default" : "destructive"} className={item.isActive ? "bg-green-500 hover:bg-green-600" : ""}>
                                                {item.isActive ? '启用' : '禁用'}
                                            </Badge>
                                        </TableCell>
                                        <TableCell className="text-right">
                                            <DropdownMenu>
                                                <DropdownMenuTrigger asChild>
                                                    <Button variant="ghost" size="icon" className="h-8 w-8">
                                                        <MoreHorizontal className="h-4 w-4" />
                                                    </Button>
                                                </DropdownMenuTrigger>
                                                <DropdownMenuContent align="end">
                                                    <DropdownMenuItem onClick={() => handleSoftwareAction.view(item)}>
                                                        <Eye className="mr-2 h-4 w-4" />
                                                        查看详情
                                                    </DropdownMenuItem>
                                                    <DropdownMenuItem onClick={() => handleSoftwareAction.edit(item)}>
                                                        <Edit className="mr-2 h-4 w-4" />
                                                        编辑
                                                    </DropdownMenuItem>
                                                    <DropdownMenuItem onClick={() => handleSoftwareAction.viewStats(item)}>
                                                        <BarChart2 className="mr-2 h-4 w-4" />
                                                        统计数据
                                                    </DropdownMenuItem>
                                                    <DropdownMenuItem onClick={() => handleSoftwareAction.delete(item.id)} className="text-destructive focus:text-destructive">
                                                        <Trash2 className="mr-2 h-4 w-4" />
                                                        删除
                                                    </DropdownMenuItem>
                                                </DropdownMenuContent>
                                            </DropdownMenu>
                                        </TableCell>
                                    </TableRow>
                                ))
                            )}
                        </TableBody>
                    </Table>
                </div>
            ) : (
                // 卡片视图
                <div className="p-4">
                     <ResponsiveSoftwareGrid
                        software={software}
                        loading={loading}
                        onEdit={handleSoftwareAction.edit}
                        onDelete={handleSoftwareAction.delete}
                        onView={handleSoftwareAction.view}
                        onViewStats={handleSoftwareAction.viewStats}
                     />
                </div>
            )}
          </div>

           {/* 分页和每页数量选择 */}
           <div className="flex flex-col sm:flex-row items-center justify-between gap-4 py-4 px-2">
              <div className="flex items-center gap-2 text-sm text-muted-foreground whitespace-nowrap">
                  <span>每页显示</span>
                  <Select
                      value={pagination.pageSize.toString()}
                      onValueChange={(value) => handlePageSizeChange(parseInt(value))}
                  >
                      <SelectTrigger className="h-8 w-[70px] bg-background">
                          <SelectValue placeholder={pagination.pageSize.toString()} />
                      </SelectTrigger>
                      <SelectContent>
                          <SelectItem value="10">10</SelectItem>
                          <SelectItem value="20">20</SelectItem>
                          <SelectItem value="50">50</SelectItem>
                          <SelectItem value="100">100</SelectItem>
                      </SelectContent>
                  </Select>
                  <span>条记录，共 {pagination.total} 条</span>
              </div>

              <div className="flex justify-center">
                  <Pagination>
                      <PaginationContent>
                          <PaginationItem>
                              <PaginationPrevious
                                  onClick={() => pagination.current > 1 && fetchSoftware(pagination.current - 1, pagination.pageSize)}
                                  className={pagination.current <= 1 ? "pointer-events-none opacity-50" : "cursor-pointer"}
                              />
                          </PaginationItem>
                          
                           {Array.from({length: Math.min(5, totalPages)}, (_, i) => {
                              let pageNum = i + 1;
                              if (totalPages > 5 && pagination.current > 3) {
                                  pageNum = pagination.current - 2 + i;
                              }
                              if (pageNum > totalPages) return null;
                              
                              return (
                                  <PaginationItem key={pageNum}>
                                      <PaginationLink
                                          isActive={pagination.current === pageNum}
                                          onClick={() => fetchSoftware(pageNum, pagination.pageSize)}
                                          className="cursor-pointer"
                                      >
                                          {pageNum}
                                      </PaginationLink>
                                  </PaginationItem>
                              )
                          })}

                          {totalPages > 5 && (
                              <PaginationItem>
                                  <PaginationEllipsis />
                              </PaginationItem>
                          )}

                          <PaginationItem>
                              <PaginationNext
                                  onClick={() => pagination.current < totalPages && fetchSoftware(pagination.current + 1, pagination.pageSize)}
                                  className={pagination.current >= totalPages ? "pointer-events-none opacity-50" : "cursor-pointer"}
                              />
                          </PaginationItem>
                      </PaginationContent>
                  </Pagination>
              </div>
          </div>
      </div>

      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>确认删除?</AlertDialogTitle>
            <AlertDialogDescription>
              此操作将永久删除该软件及其所有版本历史。此操作无法撤销。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              删除
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

       <AlertDialog open={batchDeleteDialogOpen} onOpenChange={setBatchDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>确认批量删除?</AlertDialogTitle>
            <AlertDialogDescription>
              您正在尝试删除 {selectedRowKeys.length} 个软件。此操作将永久删除这些软件及其所有版本历史。此操作无法撤销。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction onClick={handleBatchDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              批量删除
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </ErrorBoundaryWrapper>
  )
}