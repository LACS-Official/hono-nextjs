const packageVersion = require('./package.json').version

/** @type {import('next').NextConfig} */
const nextConfig = {
  // 允许通过环境变量指定构建输出目录（便于诊断 .next 句柄占用或并行构建）
  distDir: process.env.NEXT_DIST_DIR || '.next',
  // 统一版本号来源，避免 health/stats 等端点硬编码旧版本
  env: {
    NEXT_PUBLIC_APP_VERSION: packageVersion,
  },
  reactStrictMode: true,
  poweredByHeader: false, // 隐藏 X-Powered-By 头部
  compress: true, // 启用 gzip 压缩

  // 实验性功能
  experimental: {
    optimizeCss: true, // CSS 优化
    scrollRestoration: true, // 滚动位置恢复
    cpus: 1, // 限制构建 worker 数，避免静态生成阶段多进程并发导致内存/句柄耗尽崩溃
  },

  // 图片优化配置
  images: {
    domains: ['via.placeholder.com'],
    formats: ['image/webp', 'image/avif'],
    minimumCacheTTL: 60,
  },

  async headers() {
    return [
      {
        // 匹配所有页面
        source: "/(.*)",
        headers: [
          {
            key: "X-Content-Type-Options",
            value: "nosniff",
          },
          {
            key: "X-Frame-Options",
            value: "DENY",
          },
          {
            key: "X-XSS-Protection",
            value: "1; mode=block",
          },
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
        ],
      },
      {
        // 静态资源缓存
        source: "/static/:path*",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=31536000, immutable",
          },
        ],
      },
    ]
  },

  // 重定向配置
  async redirects() {
    return [
      // 更新日志仅后台「关于」页面可查看，公开入口统一跳转到后台关于页（未登录会被要求登录）
      {
        source: '/changelog',
        destination: '/admin/about',
        permanent: false,
      },
    ]
  },

  // 路由重写
  async rewrites() {
    return [
      {
        source: '/更新日志',
        destination: '/admin/about',
      },
      {
        source: '/%E6%9B%B4%E6%96%B0%E6%97%A5%E5%BF%97',
        destination: '/admin/about',
      },
    ]
  },
}

module.exports = nextConfig
