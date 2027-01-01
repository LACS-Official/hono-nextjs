#!/usr/bin/env node
/**
 * 生成管理后台「API 接口文档」数据：app/admin/api-docs/api-data.json
 *
 * 数据来源：
 * 1. 自动扫描 app/api 与 app/app 下全部 route.ts，提取
 *    方法 / 路径 / 鉴权方式 / 查询参数 / 路径参数 / 注释描述；
 * 2. OVERRIDES 内为人工核对的描述与请求/响应示例，优先于自动提取。
 *
 * 运行：node scripts/generate-api-docs.mjs（生成后需重新构建部署才会在后台生效）
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const OUT = path.join(ROOT, 'app/admin/api-docs/api-data.json')

const HTTP_METHODS = ['GET', 'POST', 'PUT', 'DELETE', 'PATCH']

const CATEGORY_RULES = [
  [/^\/app\//, '软件开放接口'],
  [/^\/api\/app\//, '客户端账号接口'],
  [/^\/api\/auth\//, '认证与账户'],
  [/^\/api\/activation/, '激活码'],
  [/^\/api\/admt/, '客户端统计'],
  [/^\/api\/user-behavior/, '用户行为统计'],
  [/^\/api\/websites/, '网站管理'],
  [/^\/api\/info-management/, '信息管理'],
  [/^\/api\/donors/, '捐赠名单'],
  [/^\/api\/login-logs/, '登录日志'],
  [/^\/api\/system-settings/, '系统设置'],
  [/^\/api\/admin\//, '后台运维'],
  [/^\/api\/cron\//, '定时任务'],
  [/^\/api\/mcp/, 'MCP'],
  [/^\/api\//, '工具与其他'],
]

function categorize(p) {
  for (const [re, name] of CATEGORY_RULES) if (re.test(p)) return name
  return '工具与其他'
}

function detectAuth(src) {
  if (/verifyCronAuth/.test(src)) return 'cron'
  if (/isAuthorizedAdmin/.test(src)) return 'admin'
  if (/validateApiKeyWithExpiration|authenticateRequest/.test(src)) return 'admin'
  return 'public'
}

function extractQueryParams(src) {
  const params = new Map()
  const re = /searchParams\.get\(\s*'([^']+)'\s*\)/g
  let m
  while ((m = re.exec(src))) {
    if (!params.has(m[1])) params.set(m[1], { name: m[1], required: false, description: '' })
  }
  return [...params.values()]
}

function extractPathParams(p) {
  const out = []
  const re = /\[([a-zA-Z]+)\]/g
  let m
  while ((m = re.exec(p))) out.push({ name: m[1], required: true, description: '路径参数' })
  return out
}

/** 提取方法定义上方的连续 // 注释或最近的块注释作为描述 */
function extractCommentDescription(src, methodName) {
  const idx = src.search(new RegExp(`export\\s+(async\\s+function\\s+|const\\s+)${methodName}\\b`))
  if (idx < 0) return ''
  const before = src.slice(Math.max(0, idx - 900), idx)
  const lines = before.split(/\r?\n/)
  const collected = []
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i].trim()
    if (!line) { if (collected.length) break; continue }
    if (line.startsWith('//')) {
      const text = line.replace(/^\/\/\s*/, '')
      if (text && !/^(eslint|@ts)/.test(text)) collected.unshift(text)
      continue
    }
    if (line.endsWith('*/')) {
      // 块注释：向上找开头
      const block = [line.replace(/\*\/$/, '').replace(/^\*\s*/, '')]
      let j = i - 1
      for (; j >= 0; j--) {
        const l = lines[j].trim()
        if (l.startsWith('/**')) { block.unshift(l.replace('/**', '').trim()); break }
        block.unshift(l.replace(/^\*+\s*/, ''))
        if (i - j > 25) break
      }
      if (j >= 0) {
        const text = block.filter(Boolean).join(' ').trim()
        if (text) return text
      }
      break
    }
    break
  }
  return collected.join(' ').trim()
}

/** 文件顶部 JSDoc */
function extractFileDescription(src) {
  const m = src.match(/\/\*\*([\s\S]{0,600}?)\*\//)
  if (!m) return ''
  return m[1]
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*\*\s?/, '').trim())
    .filter((l) => l && !/^@/.test(l))
    .join(' ')
    .trim()
}

function collectRouteFiles(dir) {
  const out = []
  const walk = (d) => {
    for (const name of fs.readdirSync(d)) {
      const full = path.join(d, name)
      const st = fs.statSync(full)
      if (st.isDirectory()) walk(full)
      else if (name === 'route.ts') out.push(full)
    }
  }
  walk(dir)
  return out
}

const AUTH_LABEL = {
  public: '公开',
  admin: '管理员登录态',
  user: '登录用户会话',
  cron: 'CRON 密钥',
}

function defaultHeaders(method, auth) {
  const lines = []
  if (auth === 'cron') {
    lines.push('Authorization: Bearer <CRON_SECRET>')
    lines.push('# 或 URL 参数 ?token=<CRON_SECRET>')
  } else if (auth === 'admin') {
    lines.push('Cookie: <管理员登录会话 Cookie>')
    lines.push('# 从浏览器登录后台后自动携带，接口不支持跨站直接调用')
  } else if (auth === 'user') {
    lines.push('Cookie: <登录会话 Cookie>')
    lines.push('# 浏览器登录后自动携带')
  }
  if (method !== 'GET') lines.push('Content-Type: application/json')
  return lines.join('\n') || '（无需特殊请求头）'
}

/** 在方法函数体切片内检测鉴权方式（避免同文件不同方法鉴权不同导致误标） */
function methodSlice(src, method) {
  const starts = []
  for (const m of HTTP_METHODS) {
    const idx = src.search(new RegExp(`export\\s+(async\\s+function\\s+|const\\s+)${m}\\b`))
    if (idx >= 0) starts.push(idx)
  }
  starts.sort((a, b) => a - b)
  const idx = src.search(new RegExp(`export\\s+(async\\s+function\\s+|const\\s+)${method}\\b`))
  if (idx < 0) return src
  const next = starts.find((s) => s > idx)
  return src.slice(idx, next ?? undefined)
}

function detectAuthInSlice(src, routePath) {
  if (/verifyCronAuth\s*\(/.test(src)) return 'cron'
  if (/isAuthorizedAdmin\s*\(/.test(src)) return 'admin'
  if (/authenticateRequest\s*\(|validateApiKeyWithExpiration\s*\(/.test(src)) return 'user'
  // 兜底：后台运维与定时任务目录下的接口在文件级辅助函数里做鉴权，方法体内看不到
  if (/^\/api\/admin\//.test(routePath)) return 'admin'
  if (/^\/api\/cron\//.test(routePath)) return 'cron'
  return 'public'
}

/* ------------------------------------------------------------------ */
/* 人工核对的关键接口示例（key: `METHOD 路径`，路径段用 [id] 形式）        */
/* ------------------------------------------------------------------ */
const OVERRIDES = {
  'GET /app/software': {
    description:
      '软件列表。支持分页、关键字、分类、标签筛选与排序；返回每个软件的当前版本与更新时间（取最新稳定版本发布日期）。',
    queryParams: [
      { name: 'page', required: false, description: '页码，默认 1' },
      { name: 'limit', required: false, description: '每页数量，默认 20' },
      { name: 'search', required: false, description: '关键字，匹配名称与描述' },
      { name: 'category', required: false, description: '分类筛选' },
      { name: 'tags', required: false, description: '标签筛选，逗号分隔' },
      { name: 'active', required: false, description: '"true" 仅返回启用中的软件' },
      { name: 'sortBy', required: false, description: '排序字段：sortOrder（默认）/ name / createdAt / updatedAt / viewCount / id' },
      { name: 'sortOrder', required: false, description: 'asc（默认）/ desc' },
    ],
    responseSuccess: `{
  "success": true,
  "data": {
    "software": [
      {
        "id": 1,
        "name": "示例软件",
        "nameEn": "demo",
        "description": "软件描述",
        "category": "工具",
        "tags": ["demo"],
        "currentVersion": "1.2.0",
        "updatedAt": "2027-01-01T00:00:00.000Z",
        "createdAt": "2026-06-01T00:00:00.000Z",
        "viewCount": 1024,
        "isActive": true
      }
    ],
    "pagination": { "page": 1, "limit": 20, "total": 23 }
  }
}`,
    curl: 'curl -sS "https://<域名>/app/software?page=1&limit=20&active=true&sortBy=updatedAt&sortOrder=desc"',
  },
  'GET /app/software/id/[id]': {
    description:
      '按 ID 获取软件详情。访问会把 viewCount 加一（不影响更新时间）。返回当前版本 ID、直链下载地址与动态下载地址。',
    responseSuccess: `{
  "success": true,
  "data": {
    "id": 1,
    "name": "示例软件",
    "currentVersion": "1.2.0",
    "viewCount": 1025,
    "currentVersionId": 88,
    "latestDownloadUrl": "https://...",
    "dynamicDownloadUrl": "https://..."
  }
}`,
    curl: 'curl -sS "https://<域名>/app/software/id/1"',
  },
  'GET /app/software/[name]': {
    description: '按名称获取软件详情，附带最新公告。返回内容同按 ID 查询，另含 latestAnnouncements。',
    curl: 'curl -sS "https://<域名>/app/software/示例软件"',
  },
  'GET /app/software/id/[id]/versions': {
    description: '获取指定软件的版本历史列表（含预发布标记、下载地址、更新说明）。',
    queryParams: [{ name: '（无必填）', required: false, description: '可选分页参数，详见源码' }],
    responseSuccess: `{
  "success": true,
  "data": {
    "versions": [
      { "id": 88, "version": "1.2.0", "isStable": true, "releaseDate": "2027-01-01T00:00:00.000Z", "downloadUrl": "https://...", "changelog": "..." }
    ]
  }
}`,
    curl: 'curl -sS "https://<域名>/app/software/id/1/versions"',
  },
  'GET /app/software/id/[id]/download': {
    description: '获取指定软件指定版本（默认最新稳定版）的下载地址；命中直链时 302 跳转，否则返回 JSON 含 downloadUrl。',
    curl: 'curl -sSL -o /dev/null -w "%{http_code}" "https://<域名>/app/software/id/1/download"',
  },
  'GET /app/software/ranking': {
    description: '软件排行（按访问量）。默认返回 JSON，format=json 可强制 JSON 格式。',
    queryParams: [
      { name: 'page', required: false, description: '页码，默认 1' },
      { name: 'limit', required: false, description: '每页数量，默认 10，最大 100' },
      { name: 'category', required: false, description: '分类筛选' },
      { name: 'tags', required: false, description: '标签筛选' },
      { name: 'minViewCount', required: false, description: '最低访问量过滤' },
      { name: 'search', required: false, description: '关键字' },
      { name: 'format', required: false, description: 'json 强制 JSON 输出' },
    ],
    curl: 'curl -sS "https://<域名>/app/software/ranking?limit=10"',
  },
  'GET /app/software/tags': {
    description: '获取全部软件标签及其使用计数。',
    responseSuccess: `{
  "success": true,
  "data": {
    "tags": [ { "name": "工具", "count": 12 } ]
  }
}`,
    curl: 'curl -sS "https://<域名>/app/software/tags"',
  },
  'GET /app/software/version-management': {
    description: '版本管理查询接口：按软件查询版本列表或最新版本信息。',
    curl: 'curl -sS "https://<域名>/app/software/version-management?softwareId=1"',
  },
  'POST /api/activation-codes/verify': {
    description:
      '校验并核销激活码。仅接收激活码字符串（大小写均可，自动转大写）。同一 IP 有防爆破限制：每分钟 10 次，10 分钟内失败 8 次锁定 15 分钟。激活码已过期但配置了宽限期时仍会放行并返回 inGracePeriod / graceUntil。',
    headersOverride: 'Content-Type: application/json',
    body: `{
  "code": "MDMNBPJX-3S0P6E-B1360C10"
}`,
    responseSuccess: `{
  "success": true,
  "data": {
    "valid": true,
    "softwareId": 1,
    "softwareName": "示例软件",
    "currentVersion": "1.2.0",
    "inGracePeriod": false,
    "graceUntil": null,
    "message": "激活成功"
  }
}`,
    responseError: `{
  "success": false,
  "error": "激活码无效或不可用"
}`,
    curl: `curl -sS -X POST "https://<域名>/api/activation-codes/verify" \\
  -H "Content-Type: application/json" \\
  -d '{"code":"MDMNBPJX-3S0P6E-B1360C10"}'`,
  },
  'POST /api/auth/login': {
    description: '用户登录（邮箱 + 密码）。走 Supabase Auth 鉴权，成功返回会话信息；受登录防爆破策略限制。',
    headersOverride: 'Content-Type: application/json',
    body: `{
  "email": "user@example.com",
  "password": "********"
}`,
    responseSuccess: `{
  "success": true,
  "data": {
    "user": { "id": "...", "email": "user@example.com", "role": "admin" },
    "session": { "access_token": "...", "expires_at": 1800000000 }
  }
}`,
    curl: `curl -sS -X POST "https://<域名>/api/auth/login" \\
  -H "Content-Type: application/json" \\
  -d '{"email":"user@example.com","password":"********"}'`,
  },
  'GET /api/auth/me': {
    description: '获取当前登录用户信息（依赖浏览器登录会话 Cookie）。',
    headersOverride: 'Cookie: <登录会话 Cookie>',
    curl: 'curl -sS "https://<域名>/api/auth/me" -H "Cookie: <登录会话 Cookie>"',
  },
  'POST /api/auth/2fa/setup': {
    description: '开始绑定两步验证：生成 TOTP 密钥与二维码内容，绑定流程需随后调用 verify-binding 完成校验。',
    headersOverride: 'Cookie: <管理员登录会话 Cookie>',
    body: `{}`,
    curl: 'curl -sS -X POST "https://<域名>/api/auth/2fa/setup" -H "Cookie: <登录会话 Cookie>"',
  },
  'POST /api/auth/2fa/verify-login': {
    description: '登录流程中的两步验证校验：提交 6 位验证码，通过后补齐会话的 2FA 签名 Cookie。',
    headersOverride: 'Content-Type: application/json',
    body: `{
  "code": "123456"
}`,
    curl: `curl -sS -X POST "https://<域名>/api/auth/2fa/verify-login" \\
  -H "Content-Type: application/json" \\
  -d '{"code":"123456"}'`,
  },
  'POST /api/user-behavior/usage': {
    description: '上报软件使用次数（按设备指纹去重累加）。受 IP 频率限制；被拉黑的设备指纹会被拒绝。',
    headersOverride: 'Content-Type: application/json',
    body: `{
  "softwareId": 19,
  "deviceFingerprint": "a1b2c3d4e5f6...",
  "used": 1
}`,
    responseSuccess: `{
  "success": true,
  "data": {
    "softwareId": 19,
    "deviceFingerprint": "a1b2c3d4e5f6...",
    "used": 1,
    "totalUsed": 42
  }
}`,
    curl: `curl -sS -X POST "https://<域名>/api/user-behavior/usage" \\
  -H "Content-Type: application/json" \\
  -d '{"softwareId":19,"deviceFingerprint":"a1b2c3d4e5f6","used":1}'`,
  },
  'POST /api/user-behavior/device-connections': {
    description: '上报设备连接（按设备序列号去重累加 linked 次数）。受 IP 频率限制。',
    headersOverride: 'Content-Type: application/json',
    body: `{
  "deviceSerial": "SN-2027-001",
  "deviceBrand": "Xiaomi",
  "deviceModel": "23127PN0CC"
}`,
    curl: `curl -sS -X POST "https://<域名>/api/user-behavior/device-connections" \\
  -H "Content-Type: application/json" \\
  -d '{"deviceSerial":"SN-2027-001","deviceBrand":"Xiaomi","deviceModel":"23127PN0CC"}'`,
  },
  'POST /api/admtapk': {
    description:
      '玩机管家安卓版专属行为上报（softwareId=19）。字段与通用行为上报一致：deviceFingerprint 必填，序列号缺失时回退使用指纹。',
    headersOverride: 'Content-Type: application/json',
    body: `{
  "deviceFingerprint": "a1b2c3d4e5f6...",
  "deviceSerial": "SN-2027-001",
  "deviceBrand": "Xiaomi",
  "deviceModel": "23127PN0CC",
  "softwareVersion": "2.1.0",
  "used": 1
}`,
    curl: `curl -sS -X POST "https://<域名>/api/admtapk" \\
  -H "Content-Type: application/json" \\
  -d '{"deviceFingerprint":"a1b2c3d4e5f6","deviceSerial":"SN-2027-001","used":1}'`,
  },
  'GET /api/admt/stats': {
    description: 'ADMT 统计大屏数据：软件使用总次数、唯一设备数、设备连接总次数、唯一连接设备数。',
    responseSuccess: `{
  "success": true,
  "data": {
    "totalUsage": 13165,
    "uniqueDevices": 3521,
    "totalConnections": 41571,
    "uniqueConnectionDevices": 5391
  }
}`,
    curl: 'curl -sS "https://<域名>/api/admt/stats"',
  },
  'GET /api/cron/keep-alive': {
    description:
      '面板自动任务：数据库探针、每日备份（每天首次调用自动执行）、审计日志 30 天清理、激活码到期提醒、告警分发。供外部定时任务（1Panel / crontab / Vercel Cron）每日调用。',
    headersOverride: 'Authorization: Bearer <CRON_SECRET>',
    queryParams: [
      { name: 'token', required: true, description: 'CRON_SECRET，也可用 Authorization: Bearer 传递' },
      { name: 'alert', required: false, description: '"1" 时无论结果如何发送一次测试告警' },
      { name: 'backup', required: false, description: '"0" 跳过本次自动备份；"1" 立即强制备份一次' },
    ],
    responseSuccess: `{
  "success": true,
  "data": {
    "timestamp": "2027-01-01T00:00:00.000Z",
    "probes": [ { "id": "neon-old", "name": "主库", "reachable": true, "latencyMs": 38 } ],
    "failover": { "activeId": "neon-old", "activeName": "主库" },
    "backup": { "ran": true, "status": "success", "record": { "filename": "backup-xxx.json.gz", "rowCount": 12345 } },
    "auditDeleted": 0,
    "expiryReminders": { "notified": 0 }
  }
}`,
    curl: 'curl -sS -H "Authorization: Bearer $CRON_SECRET" "https://<域名>/api/cron/keep-alive"',
  },
  'GET /api/cron/db-backup': {
    description:
      '数据库备份（独立定时入口）：执行一次全量备份并写入备库副本。GET 默认返回最近备份信息，?history=1 返回历史列表。',
    headersOverride: 'Authorization: Bearer <CRON_SECRET>',
    queryParams: [
      { name: 'token', required: true, description: 'CRON_SECRET，也可用 Authorization: Bearer 传递' },
      { name: 'history', required: false, description: '"1" 只返回备份历史，不执行备份' },
    ],
    curl: 'curl -sS -H "Authorization: Bearer $CRON_SECRET" "https://<域名>/api/cron/db-backup"',
  },
  'POST /api/cron/db-backup': {
    description: '强制立即执行一次数据库备份（同样需要 CRON 密钥）。',
    headersOverride: 'Authorization: Bearer <CRON_SECRET>',
    body: `{}`,
    curl: 'curl -sS -X POST -H "Authorization: Bearer $CRON_SECRET" "https://<域名>/api/cron/db-backup"',
  },
  'GET /api/admin/panel-health': {
    description: '面板运行状态聚合快照：故障转移、备份、自动任务、告警通道、审计日志与激活码提醒状态，供仪表板「运行状态」卡片使用。',
    responseSuccess: `{
  "success": true,
  "data": {
    "failover": { "activeName": "主库", "switchCount": 2, "healthy": true },
    "backup": { "last": { "createdAt": "...", "status": "success", "standbyMirror": true } },
    "autoTask": { "last": { "at": "...", "success": true } },
    "alerts": { "webhookEnabled": true, "emailEnabled": false }
  }
}`,
    curl: 'curl -sS "https://<域名>/api/admin/panel-health" -H "Cookie: <管理员登录会话 Cookie>"',
  },
  'GET /api/admin/db-failover': {
    description: '获取多数据库故障转移状态与配置视图（主库、候选库、运行参数 tuning、最近探测结果）。',
    curl: 'curl -sS "https://<域名>/api/admin/db-failover" -H "Cookie: <管理员登录会话 Cookie>"',
  },
  'POST /api/admin/db-failover': {
    description:
      '故障转移操作。action 取值：save（保存编辑后的配置与运行参数，服务端校验失败返回 400）、probe（立即探测一轮）、switch（手动切换活跃库）、reload（重新加载配置）。',
    headersOverride: 'Content-Type: application/json\nCookie: <管理员登录会话 Cookie>',
    body: `{
  "action": "save",
  "config": {
    "primaryId": "neon-old",
    "candidates": [
      { "id": "neon-old", "name": "主库", "url": "postgresql://...", "enabled": true, "note": "" },
      { "id": "neon-new", "name": "备库", "url": "postgresql://...", "enabled": true, "note": "" }
    ],
    "tuning": {
      "probeTimeoutMs": 5000,
      "probeMaxAttempts": 2,
      "probeRetryDelayMs": 500,
      "failureThreshold": 3,
      "monitorIntervalMs": 60000,
      "autoFailover": true,
      "autoFailback": true
    }
  }
}`,
    curl: `curl -sS -X POST "https://<域名>/api/admin/db-failover" \\
  -H "Content-Type: application/json" \\
  -H "Cookie: <管理员登录会话 Cookie>" \\
  -d '{"action":"probe"}'`,
  },
  'GET /api/admin/db-backup': {
    description: '获取备份历史（含每条备份的存储位置与备库副本标记）。action=download 时返回指定备份内容。',
    queryParams: [{ name: 'action', required: false, description: 'download：按 backupId 下载备份文件' }],
    curl: 'curl -sS "https://<域名>/api/admin/db-backup" -H "Cookie: <管理员登录会话 Cookie>"',
  },
  'POST /api/admin/db-backup': {
    description:
      '备份操作。action 取值：backup（立即备份一次）、restore（恢复备份到指定候选库，需 confirmName 与目标库名一致，恢复前自动做 pre-restore 快照）。',
    headersOverride: 'Content-Type: application/json\nCookie: <管理员登录会话 Cookie>',
    body: `{
  "action": "restore",
  "backupId": "bk_1767225600000_ab12cd",
  "targetId": "neon-new",
  "confirmName": "neon-new 库名"
}`,
    curl: `curl -sS -X POST "https://<域名>/api/admin/db-backup" \\
  -H "Content-Type: application/json" \\
  -H "Cookie: <管理员登录会话 Cookie>" \\
  -d '{"action":"backup"}'`,
  },
  'GET /api/admin/db-behavior-merge': {
    description: '获取用户行为数据合并工具状态与候选库信息。',
    curl: 'curl -sS "https://<域名>/api/admin/db-behavior-merge" -H "Cookie: <管理员登录会话 Cookie>"',
  },
  'POST /api/admin/db-behavior-merge': {
    description:
      '用户行为数据合并。action 取值：preview（预览待合并数量，不写入）、merge（把来源库的 software_usage / device_connections 幂等合并进目标库，重复执行只补差额）。',
    headersOverride: 'Content-Type: application/json\nCookie: <管理员登录会话 Cookie>',
    body: `{
  "action": "preview",
  "sourceId": "neon-new",
  "targetId": "neon-old"
}`,
    curl: `curl -sS -X POST "https://<域名>/api/admin/db-behavior-merge" \\
  -H "Content-Type: application/json" \\
  -H "Cookie: <管理员登录会话 Cookie>" \\
  -d '{"action":"preview","sourceId":"neon-new","targetId":"neon-old"}'`,
  },
  'GET /api/admin/alerts': {
    description: '告警中心：最近 100 条告警记录（时间、通道、事件、内容、成功/失败）与 Webhook、告警邮件通道状态。',
    curl: 'curl -sS "https://<域名>/api/admin/alerts" -H "Cookie: <管理员登录会话 Cookie>"',
  },
  'POST /api/admin/alerts': {
    description: '重发指定告警记录到全部已配置通道。',
    headersOverride: 'Content-Type: application/json\nCookie: <管理员登录会话 Cookie>',
    body: `{
  "action": "resend",
  "id": "alert_1767225600000_ab12cd"
}`,
    curl: `curl -sS -X POST "https://<域名>/api/admin/alerts" \\
  -H "Content-Type: application/json" \\
  -H "Cookie: <管理员登录会话 Cookie>" \\
  -d '{"action":"resend","id":"alert_..."}'`,
  },
  'GET /api/admin/auto-task': {
    description: '面板自动任务状态：最近一次执行结果与最近 30 次历史（含任务类型、触发方式、探针、备份、清理、到期提醒）。',
    curl: 'curl -sS "https://<域名>/api/admin/auto-task" -H "Cookie: <管理员登录会话 Cookie>"',
  },
  'POST /api/admin/auto-task': {
    description: '在管理员登录态下立即执行一次面板自动任务（等价于手动触发 keep-alive，不暴露 CRON 密钥）。',
    headersOverride: 'Content-Type: application/json\nCookie: <管理员登录会话 Cookie>',
    body: `{ "action": "run" }`,
    curl: `curl -sS -X POST "https://<域名>/api/admin/auto-task" \\
  -H "Content-Type: application/json" \\
  -H "Cookie: <管理员登录会话 Cookie>" \\
  -d '{"action":"run"}'`,
  },
  'GET /api/admin/dashboard/stats': {
    description: '仪表板统计：软件数、激活码数、访问量合计、最近 7 天行为趋势等。',
    curl: 'curl -sS "https://<域名>/api/admin/dashboard/stats" -H "Cookie: <管理员登录会话 Cookie>"',
  },
  'GET /api/admin/dashboard/activities': {
    description: '仪表板最近动态：软件更新、版本发布、激活等最近事件流。',
    curl: 'curl -sS "https://<域名>/api/admin/dashboard/activities" -H "Cookie: <管理员登录会话 Cookie>"',
  },
  'POST /api/system-settings/test-email': {
    description: '向 alert_email_to（或指定收件人）发送测试邮件，验证 SMTP 配置。',
    headersOverride: 'Content-Type: application/json\nCookie: <管理员登录会话 Cookie>',
    body: `{}`,
    curl: 'curl -sS -X POST "https://<域名>/api/system-settings/test-email" -H "Cookie: <管理员登录会话 Cookie>"',
  },
  'POST /api/system-settings/test-webhook': {
    description: '向已配置的 Webhook 地址发送一条测试消息。',
    headersOverride: 'Content-Type: application/json\nCookie: <管理员登录会话 Cookie>',
    body: `{}`,
    curl: 'curl -sS -X POST "https://<域名>/api/system-settings/test-webhook" -H "Cookie: <管理员登录会话 Cookie>"',
  },
  'POST /api/system-settings/test-github': {
    description: '使用当前配置的 GitHub Token 调用一次 GitHub API，验证凭据有效性。',
    headersOverride: 'Content-Type: application/json\nCookie: <管理员登录会话 Cookie>',
    body: `{}`,
    curl: 'curl -sS -X POST "https://<域名>/api/system-settings/test-github" -H "Cookie: <管理员登录会话 Cookie>"',
  },
  'POST /api/system-settings/test-cron-secret': {
    description: '本地校验 CRON_SECRET 配置格式与长度是否可用。',
    headersOverride: 'Content-Type: application/json\nCookie: <管理员登录会话 Cookie>',
    body: `{}`,
    curl: 'curl -sS -X POST "https://<域名>/api/system-settings/test-cron-secret" -H "Cookie: <管理员登录会话 Cookie>"',
  },
  'GET /api/mcp': {
    description: 'MCP（Model Context Protocol）端点。GET 用于 SSE 通道建立；POST 为 JSON-RPC 请求入口，供 MCP 客户端接入。',
    curl: 'curl -sS "https://<域名>/api/mcp"',
  },
  'POST /api/upload-proxy': {
    description: '上传代理：把图片等文件转发到对象存储，返回外链地址。需要管理员登录态。',
    headersOverride: 'Content-Type: multipart/form-data\nCookie: <管理员登录会话 Cookie>',
    body: `# multipart/form-data 字段：file（二进制）`,
    curl: `curl -sS -X POST "https://<域名>/api/upload-proxy" \\
  -H "Cookie: <管理员登录会话 Cookie>" \\
  -F "file=@logo.png"`,
  },
  'POST /api/realtime/seal': {
    description: '签发 Neon Realtime sealed query（bearer token，禁止缓存）。支持管理员会话或服务端 API Key 鉴权。',
    headersOverride: 'Content-Type: application/json\nAuthorization: Bearer <API_KEY> 或管理员会话 Cookie',
    body: `{
  "sql": "select count(*) from software where is_active = true"
}`,
    curl: `curl -sS -X POST "https://<域名>/api/realtime/seal" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer $API_KEY" \\
  -d '{"sql":"select count(*) from software"}'`,
  },
  'POST /api/app/auth/login': {
    description: '客户端（Hono 聚合接口）账号登录：邮箱 + 密码，成功返回用户令牌。',
    headersOverride: 'Content-Type: application/json',
    body: `{
  "email": "user@example.com",
  "password": "********"
}`,
    curl: `curl -sS -X POST "https://<域名>/api/app/auth/login" \\
  -H "Content-Type: application/json" \\
  -d '{"email":"user@example.com","password":"********"}'`,
  },
  'GET /api/app/health': {
    description: '客户端接口健康检查。',
    responseSuccess: `{
  "success": true,
  "data": { "status": "ok", "time": "2027-01-01T00:00:00.000Z" }
}`,
    curl: 'curl -sS "https://<域名>/api/app/health"',
  },
}

/* ------------------------------------------------------------------ */

function main() {
  const files = [
    ...collectRouteFiles(path.join(ROOT, 'app/api')),
    ...collectRouteFiles(path.join(ROOT, 'app/app')),
  ]
  const entries = []
  const seen = new Set()

  for (const file of files) {
    const rel = path.relative(ROOT, file).replace(/\\/g, '/')
    let routePath = rel.replace(/^app\//, '').replace(/\/route\.ts$/, '')
    if (!routePath.startsWith('/api')) routePath = '/' + routePath
    if (routePath === '/api/app/[...route]') continue // Hono 聚合路由单独处理

    const src = fs.readFileSync(file, 'utf8')
    const fileDesc = extractFileDescription(src)
    const autoParams = extractQueryParams(src)

    for (const method of HTTP_METHODS) {
      const has = new RegExp(`export\\s+(async\\s+function\\s+|const\\s+)${method}\\b`).test(src)
      if (!has) continue
      const key = `${method} ${routePath}`
      if (seen.has(key)) continue
      seen.add(key)

      const ov = OVERRIDES[key] || {}
      const pathParams = extractPathParams(routePath)
      const queryParams = ov.queryParams || autoParams
      const category = ov.category || categorize(routePath)
      const description =
        ov.description || extractCommentDescription(src, method) || fileDesc || `${method} ${routePath}`
      const auth = ov.auth || detectAuthInSlice(methodSlice(src, method), routePath)
      const headers = ov.headersOverride || defaultHeaders(method, auth)
      const body =
        ov.body ||
        (method === 'GET' ? '（无请求体）' : `{\n  "...": "请求体字段见源码，未收录字段说明"\n}`)
      const responseSuccess =
        ov.responseSuccess ||
        `{
  "success": true,
  "data": { ... }
}`
      const responseError =
        ov.responseError ||
        `{
  "success": false,
  "error": "错误信息"
}`

      const curl =
        ov.curl ||
        [
          `curl -sS -X ${method} "https://<域名>${routePath}" \\`,
          `  -H "Content-Type: application/json" \\`,
          method === 'GET' ? null : `  -d '{}'`,
        ]
          .filter(Boolean)
          .join('\n')

      entries.push({
        id: `${method.toLowerCase()}-${routePath.replace(/[^a-zA-Z0-9]+/g, '-')}`,
        title: `${method} ${routePath} 接口`,
        method,
        path: routePath,
        category,
        auth: ov.auth || auth,
        authLabel: AUTH_LABEL[ov.auth || auth],
        description,
        requestHeaders: headers,
        requestBody: body,
        responseSuccess,
        responseError,
        curl,
        queryParams,
        pathParams,
      })
    }
  }

  // Hono 聚合路由（app/api/app/[...route]/route.ts）
  const honoFile = path.join(ROOT, 'app/api/app/[...route]/route.ts')
  if (fs.existsSync(honoFile)) {
    const src = fs.readFileSync(honoFile, 'utf8')
    const re = /\.(get|post|put|delete)\(\s*'([^']+)'/g
    const honoSeen = new Set()
    let m
    while ((m = re.exec(src))) {
      const method = m[1].toUpperCase()
      if (!HTTP_METHODS.includes(method)) continue
      const routePath = `/api/app${m[2]}`
      const key = `${method} ${routePath}`
      if (honoSeen.has(key)) continue
      honoSeen.add(key)
      const ov = OVERRIDES[key] || {}
      entries.push({
        id: `${method.toLowerCase()}-${routePath.replace(/[^a-zA-Z0-9]+/g, '-')}`,
        title: `${method} ${routePath} 接口`,
        method,
        path: routePath,
        category: ov.category || categorize(routePath),
        auth: ov.auth || 'public',
        authLabel: AUTH_LABEL[ov.auth || 'public'],
        description: ov.description || `${method} ${routePath}`,
        requestHeaders: ov.headersOverride || defaultHeaders(method, 'public'),
        requestBody: ov.body || (method === 'GET' ? '（无请求体）' : '{ }'),
        responseSuccess: ov.responseSuccess || `{\n  "success": true,\n  "data": { ... }\n}`,
        responseError: ov.responseError || `{\n  "success": false,\n  "error": "错误信息"\n}`,
        curl: ov.curl || `curl -sS -X ${method} "https://<域名>${routePath}"`,
        queryParams: [],
        pathParams: [],
      })
    }
  }

  const order = CATEGORY_RULES.map(([, n]) => n)
  entries.sort((a, b) => {
    const ca = order.indexOf(a.category)
    const cb = order.indexOf(b.category)
    if (ca !== cb) return ca - cb
    return a.path.localeCompare(b.path) || a.method.localeCompare(b.method)
  })

  fs.writeFileSync(OUT, JSON.stringify(entries, null, 2) + '\n')
  console.log(`已生成 ${entries.length} 个接口文档 -> ${path.relative(ROOT, OUT)}`)
  const noDesc = entries.filter((e) => !e.description || e.description.startsWith('GET ') || e.description.startsWith('POST ')).length
  console.log(`其中自动描述兜底 ${noDesc} 条（其余均有注释或人工描述）`)
}

main()
