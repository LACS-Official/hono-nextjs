#!/usr/bin/env node
/**
 * 将多数据库故障转移配置写入 Supabase system_settings.db_failover_config
 *
 * 铁律：Supabase 只用于 Auth / 系统设置存储，**永不作为业务数据主库/备库**，因此配置里
 * 即使保留 supabase 条目也强制 enabled:false，运行时同样会过滤掉。
 *
 * 候选库来源（从 .env.local 读取现有连接串，仅用于首次写入；之后由 Supabase 配置为准）：
 *   - neon-new  : DATABASE_URL（Neon 新库，业务数据主库）
 *   - neon-old  : DATABASE_FALLBACK_URLS（旧 Neon 业务库，配额 402，默认停用，2027-01-01 重置后可启用）
 *   - supabase  : SYSTEM_SETTINGS_DATABASE_URL（仅作记录，强制停用，不参与业务读写）
 *
 * 用法：
 *   node scripts/set-db-failover-config.mjs --primary neon-new
 *   node scripts/set-db-failover-config.mjs --dry-run
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function loadEnv(file) {
  const out = {}
  if (!fs.existsSync(file)) return out
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
    if (!m) continue
    let v = m[2].trim()
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1)
    out[m[1]] = v
  }
  return out
}
const env = { ...loadEnv(path.join(ROOT, '.env.local')), ...process.env }
const args = process.argv.slice(2)
const dryRun = args.includes('--dry-run')
const primaryArgIdx = args.indexOf('--primary')
const primaryArg = primaryArgIdx >= 0 ? args[primaryArgIdx + 1] : ''

const mask = (url) => {
  try {
    const u = new URL(url)
    return `${u.protocol}//${u.username ? u.username + ':****@' : ''}${u.host}${u.pathname}`
  } catch {
    return 'invalid'
  }
}

const candidates = []
const neonNewUrl = env.NEON_FALLBACK_DATABASE_URL || env.DATABASE_URL
if (neonNewUrl && /neon\.tech/i.test(neonNewUrl)) {
  candidates.push({
    id: 'neon-new',
    name: 'Neon 业务主库',
    url: neonNewUrl,
    enabled: true,
    note: 'Neon Free · 新加坡 · 2026-12 新建，业务数据主库',
  })
}
const oldUrls = (env.DATABASE_FALLBACK_URLS || '')
  .split(',')
  .map((s) => s.trim())
  .filter((s) => /^postgres(ql)?:\/\//i.test(s))
if (oldUrls[0]) {
  candidates.push({
    id: 'neon-old',
    name: '旧 Neon 业务库',
    url: oldUrls[0],
    enabled: false,
    note: '旧主库配额超限（402），已停用；2027-01-01 08:00（北京时间）配额重置后可重新启用',
  })
}
const supabaseUrl = env.SYSTEM_SETTINGS_DATABASE_URL || env.SUPABASE_DATABASE_URL
if (supabaseUrl && /^postgres(ql)?:\/\//i.test(supabaseUrl)) {
  candidates.push({
    id: 'supabase',
    name: 'Supabase（仅 Auth/系统设置，禁止作业务主库）',
    url: supabaseUrl,
    enabled: false,
    note: 'Supabase 仅用于 Auth 与系统设置存储，永久禁止作为业务数据主库/备库（强制停用）',
  })
}

if (!candidates.length) {
  console.error('未从 .env.local 解析到任何候选库连接串')
  process.exit(1)
}

const restUrl = (env.NEXT_PUBLIC_SUPABASE_URL || '').replace(/\/+$/, '')
const serviceKey = env.SUPABASE_SERVICE_KEY || env.SUPABASE_SERVICE_ROLE_KEY || ''
if (!restUrl || !serviceKey) {
  console.error('缺少 NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_KEY，无法写入 Supabase')
  process.exit(1)
}

async function main() {
  const headers = { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }
  // 读取现有配置，保留已有主库选择与运行参数（超时/重试/阈值等 tuning）
  let existingPrimary = ''
  let existingTuning = null
  const r = await fetch(
    `${restUrl}/rest/v1/system_settings?key=eq.db_failover_config&select=value&limit=1`,
    { headers }
  )
  if (r.ok) {
    const rows = await r.json().catch(() => [])
    if (Array.isArray(rows) && rows[0]?.value) {
      try {
        const parsed = typeof rows[0].value === 'string' ? JSON.parse(rows[0].value) : rows[0].value
        existingPrimary = String(parsed?.primary || '')
        if (parsed?.tuning && typeof parsed.tuning === 'object') existingTuning = parsed.tuning
      } catch {}
    }
  }

  const enabledIds = candidates.filter((c) => c.enabled !== false).map((c) => c.id)
  let primary = primaryArg || existingPrimary || enabledIds[0]
  if (!enabledIds.includes(primary)) primary = enabledIds[0]

  const config = {
    primary,
    candidates,
    ...(existingTuning ? { tuning: existingTuning } : {}),
    updatedAt: new Date().toISOString(),
  }
  console.log('primary =', primary)
  for (const c of candidates) {
    console.log(`  - ${c.id.padEnd(9)} ${c.enabled === false ? '[停用]' : '[启用]'} ${c.name.padEnd(16)} ${mask(c.url)}`)
  }
  if (dryRun) return

  const now = new Date().toISOString()
  const res = await fetch(`${restUrl}/rest/v1/system_settings?on_conflict=id`, {
    method: 'POST',
    headers: {
      ...headers,
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates,return=minimal',
    },
    body: JSON.stringify({
      id: 'db_failover_config',
      category: 'database',
      key: 'db_failover_config',
      value: JSON.stringify(config),
      description: '多数据库自动故障转移配置（主库/备库候选，JSON）。在“系统设置-多库自动故障转移”中查看与切换。',
      type: 'json',
      is_secret: true,
      is_required: false,
      updated_at: now,
      updated_by: 'setup-script',
    }),
  })
  if (!res.ok) {
    console.error('写入失败 HTTP', res.status, (await res.text()).slice(0, 300))
    process.exit(1)
  }
  console.log('已写入 Supabase system_settings.db_failover_config')
}

main().catch((e) => {
  console.error('[error]', e.message || e)
  process.exit(1)
})
