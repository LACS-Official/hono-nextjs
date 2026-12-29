export interface ChangelogRelease {
  version: string
  date: string
  isLatest?: boolean
  tagline: string
  summary: string
  features: string[]
  improvements: string[]
}

export const changelogData: ChangelogRelease[] = [
  {
    version: 'v1.5.0',
    date: '2026-12-28',
    isLatest: true,
    tagline: '多库自动故障转移、每日自动备份与全面安全加固',
    summary: '相比 v1.4.0，本次围绕「数据高可用 + 安全合规 + 本地 Agent 自动化」完成大版本升级：上线 Neon 业务主库多库自动故障转移与 Webhook 告警、每日自动备份，接入 Neon Realtime、MCP 服务与夸克网盘归档调度，全面封堵 2FA/登录/安全入口/激活码/登录日志等越权与爆破漏洞，并下线崩溃日志监控。',
    features: [
      '多数据库自动故障转移：业务主库（Neon）遇 402/断连/超时自动切健康备库，恢复后每分钟自动回切，业务 SQL 错误不误切换；配置持久化于 system_settings 并支持 PostgREST / PostgreSQL 双通道读取',
      '数据库自动备份：每日首次保活调用自动备份 public 全表快照（JSON+gzip+sha256），支持手动立即备份、保留最近 14 份、多级存储（Supabase Storage / 独立备库备份表 / 本地磁盘）与备份历史面板',
      '故障转移 Webhook 告警：主库不可用自动切换、主库恢复回切、全部候选库不可用三类事件推送，带节流防止刷屏',
      'MCP 服务：支持本地 Agent 管理业务数据，新增面板总开关、数据库存储的访问密钥（面板生成管理）与 lacs_create_software 工具',
      'Neon Realtime 实时订阅面板：管理员会话或 API Key 签发能力后可实时订阅 software 表变更',
      '夸克网盘归档调度：安装包自动归档至指定目录，支持 FID 动态解析、幂等建目录、下载重试/超时与配置存系统设置库，配套 Windows 常驻启停与开机自启脚本',
      '安全入口与登录改造：新增服务端 /api/auth/login 预检与登录失败/IP 防御，安全入口改为签名 Cookie，不再向前端返回明文入口码',
      '2FA 全链路加固：setup/verify-binding/disable/status/verify-login 均需管理员会话，绑定使用服务端 HMAC 一次性令牌，登录强制 lacs_2fa 门禁'
    ],
    improvements: [
      '硬性规则：Supabase 仅用于 Auth/系统设置/配置存储，永久禁止作为业务数据主库/备库；配置归一化、运行时、切换/保存操作全部强制拦截（返回 409）',
      '修复配置读取失败时回退环境变量导致主库指向已 402 旧 Neon 的问题：多键名 Supabase 读取 + PostgreSQL 直连兜底，并在面板展示读取通道与错误诊断',
      '激活码验证接口新增每 IP 频率限制与连续失败锁定，统一错误文案且不再泄露激活码元数据；登录日志接口改为管理员鉴权并由服务端推导身份/IP',
      '删除可被滥用的 record-login-success / record-login-failure 与 entrance-status 接口；客户端 IP 解析只信任最右可信代理跳数',
      '统一业务库驱动为 drizzle-orm/node-postgres，激活码、IP 地理与系统平台统计全部接入故障转移连接池',
      '取消 Supabase 业务表自动初始化逻辑（业务数据已固定由 Neon 等独立数据库承载），同步精简面板与脚本',
      '移除崩溃日志监控：下线崩溃上报/遥测接口、管理页、相关数据模块与 MCP 工具，聚焦核心业务',
      '版本号统一升至 v1.5.0：package.json、更新日志数据、CHANGELOG.md、首页、更新日志页、侧边栏与 README 同步更新',
      '更新日志收口至后台「关于」页面（/admin/about），公开首页不再展示或链接更新日志；系统设置页由整页大卡片改为按「外观偏好 / 安全与访问 / 通知与推送 / 服务与集成 / 网络与数据」分类 Tab 切换',
      '修复设置审计日志不生效：变更记录持久化写入 Supabase system_settings_audit_log（REST 优先 + PostgreSQL 兜底），并修正日志查询的外键嵌入报错；面板自动任务每次调用自动清理超过 30 天的审计日志;「Supabase 保活监控」更名为「面板自动任务」，原 /api/cron/keep-alive 路由与调用命令保持不变',
      '数据库健康探测防误报：每个候选库连续探测 2 次（单次 4s 超时）全部失败才判定不可用；无可用备库时告警改为「业务主库不可用（当前无可用备库）」，不再误报「所有候选数据库均不可用」'
    ]
  },
  {
    version: 'v1.4.0',
    date: '2026-11-26',
    tagline: '安全加固与批量操作能力升级',
    summary: '修复管理 API Key 泄露、鉴权缺失与输入清洗失效等安全隐患，补齐审计日志筛选与访问量分析等缺陷，并上线完整版版本对比、激活码批量操作与排名导出等增强功能。',
    features: [
      '完整版版本对比组件：支持时间线模式、体积差、时间差与版本哈希对比',
      '激活码批量操作：多选框选、批量删除与批量 CSV 导出',
      '软件排名页 CSV 导出：后端 ranking 接口新增 format=csv，一键导出全部排名数据',
      '导航交互接线：个人资料、设置与通知铃铛接入真实页面路由'
    ],
    improvements: [
      '安全加固：移除全部前端 NEXT_PUBLIC_API_KEY 请求头，API Key 漏配改为 fail-closed，恢复审计日志与激活码统计接口鉴权',
      '输入清洗中间件真实拦截危险字符，清理泄露密钥片段/设备指纹/用户邮箱的 DEBUG 日志',
      '审计日志日期筛选由 eq 改为 gte/lte 区间查询，Excel 导出格式明确映射并消除中文乱码',
      '版本历史降级数据增加 degraded 标记，前端明确提示；分页解析增加缺失兜底',
      '软件访问量分析改用同源相对路径，修复 404 误报网络错误',
      '版本号统一为构建时注入，README 从过时的 2.2.0 对齐，新增脱敏 .env.example'
    ]
  },
  {
    version: 'v1.3.2',
    date: '2026-11-25',
    tagline: '公告草稿、活动图标与公告中心等多项修复',
    summary: '修复软件公告草稿在管理端不可见、仪表盘最近活动图标全部退化为默认时钟、公告中心软件列表加载失败与旧版版本管理器字段读取等问题，提升后台可用性与数据一致性。',
    features: [],
    improvements: [
      '软件公告管理页新增 includeUnpublished 参数，草稿公告可在管理端查看/编辑/删除，客户端仍只展示已发布内容',
      '仪表盘「最近活动」保留细分事件类型，按软件新增/更新、激活码生成/使用、软件使用分别渲染对应图标与颜色',
      '修复 /admin/announcements 请求不存在的 /api/software 路由与错误参数，软件列表恢复正常加载',
      '旧版 VersionManager 兼容后端直接返回数组的版本列表结构'
    ]
  },
  {
    version: 'v1.3.1',
    date: '2026-11-17',
    tagline: 'Supabase 免费版保活与后台可观测性增强',
    summary: '新增专用保活端点和后台可视化监控卡片，通过定时真实数据库查询规避免费项目因 7 天无活动被自动暂停的风险，并复用现有 Webhook 通道提供异常告警。',
    features: [
      'Supabase 保活端点 (/api/cron/keep-alive)：通过 PostgREST 发起真实数据库查询，双表探针容错判定，保持免费项目活跃',
      '保活端点复用现有 Cron Secret 鉴权体系，支持 Query / Header / Vercel Cron / 管理员会话四种渠道',
      '探针失败时复用多平台 Webhook 机器人推送告警，支持 ?alert=1 主动验证告警链路连通性',
      '系统设置页「Supabase 保活监控」卡片：手动探测、实时状态展示、1Panel 命令一键复制、告警通道测试'
    ],
    improvements: [
      '保活端点响应内置 1Panel / crontab 可直接复制的定时命令，推荐每 6 小时执行一次',
      '长期生产环境建议升级 Supabase Pro 以获得永不暂停的服务保障'
    ]
  },
  {
    version: 'v1.3.0',
    date: '2026-10-18',
    tagline: '智能化运维、可观测性与企业级中枢平台成熟',
    summary: '引入 1Panel 外部定时同步鉴权体系、全生命周期崩溃监控、多平台 Webhook 机器人告警、DAU/MAU 深度留存漏斗、统一公告中枢与真 CSV 导出。',
    features: [
      '1Panel / Linux crontab 外部计划任务鉴权：新增专用 Cron Secret，支持 Bearer / Header / Query 多重验证与防刷测试',
      '系统设置中枢全自动化：1Panel 定时执行 Shell 脚本指令依据当前实际域名动态生成，支持一键复制与密钥随机生成',
      '多平台 Webhook 机器人告警：覆盖钉钉、企业微信、飞书与自定义 Webhook，实时通知可疑登录、VIP激活、系统错误',
      '邮件通知引擎集成：支持 Resend API 与 QQ、163、Gmail、阿里云 SMTP 快捷预设及实时发信测试',
      '统一公告管理中心 (/admin/announcements)：集中聚合与调度网站站点公告与软件客户端系统公告',
      '网站画像主页 (/admin/websites/[id])：聚合横幅与公告指标，支持站点资料原位编辑与级联管理',
      '网站公告独立运维页面：支持置顶、四级状态类型（通知/警告/紧急/成功）、排序与发布状态快捷切换',
      '客户端崩溃日志监控系统 (/admin/crash-reports)：异常堆栈精准捕捉、设备型号与操作系统分布透视',
      '深度用户行为与留存分析：今日活跃设备 (DAU)、月活粘性比 (DAU/MAU)、24小时时段分布热力图、多步漏斗转化',
      '全站真 CSV 数据导出：封装 UTF-8 BOM 通用导出，解决 Excel 中文乱码，实装软件库列表、设备明细与使用流水导出',
      '生态矩阵公开展示页 (/aboutus)：上线 Apple-Craft 极简生态官网，公开展示旗下项目、分站、社群与联络渠道'
    ],
    improvements: [
      '全站 404 死链彻底清零：修复仪表板「管理公告」404、网站列表「查看详情」404、软件列表「统计数据」404',
      '侧边栏导航规范化：左侧导航正式挂载「公告中心」与「登录日志」，右上角醒目标记当前版本号 v1.3.0',
      '清理废弃历史空文件夹：彻底删除 app/admin/database-sync 与 app/admin/settings',
      'CORS 跨域扩展：支持 admtapk.lacs.cc 与 *.lacs.cc 全系子域名安全调用'
    ]
  },
  {
    version: 'v1.2.3',
    date: '2026-09-05',
    tagline: '软件版本管理查询增强与稳定性调优',
    summary: '优化软件版本管理列表的排序逻辑与查询性能，修复软件详情页在特定异常数据下的空指针兜底防护。',
    features: [
      '增强软件历史版本查询与下载地址回溯',
      '提升版本历史切换与多网盘链接展示稳定性'
    ],
    improvements: [
      '优化软件详情页空数据防护机制',
      '微调管理端骨架屏过渡动画'
    ]
  },
  {
    version: 'v1.2.2',
    date: '2026-07-17',
    tagline: '移动端响应式体验与表格交互优化',
    summary: '优化管理员后台数据表格在小屏移动端的横向滑动与卡片自适应呈现，提升激活码列表批量操作与防抖查询效率。',
    features: [
      '移动端卡片式自适应视图切换',
      '激活码防抖即时搜索'
    ],
    improvements: [
      '优化表格分页组件交互细节',
      '减少不必要的重渲染以提高加载速度'
    ]
  },
  {
    version: 'v1.2.1',
    date: '2026-07-15',
    tagline: '设备行为记录合规脱敏与隐私保护',
    summary: '强化设备指纹脱敏机制，确保使用记录流水遵循个人隐私合规标准，优化敏感配置掩码显示策略。',
    features: [
      '设备硬件序列号动态掩码展示与一键显隐切换',
      '敏感配置项脱敏保护'
    ],
    improvements: [
      '提高用户行为接口入库吞吐量',
      '精简未使用的依赖包体积'
    ]
  },
  {
    version: 'v1.2.0',
    date: '2026-07-12',
    tagline: '生态矩阵信息管理、爱心捐赠与 API 文档体系',
    summary: '上线信息管理中心，涵盖官方联系方式、自媒体矩阵、交流群、项目与分站数据库模型与后台配置，集成爱心捐赠与 API 交互文档。',
    features: [
      '信息管理中心 (/admin/info-management)：全生命周期配置团队、社群、分站与自媒体',
      '捐赠人员管理 (/admin/donors)：爱心名单维护，支持纯文本 JSON 数组批量导入',
      '交互式 API 文档 (/admin/api-docs)：后台集成自动化 API 检索与在线调试文档'
    ],
    improvements: [
      '重构统一导航菜单结构，支持折叠与状态记忆',
      '统一 API 响应格式标准'
    ]
  },
  {
    version: 'v1.1.2',
    date: '2026-02-10',
    tagline: '激活码统计组件与系统审计安全拦截',
    summary: '完善激活码数据统计分析组件与系统操作审计日志链路，优化黑名单设备校验与拦截过滤规则。',
    features: [
      '激活码状态实时图表统计',
      '黑名单设备数据库级拦截'
    ],
    improvements: [
      '完善系统操作审计日志链路',
      '优化错误捕获提示'
    ]
  },
  {
    version: 'v1.1.1',
    date: '2026-02-10',
    tagline: '激活码详情页面渲染与客户端错误处理热修复',
    summary: '修复管理员激活码详情页面在空数据状态下的渲染异常，完善激活码 API 客户端请求错误捕获机制。',
    features: [
      '激活码详情状态色彩徽标高亮',
      '优化 API 客户端超时重试'
    ],
    improvements: [
      '修复空指针异常导致的页面白屏',
      '完善表单验证错误反馈'
    ]
  },
  {
    version: 'v1.1.0',
    date: '2026-02-10',
    tagline: '管理后台全面现代化重构与深色模式支持',
    summary: '全站迁移至 Tailwind CSS + Radix UI 现代交互规范，支持深色/明亮主题平滑切换，上线独立系统设置与登录审计日志。',
    features: [
      '全新设计系统：迁移至现代极简设计语言与 Radix UI',
      '深色主题模式 (Dark Mode)：一键切换并记忆用户偏好',
      '独立系统设置库：远程动态下发参数无需重启服务',
      '登录审计流水：记录登录 IP、设备型号、浏览器与时间戳'
    ],
    improvements: [
      '全面优化移动端侧边栏抽屉与头部自适应',
      '重构权限校验，部分公开路由解耦'
    ]
  },
  {
    version: 'v1.0.2',
    date: '2025-09-30',
    tagline: '统一数据库连接池重构与站点多维元数据扩展',
    summary: '合并异构数据库连接为统一 PostgreSQL/Neon 连接池，为托管网站扩展分类、描述、Logo 等富元数据，统一中国时区。',
    features: [
      '网站多维元数据：新增 Logo、分类与详细描述字段',
      '统一连接池：整合分散的 Drizzle 客户端连接'
    ],
    improvements: [
      '统一 Asia/Shanghai 时间戳规范化入库',
      '优化数据库断线自动重连策略'
    ]
  },
  {
    version: 'v1.0.1',
    date: '2025-08-29',
    tagline: '全局 CORS 跨域重构与行为频率限制微调',
    summary: '重构统一跨域资源共享 (CORS) 拦截器，解决多端调用头信息丢失问题，调整用户行为记录 API 的频率限制阈值。',
    features: [
      '动态 Origin 识别与 OPTIONS 预检高效响应',
      '行为记录 API 动态频控'
    ],
    improvements: [
      '修复特定反向代理场景下的请求头过滤异常',
      '精简返回体中的冗余字段'
    ]
  },
  {
    version: 'v1.0.0',
    date: '2025-08-21',
    tagline: '全栈核心业务架构正式落地与首发版本发布',
    summary: '基于 Hono + Next.js App Router 混合架构构建核心服务，落地 GitHub OAuth 登录、软件库版本管理、激活码鉴权与基础行为统计闭环。',
    features: [
      '双重鉴权中枢：支持 GitHub OAuth 与 API Key 鉴权',
      '核心软件库：软件基本资料、版本发布历史、多渠道下载链接',
      '激活码兑换系统：一键批量生成、核销验证与有效期管控',
      '设备连接流水：设备唯一性标识接入与连接频次初级统计'
    ],
    improvements: [
      '统一统一的 API 路由分发标准',
      '奠定 Neon Serverless PostgreSQL 数据底座'
    ]
  }
]
