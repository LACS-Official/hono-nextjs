/**
 * 基于 HMAC-SHA256 的签名令牌工具（Web Crypto 实现，Node.js 与 Edge Middleware 均可用）
 * 用于：安全入口凭证、2FA 会话凭证、2FA 绑定临时令牌等短生命周期服务端凭证。
 * 客户端只能拿到签名后的 token，无法伪造或篡改载荷。
 */

const encoder = new TextEncoder()

function toBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i])
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64Url(input: string): Uint8Array {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (input.length % 4)) % 4)
  const binary = atob(padded)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
}

function getSigningSecret(): string {
  const secret =
    process.env.SECURITY_SIGNING_SECRET ||
    process.env.SUPABASE_SERVICE_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.API_KEY ||
    ''
  if (!secret) {
    throw new Error('SECURITY_SIGNING_SECRET / SUPABASE_SERVICE_KEY 未配置，无法签发安全令牌')
  }
  return secret
}

let cachedKey: { secret: string; key: CryptoKey } | null = null

async function getHmacKey(): Promise<CryptoKey> {
  const secret = getSigningSecret()
  if (cachedKey && cachedKey.secret === secret) {
    return cachedKey.key
  }
  const key = await globalThis.crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  )
  cachedKey = { secret, key }
  return key
}

async function hmacSign(data: string): Promise<Uint8Array> {
  const key = await getHmacKey()
  const sig = await globalThis.crypto.subtle.sign('HMAC', key, encoder.encode(data))
  return new Uint8Array(sig)
}

function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i]
  }
  return diff === 0
}

export interface TokenPayload<T = Record<string, any>> {
  purpose: string
  data: T
  issuedAt: number
  expiresAt: number
}

/**
 * 签发签名令牌，格式：base64url(payload).base64url(hmac)
 */
export async function signToken<T = Record<string, any>>(
  purpose: string,
  data: T,
  ttlSeconds: number
): Promise<string> {
  const now = Math.floor(Date.now() / 1000)
  const body = JSON.stringify({
    p: purpose,
    d: data,
    iat: now,
    exp: now + Math.max(1, Math.floor(ttlSeconds)),
  })
  const payload = toBase64Url(encoder.encode(body))
  const signature = toBase64Url(await hmacSign(payload))
  return `${payload}.${signature}`
}

/**
 * 校验签名令牌；用途不匹配、过期、签名错误均返回 null
 */
export async function verifyToken<T = Record<string, any>>(
  purpose: string,
  token: string | null | undefined
): Promise<{ data: T; issuedAt: number; expiresAt: number } | null> {
  if (!token || typeof token !== 'string' || token.length > 8192) return null
  const parts = token.split('.')
  if (parts.length !== 2) return null
  const [payload, signature] = parts
  if (!payload || !signature) return null

  try {
    const expected = await hmacSign(payload)
    const provided = fromBase64Url(signature)
    if (!timingSafeEqualBytes(expected, provided)) return null

    const decoded = new TextDecoder().decode(fromBase64Url(payload))
    const parsed = JSON.parse(decoded) as {
      p?: string
      d?: T
      iat?: number
      exp?: number
    }
    const now = Math.floor(Date.now() / 1000)
    if (parsed.p !== purpose) return null
    if (typeof parsed.exp !== 'number' || parsed.exp <= now) return null
    if (!parsed.d || typeof parsed.d !== 'object') return null

    return {
      data: parsed.d,
      issuedAt: parsed.iat || 0,
      expiresAt: parsed.exp,
    }
  } catch {
    return null
  }
}

/**
 * SHA-256 十六进制摘要（用于会话标识哈希、入口码哈希比对等）
 */
export async function sha256Hex(input: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', encoder.encode(input))
  const bytes = new Uint8Array(digest)
  let hex = ''
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0')
  }
  return hex
}

/**
 * 恒定时间字符串比较（先哈希再比对，避免长度与逐字符时序泄露）
 */
export async function constantTimeEqual(a: string, b: string): Promise<boolean> {
  const [ha, hb] = await Promise.all([sha256Hex(a), sha256Hex(b)])
  let diff = 0
  for (let i = 0; i < ha.length; i++) {
    diff |= ha.charCodeAt(i) ^ hb.charCodeAt(i)
  }
  return diff === 0
}
