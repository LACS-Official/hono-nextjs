# 安装包自动归档到夸克网盘

发版后自动把各平台安装包上传到夸克网盘，并把永久分享链接写回版本数据，供官网与 API 展示。

## 架构

```
GitHub Release (checksums.json)
        ↓ 版本同步 cron (/api/cron/github-sync)
Vercel API：只记录任务状态（metadata.quarkSync）
        ↓ GET /api/cron/quark-sync
自建服务器执行器：下载 → 校验 MD5 → 夸克 CLI 上传 → 生成分享链接
        ↓ POST /api/cron/quark-sync
Vercel API：写回 downloadLinks.quark
```

分工原因：夸克授权绑定本机设备、安装包 100MB+ 需要分片上传，Vercel Serverless 既没有本地授权态也扛不住大文件，所以 Vercel 只做调度和状态记录，实际上传放服务器。

**配置存放位置**：全部在 hono API 自带数据库 `system_settings` 表（category = `quark_sync`），后台路径「系统设置 → 基础设置 → GitHub 与外部集成 → 夸克归档执行器」。**不再使用任何 `QUARK_*` 环境变量**。

## 一、数据库配置项

| 设置键 | 说明 | 默认值 |
| --- | --- | --- |
| `quark_worker_token` | 执行器请求 API 的身份凭证，后台可一键生成 | 空（必须配置） |
| `quark_cli_path` | 服务器上 `quark-drive.cjs` 的绝对路径 | 空（必须配置） |
| `quark_poll_interval_minutes` | 轮询间隔（分钟） | `10` |
| `quark_root_fid` | 一级目录的父目录 FID，`0` 为网盘根目录 | `0` |
| `quark_download_dir` | 下载临时目录 | `/tmp/admt-quark-sync` |
| `quark_share_title_prefix` | 分享标题前缀，以及未配置目标目录时的网盘一级目录名 | `ADMT` |
| `quark_target_folder` | **归档目标目录**（从网盘根目录算起，用 `/` 分隔，例如 `领创工作室分享/玩机管家`）；版本目录自动建在其下。留空则退回 `<share_title_prefix>/<版本>` 放在默认目录 | 空 |
| `quark_sync_repos` | 归档仓库白名单，逗号分隔；留空处理全部 | 空 |
| `quark_folder_prefix` | 任务清单里的一级目录名；留空用软件名 | 空 |
| `quark_session_input` | 传给夸克 CLI 的会话描述 | `自动归档 ADMT 安装包` |

保存后立即生效：worker 每轮都会重新拉取 `/api/cron/quark-sync?action=config`，轮询间隔在下一轮生效，无需重启进程。

**关于归档目标目录**：夸克 FID 是动态加密串（每次查询都不同，不能写死），worker 每轮用 `browse` 从根目录逐级解析 `quark_target_folder` 的 FID，再在其下创建 `<版本>` 目录。注意夸克 API 对以 `--parent-fid 0`（根目录）直接建文件夹会返回 `12005 文件无权限`，因此目标目录必须已存在（先在网盘里手动建好路径），worker 只在其中建版本子目录。当前已配置为 `领创工作室分享/玩机管家`。

接口鉴权优先级：请求携带的 token 先与数据库里的 `quark_worker_token` 比对；不匹配时再走统一 Cron 鉴权（`CRON_SECRET` / `API_KEY` / Vercel Cron / 管理员会话），因此原有定时任务不受影响。

## 二、服务器准备

1. Node.js 18+。
2. 把夸克网盘 Skill 的 `quark-drive.cjs` 与 `hash-worker.cjs` 放到同一目录（例如 `/opt/quark-drive/`）。
3. 在服务器上**单独完成夸克授权**（授权绑定设备，不能复用本机凭证）。夸克 CLI 只允许在 Agent 环境运行，裸 shell 需要显式声明 WorkBuddy 运行时目录；worker 内部会自动注入同一变量，这里手动登录要带上：

   ```bash
   WORKBUDDY_CONFIG_DIR=/opt/quark-drive/.workbuddy node /opt/quark-drive/quark-drive.cjs login
   WORKBUDDY_CONFIG_DIR=/opt/quark-drive/.workbuddy node /opt/quark-drive/quark-drive.cjs get-user-info
   ```

4. 把 `scripts/quark-sync-worker.mjs` 放到服务器。
5. 在后台保存上面的数据库配置，点「复制执行器配置」，把得到的 JSON 保存为脚本同目录的 `quark-sync-worker.config.json`：

   ```json
   {
     "apiBase": "https://你的API域名",
     "token": "lacs_quark_..."
   }
   ```

   这个文件只有两个字段（用于启动时找到 API 并鉴权），其余参数全部从数据库读取。可用 `--config /path/to/config.json` 指定其他位置。

## 三、运行与常驻

试运行一次：

```bash
node scripts/quark-sync-worker.mjs --once
```

常驻运行（systemd 示例，无需任何环境变量）：

```ini
[Unit]
Description=ADMT Quark Sync Worker
After=network-online.target

[Service]
Type=simple
WorkingDirectory=/opt/hono-nextjs
ExecStart=/usr/bin/node scripts/quark-sync-worker.mjs
Restart=always
RestartSec=30

[Install]
WantedBy=multi-user.target
```

也可用 crontab 每 10 分钟跑一次 `node scripts/quark-sync-worker.mjs --once`。

## 四、目录与分享规则

- 网盘目录：`ADMT/<版本号>/`，由 `create-folder` 幂等创建，重复运行不会建出重复目录。
- 每个版本的所有安装包一起生成一个**永久公开分享链接**（`url-type=1`、`expired-type=1`）。
- 分享链接写回该版本的 `downloadLinks.quark`，API 与官网的版本管理页会自动展示。
- 下载后逐个校验 `checksums.json` 中的 MD5，不一致即丢弃并标记失败，不会上传损坏文件。

## 五、失败与重试

- 上传失败会 `POST fail` 回执，记录错误原因并累加次数。
- 领取后 30 分钟未完成视为僵尸任务，可重新领取。
- 同一版本最多重试 5 次，超过后跳过并在任务列表里给出提示。
- 已成功归档的版本不会重复上传。

## 六、Windows 本机部署（实测可用）

服务器到 GitHub 下载不稳定时，可直接把执行器跑在 Windows 本机（夸克 CLI 已在本机授权，环境检测天然通过）。

1. 引导文件 `scripts/quark-sync-worker.config.json` 在标准两字段之外，可加**本地覆盖字段**（优先于数据库值，不影响其他机器）：

   ```json
   {
     "apiBase": "https://你的API域名",
     "token": "lacs_quark_...",
     "cliPath": "C:/Users/<你>/.../quarkclouddrive/scripts/quark-drive.cjs",
     "downloadDir": "C:/Users/<你>/AppData/Local/Temp/admt-quark-sync"
   }
   ```

   token 可从后台「复制执行器配置」获取，无需明文写进代码；该文件被 `.gitignore` 忽略，不会入库。

2. 试运行：`node scripts/quark-sync-worker.mjs --once`（本机下载 GitHub 安装包通常比海外服务器快且稳）。

3. 后台常驻（双击即可，隐藏窗口，日志写入 `scripts/quark-worker.log`）：
   - `scripts/quark-worker-start.vbs`：启动
   - `scripts/quark-worker-stop.vbs`：停止
   - `scripts/quark-worker-autostart.vbs`：安装/移除开机自启（在「启动」文件夹放快捷方式）

   三者用系统 node（`C:\Program Files\nodejs\node.exe`，v18+）。

**已修复的坑**：夸克 API 对 `--parent-fid 0`（根目录）直接建文件夹会返回 `12005 文件无权限`。worker 现在用 `create-folder --dir-path "ADMT/<版本>"` 一次建好多级目录，全程省略 parent-fid，CLI 会在默认目录「来自：WorkBuddy」下创建。手动排查时不要用 `--parent-fid 0` 测。

**错误排查**：夸克 CLI 的错误 JSON 走 stdout 而非 stderr，worker 已修正为从 stdout 的 `type=result` 行提取 `msg`，失败日志能直接看到真实原因。

## 七、从旧环境变量方式迁移

旧版设置过的 `QUARK_API_BASE`、`QUARK_CRON_SECRET`、`QUARK_CLI_PATH` 等环境变量已全部忽略。把值填到后台对应配置项，生成 `quark_worker_token`，复制引导 JSON 到服务器即可。若数据库未配置 `quark_worker_token`，仍可用原 `CRON_SECRET` 作为兜底鉴权。
