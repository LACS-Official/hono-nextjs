/**
 * LACS API 的 MCP 工具集（供本地 agent 连上来操作、管理数据）。
 *
 * 只读工具覆盖：软件与版本、公告（含草稿）、激活码状态、激活码统计、使用/连接统计、崩溃聚合。
 * 写工具分两组，均须带一次性确认令牌（lacs_request_confirmation）：
 *   - 数据管理：公告增删改、版本发布/修改/删除、软件新增与信息修改
 *   - 运营维护：批量生成卡密、标记崩溃报告处理状态
 *
 * 约定：工具返回文本型 JSON（AI 更好解析），只输出必要字段；
 * 邮箱等个人信息一律脱敏，参数值不进日志。
 */

import { and, desc, eq, gte, inArray, sql } from 'drizzle-orm'
import { z } from 'zod'
import {
  unifiedDb,
  software,
  softwareVersionHistory,
  softwareAnnouncements,
  appUsers,
  softwareUsage,
  deviceConnections,
  clientCrashReports,
} from '@/lib/unified-db-connection'
import { activationCodesDb, activationCodes } from '@/lib/activation-codes-db'
import { argsHash, issueConfirmation } from './security'

export type McpScopeName = 'read' | 'write'

export interface ToolResult {
  text: string
  isError?: boolean
}

export interface McpTool {
  name: string
  title: string
  description: string
  scope: McpScopeName
  inputSchema: Record<string, unknown>
  schema: z.ZodTypeAny
  handler: (args: any) => Promise<ToolResult>
}

const ok = (payload: unknown): ToolResult => ({
  text: JSON.stringify(payload, null, 2),
})

const fail = (message: string): ToolResult => ({
  text: message,
  isError: true,
})

function maskEmail(email?: string | null): string | null {
  if (!email) return null
  const [name, domain] = email.split('@')
  if (!domain) return '***'
  const head = name.slice(0, 2)
  return `${head}***@${domain}`
}

function daysAgo(days: number): Date {
  return new Date(Date.now() - Math.max(1, days) * 24 * 60 * 60 * 1000)
}

const DEFAULT_SOFTWARE_NAME = '玩机管家'

async function findSoftware(name?: string) {
  const target = (name || DEFAULT_SOFTWARE_NAME).trim()
  const rows = await unifiedDb
    .select()
    .from(software)
    .where(eq(software.name, target))
    .limit(1)
  return rows[0] ?? null
}

// ---------------------------------------------------------------------------
// 只读工具
// ---------------------------------------------------------------------------

const listSoftware: McpTool = {
  name: 'lacs_list_software',
  title: '列出软件',
  description: '列出 LACS 平台登记的软件及其当前版本。默认只返回启用中的软件。',
  scope: 'read',
  inputSchema: {
    type: 'object',
    properties: {
      includeInactive: {
        type: 'boolean',
        description: '是否包含已停用的软件，默认 false',
      },
    },
    additionalProperties: false,
  },
  schema: z.object({ includeInactive: z.boolean().optional() }).strict(),
  handler: async (args) => {
    const rows = await unifiedDb
      .select({
        id: software.id,
        name: software.name,
        nameEn: software.nameEn,
        currentVersion: software.currentVersion,
        category: software.category,
        isActive: software.isActive,
        updatedAt: software.updatedAt,
      })
      .from(software)
      .orderBy(software.sortOrder)
    const data = args.includeInactive ? rows : rows.filter((r) => r.isActive)
    return ok({ count: data.length, items: data })
  },
}

const getSoftware: McpTool = {
  name: 'lacs_get_software',
  title: '软件详情与版本历史',
  description: '按名称查询软件详情，并返回最近若干条版本历史（含更新日志摘要）。',
  scope: 'read',
  inputSchema: {
    type: 'object',
    properties: {
      name: { type: 'string', description: '软件名称，默认「玩机管家」' },
      versionLimit: { type: 'number', description: '返回的版本条数，1-20，默认 5' },
    },
    additionalProperties: false,
  },
  schema: z
    .object({
      name: z.string().min(1).max(255).optional(),
      versionLimit: z.number().int().min(1).max(20).optional(),
    })
    .strict(),
  handler: async (args) => {
    const target = await findSoftware(args.name)
    if (!target) return fail(`未找到软件：${args.name || DEFAULT_SOFTWARE_NAME}`)
    const limit = args.versionLimit ?? 5
    const versions = await unifiedDb
      .select({
        id: softwareVersionHistory.id,
        version: softwareVersionHistory.version,
        releaseDate: softwareVersionHistory.releaseDate,
        isStable: softwareVersionHistory.isStable,
        isBeta: softwareVersionHistory.isBeta,
        fileSize: softwareVersionHistory.fileSize,
        notes: sql<string>`left(coalesce(${softwareVersionHistory.releaseNotes}, ''), 400)`,
      })
      .from(softwareVersionHistory)
      .where(eq(softwareVersionHistory.softwareId, target.id))
      .orderBy(desc(softwareVersionHistory.releaseDate))
      .limit(limit)

    return ok({
      software: {
        id: target.id,
        name: target.name,
        currentVersion: target.currentVersion,
        description: target.description,
        isActive: target.isActive,
        viewCount: target.viewCount,
        officialWebsite: target.officialWebsite,
      },
      versions,
    })
  },
}

const latestVersion: McpTool = {
  name: 'lacs_latest_version',
  title: '最新版本',
  description: '返回软件的最新稳定版本、发布时间与下载地址。',
  scope: 'read',
  inputSchema: {
    type: 'object',
    properties: {
      name: { type: 'string', description: '软件名称，默认「玩机管家」' },
    },
    additionalProperties: false,
  },
  schema: z.object({ name: z.string().min(1).max(255).optional() }).strict(),
  handler: async (args) => {
    const target = await findSoftware(args.name)
    if (!target) return fail(`未找到软件：${args.name || DEFAULT_SOFTWARE_NAME}`)
    const rows = await unifiedDb
      .select()
      .from(softwareVersionHistory)
      .where(
        and(
          eq(softwareVersionHistory.softwareId, target.id),
          eq(softwareVersionHistory.isStable, true)
        )
      )
      .orderBy(desc(softwareVersionHistory.releaseDate))
      .limit(1)
    const latest = rows[0]
    if (!latest) return fail('该软件还没有稳定版本记录')
    return ok({
      software: target.name,
      currentVersion: target.currentVersion,
      latest: {
        version: latest.version,
        releaseDate: latest.releaseDate,
        fileSize: latest.fileSize,
        downloadLinks: latest.downloadLinks,
        notes: (latest.releaseNotes || '').slice(0, 600),
      },
    })
  },
}

const listAnnouncements: McpTool = {
  name: 'lacs_list_announcements',
  title: '软件公告',
  description: '列出软件公告（标题、类型、优先级、摘要）。默认只看已发布，可包含草稿以便管理。',
  scope: 'read',
  inputSchema: {
    type: 'object',
    properties: {
      name: { type: 'string', description: '软件名称，默认「玩机管家」' },
      limit: { type: 'number', description: '返回条数，1-20，默认 5' },
      includeUnpublished: {
        type: 'boolean',
        description: '是否包含未发布的草稿公告，默认 false',
      },
    },
    additionalProperties: false,
  },
  schema: z
    .object({
      name: z.string().min(1).max(255).optional(),
      limit: z.number().int().min(1).max(20).optional(),
      includeUnpublished: z.boolean().optional(),
    })
    .strict(),
  handler: async (args) => {
    const target = await findSoftware(args.name)
    if (!target) return fail(`未找到软件：${args.name || DEFAULT_SOFTWARE_NAME}`)
    const conditions = [eq(softwareAnnouncements.softwareId, target.id)]
    if (!args.includeUnpublished) {
      conditions.push(eq(softwareAnnouncements.isPublished, true))
    }
    const rows = await unifiedDb
      .select({
        id: softwareAnnouncements.id,
        title: softwareAnnouncements.title,
        type: softwareAnnouncements.type,
        priority: softwareAnnouncements.priority,
        version: softwareAnnouncements.version,
        isPublished: softwareAnnouncements.isPublished,
        isSticky: softwareAnnouncements.isSticky,
        publishedAt: softwareAnnouncements.publishedAt,
        expiresAt: softwareAnnouncements.expiresAt,
        excerpt: sql<string>`left(${softwareAnnouncements.content}, 300)`,
      })
      .from(softwareAnnouncements)
      .where(and(...conditions))
      .orderBy(desc(softwareAnnouncements.isSticky), desc(softwareAnnouncements.publishedAt))
      .limit(args.limit ?? 5)
    return ok({ count: rows.length, items: rows })
  },
}

const activationCodeStatus: McpTool = {
  name: 'lacs_activation_code_status',
  title: '激活码状态',
  description: '按卡密查询使用状态、有效期与绑定用户（邮箱脱敏）。只返回单条，避免被用于批量探测。',
  scope: 'read',
  inputSchema: {
    type: 'object',
    properties: {
      code: { type: 'string', description: '8 位大写字母数字卡密' },
    },
    required: ['code'],
    additionalProperties: false,
  },
  schema: z
    .object({ code: z.string().trim().min(4).max(40).regex(/^[A-Z0-9-]+$/) })
    .strict(),
  handler: async (args) => {
    const rows = await activationCodesDb
      .select()
      .from(activationCodes)
      .where(eq(activationCodes.code, args.code))
      .limit(1)
    const row = rows[0]
    if (!row) return ok({ found: false })
    let email: string | null = null
    if (row.userId) {
      try {
        const users = await unifiedDb
          .select({ email: appUsers.email })
          .from(appUsers)
          .where(eq(appUsers.id, row.userId))
          .limit(1)
        email = maskEmail(users[0]?.email)
      } catch {
        email = null
      }
    }
    return ok({
      found: true,
      code: row.code,
      isUsed: row.isUsed,
      usedAt: row.usedAt,
      expiresAt: row.expiresAt,
      expired: row.expiresAt ? new Date(row.expiresAt).getTime() < Date.now() : false,
      boundUser: email,
    })
  },
}

const activationStats: McpTool = {
  name: 'lacs_activation_stats',
  title: '激活码统计',
  description: '汇总激活码总数、已用、未用与过期未用数量。',
  scope: 'read',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  schema: z.object({}).strict(),
  handler: async () => {
    const rows = await activationCodesDb
      .select({
        total: sql<number>`count(*)::int`,
        used: sql<number>`(count(*) filter (where ${activationCodes.isUsed}))::int`,
        expiredUnused: sql<number>`(count(*) filter (where not ${activationCodes.isUsed} and ${activationCodes.expiresAt} < now()))::int`,
      })
      .from(activationCodes)
    const row = rows[0] ?? { total: 0, used: 0, expiredUnused: 0 }
    return ok({
      total: row.total,
      used: row.used,
      expiredUnused: row.expiredUnused,
      unusedValid: Math.max(0, row.total - row.used - row.expiredUnused),
    })
  },
}

const usageStats: McpTool = {
  name: 'lacs_usage_stats',
  title: '使用与设备连接统计',
  description: '按运行平台统计最近 N 天的使用设备数与连接次数。',
  scope: 'read',
  inputSchema: {
    type: 'object',
    properties: {
      days: { type: 'number', description: '统计窗口天数，1-180，默认 30' },
    },
    additionalProperties: false,
  },
  schema: z.object({ days: z.number().int().min(1).max(180).optional() }).strict(),
  handler: async (args) => {
    const since = daysAgo(args.days ?? 30)
    const usage = await unifiedDb
      .select({
        platform: sql<string>`coalesce(${softwareUsage.osPlatform}, 'unknown')`,
        devices: sql<number>`count(*)::int`,
        launches: sql<number>`coalesce(sum(${softwareUsage.used}), 0)::int`,
      })
      .from(softwareUsage)
      .where(gte(softwareUsage.usedAt, since))
      .groupBy(sql`coalesce(${softwareUsage.osPlatform}, 'unknown')`)

    const connections = await unifiedDb
      .select({
        platform: sql<string>`coalesce(${deviceConnections.osPlatform}, 'unknown')`,
        devices: sql<number>`count(*)::int`,
        links: sql<number>`coalesce(sum(${deviceConnections.linked}), 0)::int`,
      })
      .from(deviceConnections)
      .where(gte(deviceConnections.createdAt, since))
      .groupBy(sql`coalesce(${deviceConnections.osPlatform}, 'unknown')`)

    return ok({
      windowDays: args.days ?? 30,
      usageByPlatform: usage,
      connectionsByPlatform: connections,
    })
  },
}

const crashSummary: McpTool = {
  name: 'lacs_crash_summary',
  title: '崩溃聚合',
  description: '按崩溃指纹聚合最近 N 天的客户端崩溃，返回次数最多的若干组。',
  scope: 'read',
  inputSchema: {
    type: 'object',
    properties: {
      days: { type: 'number', description: '统计窗口天数，1-90，默认 7' },
      limit: { type: 'number', description: '返回组数，1-20，默认 10' },
      status: {
        type: 'string',
        enum: ['unresolved', 'investigating', 'resolved', 'ignored'],
        description: '按处理状态过滤，默认全部',
      },
    },
    additionalProperties: false,
  },
  schema: z
    .object({
      days: z.number().int().min(1).max(90).optional(),
      limit: z.number().int().min(1).max(20).optional(),
      status: z.enum(['unresolved', 'investigating', 'resolved', 'ignored']).optional(),
    })
    .strict(),
  handler: async (args) => {
    const since = daysAgo(args.days ?? 7)
    const conditions = [gte(clientCrashReports.createdAt, since)]
    if (args.status) conditions.push(eq(clientCrashReports.status, args.status))

    const rows = await unifiedDb
      .select({
        crashHash: clientCrashReports.crashHash,
        errorType: sql<string>`min(${clientCrashReports.errorType})`,
        message: sql<string>`left(min(${clientCrashReports.errorMessage}), 200)`,
        versions: sql<string>`string_agg(distinct ${clientCrashReports.appVersion}, ', ')`,
        platforms: sql<string>`string_agg(distinct ${clientCrashReports.osName}, ', ')`,
        occurrences: sql<number>`count(*)::int`,
        lastSeenAt: sql<string>`max(${clientCrashReports.createdAt})`,
      })
      .from(clientCrashReports)
      .where(and(...conditions))
      .groupBy(clientCrashReports.crashHash)
      .orderBy(desc(sql`count(*)`))
      .limit(args.limit ?? 10)

    return ok({ windowDays: args.days ?? 7, groups: rows })
  },
}

// ---------------------------------------------------------------------------
// 写工具（需 write scope + 一次性确认令牌）
// ---------------------------------------------------------------------------

const confirmTokenProperty = {
  type: 'string',
  description:
    '写操作必需。先调用 lacs_request_confirmation 拿到 token，2 分钟内有效且只能用一次。',
}

function generateCode(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'
  let out = ''
  // 用 Web Crypto 级别的随机源，避免 Math.random 可预测
  const bytes = new Uint8Array(12)
  globalThis.crypto.getRandomValues(bytes)
  for (let i = 0; i < 8; i += 1) {
    out += chars[bytes[i] % chars.length]
  }
  return out
}

const createActivationCodes: McpTool = {
  name: 'lacs_create_activation_codes',
  title: '批量生成激活码',
  description:
    '生成指定数量的 8 位激活码并入库。必须携带 confirmToken；单次最多 50 个，有效期最多 3650 天。',
  scope: 'write',
  inputSchema: {
    type: 'object',
    properties: {
      count: { type: 'number', description: '生成数量，1-50' },
      expirationDays: { type: 'number', description: '有效期天数，1-3650，默认 365' },
      confirmToken: confirmTokenProperty,
    },
    required: ['count', 'confirmToken'],
    additionalProperties: false,
  },
  schema: z
    .object({
      count: z.number().int().min(1).max(50),
      expirationDays: z.number().int().min(1).max(3650).optional(),
      // schema 层允许缺省：申请确认令牌时同一份参数会被校验一次（此时还没有 token），
      // 是否携带有效令牌由路由层的 consumeConfirmation 决定（缺省即拒绝）。
      confirmToken: z.string().min(10).max(128).optional(),
    })
    .strict(),
  handler: async (args) => {
    const days = args.expirationDays ?? 365
    const expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000)

    // 冲突重试：唯一约束冲突时换码重试，最多 5 次
    const created: string[] = []
    for (let attempt = 0; attempt < 5 && created.length < args.count; attempt += 1) {
      const batch: string[] = []
      const existing = new Set<string>()
      while (batch.length < args.count - created.length) {
        const code = generateCode()
        if (existing.has(code)) continue
        existing.add(code)
        batch.push(code)
      }
      try {
        const inserted = await activationCodesDb
          .insert(activationCodes)
          .values(
            batch.map((code) => ({
              code,
              expiresAt,
              metadata: { source: 'mcp', createdBy: 'mcp-write-key' },
            }))
          )
          .onConflictDoNothing({ target: activationCodes.code })
          .returning({ code: activationCodes.code })
        created.push(...inserted.map((row) => row.code))
      } catch (error) {
        return fail(`写入激活码失败：${(error as Error).message}`)
      }
    }

    if (created.length === 0) return fail('生成失败：连续冲突，请重试')

    return ok({
      created: created.length,
      requested: args.count,
      expirationDays: days,
      expiresAt,
      codes: created,
      warning: '卡密只在此处返回一次，请立即妥善保存。',
    })
  },
}

const setCrashStatus: McpTool = {
  name: 'lacs_set_crash_status',
  title: '标记崩溃处理状态',
  description: '按崩溃指纹批量更新处理状态。必须携带 confirmToken；单次最多 20 个指纹。',
  scope: 'write',
  inputSchema: {
    type: 'object',
    properties: {
      crashHashes: {
        type: 'array',
        items: { type: 'string' },
        description: '崩溃指纹（crashHash）数组，1-20 个',
      },
      status: {
        type: 'string',
        enum: ['unresolved', 'investigating', 'resolved', 'ignored'],
        description: '目标状态',
      },
      confirmToken: confirmTokenProperty,
    },
    required: ['crashHashes', 'status', 'confirmToken'],
    additionalProperties: false,
  },
  schema: z
    .object({
      crashHashes: z.array(z.string().min(8).max(64)).min(1).max(20),
      status: z.enum(['unresolved', 'investigating', 'resolved', 'ignored']),
      confirmToken: z.string().min(10).max(128).optional(),
    })
    .strict(),
  handler: async (args) => {
    const rows = await unifiedDb
      .update(clientCrashReports)
      .set({ status: args.status })
      .where(inArray(clientCrashReports.crashHash, args.crashHashes))
      .returning({ id: clientCrashReports.id, crashHash: clientCrashReports.crashHash })
    return ok({
      updated: rows.length,
      status: args.status,
      crashHashes: Array.from(new Set(rows.map((r) => r.crashHash))),
    })
  },
}

// ---------------------------------------------------------------------------
// 数据管理写工具（需 write scope + 一次性确认令牌）
// ---------------------------------------------------------------------------

const announcementType = z.enum(['general', 'update', 'security', 'maintenance'])
const announcementPriority = z.enum(['low', 'normal', 'high', 'urgent'])

const createAnnouncement: McpTool = {
  name: 'lacs_create_announcement',
  title: '发布公告',
  description:
    '为软件创建一条公告（可直接发布或存草稿）。必须携带 confirmToken；内容上限 20000 字。',
  scope: 'write',
  inputSchema: {
    type: 'object',
    properties: {
      name: { type: 'string', description: '软件名称，默认「玩机管家」' },
      title: { type: 'string', description: '公告标题，1-500 字' },
      content: { type: 'string', description: '公告正文，支持 Markdown' },
      titleEn: { type: 'string', description: '英文标题（可选）' },
      contentEn: { type: 'string', description: '英文正文（可选）' },
      type: {
        type: 'string',
        enum: ['general', 'update', 'security', 'maintenance'],
        description: '公告类型，默认 general',
      },
      priority: {
        type: 'string',
        enum: ['low', 'normal', 'high', 'urgent'],
        description: '优先级，默认 normal',
      },
      version: { type: 'string', description: '关联版本号（可选）' },
      isPublished: { type: 'boolean', description: '是否立即发布，默认 true' },
      isSticky: { type: 'boolean', description: '是否置顶，默认 false' },
      expiresAt: { type: 'string', description: '过期时间 ISO 8601（可选，留空不过期）' },
      confirmToken: confirmTokenProperty,
    },
    required: ['title', 'content', 'confirmToken'],
    additionalProperties: false,
  },
  schema: z
    .object({
      name: z.string().min(1).max(255).optional(),
      title: z.string().min(1).max(500),
      content: z.string().min(1).max(20000),
      titleEn: z.string().max(500).optional(),
      contentEn: z.string().max(20000).optional(),
      type: announcementType.optional(),
      priority: announcementPriority.optional(),
      version: z.string().max(50).optional(),
      isPublished: z.boolean().optional(),
      isSticky: z.boolean().optional(),
      expiresAt: z.string().min(1).optional(),
      confirmToken: z.string().min(10).max(128).optional(),
    })
    .strict(),
  handler: async (args) => {
    const target = await findSoftware(args.name)
    if (!target) return fail(`未找到软件：${args.name || DEFAULT_SOFTWARE_NAME}`)
    let expiresAt: Date | null = null
    if (args.expiresAt) {
      expiresAt = new Date(args.expiresAt)
      if (Number.isNaN(expiresAt.getTime())) return fail('expiresAt 不是合法的 ISO 时间')
    }
    const rows = await unifiedDb
      .insert(softwareAnnouncements)
      .values({
        softwareId: target.id,
        title: args.title,
        titleEn: args.titleEn ?? null,
        content: args.content,
        contentEn: args.contentEn ?? null,
        type: args.type ?? 'general',
        priority: args.priority ?? 'normal',
        version: args.version ?? null,
        isPublished: args.isPublished ?? true,
        isSticky: args.isSticky ?? false,
        expiresAt,
      })
      .returning({
        id: softwareAnnouncements.id,
        title: softwareAnnouncements.title,
        isPublished: softwareAnnouncements.isPublished,
        publishedAt: softwareAnnouncements.publishedAt,
      })
    return ok({ created: rows[0], software: target.name })
  },
}

const updateAnnouncement: McpTool = {
  name: 'lacs_update_announcement',
  title: '修改公告',
  description:
    '按 id 修改公告字段（标题/内容/发布状态/置顶/过期时间等），只更新传入的字段。必须携带 confirmToken。',
  scope: 'write',
  inputSchema: {
    type: 'object',
    properties: {
      id: { type: 'number', description: '公告 id' },
      title: { type: 'string', description: '新标题（可选）' },
      content: { type: 'string', description: '新正文（可选）' },
      titleEn: { type: 'string', description: '新英文标题（可选）' },
      contentEn: { type: 'string', description: '新英文正文（可选）' },
      type: {
        type: 'string',
        enum: ['general', 'update', 'security', 'maintenance'],
        description: '公告类型（可选）',
      },
      priority: {
        type: 'string',
        enum: ['low', 'normal', 'high', 'urgent'],
        description: '优先级（可选）',
      },
      version: { type: 'string', description: '关联版本号（可选）' },
      isPublished: { type: 'boolean', description: '发布 / 下线（可选）' },
      isSticky: { type: 'boolean', description: '置顶开关（可选）' },
      expiresAt: {
        type: 'string',
        description: '过期时间 ISO 8601；传空字符串表示清除过期时间',
      },
      confirmToken: confirmTokenProperty,
    },
    required: ['id', 'confirmToken'],
    additionalProperties: false,
  },
  schema: z
    .object({
      id: z.number().int().positive(),
      title: z.string().min(1).max(500).optional(),
      content: z.string().min(1).max(20000).optional(),
      titleEn: z.string().max(500).optional(),
      contentEn: z.string().max(20000).optional(),
      type: announcementType.optional(),
      priority: announcementPriority.optional(),
      version: z.string().max(50).optional(),
      isPublished: z.boolean().optional(),
      isSticky: z.boolean().optional(),
      expiresAt: z.string().optional(),
      confirmToken: z.string().min(10).max(128).optional(),
    })
    .strict(),
  handler: async (args) => {
    const set: Record<string, unknown> = { updatedAt: new Date() }
    for (const key of [
      'title',
      'content',
      'titleEn',
      'contentEn',
      'type',
      'priority',
      'version',
      'isPublished',
      'isSticky',
    ] as const) {
      if (args[key] !== undefined) set[key] = args[key]
    }
    if (args.expiresAt !== undefined) {
      if (args.expiresAt === '') {
        set.expiresAt = null
      } else {
        const d = new Date(args.expiresAt)
        if (Number.isNaN(d.getTime())) return fail('expiresAt 不是合法的 ISO 时间')
        set.expiresAt = d
      }
    }
    const rows = await unifiedDb
      .update(softwareAnnouncements)
      .set(set)
      .where(eq(softwareAnnouncements.id, args.id))
      .returning({
        id: softwareAnnouncements.id,
        title: softwareAnnouncements.title,
        isPublished: softwareAnnouncements.isPublished,
        isSticky: softwareAnnouncements.isSticky,
        expiresAt: softwareAnnouncements.expiresAt,
      })
    if (rows.length === 0) return fail(`未找到公告 id=${args.id}`)
    return ok({ updated: rows[0] })
  },
}

const deleteAnnouncement: McpTool = {
  name: 'lacs_delete_announcement',
  title: '删除公告',
  description: '按 id 删除单条公告，不可恢复。必须携带 confirmToken。',
  scope: 'write',
  inputSchema: {
    type: 'object',
    properties: {
      id: { type: 'number', description: '公告 id' },
      confirmToken: confirmTokenProperty,
    },
    required: ['id', 'confirmToken'],
    additionalProperties: false,
  },
  schema: z
    .object({
      id: z.number().int().positive(),
      confirmToken: z.string().min(10).max(128).optional(),
    })
    .strict(),
  handler: async (args) => {
    const rows = await unifiedDb
      .delete(softwareAnnouncements)
      .where(eq(softwareAnnouncements.id, args.id))
      .returning({ id: softwareAnnouncements.id, title: softwareAnnouncements.title })
    if (rows.length === 0) return fail(`未找到公告 id=${args.id}`)
    return ok({ deleted: rows[0] })
  },
}

const downloadLinksSchema = z
  .object({
    official: z.string().max(1000).optional(),
    quark: z.string().max(1000).optional(),
    pan123: z.string().max(1000).optional(),
    baidu: z.string().max(1000).optional(),
    thunder: z.string().max(1000).optional(),
    thunderPan: z.string().max(1000).optional(),
    backup: z.array(z.string().max(1000)).max(5).optional(),
  })
  .strict()

const createVersion: McpTool = {
  name: 'lacs_create_version',
  title: '发布版本',
  description:
    '为软件新增一条版本记录（更新日志、下载链接、稳定/测试标记），可同步更新软件当前版本号。必须携带 confirmToken。',
  scope: 'write',
  inputSchema: {
    type: 'object',
    properties: {
      name: { type: 'string', description: '软件名称，默认「玩机管家」' },
      version: { type: 'string', description: '版本号，如 1.5.8' },
      releaseNotes: { type: 'string', description: '中文更新日志（可选）' },
      releaseNotesEn: { type: 'string', description: '英文更新日志（可选）' },
      releaseDate: { type: 'string', description: '发布日期 ISO 8601，默认当前时间' },
      downloadLinks: {
        type: 'object',
        description: '下载链接集合：official / quark / pan123 / baidu / thunder / thunderPan / backup[]',
        additionalProperties: true,
      },
      fileSize: { type: 'string', description: '文件大小文本，如 32.5 MB' },
      fileSizeBytes: { type: 'number', description: '文件大小字节数（可选）' },
      fileHash: { type: 'string', description: '文件哈希（可选）' },
      isStable: { type: 'boolean', description: '是否稳定版，默认 true' },
      isBeta: { type: 'boolean', description: '是否 Beta，默认 false' },
      isPrerelease: { type: 'boolean', description: '是否预发布，默认 false' },
      versionType: {
        type: 'string',
        enum: ['release', 'beta', 'alpha', 'rc'],
        description: '版本类型，默认 release',
      },
      setCurrentVersion: {
        type: 'boolean',
        description: '是否同时把软件当前版本号更新为该版本，默认 false',
      },
      confirmToken: confirmTokenProperty,
    },
    required: ['version', 'confirmToken'],
    additionalProperties: false,
  },
  schema: z
    .object({
      name: z.string().min(1).max(255).optional(),
      version: z.string().min(1).max(50),
      releaseNotes: z.string().max(20000).optional(),
      releaseNotesEn: z.string().max(20000).optional(),
      releaseDate: z.string().min(1).optional(),
      downloadLinks: downloadLinksSchema.optional(),
      fileSize: z.string().max(50).optional(),
      fileSizeBytes: z.number().int().min(0).optional(),
      fileHash: z.string().max(128).optional(),
      isStable: z.boolean().optional(),
      isBeta: z.boolean().optional(),
      isPrerelease: z.boolean().optional(),
      versionType: z.enum(['release', 'beta', 'alpha', 'rc']).optional(),
      setCurrentVersion: z.boolean().optional(),
      confirmToken: z.string().min(10).max(128).optional(),
    })
    .strict(),
  handler: async (args) => {
    const target = await findSoftware(args.name)
    if (!target) return fail(`未找到软件：${args.name || DEFAULT_SOFTWARE_NAME}`)
    let releaseDate = new Date()
    if (args.releaseDate) {
      releaseDate = new Date(args.releaseDate)
      if (Number.isNaN(releaseDate.getTime())) return fail('releaseDate 不是合法的 ISO 时间')
    }
    const rows = await unifiedDb
      .insert(softwareVersionHistory)
      .values({
        softwareId: target.id,
        version: args.version,
        releaseDate,
        releaseNotes: args.releaseNotes ?? null,
        releaseNotesEn: args.releaseNotesEn ?? null,
        downloadLinks: args.downloadLinks ?? undefined,
        fileSize: args.fileSize ?? null,
        fileSizeBytes: args.fileSizeBytes ?? null,
        fileHash: args.fileHash ?? null,
        isStable: args.isStable ?? true,
        isBeta: args.isBeta ?? false,
        isPrerelease: args.isPrerelease ?? false,
        versionType: args.versionType ?? 'release',
      })
      .returning({
        id: softwareVersionHistory.id,
        version: softwareVersionHistory.version,
        releaseDate: softwareVersionHistory.releaseDate,
        isStable: softwareVersionHistory.isStable,
      })
    let currentVersion: string | null = null
    if (args.setCurrentVersion) {
      const updated = await unifiedDb
        .update(software)
        .set({ currentVersion: args.version, updatedAt: new Date() })
        .where(eq(software.id, target.id))
        .returning({ currentVersion: software.currentVersion })
      currentVersion = updated[0]?.currentVersion ?? null
    }
    return ok({ created: rows[0], software: target.name, currentVersion })
  },
}

const updateVersion: McpTool = {
  name: 'lacs_update_version',
  title: '修改版本',
  description:
    '按版本记录 id 修改字段（更新日志、下载链接、稳定标记等），只更新传入的字段。必须携带 confirmToken。',
  scope: 'write',
  inputSchema: {
    type: 'object',
    properties: {
      id: { type: 'number', description: '版本记录 id（见 lacs_get_software 的 versions[].id）' },
      releaseNotes: { type: 'string', description: '中文更新日志（可选）' },
      releaseNotesEn: { type: 'string', description: '英文更新日志（可选）' },
      downloadLinks: {
        type: 'object',
        description: '下载链接集合（整体覆盖）',
        additionalProperties: true,
      },
      fileSize: { type: 'string', description: '文件大小文本（可选）' },
      fileSizeBytes: { type: 'number', description: '文件大小字节数（可选）' },
      fileHash: { type: 'string', description: '文件哈希（可选）' },
      isStable: { type: 'boolean', description: '稳定版标记（可选）' },
      isBeta: { type: 'boolean', description: 'Beta 标记（可选）' },
      isPrerelease: { type: 'boolean', description: '预发布标记（可选）' },
      versionType: {
        type: 'string',
        enum: ['release', 'beta', 'alpha', 'rc'],
        description: '版本类型（可选）',
      },
      confirmToken: confirmTokenProperty,
    },
    required: ['id', 'confirmToken'],
    additionalProperties: false,
  },
  schema: z
    .object({
      id: z.number().int().positive(),
      releaseNotes: z.string().max(20000).optional(),
      releaseNotesEn: z.string().max(20000).optional(),
      downloadLinks: downloadLinksSchema.optional(),
      fileSize: z.string().max(50).optional(),
      fileSizeBytes: z.number().int().min(0).optional(),
      fileHash: z.string().max(128).optional(),
      isStable: z.boolean().optional(),
      isBeta: z.boolean().optional(),
      isPrerelease: z.boolean().optional(),
      versionType: z.enum(['release', 'beta', 'alpha', 'rc']).optional(),
      confirmToken: z.string().min(10).max(128).optional(),
    })
    .strict(),
  handler: async (args) => {
    const set: Record<string, unknown> = { updatedAt: new Date() }
    for (const key of [
      'releaseNotes',
      'releaseNotesEn',
      'downloadLinks',
      'fileSize',
      'fileSizeBytes',
      'fileHash',
      'isStable',
      'isBeta',
      'isPrerelease',
      'versionType',
    ] as const) {
      if (args[key] !== undefined) set[key] = args[key]
    }
    const rows = await unifiedDb
      .update(softwareVersionHistory)
      .set(set)
      .where(eq(softwareVersionHistory.id, args.id))
      .returning({
        id: softwareVersionHistory.id,
        version: softwareVersionHistory.version,
        isStable: softwareVersionHistory.isStable,
      })
    if (rows.length === 0) return fail(`未找到版本记录 id=${args.id}`)
    return ok({ updated: rows[0] })
  },
}

const deleteVersion: McpTool = {
  name: 'lacs_delete_version',
  title: '删除版本',
  description: '按版本记录 id 删除单条版本，不可恢复。必须携带 confirmToken。',
  scope: 'write',
  inputSchema: {
    type: 'object',
    properties: {
      id: { type: 'number', description: '版本记录 id' },
      confirmToken: confirmTokenProperty,
    },
    required: ['id', 'confirmToken'],
    additionalProperties: false,
  },
  schema: z
    .object({
      id: z.number().int().positive(),
      confirmToken: z.string().min(10).max(128).optional(),
    })
    .strict(),
  handler: async (args) => {
    const rows = await unifiedDb
      .delete(softwareVersionHistory)
      .where(eq(softwareVersionHistory.id, args.id))
      .returning({ id: softwareVersionHistory.id, version: softwareVersionHistory.version })
    if (rows.length === 0) return fail(`未找到版本记录 id=${args.id}`)
    return ok({ deleted: rows[0] })
  },
}

const createSoftware: McpTool = {
  name: 'lacs_create_software',
  title: '新增软件',
  description:
    '新增一个软件条目（名称唯一，重复会被拒绝）。可同时设置分类、标签、当前版本、官网、文件格式等。必须携带 confirmToken。',
  scope: 'write',
  inputSchema: {
    type: 'object',
    properties: {
      name: { type: 'string', description: '软件名称（唯一，1-255 字）' },
      nameEn: { type: 'string', description: '英文名称（可选）' },
      description: { type: 'string', description: '软件简介（可选）' },
      descriptionEn: { type: 'string', description: '英文简介（可选）' },
      currentVersion: { type: 'string', description: '当前版本号，默认 1.0.0' },
      officialWebsite: { type: 'string', description: '官网地址（可选）' },
      category: { type: 'string', description: '分类，如 Root工具 / 刷机工具（可选）' },
      tags: { type: 'array', items: { type: 'string' }, description: '标签数组（可选）' },
      isActive: { type: 'boolean', description: '是否启用，默认 true' },
      sortOrder: { type: 'number', description: '排序值（可选）' },
      logoUrl: { type: 'string', description: 'Logo 链接（可选）' },
      openname: { type: 'string', description: '启动文件名/命令（可选）' },
      filetype: { type: 'string', description: '包格式类型，如 apk / exe（可选）' },
      confirmToken: confirmTokenProperty,
    },
    required: ['name', 'confirmToken'],
    additionalProperties: false,
  },
  schema: z
    .object({
      name: z.string().trim().min(1).max(255),
      nameEn: z.string().max(255).optional(),
      description: z.string().max(5000).optional(),
      descriptionEn: z.string().max(5000).optional(),
      currentVersion: z.string().max(50).optional(),
      officialWebsite: z.string().max(1000).optional(),
      category: z.string().max(100).optional(),
      tags: z.array(z.string().max(50)).max(20).optional(),
      isActive: z.boolean().optional(),
      sortOrder: z.number().int().optional(),
      logoUrl: z.string().max(1000).optional(),
      openname: z.string().max(255).optional(),
      filetype: z.string().max(50).optional(),
      confirmToken: z.string().min(10).max(128).optional(),
    })
    .strict(),
  handler: async (args) => {
    // 先查重，给出明确提示（唯一约束在 DB 层仍兜底）
    const dup = await unifiedDb
      .select({ id: software.id, name: software.name })
      .from(software)
      .where(eq(software.name, args.name.trim()))
      .limit(1)
    if (dup.length > 0) return fail(`软件已存在：${args.name}（id=${dup[0].id}）`)

    try {
      const rows = await unifiedDb
        .insert(software)
        .values({
          name: args.name.trim(),
          nameEn: args.nameEn ?? null,
          description: args.description ?? null,
          descriptionEn: args.descriptionEn ?? null,
          currentVersion: args.currentVersion ?? '1.0.0',
          officialWebsite: args.officialWebsite ?? null,
          category: args.category ?? null,
          tags: args.tags ?? null,
          isActive: args.isActive ?? true,
          sortOrder: args.sortOrder ?? 0,
          logoUrl: args.logoUrl ?? null,
          openname: args.openname ?? null,
          filetype: args.filetype ?? null,
        })
        .returning({
          id: software.id,
          name: software.name,
          currentVersion: software.currentVersion,
          isActive: software.isActive,
        })
      return ok({ created: rows[0] })
    } catch (error) {
      return fail(`新增软件失败：${(error as Error).message}`)
    }
  },
}

const updateSoftware: McpTool = {
  name: 'lacs_update_software',
  title: '修改软件信息',
  description:
    '按软件名定位并更新描述、官网、分类、当前版本、启用状态等基础信息，只更新传入的字段。必须携带 confirmToken。',
  scope: 'write',
  inputSchema: {
    type: 'object',
    properties: {
      name: { type: 'string', description: '软件名称（定位用）' },
      nameEn: { type: 'string', description: '英文名（可选）' },
      description: { type: 'string', description: '软件简介（可选）' },
      descriptionEn: { type: 'string', description: '英文简介（可选）' },
      currentVersion: { type: 'string', description: '当前版本号（可选）' },
      officialWebsite: { type: 'string', description: '官网地址（可选）' },
      category: { type: 'string', description: '分类（可选）' },
      tags: { type: 'array', items: { type: 'string' }, description: '标签数组（可选）' },
      isActive: { type: 'boolean', description: '启用 / 停用（可选）' },
      sortOrder: { type: 'number', description: '排序值（可选）' },
      logoUrl: { type: 'string', description: 'Logo 链接（可选）' },
      openname: { type: 'string', description: '启动文件名/命令（可选）' },
      filetype: { type: 'string', description: '包格式类型（可选）' },
      confirmToken: confirmTokenProperty,
    },
    required: ['name', 'confirmToken'],
    additionalProperties: false,
  },
  schema: z
    .object({
      name: z.string().min(1).max(255),
      nameEn: z.string().max(255).optional(),
      description: z.string().max(5000).optional(),
      descriptionEn: z.string().max(5000).optional(),
      currentVersion: z.string().max(50).optional(),
      officialWebsite: z.string().max(1000).optional(),
      category: z.string().max(100).optional(),
      tags: z.array(z.string().max(50)).max(20).optional(),
      isActive: z.boolean().optional(),
      sortOrder: z.number().int().optional(),
      logoUrl: z.string().max(1000).optional(),
      openname: z.string().max(255).optional(),
      filetype: z.string().max(50).optional(),
      confirmToken: z.string().min(10).max(128).optional(),
    })
    .strict(),
  handler: async (args) => {
    const target = await findSoftware(args.name)
    if (!target) return fail(`未找到软件：${args.name}`)
    const set: Record<string, unknown> = { updatedAt: new Date() }
    for (const key of [
      'nameEn',
      'description',
      'descriptionEn',
      'currentVersion',
      'officialWebsite',
      'category',
      'tags',
      'isActive',
      'sortOrder',
      'logoUrl',
      'openname',
      'filetype',
    ] as const) {
      if (args[key] !== undefined) set[key] = args[key]
    }
    const rows = await unifiedDb
      .update(software)
      .set(set)
      .where(eq(software.id, target.id))
      .returning({ id: software.id, name: software.name, currentVersion: software.currentVersion })
    return ok({ updated: rows[0] })
  },
}

// ---------------------------------------------------------------------------
// 确认令牌工具（read scope，但只对写工具生效）
// ---------------------------------------------------------------------------

const requestConfirmation: McpTool = {
  name: 'lacs_request_confirmation',
  title: '申请写操作确认令牌',
  description:
    '为一次写操作申请 2 分钟有效、单次可用的 confirmToken。令牌与工具名和参数绑定，参数变化后需重新申请。',
  scope: 'read',
  inputSchema: {
    type: 'object',
    properties: {
      tool: {
        type: 'string',
        enum: [
          'lacs_create_announcement',
          'lacs_update_announcement',
          'lacs_delete_announcement',
          'lacs_create_version',
          'lacs_update_version',
          'lacs_delete_version',
          'lacs_create_software',
          'lacs_update_software',
          'lacs_create_activation_codes',
          'lacs_set_crash_status',
        ],
        description: '要执行的写工具名',
      },
      args: {
        type: 'object',
        description: '即将传给该工具的参数（不含 confirmToken）',
        additionalProperties: true,
      },
    },
    required: ['tool', 'args'],
    additionalProperties: false,
  },
  schema: z
    .object({
      tool: z.enum([
        'lacs_create_announcement',
        'lacs_update_announcement',
        'lacs_delete_announcement',
        'lacs_create_version',
        'lacs_update_version',
        'lacs_delete_version',
        'lacs_create_software',
        'lacs_update_software',
        'lacs_create_activation_codes',
        'lacs_set_crash_status',
      ]),
      args: z.record(z.string(), z.unknown()),
    })
    .strict(),
  handler: async (args) => {
    const issuer = WRITE_TOOLS[args.tool]
    if (!issuer) return fail(`不是允许申请确认的写工具：${args.tool}`)
    const parsed = issuer.schema.safeParse(args.args)
    if (!parsed.success) {
      return fail(`参数校验失败：${parsed.error.issues.map((i) => i.message).join('; ')}`)
    }
    const { token, expiresAt } = issueConfirmation(args.tool, args.args)
    return ok({
      confirmToken: token,
      expiresAt: new Date(expiresAt).toISOString(),
      tool: args.tool,
      argsHash: argsHash(args.args),
      note: '请把 confirmToken 作为参数传给该写工具，2 分钟内有效且只能使用一次。',
    })
  },
}

export const WRITE_TOOLS: Record<string, McpTool> = {
  [createAnnouncement.name]: createAnnouncement,
  [updateAnnouncement.name]: updateAnnouncement,
  [deleteAnnouncement.name]: deleteAnnouncement,
  [createVersion.name]: createVersion,
  [updateVersion.name]: updateVersion,
  [deleteVersion.name]: deleteVersion,
  [createSoftware.name]: createSoftware,
  [updateSoftware.name]: updateSoftware,
  [createActivationCodes.name]: createActivationCodes,
  [setCrashStatus.name]: setCrashStatus,
}

export const MCP_TOOLS: McpTool[] = [
  listSoftware,
  getSoftware,
  latestVersion,
  listAnnouncements,
  activationCodeStatus,
  activationStats,
  usageStats,
  crashSummary,
  requestConfirmation,
  createAnnouncement,
  updateAnnouncement,
  deleteAnnouncement,
  createVersion,
  updateVersion,
  deleteVersion,
  createSoftware,
  updateSoftware,
  createActivationCodes,
  setCrashStatus,
]

export function findTool(name: string): McpTool | undefined {
  return MCP_TOOLS.find((tool) => tool.name === name)
}

/** 生成 tools/list 需要的描述（不含 zod schema） */
export function describeTools() {
  return MCP_TOOLS.map((tool) => ({
    name: tool.name,
    title: tool.title,
    description: tool.description,
    inputSchema: tool.inputSchema,
    annotations: {
      readOnlyHint: tool.scope === 'read',
      destructiveHint: tool.scope === 'write',
      idempotentHint: false,
    },
  }))
}
