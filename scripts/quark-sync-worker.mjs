#!/usr/bin/env node
/**
 * 夸克网盘归档执行器（部署在自建服务器，Node.js 18+，零第三方依赖）
 *
 * 配置来源：
 *   1. 本地引导文件 quark-sync-worker.config.json（仅 apiBase + token，两个字段）
 *   2. 其余全部参数从 API 系统设置数据库读取（GET /api/cron/quark-sync?action=config）
 *      后台「系统设置 → 夸克归档执行器」修改后立即生效，无需改环境变量或重启（轮询间隔下一轮生效）
 *
 * 流程：
 *   1. 轮询 API 领取待上传任务
 *   2. 下载 GitHub Release 安装包，校验 MD5
 *   3. 调用数据库配置的本机夸克 CLI：建目录 → 上传 → 生成永久公开分享链接
 *   4. 回传分享链接与文件 FID，API 写回 downloadLinks.quark
 *
 * 用法：
 *   node scripts/quark-sync-worker.mjs --once
 *   node scripts/quark-sync-worker.mjs
 *   node scripts/quark-sync-worker.mjs --config /etc/admt/quark-sync-worker.config.json
 */

import { createHash } from 'node:crypto'
import { createWriteStream, existsSync, mkdirSync, rmSync, readFileSync } from 'node:fs'
import { join, resolve, basename, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'

const RUN_ONCE = process.argv.includes('--once')
const configArgIndex = process.argv.indexOf('--config')
const configFile = configArgIndex >= 0
  ? resolve(process.argv[configArgIndex + 1] || '')
  : join(dirname(fileURLToPath(import.meta.url)), 'quark-sync-worker.config.json')

function log(...args) {
  console.log(`[${new Date().toISOString()}]`, ...args)
}

function failExit(msg) {
  console.error(`[FATAL] ${msg}`)
  process.exit(1)
}

// ---------- 本地引导配置 ----------
// 必填：apiBase + token。可选覆盖：cliPath / downloadDir 等（本地部署时用本机路径覆盖数据库值）。
function loadBootstrap() {
  if (!existsSync(configFile)) {
    failExit(`缺少引导文件 ${configFile}。请在后台系统设置「夸克归档执行器」复制配置并保存为该 JSON 文件。`)
  }
  let data
  try {
    data = JSON.parse(readFileSync(configFile, 'utf8'))
  } catch (err) {
    failExit(`引导文件解析失败: ${err.message}`)
  }
  const apiBase = String(data.apiBase || '').trim().replace(/\/$/, '')
  const token = String(data.token || '').trim()
  if (!apiBase || !token) failExit('引导文件必须包含 apiBase 与 token 两个字段')
  const overrides = {}
  for (const key of ['cliPath', 'downloadDir', 'rootFid', 'shareTitlePrefix', 'sessionInput', 'pollIntervalMs', 'targetFolder']) {
    if (data[key] !== undefined && data[key] !== null && data[key] !== '') overrides[key] = data[key]
  }
  return { apiBase, token, overrides }
}

const bootstrap = loadBootstrap()
const CONFIG = {
  apiBase: bootstrap.apiBase,
  token: bootstrap.token,
  cliPath: '',
  rootFid: '0',
  downloadDir: join(tmpdir(), 'admt-quark-sync'),
  pollIntervalMs: 10 * 60 * 1000,
  shareTitlePrefix: 'ADMT',
  sessionInput: '自动归档 ADMT 安装包',
  targetFolder: '',
  localOverrides: bootstrap.overrides,
}

let sessionId = `${Math.floor(Date.now() / 1000)}-${Math.random().toString(36).slice(2, 8)}`

// ---------- API 调用 ----------
function apiUrl(action = '') {
  const params = new URLSearchParams({ token: CONFIG.token })
  if (action) params.set('action', action)
  return `${CONFIG.apiBase}/api/cron/quark-sync?${params.toString()}`
}

async function apiRequest(url, options = {}) {
  const res = await fetch(url, {
    headers: { Accept: 'application/json', ...(options.body ? { 'Content-Type': 'application/json' } : {}) },
    ...options,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || !data.success) {
    throw new Error(data.error || `API 返回 ${res.status}`)
  }
  return data
}

/** 从数据库配置刷新执行参数（不改本地文件） */
async function refreshConfig() {
  const data = await apiRequest(apiUrl('config'))
  const remote = data.config || {}
  if (!remote.cliPath) throw new Error('数据库尚未配置夸克 CLI 路径，请在后台系统设置中保存')
  CONFIG.cliPath = remote.cliPath
  CONFIG.rootFid = String(remote.rootFid || '0')
  CONFIG.downloadDir = remote.downloadDir || CONFIG.downloadDir
  CONFIG.pollIntervalMs = Number(remote.pollIntervalMs) || CONFIG.pollIntervalMs
  CONFIG.shareTitlePrefix = remote.shareTitlePrefix || CONFIG.shareTitlePrefix
  CONFIG.sessionInput = remote.sessionInput || CONFIG.sessionInput
  CONFIG.targetFolder = String(remote.targetFolder || '').trim()

  // 本地引导文件里的可选项优先（Windows 本机部署用本机 CLI 路径与缓存目录覆盖数据库值）
  const ov = CONFIG.localOverrides || {}
  if (ov.cliPath) CONFIG.cliPath = String(ov.cliPath)
  if (ov.downloadDir) CONFIG.downloadDir = String(ov.downloadDir)
  if (ov.rootFid !== undefined) CONFIG.rootFid = String(ov.rootFid)
  if (ov.shareTitlePrefix) CONFIG.shareTitlePrefix = String(ov.shareTitlePrefix)
  if (ov.sessionInput) CONFIG.sessionInput = String(ov.sessionInput)
  if (ov.pollIntervalMs) CONFIG.pollIntervalMs = Number(ov.pollIntervalMs) || CONFIG.pollIntervalMs
  if (ov.targetFolder !== undefined) CONFIG.targetFolder = String(ov.targetFolder).trim()

  if (!CONFIG.cliPath) throw new Error('未配置夸克 CLI 路径：请在后台保存，或在引导文件里加 cliPath')
  mkdirSync(CONFIG.downloadDir, { recursive: true })
}

async function apiGetTasks() {
  return apiRequest(apiUrl())
}

async function apiPost(payload) {
  return apiRequest(apiUrl(), {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

// ---------- 夸克 CLI 封装 ----------
function runCli(args) {
  return new Promise((resolve, reject) => {
    const fullArgs = [
      CONFIG.cliPath,
      ...args,
      '--session-input', CONFIG.sessionInput,
      '--session-id', sessionId,
    ]
    // 夸克 CLI 只允许在 Agent 运行环境启动；在 CLI 同目录标记 WorkBuddy 运行时，
    // 授权文件也落在这里，与服务器上手动 login 使用同一路径。
    const runtimeDir = join(dirname(CONFIG.cliPath), '.workbuddy')
    mkdirSync(runtimeDir, { recursive: true })
    const child = spawn(process.execPath, fullArgs, {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, WORKBUDDY_CONFIG_DIR: runtimeDir },
    })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (chunk) => {
      const text = chunk.toString()
      stdout += text
      for (const line of text.split('\n')) {
        if (!line.trim()) continue
        try {
          const obj = JSON.parse(line)
          if (obj.type === 'progress') {
            process.stdout.write(`\r  上传进度 ${obj.data?.percent ?? 0}%`)
          }
        } catch { /* 忽略非 JSON 行 */ }
      }
    })
    child.stderr.on('data', (chunk) => { stderr += chunk.toString() })
    child.on('error', reject)
    child.on('close', (code) => {
      // CLI 的错误 JSON 走 stdout（type=result, code!=0），并非 stderr；
      // 这里统一解析，避免把真实报错吞成空字符串。
      const lines = stdout.split('\n').filter((l) => l.trim().startsWith('{'))
      const results = []
      for (const line of lines) {
        try { results.push(JSON.parse(line)) } catch { /* skip */ }
      }
      const final = [...results].reverse().find((o) => o.type === 'result')
      if (code !== 0) {
        const detail = final?.msg
          ? `${final.msg} (code=${final.code})`
          : (stderr.trim() || stdout.trim().slice(-500) || '无错误输出')
        return reject(new Error(`CLI 退出码 ${code}: ${detail}`))
      }
      if (!final) return reject(new Error(`CLI 未返回结果: ${stdout.slice(-500)}`))
      if (final.code !== 0) return reject(new Error(`${final.msg || 'CLI 失败'} (code=${final.code})`))
      resolve({ ...final, _lines: results })
    })
  })
}

function parseFid(result) {
  const fid = result?.data?.fid
  if (!fid) throw new Error('CLI 未返回目录 FID')
  return String(fid)
}

/**
 * 逐级解析网盘目录路径的 FID（FID 是动态加密串，每次查询都不同，必须现场解析）。
 * targetFolder 形如 "领创工作室分享/玩机管家"，从根目录 0 开始逐段 browse 匹配。
 */
async function resolveTargetFid(targetFolder, taskDir) {
  const segments = String(targetFolder).split('/').map((s) => s.trim()).filter(Boolean)
  if (taskDir) mkdirSync(taskDir, { recursive: true })
  let parentFid = '0'
  for (const seg of segments) {
    const args = ['browse', '--parent-fid', parentFid, '--all']
    if (taskDir) args.push('--task-dir', taskDir)
    const result = await runCli(args)

    // 带 --task-dir 时，CLI 把完整结果写进 JSONL，result 行只有 file_path；
    // 不带时 result 行自带 file_list。两种都兼容。
    let list = result?.data?.file_list || []
    if (!list.length && result?.data?.file_path && existsSync(result.data.file_path)) {
      list = readFileSync(result.data.file_path, 'utf8')
        .split('\n').filter((l) => l.trim())
        .map((l) => { try { return JSON.parse(l) } catch { return null } })
        .filter(Boolean)
    }
    const match = list.find((x) => x.filename === seg)
    if (!match) throw new Error(`归档目标目录不存在: "${seg}"（完整路径: ${targetFolder}）`)
    parentFid = String(match.fid)
  }
  return parentFid
}

/**
 * 在 parentFid 下查找名为 name 的目录；存在则复用 FID（幂等），不存在才创建。
 * 直接 create-folder 遇到同名目录会报错或建出 "xxx (1)"，重跑/断点续传必须先查。
 */
async function findOrCreateFolder(parentFid, name, taskDir) {
  const args = ['browse', '--parent-fid', parentFid, '--all']
  if (taskDir) args.push('--task-dir', taskDir)
  const result = await runCli(args)
  let list = result?.data?.file_list || []
  if (!list.length && result?.data?.file_path && existsSync(result.data.file_path)) {
    list = readFileSync(result.data.file_path, 'utf8')
      .split('\n').filter((l) => l.trim())
      .map((l) => { try { return JSON.parse(l) } catch { return null } })
      .filter(Boolean)
  }
  const existing = list.find((x) => x.filename === name && (x.dir || x.file_type === '0' || x.category === 0))
  if (existing) {
    log(`  目录已存在，复用: ${name}`)
    return String(existing.fid)
  }
  const versionResult = await runCli(['create-folder', '--dir-path', name, '--parent-fid', parentFid])
  return parseFid(versionResult)
}

function parseUploadFids(results) {
  const map = {}
  for (const line of results) {
    if (line.type === 'list' && line.code === 0 && line.data?.fileName && line.data?.fileId) {
      map[line.data.fileName] = String(line.data.fileId)
    }
  }
  return map
}

// ---------- 下载与 MD5 ----------
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function downloadAndVerify(file, destDir, attempts = 3) {
  const dest = join(destDir, basename(file.name))
  let lastError
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      log(`  下载 ${file.name} (${(file.size / 1048576).toFixed(1)} MB)${attempt > 1 ? ` [重试 ${attempt}/${attempts}]` : ''}`)
      // 服务器到 GitHub 偶发连接卡死，加 60s 超时避免无限挂起。
      const res = await fetch(file.downloadUrl, {
        redirect: 'follow',
        signal: AbortSignal.timeout(60_000),
      })
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`)

      const hash = createHash('md5')
      await pipeline(
        Readable.fromWeb(res.body),
        async function* (source) {
          for await (const chunk of source) {
            hash.update(chunk)
            yield chunk
          }
        },
        createWriteStream(dest)
      )
      const md5 = hash.digest('hex')
      if (file.md5 && md5 !== file.md5.toLowerCase()) {
        throw new Error(`MD5 不符: 期望 ${file.md5}, 实际 ${md5}`)
      }
      log(`  MD5 通过 ${file.name}`)
      return dest
    } catch (err) {
      lastError = err
      rmSync(dest, { force: true })
      if (attempt < attempts) {
        const wait = attempt * 3000
        log(`  下载失败 (${err instanceof Error ? err.message : err})，${wait / 1000}s 后重试`)
        await sleep(wait)
      }
    }
  }
  throw new Error(`下载失败 ${file.name}: ${lastError instanceof Error ? lastError.message : lastError}`)
}

// ---------- 单个任务处理 ----------
async function processTask(task) {
  log(`领取任务: ${task.softwareName} ${task.version} → ${task.targetFolder} (${task.files.length} 个文件)`)

  const claimed = await apiPost({ action: 'claim', versionId: task.versionId })
  if (!claimed.success) {
    log(`  跳过: ${claimed.reason || '领取失败'}`)
    return false
  }

  const tmpDir = join(CONFIG.downloadDir, `v${task.versionId}-${Date.now()}`)
  mkdirSync(tmpDir, { recursive: true })

  try {
    const localFiles = []
    for (const file of task.files) {
      localFiles.push(await downloadAndVerify(file, tmpDir))
    }

    // 归档目录优先级：
    // 1) 配置了 targetFolder（如 "领创工作室分享/玩机管家"）→ 现场逐级解析 FID，
    //    用真实父 FID 在其下建 <版本> 目录（FID 动态加密，不能写死）。
    // 2) 未配置 → 沿用旧行为：dir-path "ADMT/<版本>"，省略 parent-fid 在默认目录创建。
    //    注意夸克 API 对 --parent-fid 0/根目录建文件夹会返回 12005 文件无权限。
    let folderPath
    let versionFid
    if (CONFIG.targetFolder) {
      const parentFid = await resolveTargetFid(CONFIG.targetFolder, tmpDir)
      folderPath = `${CONFIG.targetFolder}/${task.version}`
      versionFid = await findOrCreateFolder(parentFid, task.version, tmpDir)
    } else {
      folderPath = `${CONFIG.shareTitlePrefix}/${task.version}`
      const versionResult = await runCli(['create-folder', '--dir-path', folderPath])
      versionFid = parseFid(versionResult)
    }
    log(`  网盘目录 FID: ${versionFid} (${folderPath})`)

    log('  开始上传...')
    const uploadResult = await runCli(['upload', ...localFiles, '--parent-fid', versionFid])
    const fidMap = parseUploadFids(uploadResult._lines || [])

    if (Object.keys(fidMap).length === 0) {
      const names = uploadResult.data?.fileNames || localFiles.map((p) => basename(p))
      const fids = uploadResult.data?.fids || []
      names.forEach((name, i) => { if (fids[i]) fidMap[name] = String(fids[i]) })
    }
    if (Object.keys(fidMap).length === 0) throw new Error('上传后未获取到任何文件 FID')

    const allFids = Object.values(fidMap)
    const shareResult = await runCli([
      'share', ...allFids,
      '--title', `${CONFIG.shareTitlePrefix} ${task.version}`,
      '--url-type', '1',
      '--expired-type', '1',
    ])
    const shareUrl = shareResult.data?.share_url
    if (!shareUrl) throw new Error('分享接口未返回 share_url')

    await apiPost({
      action: 'complete',
      versionId: task.versionId,
      shareUrl,
      fids: fidMap,
      targetFolder: task.targetFolder,
    })
    log(`  完成: ${shareUrl}`)
    return true
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    log(`  失败: ${message}`)
    try {
      await apiPost({ action: 'fail', versionId: task.versionId, error: message })
    } catch (reportErr) {
      log(`  回执失败状态也失败: ${reportErr instanceof Error ? reportErr.message : reportErr}`)
    }
    return false
  } finally {
    rmSync(tmpDir, { recursive: true, force: true })
  }
}

async function runOnce() {
  try {
    const { tasks, scanned, skipped } = await apiGetTasks()
    log(`扫描 ${scanned} 个软件，待上传 ${tasks.length} 个任务`)
    for (const note of skipped || []) log(`  跳过: ${note}`)
    for (const task of tasks) {
      await processTask(task)
    }
  } catch (err) {
    log(`轮询失败: ${err instanceof Error ? err.message : err}`)
  }
}

async function main() {
  log(`启动夸克归档执行器 (API=${CONFIG.apiBase}, 引导文件=${configFile})`)
  await refreshConfig()
  log(`数据库配置已加载 (CLI=${CONFIG.cliPath}, 轮询=${Math.round(CONFIG.pollIntervalMs / 60000)} 分钟)`)
  await runOnce()
  if (RUN_ONCE) return

  const scheduleNext = async () => {
    await new Promise((resolve) => setTimeout(resolve, CONFIG.pollIntervalMs))
    try {
      await refreshConfig()
    } catch (err) {
      log(`刷新数据库配置失败，沿用上次配置: ${err instanceof Error ? err.message : err}`)
    }
    await runOnce()
    scheduleNext()
  }
  scheduleNext()
}

main().catch((err) => {
  console.error('[FATAL]', err)
  process.exit(1)
})
