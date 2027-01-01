'use client'

import React, { useMemo, useState } from 'react'
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Button } from '@/components/ui/button'
import { Check, Copy, Terminal } from 'lucide-react'

import rawApiData from './api-data.json'
import { Input } from '@/components/ui/input'
import { Search } from 'lucide-react'
import { PageHeader } from '@/components/PageHeader'

// 定义 API 数据类型
type QueryParam = {
  name: string
  required: boolean
  description: string
}

type ApiDoc = {
  id: string
  title: string
  method: string
  path: string
  category: string
  auth: 'public' | 'admin' | 'user' | 'cron'
  authLabel: string
  description: string
  requestHeaders: string
  requestBody: string
  responseSuccess: string
  responseError: string
  curl: string
  queryParams: QueryParam[]
  pathParams: QueryParam[]
}

// 导入自动生成的 API 数据（node scripts/generate-api-docs.mjs）
const apiData = rawApiData as ApiDoc[]

const METHOD_STYLE: Record<string, string> = {
  GET: 'bg-sky-100 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300',
  POST: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300',
  PUT: 'bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300',
  PATCH: 'bg-violet-100 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300',
  DELETE: 'bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300',
}

const AUTH_STYLE: Record<string, string> = {
  public: 'bg-muted text-muted-foreground',
  admin: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300',
  user: 'bg-cyan-100 text-cyan-700 dark:bg-cyan-500/15 dark:text-cyan-300',
  cron: 'bg-orange-100 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300',
}

export default function ApiDocsPage() {
  const [searchTerm, setSearchTerm] = useState('')
  const [category, setCategory] = useState('全部')

  const categories = useMemo(() => {
    const counts = new Map<string, number>()
    for (const api of apiData) counts.set(api.category, (counts.get(api.category) || 0) + 1)
    return [
      { name: '全部', count: apiData.length },
      ...[...counts.entries()].map(([name, count]) => ({ name, count })),
    ]
  }, [])

  const filteredApis = useMemo(() => {
    const term = searchTerm.toLowerCase()
    return apiData.filter((api) => {
      if (category !== '全部' && api.category !== category) return false
      if (!term) return true
      return (
        api.path.toLowerCase().includes(term) ||
        api.description.toLowerCase().includes(term) ||
        api.method.toLowerCase() === term
      )
    })
  }, [searchTerm, category])

  const grouped = useMemo(() => {
    const map = new Map<string, ApiDoc[]>()
    for (const api of filteredApis) {
      if (!map.has(api.category)) map.set(api.category, [])
      map.get(api.category)?.push(api)
    }
    return [...map.entries()]
  }, [filteredApis])

  return (
    <div className="space-y-6 pb-24 max-w-5xl">
      <Breadcrumb>
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink href="/admin">管理后台</BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbPage>API 文档</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      <PageHeader
        title="API 接口文档"
        description={`查看各个 API 的调用方式及数据格式，供客户端或第三方对接使用。共收录 ${apiData.length} 个接口，由 scripts/generate-api-docs.mjs 自动生成。`}
      />

      <div className="flex flex-col gap-3">
        <div className="relative max-w-md">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="搜索路径或描述..."
            className="pl-8"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {categories.map((c) => (
            <button
              key={c.name}
              onClick={() => setCategory(c.name)}
              className={`rounded-full px-3 py-1 text-xs transition-colors ${
                category === c.name
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-muted text-muted-foreground hover:bg-muted/70'
              }`}
            >
              {c.name}
              <span className="ml-1 opacity-60">{c.count}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-10 mt-6">
        {grouped.length === 0 ? (
          <div className="text-center text-muted-foreground py-12 border rounded-lg bg-muted/10">
            <p>没有找到匹配的接口</p>
          </div>
        ) : (
          grouped.map(([cat, apis]) => (
            <section key={cat} className="space-y-4">
              <div className="flex items-baseline gap-2">
                <h2 className="text-lg font-semibold">{cat}</h2>
                <span className="text-xs text-muted-foreground">{apis.length} 个接口</span>
              </div>
              {apis.map((api) => (
                <ApiDocCard key={api.id} api={api} />
              ))}
            </section>
          ))
        )}
      </div>
    </div>
  )
}

function CodeBlock({
  code,
  section,
  onCopy,
  copied,
}: {
  code: string
  section: string
  onCopy: (text: string, section: string) => void
  copied: boolean
}) {
  return (
    <div className="relative group">
      <Button
        variant="ghost"
        size="sm"
        className="absolute right-2 top-2 h-6 text-xs text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 z-10"
        onClick={() => onCopy(code, section)}
      >
        {copied ? <Check className="h-3 w-3 mr-1 text-emerald-500" /> : <Copy className="h-3 w-3 mr-1" />}
        {copied ? '已复制' : '复制'}
      </Button>
      <pre className="bg-zinc-950 text-zinc-100 p-4 rounded-lg overflow-x-auto text-xs leading-relaxed font-mono border">
        {code}
      </pre>
    </div>
  )
}

function ApiDocCard({ api }: { api: ApiDoc }) {
  const [copiedSection, setCopiedSection] = useState<string | null>(null)

  const copyToClipboard = async (text: string, section: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopiedSection(section)
      setTimeout(() => setCopiedSection(null), 2000)
    } catch (err) {
      console.error('Failed to copy text: ', err)
    }
  }

  const hasParams = api.pathParams.length > 0 || api.queryParams.length > 0

  return (
    <Card className="overflow-hidden border shadow-sm">
      <CardHeader className="bg-muted/30 border-b pb-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-lg flex items-center gap-2 font-mono">
            <Terminal className="h-5 w-5 text-muted-foreground shrink-0" />
            <span className={`px-2 py-0.5 rounded-md font-semibold text-xs ${METHOD_STYLE[api.method] || METHOD_STYLE.GET}`}>
              {api.method}
            </span>
            <span className="text-base">{api.path}</span>
          </CardTitle>
          <div className="flex items-center gap-1.5">
            <span className={`px-2 py-0.5 rounded-md text-xs ${AUTH_STYLE[api.auth] || AUTH_STYLE.public}`}>
              {api.authLabel}
            </span>
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              onClick={() => copyToClipboard(`${api.method} ${api.path}`, 'path')}
            >
              {copiedSection === 'path' ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5 text-muted-foreground" />}
            </Button>
          </div>
        </div>
        <CardDescription className="mt-2 text-sm leading-relaxed whitespace-pre-line">
          {api.description}
        </CardDescription>
      </CardHeader>
      <CardContent className="p-0">
        <Tabs defaultValue="request" className="w-full rounded-none border-b-0">
          <TabsList className="w-full justify-start rounded-none border-b h-12 bg-transparent p-0 px-4 gap-4">
            <TabsTrigger
              value="request"
              className="data-[state=active]:bg-transparent data-[state=active]:shadow-none data-[state=active]:border-b-2 data-[state=active]:border-primary rounded-none h-12 px-2"
            >
              请求
            </TabsTrigger>
            <TabsTrigger
              value="response"
              className="data-[state=active]:bg-transparent data-[state=active]:shadow-none data-[state=active]:border-b-2 data-[state=active]:border-primary rounded-none h-12 px-2"
            >
              返回结果
            </TabsTrigger>
          </TabsList>

          <TabsContent value="request" className="m-0 p-4 space-y-4 bg-card">
            {hasParams && (
              <div>
                <div className="text-sm font-medium text-muted-foreground mb-2">参数</div>
                <div className="rounded-lg border overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="bg-muted/40 text-left">
                        <th className="px-3 py-2 font-medium">位置</th>
                        <th className="px-3 py-2 font-medium">名称</th>
                        <th className="px-3 py-2 font-medium">必填</th>
                        <th className="px-3 py-2 font-medium">说明</th>
                      </tr>
                    </thead>
                    <tbody>
                      {api.pathParams.map((p) => (
                        <tr key={`p-${p.name}`} className="border-t border-border/60">
                          <td className="px-3 py-2 text-muted-foreground whitespace-nowrap">路径</td>
                          <td className="px-3 py-2 font-mono">{p.name}</td>
                          <td className="px-3 py-2 text-rose-600 dark:text-rose-400">必填</td>
                          <td className="px-3 py-2 text-muted-foreground">{p.description}</td>
                        </tr>
                      ))}
                      {api.queryParams.map((p) => (
                        <tr key={`q-${p.name}`} className="border-t border-border/60">
                          <td className="px-3 py-2 text-muted-foreground whitespace-nowrap">查询</td>
                          <td className="px-3 py-2 font-mono">{p.name}</td>
                          <td className="px-3 py-2">
                            {p.required ? (
                              <span className="text-rose-600 dark:text-rose-400">必填</span>
                            ) : (
                              <span className="text-muted-foreground">可选</span>
                            )}
                          </td>
                          <td className="px-3 py-2 text-muted-foreground">{p.description || '-'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <div>
              <div className="text-sm font-medium text-muted-foreground mb-2">请求头</div>
              <CodeBlock code={api.requestHeaders} section="headers" onCopy={copyToClipboard} copied={copiedSection === 'headers'} />
            </div>

            {api.requestBody !== '（无请求体）' && (
              <div>
                <div className="text-sm font-medium text-muted-foreground mb-2">请求体示例</div>
                <CodeBlock code={api.requestBody} section="body" onCopy={copyToClipboard} copied={copiedSection === 'body'} />
              </div>
            )}

            <div>
              <div className="text-sm font-medium text-muted-foreground mb-2">调用示例</div>
              <CodeBlock code={api.curl} section="curl" onCopy={copyToClipboard} copied={copiedSection === 'curl'} />
            </div>
          </TabsContent>

          <TabsContent value="response" className="m-0 p-4 space-y-4 bg-card">
            <div>
              <div className="flex items-center gap-2 mb-2">
                <span className="h-2 w-2 rounded-full bg-emerald-500"></span>
                <span className="text-sm font-medium">成功返回</span>
              </div>
              <CodeBlock code={api.responseSuccess} section="success" onCopy={copyToClipboard} copied={copiedSection === 'success'} />
            </div>

            <div>
              <div className="flex items-center gap-2 mb-2">
                <span className="h-2 w-2 rounded-full bg-rose-500"></span>
                <span className="text-sm font-medium">错误返回（4xx / 500）</span>
              </div>
              <CodeBlock code={api.responseError} section="error" onCopy={copyToClipboard} copied={copiedSection === 'error'} />
            </div>
          </TabsContent>
        </Tabs>
      </CardContent>
    </Card>
  )
}
