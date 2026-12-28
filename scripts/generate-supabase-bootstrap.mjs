#!/usr/bin/env node
/**
 * 从 Neon 业务库（HTTP 443 通道）生成 Supabase 业务表初始化脚本
 *
 * 产物：
 *   - lib/sql/business-bootstrap.ts            应用启动时自动初始化缺失业务表（幂等 DDL + 核心数据）
 *   - scripts/sql/supabase-business-bootstrap.sql   可粘贴到 Supabase SQL Editor 手动执行
 *
 * 用法：node scripts/generate-supabase-bootstrap.mjs
 * 环境变量：SOURCE_DATABASE_URL（默认读取 .env.local 的 DATABASE_URL）
 */

import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const { neon } = require('@neondatabase/serverless')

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
const SOURCE_URL = env.SOURCE_DATABASE_URL || env.DATABASE_URL
if (!SOURCE_URL) {
  console.error('缺少 SOURCE_DATABASE_URL / DATABASE_URL')
  process.exit(1)
}

// unifiedSchema 使用的 18 张业务表（Supabase 中系统设置相关表已独立存在，不在此列）
const BUSINESS_TABLES = [
  'websites',
  'software',
  'software_version_history',
  'software_announcements',
  'download_stats',
  'activation_codes',
  'app_users',
  'software_usage',
  'device_connections',
  'behavior_stats',
  'donors',
  'announcements',
  'banners',
  'about_us_info',
  'contact_info',
  'group_chats',
  'media_platforms',
  'projects_list',
]

// 代码运行时会自动补齐的列（Neon 新库中尚未添加）
const EXTRA_COLUMNS = [
  ['software_usage', 'client_ip', 'text'],
  ['software_usage', 'os_platform', 'text'],
  ['device_connections', 'os_platform', 'text'],
]

const quoteIdent = (name) => '"' + String(name).replace(/"/g, '""') + '"'
const quoteLiteral = (v) => "'" + String(v).replace(/'/g, "''") + "'"

function toPgArray(arr) {
  return (
    '{' +
    arr
      .map((x) => {
        if (x === null || x === undefined) return 'NULL'
        const s = typeof x === 'object' ? JSON.stringify(x) : String(x)
        return '"' + s.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"'
      })
      .join(',') +
    '}'
  )
}

const CAST_TYPES = new Set([
  'timestamptz', 'timestamp', 'date', 'time', 'timetz',
  'json', 'jsonb', 'uuid', 'bytea', 'numeric', 'decimal',
  'interval', 'inet', 'cidr', 'macaddr',
])

function sqlLiteral(v, col) {
  if (v === null || v === undefined) return 'NULL'
  const udt = String(col.udt_name || '').toLowerCase()
  const fmt = String(col.format_type || udt)
  if (udt === 'bool' || udt === 'boolean') return v ? 'true' : 'false'
  if (['int2', 'int4', 'int8', 'float4', 'float8'].includes(udt)) return String(v)
  if (['json', 'jsonb'].includes(udt)) {
    return quoteLiteral(typeof v === 'string' ? v : JSON.stringify(v)) + '::' + udt
  }
  if (udt.startsWith('_')) {
    const arr = Array.isArray(v) ? v : []
    return quoteLiteral(toPgArray(arr)) + '::' + fmt
  }
  if (udt === 'bytea') {
    const hex = Buffer.isBuffer(v) ? '\\x' + v.toString('hex') : String(v)
    return quoteLiteral(hex) + '::bytea'
  }
  if (udt === 'numeric' || udt === 'decimal') return quoteLiteral(String(v)) + '::numeric'
  const s = v instanceof Date ? v.toISOString() : typeof v === 'object' ? JSON.stringify(v) : String(v)
  if (CAST_TYPES.has(udt)) return quoteLiteral(s) + '::' + fmt
  return quoteLiteral(s)
}

async function getColumns(sql, table) {
  return await sql.query(
    `SELECT c.column_name, c.udt_name, c.is_nullable, c.column_default,
            pg_catalog.format_type(a.atttypid, a.atttypmod) AS format_type,
            c.ordinal_position
     FROM information_schema.columns c
     JOIN pg_catalog.pg_class t ON t.relname = c.table_name
     JOIN pg_catalog.pg_namespace n ON n.oid = t.relnamespace AND n.nspname = c.table_schema
     JOIN pg_catalog.pg_attribute a ON a.attrelid = t.oid AND a.attname = c.column_name
     WHERE c.table_schema = 'public' AND c.table_name = $1
     ORDER BY c.ordinal_position`,
    [table]
  )
}

async function getConstraints(sql, table) {
  return await sql.query(
    `SELECT con.conname, con.contype, pg_catalog.pg_get_constraintdef(con.oid, true) AS def
     FROM pg_catalog.pg_constraint con
     JOIN pg_catalog.pg_class t ON t.oid = con.conrelid
     JOIN pg_catalog.pg_namespace n ON n.oid = t.relnamespace
     WHERE n.nspname = 'public' AND t.relname = $1 AND con.contype IN ('p','u','f','c','x')
     ORDER BY con.contype, con.conname`,
    [table]
  )
}

async function getIndexes(sql, table) {
  return await sql.query(
    `SELECT indexname, indexdef
     FROM pg_catalog.pg_indexes
     WHERE schemaname = 'public' AND tablename = $1
       AND indexname NOT IN (
         SELECT con.conname FROM pg_catalog.pg_constraint con
         JOIN pg_catalog.pg_class t ON t.oid = con.conrelid
         JOIN pg_catalog.pg_namespace n ON n.oid = t.relnamespace
         WHERE n.nspname = 'public' AND t.relname = $1 AND con.contype IN ('p','u','x')
       )
     ORDER BY indexname`,
    [table]
  )
}

async function main() {
  const sql = neon(SOURCE_URL)
  const chunks = [
    '-- Supabase 业务表初始化（由 Neon 结构 + 核心数据自动生成，幂等可重复执行）',
    `-- 生成时间：${new Date().toISOString()}`,
    '',
    '-- 0. 序列（serial 列的默认值依赖，必须先建）',
  ]

  const perTable = {}
  const allSequences = new Set()
  for (const name of BUSINESS_TABLES) {
    const cols = await getColumns(sql, name)
    if (!cols.length) throw new Error(`源库缺少表 ${name}`)
    const cons = await getConstraints(sql, name)
    const idx = await getIndexes(sql, name)
    for (const c of cols) {
      const m = String(c.column_default || '').match(/nextval\('([^']+)'::regclass\)/)
      if (m) {
        const seq = m[1].replace(/^public\./, '').replace(/"/g, '')
        allSequences.add(seq)
      }
    }
    perTable[name] = { cols, cons, idx }
  }
  for (const seq of [...allSequences].sort()) {
    chunks.push(`CREATE SEQUENCE IF NOT EXISTS public.${quoteIdent(seq)};`)
  }
  chunks.push('', '-- 1. 建表（不含外键，外键在全部表创建后统一添加）')
  for (const name of BUSINESS_TABLES) {
    const { cols, cons } = perTable[name]
    const defs = cols.map((c) => {
      let line = `${quoteIdent(c.column_name)} ${c.format_type}`
      if (c.is_nullable === 'NO') line += ' NOT NULL'
      if (c.column_default) line += ` DEFAULT ${c.column_default}`
      return line
    })
    for (const con of cons) {
      if (['p', 'u', 'c', 'x'].includes(con.contype)) {
        defs.push(`CONSTRAINT ${quoteIdent(con.conname)} ${con.def}`)
      }
    }
    chunks.push(`CREATE TABLE IF NOT EXISTS public.${quoteIdent(name)} (\n  ${defs.join(',\n  ')}\n);`)
  }

  chunks.push('', '-- 2. 外键约束（已存在则忽略）')
  for (const name of BUSINESS_TABLES) {
    const { cons } = perTable[name]
    for (const con of cons.filter((c) => c.contype === 'f')) {
      chunks.push(
        `DO $$ BEGIN\n  ALTER TABLE public.${quoteIdent(name)} ADD CONSTRAINT ${quoteIdent(con.conname)} ${con.def};\nEXCEPTION WHEN duplicate_object THEN NULL; END $$;`
      )
    }
  }

  chunks.push('', '-- 3. 索引（已存在则忽略）')
  for (const name of BUSINESS_TABLES) {
    const { idx } = perTable[name]
    for (const i of idx) {
      const def = String(i.indexdef).replace(/^CREATE (UNIQUE )?INDEX /i, (_m, u) => `CREATE ${u || ''}INDEX IF NOT EXISTS `)
      chunks.push(`${def};`)
    }
  }

  chunks.push('', '-- 4. 运行时列（与 Drizzle schema 对齐）')
  for (const [table, col, type] of EXTRA_COLUMNS) {
    chunks.push(`ALTER TABLE public.${quoteIdent(table)} ADD COLUMN IF NOT EXISTS ${quoteIdent(col)} ${type};`)
  }

  chunks.push('', '-- 4b. 安全加固：启用 RLS 并回收 anon/authenticated 权限')
  chunks.push('-- 应用通过服务端 PostgreSQL 直连（表 owner）访问，不受 RLS 影响；')
  chunks.push('-- 防止前端 anon key 经 Supabase PostgREST 读取/篡改业务表（激活码、用户、软件等）。')
  for (const name of BUSINESS_TABLES) {
    chunks.push(`ALTER TABLE public.${quoteIdent(name)} ENABLE ROW LEVEL SECURITY;`)
  }
  const tableList = BUSINESS_TABLES.map((t) => `public.${quoteIdent(t)}`).join(', ')
  const seqList = [...allSequences].sort().map((s) => `public.${quoteIdent(s)}`).join(', ')
  chunks.push(`DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE ${quoteLiteral(`REVOKE ALL ON TABLE ${tableList} FROM anon`)};
    EXECUTE ${quoteLiteral(`REVOKE ALL ON SEQUENCE ${seqList} FROM anon`)};
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE ${quoteLiteral(`REVOKE ALL ON TABLE ${tableList} FROM authenticated`)};
    EXECUTE ${quoteLiteral(`REVOKE ALL ON SEQUENCE ${seqList} FROM authenticated`)};
  END IF;
END $$;`)

  chunks.push('', '-- 5. 核心数据（幂等写入）')
  let totalRows = 0
  for (const name of BUSINESS_TABLES) {
    const { cols } = perTable[name]
    const rows = await sql.query(`SELECT * FROM public.${quoteIdent(name)} ORDER BY ctid`)
    if (!rows.length) continue
    const colList = cols.map((c) => quoteIdent(c.column_name)).join(', ')
    const tuples = rows.map((row) => '(' + cols.map((c) => sqlLiteral(row[c.column_name], c)).join(', ') + ')')
    chunks.push(`INSERT INTO public.${quoteIdent(name)} (${colList}) VALUES\n${tuples.join(',\n')}\nON CONFLICT DO NOTHING;`)
    totalRows += rows.length
    console.log(`  data ${name.padEnd(28)} ${rows.length} 行`)
  }

  chunks.push('', '-- 6. 恢复序列当前值')
  for (const name of BUSINESS_TABLES) {
    const { cols } = perTable[name]
    for (const c of cols) {
      const m = String(c.column_default || '').match(/nextval\('([^']+)'::regclass\)/)
      if (!m) continue
      const seq = m[1].replace(/^public\./, '').replace(/"/g, '')
      chunks.push(
        `SELECT setval('public.${quoteIdent(seq)}', COALESCE((SELECT MAX(${quoteIdent(c.column_name)}) FROM public.${quoteIdent(name)}), 0) + 1, false);`
      )
    }
  }
  chunks.push('')

  const sqlText = chunks.join('\n')

  const outSqlDir = path.join(ROOT, 'scripts', 'sql')
  fs.mkdirSync(outSqlDir, { recursive: true })
  const sqlOut = path.join(outSqlDir, 'supabase-business-bootstrap.sql')
  fs.writeFileSync(sqlOut, sqlText, 'utf8')

  const outTsDir = path.join(ROOT, 'lib', 'sql')
  fs.mkdirSync(outTsDir, { recursive: true })
  const tsOut = path.join(outTsDir, 'business-bootstrap.ts')
  const ts =
    '// AUTO-GENERATED by scripts/generate-supabase-bootstrap.mjs — 请勿手工编辑\n' +
    '// 由 Neon 业务库结构 + 核心数据生成的幂等初始化 SQL，用于 Supabase 首次接入时自动建表\n' +
    `export const BUSINESS_TABLES = ${JSON.stringify(BUSINESS_TABLES)} as const\n\n` +
    `export const BUSINESS_BOOTSTRAP_SQL = ${JSON.stringify(sqlText)}\n`
  fs.writeFileSync(tsOut, ts, 'utf8')
  console.log(`[done] ${BUSINESS_TABLES.length} tables / ${totalRows} rows`)
  console.log(`  -> ${sqlOut} (${(fs.statSync(sqlOut).size / 1024).toFixed(1)} KB)`)
  console.log(`  -> ${tsOut} (${(fs.statSync(tsOut).size / 1024).toFixed(1)} KB)`)
}

main().catch((e) => {
  console.error('[error]', e.message || e)
  process.exit(1)
})
