/**
 * 客户端真实 IP 解析（纯标准库，Node.js 与 Edge 通用）
 *
 * 安全说明：X-Forwarded-For 最左侧是客户端可任意伪造的内容，只有最右侧由最近一层
 * 可信反向代理追加的地址才可信。TRUSTED_PROXY_HOPS 控制从右往左取第几项（默认 1）。
 */
export function normalizeClientIp(raw: string | null | undefined): string | null {
  if (!raw) return null
  let ip = raw.trim()
  if (!ip) return null
  if (ip.startsWith('[')) {
    const end = ip.indexOf(']')
    if (end > 1) ip = ip.slice(1, end)
  }
  ip = ip.replace(/^::ffff:/i, '')
  if (ip.includes('.') && ip.split(':').length === 2) {
    ip = ip.split(':')[0]
  }
  const isIPv4 = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/.test(ip)
  const isIPv6 = /^[0-9a-fA-F:]+$/.test(ip) && ip.includes(':') && ip.length <= 45
  if (!isIPv4 && !isIPv6) return null
  return ip
}

type HeaderGetter = { get(name: string): string | null | undefined }

export function getClientIpFromHeaders(headers: HeaderGetter): string {
  const forwardedFor = headers.get('x-forwarded-for')
  if (forwardedFor) {
    const chain = forwardedFor.split(',').map((part) => part.trim()).filter(Boolean)
    if (chain.length > 0) {
      const hopsRaw = parseInt(process.env.TRUSTED_PROXY_HOPS || '1', 10)
      const hops = Number.isFinite(hopsRaw) ? Math.max(1, Math.min(10, hopsRaw)) : 1
      const index = Math.max(0, chain.length - hops)
      const candidate = normalizeClientIp(chain[index])
      if (candidate) return candidate
      // 可信位置内容非法时，继续尝试更右侧的值（仍不回落到来路不明的左侧伪造值）
      for (let i = index + 1; i < chain.length; i++) {
        const fallback = normalizeClientIp(chain[i])
        if (fallback) return fallback
      }
    }
  }

  const realIp = normalizeClientIp(headers.get('x-real-ip'))
  if (realIp) return realIp

  return '127.0.0.1'
}
