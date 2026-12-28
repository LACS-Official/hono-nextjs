-- Supabase 业务表初始化（由 Neon 结构 + 核心数据自动生成，幂等可重复执行）
-- 生成时间：2026-12-28T12:49:45.089Z

-- 0. 序列（serial 列的默认值依赖，必须先建）
CREATE SEQUENCE IF NOT EXISTS public."about_us_info_id_seq";
CREATE SEQUENCE IF NOT EXISTS public."announcements_id_seq";
CREATE SEQUENCE IF NOT EXISTS public."banners_id_seq";
CREATE SEQUENCE IF NOT EXISTS public."contact_info_id_seq";
CREATE SEQUENCE IF NOT EXISTS public."donors_id_seq";
CREATE SEQUENCE IF NOT EXISTS public."download_stats_id_seq";
CREATE SEQUENCE IF NOT EXISTS public."group_chats_id_seq";
CREATE SEQUENCE IF NOT EXISTS public."software_announcements_id_seq";
CREATE SEQUENCE IF NOT EXISTS public."software_id_seq";
CREATE SEQUENCE IF NOT EXISTS public."software_version_history_id_seq";
CREATE SEQUENCE IF NOT EXISTS public."websites_id_seq";

-- 1. 建表（不含外键，外键在全部表创建后统一添加）
CREATE TABLE IF NOT EXISTS public."websites" (
  "id" integer NOT NULL DEFAULT nextval('websites_id_seq'::regclass),
  "name" character varying(255) NOT NULL,
  "domain" character varying(255) NOT NULL,
  "is_active" boolean NOT NULL DEFAULT true,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  "description" text,
  "category" character varying(100),
  "logo" text,
  "is_show_about_us" boolean NOT NULL DEFAULT false,
  CONSTRAINT "websites_pkey" PRIMARY KEY (id),
  CONSTRAINT "websites_domain_unique" UNIQUE (domain)
);
CREATE TABLE IF NOT EXISTS public."software" (
  "id" integer NOT NULL DEFAULT nextval('software_id_seq'::regclass),
  "name" character varying(255) NOT NULL,
  "name_en" character varying(255),
  "description" text,
  "description_en" text,
  "current_version" character varying(50) NOT NULL,
  "official_website" text,
  "category" character varying(100),
  "tags" jsonb,
  "system_requirements" jsonb,
  "is_active" boolean NOT NULL DEFAULT true,
  "sort_order" integer DEFAULT 0,
  "metadata" jsonb,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  "openname" character varying(255),
  "filetype" character varying(50),
  "view_count" integer NOT NULL DEFAULT 0,
  "logo_url" text,
  CONSTRAINT "software_pkey" PRIMARY KEY (id),
  CONSTRAINT "software_name_unique" UNIQUE (name)
);
CREATE TABLE IF NOT EXISTS public."software_version_history" (
  "id" integer NOT NULL DEFAULT nextval('software_version_history_id_seq'::regclass),
  "software_id" integer NOT NULL,
  "version" character varying(50) NOT NULL,
  "release_date" timestamp with time zone NOT NULL,
  "release_notes" text,
  "release_notes_en" text,
  "download_links" jsonb,
  "file_size" character varying(50),
  "file_size_bytes" integer,
  "file_hash" character varying(128),
  "is_stable" boolean NOT NULL DEFAULT true,
  "is_beta" boolean NOT NULL DEFAULT false,
  "is_prerelease" boolean NOT NULL DEFAULT false,
  "version_type" character varying(20) NOT NULL DEFAULT 'release'::character varying,
  "changelog_category" jsonb,
  "metadata" jsonb,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "software_version_history_pkey" PRIMARY KEY (id)
);
CREATE TABLE IF NOT EXISTS public."software_announcements" (
  "id" integer NOT NULL DEFAULT nextval('software_announcements_id_seq'::regclass),
  "software_id" integer NOT NULL,
  "title" character varying(500) NOT NULL,
  "title_en" character varying(500),
  "content" text NOT NULL,
  "content_en" text,
  "type" character varying(50) NOT NULL DEFAULT 'general'::character varying,
  "priority" character varying(20) NOT NULL DEFAULT 'normal'::character varying,
  "version" character varying(50),
  "is_published" boolean NOT NULL DEFAULT true,
  "published_at" timestamp with time zone NOT NULL DEFAULT now(),
  "expires_at" timestamp with time zone,
  "metadata" jsonb,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  "is_sticky" boolean NOT NULL DEFAULT false,
  CONSTRAINT "software_announcements_pkey" PRIMARY KEY (id)
);
CREATE TABLE IF NOT EXISTS public."download_stats" (
  "id" integer NOT NULL DEFAULT nextval('download_stats_id_seq'::regclass),
  "software_id" integer NOT NULL,
  "version_id" integer,
  "download_source" character varying(50) NOT NULL,
  "download_count" integer NOT NULL DEFAULT 0,
  "last_download_at" timestamp with time zone,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "download_stats_pkey" PRIMARY KEY (id)
);
CREATE TABLE IF NOT EXISTS public."activation_codes" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid(),
  "code" text NOT NULL,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "expires_at" timestamp with time zone NOT NULL,
  "is_used" boolean NOT NULL DEFAULT false,
  "used_at" timestamp with time zone,
  "used_by" uuid,
  "metadata" jsonb,
  "product_info" jsonb,
  "user_id" uuid,
  CONSTRAINT "activation_codes_pkey" PRIMARY KEY (id),
  CONSTRAINT "activation_codes_code_unique" UNIQUE (code)
);
CREATE TABLE IF NOT EXISTS public."app_users" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid(),
  "email" text NOT NULL,
  "password_hash" text NOT NULL,
  "nickname" text,
  "avatar_url" text,
  "vip_expire_at" timestamp with time zone,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "app_users_pkey" PRIMARY KEY (id),
  CONSTRAINT "app_users_email_unique" UNIQUE (email)
);
CREATE TABLE IF NOT EXISTS public."software_usage" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid(),
  "software_id" integer NOT NULL,
  "software_name" text NOT NULL DEFAULT '玩机管家'::text,
  "software_version" text,
  "device_fingerprint" text NOT NULL,
  "used" integer NOT NULL DEFAULT 1,
  "used_at" timestamp without time zone NOT NULL DEFAULT now(),
  "created_at" timestamp without time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp without time zone NOT NULL DEFAULT now(),
  CONSTRAINT "software_usage_pkey" PRIMARY KEY (id)
);
CREATE TABLE IF NOT EXISTS public."device_connections" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid(),
  "device_serial" text NOT NULL,
  "device_brand" text,
  "device_model" text,
  "software_id" integer NOT NULL,
  "user_device_fingerprint" text,
  "created_at" timestamp without time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp without time zone NOT NULL DEFAULT now(),
  "linked" integer NOT NULL DEFAULT 1,
  CONSTRAINT "device_connections_pkey" PRIMARY KEY (id)
);
CREATE TABLE IF NOT EXISTS public."behavior_stats" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid(),
  "stat_type" text NOT NULL,
  "software_id" integer NOT NULL,
  "stat_data" text NOT NULL,
  "stat_date" timestamp without time zone NOT NULL,
  "stat_period" text NOT NULL,
  "created_at" timestamp without time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp without time zone NOT NULL DEFAULT now(),
  CONSTRAINT "behavior_stats_pkey" PRIMARY KEY (id)
);
CREATE TABLE IF NOT EXISTS public."donors" (
  "id" integer NOT NULL DEFAULT nextval('donors_id_seq'::regclass),
  "name" character varying(255) NOT NULL,
  "donation_date" date NOT NULL,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "donors_pkey" PRIMARY KEY (id)
);
CREATE TABLE IF NOT EXISTS public."announcements" (
  "id" integer NOT NULL DEFAULT nextval('announcements_id_seq'::regclass),
  "website_id" integer NOT NULL,
  "title" character varying(255) NOT NULL,
  "content" text NOT NULL,
  "type" character varying(50) DEFAULT 'info'::character varying,
  "is_sticky" boolean DEFAULT false,
  "sort_order" integer DEFAULT 0,
  "start_date" timestamp with time zone,
  "end_date" timestamp with time zone,
  "is_active" boolean NOT NULL DEFAULT true,
  "is_published" boolean NOT NULL DEFAULT true,
  "view_count" integer DEFAULT 0,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "announcements_pkey" PRIMARY KEY (id)
);
CREATE TABLE IF NOT EXISTS public."banners" (
  "id" integer NOT NULL DEFAULT nextval('banners_id_seq'::regclass),
  "website_id" integer NOT NULL,
  "title" character varying(255) NOT NULL,
  "description" text,
  "image_url" text NOT NULL,
  "image_alt" character varying(255),
  "link_url" text,
  "link_target" character varying(20) DEFAULT '_self'::character varying,
  "sort_order" integer DEFAULT 0,
  "is_active" boolean NOT NULL DEFAULT true,
  "is_published" boolean NOT NULL DEFAULT true,
  "view_count" integer DEFAULT 0,
  "click_count" integer DEFAULT 0,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "banners_pkey" PRIMARY KEY (id)
);
CREATE TABLE IF NOT EXISTS public."about_us_info" (
  "id" integer NOT NULL DEFAULT nextval('about_us_info_id_seq'::regclass),
  "title" text NOT NULL,
  "content" text NOT NULL,
  "category" text NOT NULL,
  "display_order" integer DEFAULT 0,
  "is_published" integer DEFAULT 1,
  "metadata" jsonb,
  "created_at" timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "about_us_info_pkey" PRIMARY KEY (id)
);
CREATE TABLE IF NOT EXISTS public."contact_info" (
  "id" integer NOT NULL DEFAULT nextval('contact_info_id_seq'::regclass),
  "title" text NOT NULL,
  "description" text NOT NULL,
  "info" text NOT NULL,
  "action" text NOT NULL,
  "analytics_event" text NOT NULL,
  "created_at" timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "contact_info_pkey" PRIMARY KEY (id)
);
CREATE TABLE IF NOT EXISTS public."group_chats" (
  "id" integer NOT NULL DEFAULT nextval('group_chats_id_seq'::regclass),
  "name" text NOT NULL,
  "limit" text NOT NULL,
  "group_number" text NOT NULL,
  "qrcode" text NOT NULL,
  "join_link" text NOT NULL,
  "analytics_event" text NOT NULL,
  "created_at" timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "group_chats_pkey" PRIMARY KEY (id)
);
CREATE TABLE IF NOT EXISTS public."media_platforms" (
  "id" text NOT NULL,
  "name" text NOT NULL,
  "logo" text NOT NULL,
  "account" text NOT NULL,
  "account_id" text NOT NULL,
  "qrcode" text NOT NULL,
  "qrcode_title" text NOT NULL,
  "qrcode_desc" text NOT NULL,
  "link" text NOT NULL,
  "analytics_event" text NOT NULL,
  "created_at" timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "media_platforms_pkey" PRIMARY KEY (id)
);
CREATE TABLE IF NOT EXISTS public."projects_list" (
  "id" integer NOT NULL,
  "category" text NOT NULL,
  "category_name" text NOT NULL,
  "title" text NOT NULL,
  "description" text NOT NULL,
  "platform" text NOT NULL,
  "update_date" text NOT NULL,
  "link" text NOT NULL,
  "icon" text NOT NULL,
  "p_language" jsonb NOT NULL,
  "created_at" timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
  "background" text DEFAULT ''::text,
  CONSTRAINT "projects_list_pkey" PRIMARY KEY (id)
);

-- 2. 外键约束（已存在则忽略）
DO $$ BEGIN
  ALTER TABLE public."software_version_history" ADD CONSTRAINT "software_version_history_software_id_software_id_fk" FOREIGN KEY (software_id) REFERENCES software(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public."software_announcements" ADD CONSTRAINT "software_announcements_software_id_software_id_fk" FOREIGN KEY (software_id) REFERENCES software(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public."download_stats" ADD CONSTRAINT "download_stats_software_id_software_id_fk" FOREIGN KEY (software_id) REFERENCES software(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public."download_stats" ADD CONSTRAINT "download_stats_version_id_software_version_history_id_fk" FOREIGN KEY (version_id) REFERENCES software_version_history(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public."announcements" ADD CONSTRAINT "announcements_website_id_websites_id_fk" FOREIGN KEY (website_id) REFERENCES websites(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public."banners" ADD CONSTRAINT "banners_website_id_websites_id_fk" FOREIGN KEY (website_id) REFERENCES websites(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 3. 索引（已存在则忽略）
CREATE INDEX IF NOT EXISTS software_usage_device_fingerprint_idx ON public.software_usage USING btree (device_fingerprint);
CREATE UNIQUE INDEX IF NOT EXISTS software_usage_device_fingerprint_unique ON public.software_usage USING btree (device_fingerprint, software_id);
CREATE INDEX IF NOT EXISTS software_usage_software_id_idx ON public.software_usage USING btree (software_id);
CREATE INDEX IF NOT EXISTS software_usage_used_at_idx ON public.software_usage USING btree (used_at);
CREATE INDEX IF NOT EXISTS device_connections_device_serial_idx ON public.device_connections USING btree (device_serial);
CREATE INDEX IF NOT EXISTS device_connections_software_id_idx ON public.device_connections USING btree (software_id);
CREATE INDEX IF NOT EXISTS device_connections_user_device_fingerprint_idx ON public.device_connections USING btree (user_device_fingerprint);
CREATE INDEX IF NOT EXISTS behavior_stats_software_id_idx ON public.behavior_stats USING btree (software_id);
CREATE INDEX IF NOT EXISTS behavior_stats_stat_date_idx ON public.behavior_stats USING btree (stat_date);
CREATE INDEX IF NOT EXISTS behavior_stats_stat_type_idx ON public.behavior_stats USING btree (stat_type);
CREATE UNIQUE INDEX IF NOT EXISTS behavior_stats_unique ON public.behavior_stats USING btree (stat_type, software_id, stat_date, stat_period);

-- 4. 运行时列（与 Drizzle schema 对齐）
ALTER TABLE public."software_usage" ADD COLUMN IF NOT EXISTS "client_ip" text;
ALTER TABLE public."software_usage" ADD COLUMN IF NOT EXISTS "os_platform" text;
ALTER TABLE public."device_connections" ADD COLUMN IF NOT EXISTS "os_platform" text;

-- 4b. 安全加固：启用 RLS 并回收 anon/authenticated 权限
-- 应用通过服务端 PostgreSQL 直连（表 owner）访问，不受 RLS 影响；
-- 防止前端 anon key 经 Supabase PostgREST 读取/篡改业务表（激活码、用户、软件等）。
ALTER TABLE public."websites" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."software" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."software_version_history" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."software_announcements" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."download_stats" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."activation_codes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."app_users" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."software_usage" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."device_connections" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."behavior_stats" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."donors" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."announcements" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."banners" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."about_us_info" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."contact_info" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."group_chats" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."media_platforms" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."projects_list" ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON TABLE public."websites", public."software", public."software_version_history", public."software_announcements", public."download_stats", public."activation_codes", public."app_users", public."software_usage", public."device_connections", public."behavior_stats", public."donors", public."announcements", public."banners", public."about_us_info", public."contact_info", public."group_chats", public."media_platforms", public."projects_list" FROM anon';
    EXECUTE 'REVOKE ALL ON SEQUENCE public."about_us_info_id_seq", public."announcements_id_seq", public."banners_id_seq", public."contact_info_id_seq", public."donors_id_seq", public."download_stats_id_seq", public."group_chats_id_seq", public."software_announcements_id_seq", public."software_id_seq", public."software_version_history_id_seq", public."websites_id_seq" FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON TABLE public."websites", public."software", public."software_version_history", public."software_announcements", public."download_stats", public."activation_codes", public."app_users", public."software_usage", public."device_connections", public."behavior_stats", public."donors", public."announcements", public."banners", public."about_us_info", public."contact_info", public."group_chats", public."media_platforms", public."projects_list" FROM authenticated';
    EXECUTE 'REVOKE ALL ON SEQUENCE public."about_us_info_id_seq", public."announcements_id_seq", public."banners_id_seq", public."contact_info_id_seq", public."donors_id_seq", public."download_stats_id_seq", public."group_chats_id_seq", public."software_announcements_id_seq", public."software_id_seq", public."software_version_history_id_seq", public."websites_id_seq" FROM authenticated';
  END IF;
END $$;

-- 5. 核心数据（幂等写入）
INSERT INTO public."software" ("id", "name", "name_en", "description", "description_en", "current_version", "official_website", "category", "tags", "system_requirements", "is_active", "sort_order", "metadata", "created_at", "updated_at", "openname", "filetype", "view_count", "logo_url") VALUES
(1, '玩机管家', 'ADMT (Android Device Management Tool)', '一站式 Android 玩机与刷机桌面工具：设备概览与实时监控、ADB 工具箱、Fastboot 刷机与救砖向导、Root 修补、多品牌 ROM 中心、设备互联与 AI 助手。基于 Tauri v2 + Rust + React 构建，支持 Windows / macOS / Linux 三平台，免费开源、无需注册，设备数据全部留在本机。', 'An all-in-one desktop toolkit for Android enthusiasts: device overview & real-time hardware monitoring, ADB toolbox, Fastboot flashing & rescue wizard, Root patching, multi-brand ROM center, device interconnection and an AI assistant. Built with Tauri v2 + Rust + React for Windows, macOS and Linux.', '1.6.0', 'https://admt.lacs.cc', '桌面工具', '["Android","设备管理","刷机","Root","ADB","Tauri","跨平台","开源"]'::jsonb, '{"linux":"Linux x86_64 (AppImage / deb / rpm)","macos":"macOS 12 及以上 (x64 / Apple Silicon)","windows":"Windows 10 及以上 (x64)"}'::jsonb, true, 1, '{"license":"Apache-2.0","codeRepo":"https://github.com/LACS-Official/admt","softwareId":1,"releasePage":"https://github.com/LACS-Official/admt/releases","quarkSyncRepo":"LACS-Official/admt"}'::jsonb, '2026-12-28T11:48:48.788Z'::timestamp with time zone, '2026-12-28T11:48:48.788Z'::timestamp with time zone, 'ADMT', 'exe/msi/dmg/AppImage/deb/rpm', 0, 'https://admt.lacs.cc/img/logo.png'),
(19, '玩机管家安卓版', 'ADMTAPK (ADMT for Android)', '基于 Jetpack Compose 与 MIUI X 组件库构建的 Android 工具箱应用，包含系统工具、硬件验机与电池监测、开屏广告跳过、AI 智能自动操作与无障碍自动化服务。', 'An Android toolbox app built with Jetpack Compose and MIUI X components: system & hardware tools, battery monitoring, splash-ad skipping, and AI-powered automation via Shizuku / Root.', '1.0.3', 'https://admt.lacs.cc', 'Android 应用', '["Android","工具箱","自动化","开屏广告跳过","硬件监测","Shizuku"]'::jsonb, '{"android":"Android 8.0 及以上（部分高级功能需 Shizuku 或 Root）","applicationId":"admtapk.lacs.cc"}'::jsonb, true, 2, '{"softwareId":19,"apiEndpoint":"/api/admtapk","versionCode":5,"applicationId":"admtapk.lacs.cc"}'::jsonb, '2026-12-28T11:48:48.788Z'::timestamp with time zone, '2026-12-28T11:48:48.788Z'::timestamp with time zone, 'ADMTAPK', 'apk', 0, NULL)
ON CONFLICT DO NOTHING;
INSERT INTO public."software_version_history" ("id", "software_id", "version", "release_date", "release_notes", "release_notes_en", "download_links", "file_size", "file_size_bytes", "file_hash", "is_stable", "is_beta", "is_prerelease", "version_type", "changelog_category", "metadata", "created_at", "updated_at") VALUES
(1, 1, '1.6.0', '2026-12-23T13:11:35.607Z'::timestamp with time zone, 'AI 智能助手全面升级：深度思考展示、对话搜索、工具调用记录折叠、Token 统计与独立窗口
AI 技能库扩充至 17 个可执行技能，支持 ROM 检索下载、一键 Root、脚本编辑与浏览器自动化
显示设置新增壁纸取色、窗口毛玻璃 / 亚克力材质、夜间自动深色、护眼模式与字体缩放
软件设置改版：左侧分组导航配合搜索定位高亮，Windows 开机自启动支持三种方式
ROM 中心支持在线按需提取分区镜像并一键测速，提取大幅提速且可强制退出
新增小米防回滚脚本自动改写与刷机脚本编辑器
设备概览页、Root 流程、设备互联中心与新手引导同步优化
修复模型连接测试、LSPosed 扫描误判、窗口材质及多项界面与稳定性问题', 'AI assistant overhaul (deep thinking, conversation search, tool-call folding, token stats, standalone window); 17 executable skills; wallpaper color picking, acrylic/mica window materials, eye-care & font scaling; redesigned software settings; on-demand ROM partition extraction; Xiaomi anti-rollback script rewrite & flashing script editor; multiple stability fixes.', '{"backup":["https://admt.lacs.cc/download"],"official":"https://github.com/LACS-Official/admt/releases/tag/v1.6.0"}'::jsonb, '23.5 MB - 116.7 MB', 24678363, '26ae1f836f82ff17475e02386ae9ff08', true, false, false, 'release', '["feature","optimization","bugfix"]'::jsonb, '{"tag":"v1.6.0","source":"version.config.json + admt-website/src/data/checksums.json","checksums":[{"md5":"26ae1f836f82ff17475e02386ae9ff08","name":"ADMT_1.6.0_x64-setup.exe","size":24678363,"platform":"Windows"},{"md5":"9bce3ce806b58e083d6d630e3582e063","name":"ADMT_1.6.0_x64_zh-CN.msi","size":29188096,"platform":"Windows"},{"md5":"a8ac3813933ef771cb559254aa6ab61c","name":"ADMT_1.6.0_x64.dmg","size":40632793,"platform":"macOS (Intel)"},{"md5":"e02413e517aac73661ac0d809c9de58a","name":"ADMT_1.6.0_aarch64.dmg","size":39530227,"platform":"macOS (Apple Silicon)"},{"md5":"62defea8870a2ac33bf59149fd75bf9b","name":"ADMT_1.6.0_amd64.AppImage","size":116664824,"platform":"Linux"},{"md5":"f5df82788d045688fb59baacdaca9047","name":"ADMT_1.6.0_amd64.deb","size":36653084,"platform":"Linux (Debian)"},{"md5":"e5761935e1a490991aa425deb21ff7a8","name":"ADMT-1.6.0-1.x86_64.rpm","size":36655658,"platform":"Linux (RPM)"}],"buildNumber":15}'::jsonb, '2026-12-28T11:48:49.638Z'::timestamp with time zone, '2026-12-28T11:48:49.638Z'::timestamp with time zone),
(2, 1, '1.5.8', '2026-12-06T06:04:26.075Z'::timestamp with time zone, 'v1.5.8 稳定版：6 平台安装包发布（Windows / macOS / Linux）。', NULL, '{"official":"https://github.com/LACS-Official/admt/releases/tag/v1.5.8"}'::jsonb, NULL, NULL, NULL, true, false, false, 'release', '["feature","bugfix"]'::jsonb, '{"tag":"v1.5.8","source":"admt/checksums.json","checksums":[{"name":"admt_1.5.8_x64-setup.exe","size":22858361,"platform":"Windows"},{"name":"admt_1.5.8_x64_zh-CN.msi","size":27287552,"platform":"Windows"},{"name":"_1.5.8_x64.dmg","size":0,"platform":"macOS"},{"name":"_1.5.8_aarch64.dmg","size":37830951,"platform":"macOS"},{"name":"admt_1.5.8_amd64.AppImage","size":114854392,"platform":"Linux"},{"name":"admt_1.5.8_amd64.deb","size":34763352,"platform":"Linux"},{"name":"admt-1.5.8-1.x86_64.rpm","size":34768700,"platform":"Linux"}]}'::jsonb, '2026-12-28T11:48:49.913Z'::timestamp with time zone, '2026-12-28T11:48:49.913Z'::timestamp with time zone),
(3, 1, '1.5.7', '2026-11-20T00:00:00.000Z'::timestamp with time zone, 'v1.5.7 稳定版：官网内容同步版本，详见官网更新公告。', NULL, '{"official":"https://github.com/LACS-Official/admt/releases/tag/v1.5.7"}'::jsonb, NULL, NULL, NULL, true, false, false, 'release', '["feature","bugfix"]'::jsonb, '{"tag":"v1.5.7","source":"admt-website git log"}'::jsonb, '2026-12-28T11:48:50.185Z'::timestamp with time zone, '2026-12-28T11:48:50.185Z'::timestamp with time zone),
(4, 19, '1.0.3', '2026-12-28T00:00:00.000Z'::timestamp with time zone, 'v1.0.3（versionCode 5）：延续 1.0.2 的硬件历史趋势、电池健康度与 AI 自动操作能力，运行时版本号与 versionName 同源以避免升级后防篡改误判。', NULL, '{"official":"https://admt.lacs.cc/download"}'::jsonb, NULL, NULL, NULL, true, false, false, 'release', '["optimization","bugfix"]'::jsonb, '{"source":"Android/and/app/build.gradle","versionCode":5,"applicationId":"admtapk.lacs.cc"}'::jsonb, '2026-12-28T11:48:50.459Z'::timestamp with time zone, '2026-12-28T11:48:50.459Z'::timestamp with time zone),
(5, 19, '1.0.2', '2026-11-15T00:00:00.000Z'::timestamp with time zone, '硬件历史专属全屏页与固定刻度曲线；电池健康度读取底层电量计并新增剩余容量估算；硬件校准一键跳转拨号盘；升级与返回流程修复。', NULL, '{"official":"https://admt.lacs.cc/download"}'::jsonb, NULL, NULL, NULL, true, false, false, 'release', '["feature","optimization","bugfix"]'::jsonb, '{"source":"Android/and/docs/CHANGELOG.md","versionCode":4}'::jsonb, '2026-12-28T11:48:50.731Z'::timestamp with time zone, '2026-12-28T11:48:50.731Z'::timestamp with time zone),
(6, 19, '1.0.1', '2026-08-02T00:00:00.000Z'::timestamp with time zone, 'AI 智能自动操作全盘升级（画面与元素联合分析、步骤拆解预览、悬浮控制小窗）；设备状态 24 小时后台实时监控；开屏广告自动跳过增强；权限防闪退与搜索匹配修复。', NULL, '{"official":"https://admt.lacs.cc/download"}'::jsonb, NULL, NULL, NULL, true, false, false, 'release', '["feature","bugfix","optimization"]'::jsonb, '{"source":"Android/and/docs/CHANGELOG.md","versionCode":3}'::jsonb, '2026-12-28T11:48:51.021Z'::timestamp with time zone, '2026-12-28T11:48:51.021Z'::timestamp with time zone)
ON CONFLICT DO NOTHING;

-- 6. 恢复序列当前值
SELECT setval('public."websites_id_seq"', COALESCE((SELECT MAX("id") FROM public."websites"), 0) + 1, false);
SELECT setval('public."software_id_seq"', COALESCE((SELECT MAX("id") FROM public."software"), 0) + 1, false);
SELECT setval('public."software_version_history_id_seq"', COALESCE((SELECT MAX("id") FROM public."software_version_history"), 0) + 1, false);
SELECT setval('public."software_announcements_id_seq"', COALESCE((SELECT MAX("id") FROM public."software_announcements"), 0) + 1, false);
SELECT setval('public."download_stats_id_seq"', COALESCE((SELECT MAX("id") FROM public."download_stats"), 0) + 1, false);
SELECT setval('public."donors_id_seq"', COALESCE((SELECT MAX("id") FROM public."donors"), 0) + 1, false);
SELECT setval('public."announcements_id_seq"', COALESCE((SELECT MAX("id") FROM public."announcements"), 0) + 1, false);
SELECT setval('public."banners_id_seq"', COALESCE((SELECT MAX("id") FROM public."banners"), 0) + 1, false);
SELECT setval('public."about_us_info_id_seq"', COALESCE((SELECT MAX("id") FROM public."about_us_info"), 0) + 1, false);
SELECT setval('public."contact_info_id_seq"', COALESCE((SELECT MAX("id") FROM public."contact_info"), 0) + 1, false);
SELECT setval('public."group_chats_id_seq"', COALESCE((SELECT MAX("id") FROM public."group_chats"), 0) + 1, false);
