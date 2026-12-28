// 认证工具库
import { createClient } from '@/utils/supabase/server'
import { cookies } from 'next/headers'
import { NextRequest } from 'next/server'
import type { User as SupabaseUser } from '@supabase/supabase-js'
import {
  TWO_FACTOR_COOKIE,
  isTwoFactorEnabled,
  verifyTwoFactorSessionToken,
} from './two-factor-gate'

// 用户信息接口
export interface User {
  id: string
  email: string
  name: string
  avatar_url?: string
  role?: string // 用户角色
}

// 认证结果接口
export interface AuthResult {
  success: boolean
  user?: User
  error?: string
}

// 认证选项
export interface AuthOptions {
  /**
   * 跳过 2FA 门禁校验。
   * 仅用于登录流程本身（读取 2FA 状态、提交动态口令）与只读个人信息接口，
   * 其他管理接口必须保持默认校验，否则启用 2FA 后密码会话可绕过二次验证。
   */
  skipTwoFactor?: boolean
}

// 从请求中获取用户信息（默认执行 2FA 门禁）
export async function authenticateRequest(
  request: NextRequest,
  options: AuthOptions = {}
): Promise<AuthResult> {
  try {
    const supabase = await createClient()
    const { data: { user }, error } = await supabase.auth.getUser()

    if (error || !user) {
      return {
        success: false,
        error: error?.message || 'No authentication session found'
      }
    }

    // 转换为通用用户接口
    const userData: User = {
      id: user.id,
      email: user.email || '',
      name: user.user_metadata?.full_name || user.email?.split('@')[0] || '',
      avatar_url: user.user_metadata?.avatar_url,
      role: user.user_metadata?.role
    }

    // 2FA 门禁：启用 2FA 后，会话必须具备与当前用户绑定的 2FA 签名 Cookie
    if (!options.skipTwoFactor) {
      try {
        if (await isTwoFactorEnabled()) {
          const token = (await cookies()).get(TWO_FACTOR_COOKIE)?.value
          const verified = await verifyTwoFactorSessionToken(token, userData.id)
          if (!verified) {
            return {
              success: false,
              error: 'TWO_FACTOR_REQUIRED'
            }
          }
        }
      } catch (gateError) {
        console.error('Two-factor gate check failed:', gateError)
        return {
          success: false,
          error: 'TWO_FACTOR_REQUIRED'
        }
      }
    }

    return {
      success: true,
      user: userData
    }
  } catch (error) {
    console.error('Authentication error:', error)
    return {
      success: false,
      error: 'Authentication failed'
    }
  }
}

/**
 * 读取当前请求会话中的 Supabase access token（用于会话标识哈希等，不落库明文）
 */
export async function getSessionAccessToken(): Promise<string | null> {
  try {
    const supabase = await createClient()
    const { data } = await supabase.auth.getSession()
    return data.session?.access_token || null
  } catch {
    return null
  }
}

// 检查用户是否有管理员权限
export function isAuthorizedAdmin(user: User): boolean {
  if (!user || !user.email) {
    console.warn('Admin check: Invalid user object')
    return false
  }

  // 检查用户角色是否为管理员
  if (user.role === 'admin') {
    return true
  }

  // 如果没有角色信息，则检查邮箱是否在允许的管理员列表中
  const allowedEmails = process.env.ALLOWED_ADMIN_EMAILS?.split(',') || ['2935278133@qq.com']
  const allowedEmailsTrimmed = allowedEmails.map(email => email.trim())

  return allowedEmailsTrimmed.includes(user.email)
}

// 验证网站用户权限
export function isAuthorizedWebsiteUser(user: User, websiteId?: number): boolean {
  if (!user || !user.id) {
    console.warn('Website user check: Invalid user object')
    return false
  }

  // 这里可以添加更复杂的权限检查逻辑
  // 例如检查用户是否属于特定网站或具有特定角色
  return true
}

// 检查网站用户是否有管理权限
export function isWebsiteAdmin(user: User): boolean {
  if (!user || !user.role) {
    return false
  }

  return user.role === 'admin' || user.role === 'moderator'
}

// 认证中间件函数
export function requireAuth(handler: (request: NextRequest, user: User) => Promise<Response>) {
  return async (request: NextRequest): Promise<Response> => {
    const authResult = await authenticateRequest(request)

    if (!authResult.success || !authResult.user) {
      return new Response(
        JSON.stringify({
          success: false,
          error: authResult.error || 'Authentication required'
        }),
        {
          status: 401,
          headers: { 'Content-Type': 'application/json' }
        }
      )
    }

    if (!isAuthorizedAdmin(authResult.user)) {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'Insufficient permissions'
        }),
        {
          status: 403,
          headers: { 'Content-Type': 'application/json' }
        }
      )
    }

    return handler(request, authResult.user)
  }
}

// 仅需登录的认证中间件
export function requireLoggedInUser(handler: (request: NextRequest, user: User) => Promise<Response>) {
  return async (request: NextRequest): Promise<Response> => {
    const authResult = await authenticateRequest(request)

    if (!authResult.success || !authResult.user) {
      return new Response(
        JSON.stringify({
          success: false,
          error: authResult.error || 'Authentication required'
        }),
        {
          status: 401,
          headers: { 'Content-Type': 'application/json' }
        }
      )
    }

    return handler(request, authResult.user)
  }
}

// 网站用户认证中间件
export function requireWebsiteAuth(websiteId?: number) {
  return (handler: (request: NextRequest, user: User) => Promise<Response>) => {
    return async (request: NextRequest): Promise<Response> => {
      const authResult = await authenticateRequest(request)

      if (!authResult.success || !authResult.user) {
        return new Response(
          JSON.stringify({
            success: false,
            error: authResult.error || 'Authentication required'
          }),
          {
            status: 401,
            headers: { 'Content-Type': 'application/json' }
          }
        )
      }

      if (!isAuthorizedWebsiteUser(authResult.user, websiteId)) {
        return new Response(
          JSON.stringify({
            success: false,
            error: 'Insufficient permissions for this website'
          }),
          {
            status: 403,
            headers: { 'Content-Type': 'application/json' }
          }
        )
      }

      return handler(request, authResult.user)
    }
  }
}

// 创建登出响应头
export function createLogoutHeaders(): Headers {
  const headers = new Headers();
  // 这里添加登出相关的响应头
  return headers;
}