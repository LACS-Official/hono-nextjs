'use client'

import { useState, useEffect } from 'react'
import {
  Contact,
  Users,
  Globe,
  FolderKanban,
  Plus,
  Edit,
  Trash2,
  RefreshCw,
  ExternalLink,
  Loader2,
  AppWindow,
  Newspaper,
  Sparkles
} from 'lucide-react'
import { useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import * as z from "zod"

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
import { Switch } from "@/components/ui/switch"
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
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { PageHeader } from '@/components/PageHeader'

// 类型定义
interface ContactInfo {
  id: number
  title: string
  description: string
  info: string
  action: string
  analyticsEvent: string
  createdAt: string
  updatedAt: string
}

interface GroupChat {
  id: number
  name: string
  limit: string
  groupNumber: string
  qrcode: string
  joinLink: string
  analyticsEvent: string
  createdAt: string
  updatedAt: string
}

interface MediaPlatform {
  id: number
  name: string
  logo: string
  account: string
  accountId: string
  qrcode: string
  qrcodeTitle: string
  qrcodeDesc: string
  link: string
  analyticsEvent: string
  createdAt: string
  updatedAt: string
}

interface Project {
  id: number
  category: string
  categoryName: string
  title: string
  description: string
  platform: string
  updateDate: string
  link: string
  icon: string
  background?: string
  pLanguage: string[]
  createdAt: string
  updatedAt: string
}

interface SubSite {
  id: number
  name: string
  domain: string
  description: string
  logo: string
  isShowInAboutUs: boolean
  isActive: boolean
}

interface NewsArticle {
  id: number
  title: string
  digest: string
  cover: string
  url: string
  date: string
  top: number
  source: string
  createdAt: string
  updatedAt: string
}

// Zod Schemas
const contactSchema = z.object({
  title: z.string().min(1, "请输入标题"),
  description: z.string().min(1, "请输入描述"),
  info: z.string().min(1, "请输入联系信息"),
  action: z.string().url("请输入有效的 URL").or(z.string().min(1, "请输入链接")),
  analyticsEvent: z.string().optional(),
})

const groupSchema = z.object({
  name: z.string().min(1, "请输入群名称"),
  limit: z.string().min(1, "请输入人数限制"),
  groupNumber: z.string().min(1, "请输入群号"),
  qrcode: z.string().optional(),
  joinLink: z.string().url("请输入有效的 URL").or(z.string().min(1, "请输入链接")),
  analyticsEvent: z.string().optional(),
})

const mediaSchema = z.object({
  name: z.string().min(1, "请输入平台名称"),
  logo: z.string().optional(),
  account: z.string().min(1, "请输入账号名称"),
  accountId: z.string().min(1, "请输入账号ID"),
  qrcode: z.string().optional(),
  qrcodeTitle: z.string().optional(),
  qrcodeDesc: z.string().optional(),
  link: z.string().url("请输入有效的 URL").or(z.string().min(1, "请输入链接")),
  analyticsEvent: z.string().optional(),
})

const projectSchema = z.object({
  category: z.string().min(1, "请输入分类标识"),
  categoryName: z.string().min(1, "请输入分类名称"),
  title: z.string().min(1, "请输入项目标题"),
  description: z.string().min(1, "请输入项目描述"),
  platform: z.string().min(1, "请输入适用平台"),
  updateDate: z.string().min(1, "请选择更新日期"),
  link: z.string().url("请输入有效的 URL").or(z.string().min(1, "请输入链接")),
  icon: z.string().optional(),
  background: z.string().optional(),
  pLanguage: z.string().min(1, "请输入编程语言 (以逗号分隔)"),
})

const newsSchema = z.object({
  title: z.string().min(1, "请输入动态标题"),
  digest: z.string().optional(),
  cover: z.string().optional(),
  url: z.string().url("请输入有效的文章链接").or(z.string().min(1, "请输入文章链接")),
  date: z.string().min(1, "请选择发布日期"),
  source: z.string().optional(),
  top: z.boolean().optional(),
})

export default function InfoManagementPage() {
  const { toast } = useToast()
  const [activeTab, setActiveTab] = useState('contact')
  
  // 核心状态
  const [contactData, setContactData] = useState<ContactInfo[]>([])
  const [groupChatData, setGroupChatData] = useState<GroupChat[]>([])
  const [mediaPlatformData, setMediaPlatformData] = useState<MediaPlatform[]>([])
  const [projectData, setProjectData] = useState<Project[]>([])
  const [subsiteData, setSubsiteData] = useState<SubSite[]>([])
  const [newsData, setNewsData] = useState<NewsArticle[]>([])

  const [loading, setLoading] = useState({
    contact: false,
    group: false,
    media: false,
    project: false,
    subsite: false,
    news: false
  })

  // 弹窗状态
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<{ type: string; id: number | string } | null>(null)
  
  const [editModalOpen, setEditModalOpen] = useState(false)
  const [editingItem, setEditingItem] = useState<{ type: string; data: any } | null>(null)
  const [submitting, setSubmitting] = useState(false)

  // 表单初始化
  const contactForm = useForm<z.infer<typeof contactSchema>>({
    resolver: zodResolver(contactSchema) as any,
    defaultValues: { title: '', description: '', info: '', action: '', analyticsEvent: '' }
  })
  const groupForm = useForm<z.infer<typeof groupSchema>>({
    resolver: zodResolver(groupSchema) as any,
    defaultValues: { name: '', limit: '', groupNumber: '', qrcode: '', joinLink: '', analyticsEvent: '' }
  })
  const mediaForm = useForm<z.infer<typeof mediaSchema>>({
    resolver: zodResolver(mediaSchema) as any,
    defaultValues: { name: '', logo: '', account: '', accountId: '', qrcode: '', qrcodeTitle: '', qrcodeDesc: '', link: '', analyticsEvent: '' }
  })
  const projectForm = useForm<z.infer<typeof projectSchema>>({
    resolver: zodResolver(projectSchema) as any,
    defaultValues: { category: '', categoryName: '', title: '', description: '', platform: '', updateDate: '', link: '', icon: '', background: '', pLanguage: '' }
  })
  const newsForm = useForm<z.infer<typeof newsSchema>>({
    resolver: zodResolver(newsSchema) as any,
    defaultValues: { title: '', digest: '', cover: '', url: '', date: '', source: '微信公众号', top: false }
  })

  // 公众号文章链接解析（自动填充标题/摘要/封面等）
  const [parseUrl, setParseUrl] = useState('')
  const [parsing, setParsing] = useState(false)

  const handleParseArticle = async () => {
    const link = parseUrl.trim()
    if (!link) {
      toast({ variant: 'destructive', title: '解析失败', description: '请输入公众号文章链接后再解析' })
      return
    }
    setParsing(true)
    try {
      const res = await fetch('/api/info-management/news/parse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: link }),
      })
      const result = await res.json()
      if (result?.success && result?.data) {
        const d = result.data
        newsForm.reset({
          title: d.title || '',
          digest: d.digest || '',
          cover: d.cover || '',
          url: d.url || link,
          date: d.date || '',
          source: d.source || '微信公众号',
          top: false,
        })
        if (!d.date) {
          const t = new Date()
          newsForm.setValue('date', `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`)
        }
        toast({
          title: '解析成功',
          description: result.warning
            ? `字段已回填${result.aiUsed ? '（AI 提炼摘要）' : ''}。注意：${result.warning}`
            : `字段已回填${result.aiUsed ? '（AI 提炼摘要）' : ''}，请确认后保存`,
        })
      } else {
        toast({ variant: 'destructive', title: '解析失败', description: result?.error || '未知错误，请稍后重试' })
      }
    } catch (err: any) {
      toast({ variant: 'destructive', title: '解析失败', description: err?.message || '请求异常，请稍后重试' })
    } finally {
      setParsing(false)
    }
  }

  // ==================== 数据获取 ====================
  const fetchContactData = async () => {
    setLoading(prev => ({ ...prev, contact: true }))
    try {
      const response = await fetch('/api/info-management/contact-info')
      const result = await response.json()
      if (result.success) setContactData(result.data)
    } catch (error) {
      console.error('获取联系方式失败:', error)
    } finally {
      setLoading(prev => ({ ...prev, contact: false }))
    }
  }

  const fetchGroupChatData = async () => {
    setLoading(prev => ({ ...prev, group: true }))
    try {
      const response = await fetch('/api/info-management/group-chats')
      const result = await response.json()
      if (result.success) setGroupChatData(result.data)
    } catch (error) {
      console.error('获取群聊信息失败:', error)
    } finally {
      setLoading(prev => ({ ...prev, group: false }))
    }
  }

  const fetchMediaPlatformData = async () => {
    setLoading(prev => ({ ...prev, media: true }))
    try {
      const response = await fetch('/api/info-management/media-platforms')
      const result = await response.json()
      if (result.success) setMediaPlatformData(result.data)
    } catch (error) {
      console.error('获取媒体平台失败:', error)
    } finally {
      setLoading(prev => ({ ...prev, media: false }))
    }
  }

  const fetchProjectData = async () => {
    setLoading(prev => ({ ...prev, project: true }))
    try {
      const response = await fetch('/api/info-management/projects')
      const result = await response.json()
      if (result.success) setProjectData(result.data)
    } catch (error) {
      console.error('获取项目信息失败:', error)
    } finally {
      setLoading(prev => ({ ...prev, project: false }))
    }
  }

  const fetchSubsiteData = async () => {
    setLoading(prev => ({ ...prev, subsite: true }))
    try {
      const response = await fetch('/api/info-management/sub-sites')
      const result = await response.json()
      if (result.success) setSubsiteData(result.data)
    } catch (error) {
      console.error('获取分站列表失败:', error)
    } finally {
      setLoading(prev => ({ ...prev, subsite: false }))
    }
  }

  const fetchNewsData = async () => {
    setLoading(prev => ({ ...prev, news: true }))
    try {
      const response = await fetch('/api/info-management/news')
      const result = await response.json()
      if (result.success) setNewsData(result.data)
    } catch (error) {
      console.error('获取动态列表失败:', error)
    } finally {
      setLoading(prev => ({ ...prev, news: false }))
    }
  }

  // 初始化加载
  useEffect(() => {
    if (activeTab === 'contact') fetchContactData()
    else if (activeTab === 'group') fetchGroupChatData()
    else if (activeTab === 'media') fetchMediaPlatformData()
    else if (activeTab === 'project') fetchProjectData()
    else if (activeTab === 'subsite') fetchSubsiteData()
    else if (activeTab === 'news') fetchNewsData()
  }, [activeTab])

  // ==================== 操作处理 ====================
  const handleToggleSubsite = async (id: number, currentStat: boolean) => {
    try {
      const response = await fetch(`/api/info-management/sub-sites/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isShowInAboutUs: !currentStat })
      })
      const result = await response.json()
      if (result.success) {
        toast({ title: "状态修改成功" })
        fetchSubsiteData()
      } else {
        toast({ variant: "destructive", title: "状态修改失败", description: result.error })
      }
    } catch (error) {
      toast({ variant: "destructive", title: "请求失败", description: "服务端异常" })
    }
  }

  const handleEdit = (type: string, data: any) => {
    setEditingItem({ type, data })
    if (type === 'contact') {
      contactForm.reset({ ...data })
    } else if (type === 'group') {
      groupForm.reset({ ...data })
    } else if (type === 'media') {
      mediaForm.reset({ ...data })
    } else if (type === 'project') {
      projectForm.reset({
        ...data,
        pLanguage: Array.isArray(data.pLanguage) ? data.pLanguage.join(', ') : data.pLanguage
      })
    } else if (type === 'news') {
      newsForm.reset({ ...data, top: !!data.top })
      setParseUrl(data?.url || '')
    }
    setEditModalOpen(true)
  }

  const handleAddNew = (type: string) => {
    setEditingItem({ type, data: null })
    if (type === 'contact') contactForm.reset({ title: '', description: '', info: '', action: '', analyticsEvent: '' })
    else if (type === 'group') groupForm.reset({ name: '', limit: '', groupNumber: '', qrcode: '', joinLink: '', analyticsEvent: '' })
    else if (type === 'media') mediaForm.reset({ name: '', logo: '', account: '', accountId: '', qrcode: '', qrcodeTitle: '', qrcodeDesc: '', link: '', analyticsEvent: '' })
    else if (type === 'project') projectForm.reset({ category: '', categoryName: '', title: '', description: '', platform: '', updateDate: '', link: '', icon: '', background: '', pLanguage: '' })
    else if (type === 'news') { newsForm.reset({ title: '', digest: '', cover: '', url: '', date: '', source: '微信公众号', top: false }); setParseUrl('') }
    setEditModalOpen(true)
  }

  const onSave = async (values: any) => {
    if (!editingItem) return
    setSubmitting(true)
    try {
      const { type, data } = editingItem
      const isEdit = !!data
      
      let url = ''
      if (type === 'contact') url = '/api/info-management/contact-info'
      else if (type === 'group') url = '/api/info-management/group-chats'
      else if (type === 'media') url = '/api/info-management/media-platforms'
      else if (type === 'project') url = '/api/info-management/projects'
      else if (type === 'news') url = '/api/info-management/news'

      const finalUrl = isEdit ? `${url}/${data.id}` : url
      const method = isEdit ? 'PUT' : 'POST'

      // 特殊处理项目语言
      if (type === 'project') {
        values.pLanguage = values.pLanguage.split(',').map((s: string) => s.trim()).filter(Boolean)
      }

      const response = await fetch(finalUrl, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(values)
      })

      const result = await response.json()
      if (result.success) {
        toast({ title: isEdit ? "修改成功" : "添加成功" })
        setEditModalOpen(false)
        if (type === 'contact') fetchContactData()
        else if (type === 'group') fetchGroupChatData()
        else if (type === 'media') fetchMediaPlatformData()
        else if (type === 'project') fetchProjectData()
        else if (type === 'news') fetchNewsData()
      } else {
        toast({ variant: "destructive", title: "保存失败", description: result.error })
      }
    } catch (error) {
      toast({ variant: "destructive", title: "请求失败", description: "发生了一些错误" })
    } finally {
      setSubmitting(false)
    }
  }

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return
    const { type, id } = deleteTarget
    try {
      let url = ''
      if (type === 'contact') url = `/api/info-management/contact-info/${id}`
      else if (type === 'group') url = `/api/info-management/group-chats/${id}`
      else if (type === 'media') url = `/api/info-management/media-platforms/${id}`
      else if (type === 'project') url = `/api/info-management/projects/${id}`
      else if (type === 'news') url = `/api/info-management/news/${id}`

      const response = await fetch(url, { method: 'DELETE' })
      const result = await response.json()
      if (result.success) {
        toast({ title: "删除成功" })
        if (type === 'contact') fetchContactData()
        else if (type === 'group') fetchGroupChatData()
        else if (type === 'media') fetchMediaPlatformData()
        else if (type === 'project') fetchProjectData()
        else if (type === 'news') fetchNewsData()
      }
    } catch (error) {
      toast({ variant: "destructive", title: "删除失败" })
    } finally {
      setDeleteDialogOpen(false)
      setDeleteTarget(null)
    }
  }

  return (
    <div className="space-y-6 pb-24">
      <Breadcrumb>
        <BreadcrumbList>
          <BreadcrumbItem><BreadcrumbLink href="/admin">管理后台</BreadcrumbLink></BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem><BreadcrumbPage>信息管理中心</BreadcrumbPage></BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      <PageHeader
        title="前台内容"
        description="管理关于页展示的联系方式、群聊、媒体平台、项目信息与官网动态"
        actions={
          <a href="/aboutus" target="_blank" rel="noreferrer">
            <Button variant="outline" size="sm" className="text-xs">
              <ExternalLink className="h-3.5 w-3.5 mr-1.5" />
              查看前台公开展示页
            </Button>
          </a>
        }
      />

      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-6">
        <TabsList className="grid w-full grid-cols-6">
          <TabsTrigger value="contact"><Contact className="h-4 w-4 mr-2" />联系方式</TabsTrigger>
          <TabsTrigger value="group"><Users className="h-4 w-4 mr-2" />群聊信息</TabsTrigger>
          <TabsTrigger value="media"><Globe className="h-4 w-4 mr-2" />媒体平台</TabsTrigger>
          <TabsTrigger value="project"><FolderKanban className="h-4 w-4 mr-2" />项目信息</TabsTrigger>
          <TabsTrigger value="subsite"><AppWindow className="h-4 w-4 mr-2" />分站展示</TabsTrigger>
          <TabsTrigger value="news"><Newspaper className="h-4 w-4 mr-2" />动态管理</TabsTrigger>
        </TabsList>

        {/* 渲染内容 */}
        {['contact', 'group', 'media', 'project', 'subsite', 'news'].map(tab => (
          <TabsContent key={tab} value={tab} className="space-y-4">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between">
                <div>
                  <CardTitle>{tab === 'contact' ? '联系方式' : tab === 'group' ? '群聊' : tab === 'media' ? '媒体' : tab === 'project' ? '项目' : tab === 'news' ? '动态' : '分站'}管理</CardTitle>
                </div>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" onClick={() => {
                    if (tab === 'contact') fetchContactData()
                    else if (tab === 'group') fetchGroupChatData()
                    else if (tab === 'media') fetchMediaPlatformData()
                    else if (tab === 'project') fetchProjectData()
                    else if (tab === 'subsite') fetchSubsiteData()
                    else if (tab === 'news') fetchNewsData()
                  }}>
                    <RefreshCw className={`h-4 w-4 ${loading[tab as keyof typeof loading] ? 'animate-spin' : ''}`} />
                  </Button>
                  {tab !== 'subsite' && <Button size="sm" onClick={() => handleAddNew(tab)}><Plus className="h-4 w-4 mr-1" />新增</Button>}
                </div>
              </CardHeader>
              <CardContent>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>ID</TableHead>
                      <TableHead>{tab === 'project' ? '项目标题' : tab === 'contact' ? '标题' : '名称'}</TableHead>
                      <TableHead>{tab === 'project' ? '分类' : tab === 'subsite' ? '网址域名' : tab === 'news' ? '摘要' : '描述/信息'}</TableHead>
                      <TableHead>{tab === 'subsite' ? '是否展示' : tab === 'news' ? '日期/状态' : '更多信息'}</TableHead>
                      <TableHead>{tab === 'subsite' ? '' : '操作'}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {loading[tab as keyof typeof loading] ? (
                      <TableRow><TableCell colSpan={5} className="text-center py-10"><Loader2 className="h-8 w-8 animate-spin mx-auto text-muted-foreground" /></TableCell></TableRow>
                    ) : (tab === 'contact' ? contactData : tab === 'group' ? groupChatData : tab === 'media' ? mediaPlatformData : tab === 'project' ? projectData : tab === 'news' ? newsData : subsiteData).length === 0 ? (
                      <TableRow><TableCell colSpan={5} className="text-center py-10 text-muted-foreground">暂无数据</TableCell></TableRow>
                    ) : (tab === 'contact' ? contactData : tab === 'group' ? groupChatData : tab === 'media' ? mediaPlatformData : tab === 'project' ? projectData : tab === 'news' ? newsData : subsiteData).map((item: any) => (
                      <TableRow key={item.id}>
                        <TableCell>{item.id}</TableCell>
                        <TableCell className="font-medium">{item.title || item.name}</TableCell>
                        <TableCell className="max-w-[300px] truncate">{item.description || item.account || item.limit || item.domain || item.digest}</TableCell>
                        <TableCell>
                          {tab === 'contact' && <span>{item.info}</span>}
                          {tab === 'group' && <span>{item.groupNumber}</span>}
                          {tab === 'media' && <span>{item.accountId}</span>}
                          {tab === 'project' && <div className="flex flex-wrap gap-1">{item.pLanguage?.map((l: string, i: number) => <Badge key={i} variant="outline">{l}</Badge>)}</div>}
                          {tab === 'subsite' && <div onClick={(e) => e.stopPropagation()}><Switch checked={item.isShowInAboutUs} onCheckedChange={() => handleToggleSubsite(item.id, item.isShowInAboutUs)} /></div>}
                          {tab === 'news' && (
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-xs">{item.date}</span>
                              {item.top === 1 && <Badge>置顶</Badge>}
                            </div>
                          )}
                        </TableCell>
                        <TableCell>
                          {tab !== 'subsite' && (
                          <div className="flex gap-2">
                            <Button variant="ghost" size="sm" onClick={() => handleEdit(tab, item)}><Edit className="h-4 w-4" /></Button>
                            <Button variant="ghost" size="sm" onClick={() => {
                              setDeleteTarget({ type: tab, id: item.id })
                              setDeleteDialogOpen(true)
                            }}><Trash2 className="h-4 w-4 text-red-500" /></Button>
                          </div>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </TabsContent>
        ))}
      </Tabs>

      {/* 编辑/新增弹窗 */}
      <Dialog open={editModalOpen} onOpenChange={setEditModalOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingItem?.data ? '编辑' : '新增'}{editingItem?.type === 'contact' ? '联系方式' : editingItem?.type === 'group' ? '群聊' : editingItem?.type === 'media' ? '媒体平台' : editingItem?.type === 'news' ? '动态' : '项目'}</DialogTitle>
          </DialogHeader>
          
          {editingItem?.type === 'contact' && (
            <Form {...contactForm}>
              <form onSubmit={contactForm.handleSubmit(onSave)} className="space-y-4">
                <FormField control={contactForm.control} name="title" render={({ field }) => (
                  <FormItem><FormLabel>标题</FormLabel><FormControl><Input {...field} /></FormControl><FormMessage /></FormItem>
                )} />
                <FormField control={contactForm.control} name="description" render={({ field }) => (
                  <FormItem><FormLabel>描述</FormLabel><FormControl><Textarea {...field} /></FormControl><FormMessage /></FormItem>
                )} />
                <FormField control={contactForm.control} name="info" render={({ field }) => (
                  <FormItem><FormLabel>联系信息</FormLabel><FormControl><Input {...field} /></FormControl><FormMessage /></FormItem>
                )} />
                <FormField control={contactForm.control} name="action" render={({ field }) => (
                  <FormItem><FormLabel>动作链接</FormLabel><FormControl><Input {...field} /></FormControl><FormMessage /></FormItem>
                )} />
                <Button type="submit" disabled={submitting} className="w-full">{submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}保存</Button>
              </form>
            </Form>
          )}

          {editingItem?.type === 'group' && (
            <Form {...groupForm}>
              <form onSubmit={groupForm.handleSubmit(onSave)} className="space-y-4">
                <FormField control={groupForm.control} name="name" render={({ field }) => (
                  <FormItem><FormLabel>群名称</FormLabel><FormControl><Input {...field} /></FormControl><FormMessage /></FormItem>
                )} />
                <FormField control={groupForm.control} name="groupNumber" render={({ field }) => (
                  <FormItem><FormLabel>群号</FormLabel><FormControl><Input {...field} /></FormControl><FormMessage /></FormItem>
                )} />
                <FormField control={groupForm.control} name="limit" render={({ field }) => (
                  <FormItem><FormLabel>人数限制</FormLabel><FormControl><Input {...field} /></FormControl><FormMessage /></FormItem>
                )} />
                <FormField control={groupForm.control} name="joinLink" render={({ field }) => (
                  <FormItem><FormLabel>加入链接</FormLabel><FormControl><Input {...field} /></FormControl><FormMessage /></FormItem>
                )} />
                <FormField control={groupForm.control} name="qrcode" render={({ field }) => (
                  <FormItem><FormLabel>二维码 URL</FormLabel><FormControl><Input {...field} /></FormControl><FormMessage /></FormItem>
                )} />
                <Button type="submit" disabled={submitting} className="w-full">{submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}保存</Button>
              </form>
            </Form>
          )}

          {editingItem?.type === 'media' && (
            <Form {...mediaForm}>
              <form onSubmit={mediaForm.handleSubmit(onSave)} className="space-y-4">
                <FormField control={mediaForm.control} name="name" render={({ field }) => (
                  <FormItem><FormLabel>平台名称</FormLabel><FormControl><Input {...field} /></FormControl><FormMessage /></FormItem>
                )} />
                <FormField control={mediaForm.control} name="account" render={({ field }) => (
                  <FormItem><FormLabel>账号名称</FormLabel><FormControl><Input {...field} /></FormControl><FormMessage /></FormItem>
                )} />
                <FormField control={mediaForm.control} name="accountId" render={({ field }) => (
                  <FormItem><FormLabel>账号 ID</FormLabel><FormControl><Input {...field} /></FormControl><FormMessage /></FormItem>
                )} />
                <FormField control={mediaForm.control} name="link" render={({ field }) => (
                  <FormItem><FormLabel>链接</FormLabel><FormControl><Input {...field} /></FormControl><FormMessage /></FormItem>
                )} />
                <FormField control={mediaForm.control} name="logo" render={({ field }) => (
                  <FormItem><FormLabel>Logo URL</FormLabel><FormControl><Input {...field} /></FormControl><FormMessage /></FormItem>
                )} />
                <Button type="submit" disabled={submitting} className="w-full">{submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}保存</Button>
              </form>
            </Form>
          )}

          {editingItem?.type === 'project' && (
            <Form {...projectForm}>
              <form onSubmit={projectForm.handleSubmit(onSave)} className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <FormField control={projectForm.control} name="title" render={({ field }) => (
                    <FormItem><FormLabel>项目标题</FormLabel><FormControl><Input {...field} /></FormControl><FormMessage /></FormItem>
                  )} />
                  <FormField control={projectForm.control} name="platform" render={({ field }) => (
                    <FormItem><FormLabel>适用平台</FormLabel><FormControl><Input {...field} /></FormControl><FormMessage /></FormItem>
                  )} />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <FormField control={projectForm.control} name="category" render={({ field }) => (
                    <FormItem><FormLabel>分类标识</FormLabel><FormControl><Input {...field} /></FormControl><FormMessage /></FormItem>
                  )} />
                  <FormField control={projectForm.control} name="categoryName" render={({ field }) => (
                    <FormItem><FormLabel>分类名称</FormLabel><FormControl><Input {...field} /></FormControl><FormMessage /></FormItem>
                  )} />
                </div>
                <FormField control={projectForm.control} name="description" render={({ field }) => (
                  <FormItem><FormLabel>项目描述</FormLabel><FormControl><Textarea {...field} /></FormControl><FormMessage /></FormItem>
                )} />
                <FormField control={projectForm.control} name="pLanguage" render={({ field }) => (
                  <FormItem><FormLabel>编程语言 (逗号分隔)</FormLabel><FormControl><Input {...field} placeholder="React, TypeScript, Hono" /></FormControl><FormMessage /></FormItem>
                )} />
                <div className="grid grid-cols-2 gap-4">
                  <FormField control={projectForm.control} name="link" render={({ field }) => (
                    <FormItem><FormLabel>项目链接</FormLabel><FormControl><Input {...field} /></FormControl><FormMessage /></FormItem>
                  )} />
                  <FormField control={projectForm.control} name="updateDate" render={({ field }) => (
                    <FormItem>
                      <div className="flex items-center justify-between">
                        <FormLabel>更新日期</FormLabel>
                        <Button 
                          type="button" 
                          variant="link" 
                          className="h-auto p-0 text-xs text-primary hover:underline"
                          onClick={() => {
                            const d = new Date()
                            const year = d.getFullYear()
                            const month = String(d.getMonth() + 1).padStart(2, '0')
                            const day = String(d.getDate()).padStart(2, '0')
                            projectForm.setValue('updateDate', `${year}-${month}-${day}`)
                          }}
                        >
                          使用今天
                        </Button>
                      </div>
                      <FormControl>
                        <Input type="date" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <FormField control={projectForm.control} name="icon" render={({ field }) => (
                    <FormItem><FormLabel>软件图标 URL</FormLabel><FormControl><Input {...field} /></FormControl><FormMessage /></FormItem>
                  )} />
                  <FormField control={projectForm.control} name="background" render={({ field }) => (
                    <FormItem><FormLabel>主背景图 URL</FormLabel><FormControl><Input {...field} /></FormControl><FormMessage /></FormItem>
                  )} />
                </div>
                <Button type="submit" disabled={submitting} className="w-full">{submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}保存</Button>
              </form>
            </Form>
          )}
          {editingItem?.type === 'news' && (
            <Form {...newsForm}>
              <form onSubmit={newsForm.handleSubmit(onSave)} className="space-y-4">
                {/* 公众号文章链接解析：自动填充下方字段 */}
                <div className="rounded-lg border bg-muted/30 p-3 space-y-2">
                  <Label className="text-sm">从链接解析</Label>
                  <div className="flex gap-2">
                    <Input
                      value={parseUrl}
                      onChange={(e) => setParseUrl(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          handleParseArticle()
                        }
                      }}
                      placeholder="粘贴公众号文章链接，如 https://mp.weixin.qq.com/s/..."
                      autoComplete="off"
                    />
                    <Button type="button" variant="outline" onClick={handleParseArticle} disabled={parsing} className="shrink-0">
                      {parsing ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <Sparkles className="h-4 w-4 mr-1.5" />}
                      解析
                    </Button>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    解析后自动填充标题、摘要、封面与日期；摘要提炼由 AI 完成（可在「系统设置 → 集成服务 → AI 服务」配置）。解析失败时会给出具体原因，可改手动填写。
                  </p>
                </div>
                <FormField control={newsForm.control} name="title" render={({ field }) => (
                  <FormItem><FormLabel>动态标题</FormLabel><FormControl><Input {...field} /></FormControl><FormMessage /></FormItem>
                )} />
                <FormField control={newsForm.control} name="digest" render={({ field }) => (
                  <FormItem><FormLabel>摘要</FormLabel><FormControl><Textarea {...field} /></FormControl><FormMessage /></FormItem>
                )} />
                <FormField control={newsForm.control} name="cover" render={({ field }) => (
                  <FormItem><FormLabel>封面图 URL</FormLabel><FormControl><Input {...field} placeholder="微信公众号文章的封面地址" /></FormControl><FormMessage /></FormItem>
                )} />
                <FormField control={newsForm.control} name="url" render={({ field }) => (
                  <FormItem><FormLabel>文章链接</FormLabel><FormControl><Input {...field} placeholder="https://mp.weixin.qq.com/s/..." /></FormControl><FormMessage /></FormItem>
                )} />
                <div className="grid grid-cols-2 gap-4">
                  <FormField control={newsForm.control} name="date" render={({ field }) => (
                    <FormItem>
                      <div className="flex items-center justify-between">
                        <FormLabel>发布日期</FormLabel>
                        <Button
                          type="button"
                          variant="link"
                          className="h-auto p-0 text-xs text-primary hover:underline"
                          onClick={() => {
                            const d = new Date()
                            const year = d.getFullYear()
                            const month = String(d.getMonth() + 1).padStart(2, '0')
                            const day = String(d.getDate()).padStart(2, '0')
                            newsForm.setValue('date', `${year}-${month}-${day}`)
                          }}
                        >
                          使用今天
                        </Button>
                      </div>
                      <FormControl>
                        <Input type="date" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                  <FormField control={newsForm.control} name="source" render={({ field }) => (
                    <FormItem><FormLabel>来源</FormLabel><FormControl><Input {...field} /></FormControl><FormMessage /></FormItem>
                  )} />
                </div>
                <FormField control={newsForm.control} name="top" render={({ field }) => (
                  <FormItem className="flex items-center justify-between rounded-lg border p-3">
                    <div>
                      <FormLabel>置顶展示</FormLabel>
                      <p className="text-xs text-muted-foreground">开启后该动态将排在首页轮播与列表最前</p>
                    </div>
                    <FormControl>
                      <Switch checked={!!field.value} onCheckedChange={field.onChange} />
                    </FormControl>
                  </FormItem>
                )} />
                <Button type="submit" disabled={submitting} className="w-full">{submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}保存</Button>
              </form>
            </Form>
          )}
        </DialogContent>
      </Dialog>

      {/* 删除确认 */}
      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>确认删除</AlertDialogTitle>
            <AlertDialogDescription>确定要删除这条信息吗？此操作无法撤销。</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction onClick={handleConfirmDelete} className="bg-red-600 hover:bg-red-700">删除</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
