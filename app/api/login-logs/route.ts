import { NextRequest, NextResponse } from 'next/server'
import { systemSettingsDb, ensureSystemSettingsTables, safeQuery } from '@/lib/system-settings-db'
import { loginLogs } from '@/lib/system-settings-schema'
import { SupabaseSystemSettingsService } from '@/lib/supabase-system-settings'
import { eq, and, desc, gte, lte, like, type SQL } from 'drizzle-orm'
import { sql } from 'drizzle-orm'
import { parseUserAgent, getClientIp, getNetworkInfo, getIpLocation, inspectAndNotifyLogin } from '@/lib/login-log-utils'
import { v4 as uuidv4 } from 'uuid'
import { corsResponse, handleOptions, validateApiKeyWithExpiration } from '@/lib/cors'
import { authenticateRequest, isAuthorizedAdmin, getSessionAccessToken } from '@/lib/auth'
import { sha256Hex } from '@/lib/security-token'

// OPTIONS 方法处理 CORS 预检请求
export async function OPTIONS(request: NextRequest) {
  const origin = request.headers.get('Origin')
  const userAgent = request.headers.get('User-Agent')
  return handleOptions(origin, userAgent)
}


// POST方法 - 记录登录日志
export async function POST(request: NextRequest) {
  try {
    // 仅管理员会话可写入登录日志；身份信息全部取自服务端会话，忽略客户端提交的任何字段
    const authResult = await authenticateRequest(request)
    if (!authResult.success || !authResult.user || !isAuthorizedAdmin(authResult.user)) {
      return NextResponse.json(
        { success: false, error: '未授权访问：需要管理员权限' },
        { status: 401 }
      )
    }

    const userId = authResult.user.id
    const email = authResult.user.email
    if (!userId || !email) {
      return NextResponse.json(
        { success: false, error: '当前会话缺少用户身份信息' },
        { status: 400 }
      )
    }

    // 会话标识使用 access_token 的 SHA-256 摘要（不落库明文令牌）
    const accessToken = await getSessionAccessToken()
    const sessionId = accessToken
      ? `s_${(await sha256Hex(accessToken)).slice(0, 62)}`
      : `s_${uuidv4().replace(/-/g, '')}`

    const userAgent = request.headers.get('user-agent') || ''
    const ipAddress = getClientIp(request) || '未知'

    const deviceInfo = parseUserAgent(userAgent)
    const ipLocation = await getIpLocation(ipAddress)
    const networkInfo = {
      ...getNetworkInfo(request),
      country: ipLocation.country,
      region: ipLocation.region,
      city: ipLocation.city,
      isp: ipLocation.isp,
      timezone: ipLocation.timezone
    }

    const newLog = {
      id: uuidv4(),
      userId,
      email,
      ipAddress,
      userAgent,
      deviceInfo,
      networkInfo,
      loginTime: new Date(),
      sessionId,
      isActive: true,
      createdAt: new Date()
    }

    await ensureSystemSettingsTables()
    await systemSettingsDb.insert(loginLogs).values(newLog)

    inspectAndNotifyLogin({
      userId,
      email,
      ipAddress,
      userAgent,
      deviceInfo,
      networkInfo,
      currentLogId: newLog.id,
    }).catch(err => console.error('[Login Alert] 后台登录告警检测异常:', err))

    return NextResponse.json({
      success: true,
      message: '登录日志记录成功',
      data: { id: newLog.id, sessionId: newLog.sessionId }
    })
  } catch (error: any) {
    console.error('记录登录日志失败:', error)
    return NextResponse.json(
      { success: false, error: '记录登录日志失败' },
      { status: 500 }
    )
  }
}

export async function DELETE(request: NextRequest) {
  try {
    // 验证管理员权限
    const authResult = await authenticateRequest(request)
    const apiKeyResult = validateApiKeyWithExpiration(request)
    const isAuthorized = (authResult.success && authResult.user && isAuthorizedAdmin(authResult.user)) || apiKeyResult.isValid

    if (!isAuthorized) {
      return NextResponse.json(
        { success: false, error: '未授权访问：需要管理员权限' },
        { status: 401 }
      )
    }

    console.log('开始处理登录日志DELETE请求')
    
    const body = await request.json()
    const { id, sessionId } = body
    
    if (id) {
      console.log('删除日志请求:', { id })
      
      const deleteResult = await systemSettingsDb
        .delete(loginLogs)
        .where(eq(loginLogs.id, id)) as any
      
      console.log('删除结果:', deleteResult)
      
      if (deleteResult?.[0]?.affectedRows === 0) {
        return NextResponse.json(
          { success: false, error: '未找到对应的登录日志' },
          { status: 404 }
        )
      }
      
      console.log('删除成功:', { id })
      
      return NextResponse.json({
        success: true,
        message: '删除成功'
      })
    }
    
    if (sessionId) {
      console.log('强制登出请求:', { sessionId })
      
      const updateResult = await systemSettingsDb
        .update(loginLogs)
        .set({ isActive: false })
        .where(eq(loginLogs.sessionId, sessionId)) as any
      
      console.log('更新结果:', updateResult)
      
      if (updateResult?.[0]?.affectedRows === 0) {
        return NextResponse.json(
          { success: false, error: '未找到对应的登录日志' },
          { status: 404 }
        )
      }
      
      console.log('强制登出成功:', { sessionId })
      
      return NextResponse.json({
        success: true,
        message: '强制登出成功'
      })
    }
    
    return NextResponse.json(
      { success: false, error: '缺少id或sessionId参数' },
      { status: 400 }
    )
  } catch (error: any) {
    console.error('操作失败:', error)
    return NextResponse.json(
      { success: false, error: '操作失败: ' + error.message },
      { status: 500 }
    )
  }
}

export async function GET(request: NextRequest) {
  try {
    console.log('开始处理登录日志GET请求')
    
    // 验证管理员权限
    const authResult = await authenticateRequest(request)
    const apiKeyResult = validateApiKeyWithExpiration(request)
    const isAuthorized = (authResult.success && authResult.user && isAuthorizedAdmin(authResult.user)) || apiKeyResult.isValid

    if (!isAuthorized) {
      return NextResponse.json(
        { success: false, error: '未授权访问：需要管理员权限' },
        { status: 401 }
      )
    }
    
    // 解析查询参数
    const searchParams = request.nextUrl.searchParams
    const isActiveParam = searchParams.get('isActive')
    const page = searchParams.get('page')
    const limit = searchParams.get('limit')
    
    console.log('原始查询参数:', { 
      userId: searchParams.get('userId'),
      email: searchParams.get('email'),
      ipAddress: searchParams.get('ipAddress'),
      startDate: searchParams.get('startDate'),
      endDate: searchParams.get('endDate'),
      isActive: isActiveParam,
      page,
      limit
    })

    // 简单的参数验证
    const page_num = page ? parseInt(page) : 1
    const limit_num = limit ? parseInt(limit) : 20

    if (isNaN(page_num) || page_num < 1) {
      return NextResponse.json(
        { success: false, error: 'page参数必须是大于0的整数' },
        { status: 400 }
      )
    }

    if (isNaN(limit_num) || limit_num < 1 || limit_num > 100) {
      return NextResponse.json(
        { success: false, error: 'limit参数必须是1-100之间的整数' },
        { status: 400 }
      )
    }

    // 构建查询条件
    const conditions: SQL[] = []

    if (searchParams.get('userId')) {
      conditions.push(eq(loginLogs.userId, searchParams.get('userId')!))
    }

    if (searchParams.get('email')) {
      conditions.push(like(loginLogs.email, `%${searchParams.get('email')}%`))
    }

    if (searchParams.get('ipAddress')) {
      conditions.push(like(loginLogs.ipAddress, `%${searchParams.get('ipAddress')}%`))
    }

    if (searchParams.get('startDate')) {
      conditions.push(gte(loginLogs.loginTime, new Date(searchParams.get('startDate')!)))
    }

    if (searchParams.get('endDate')) {
      conditions.push(lte(loginLogs.loginTime, new Date(searchParams.get('endDate')!)))
    }

    if (isActiveParam === 'true' || isActiveParam === 'false') {
      conditions.push(eq(loginLogs.isActive, isActiveParam === 'true'))
    }

    try {
      const result = await SupabaseSystemSettingsService.getLoginLogs({
        userId: searchParams.get('userId'),
        email: searchParams.get('email'),
        ipAddress: searchParams.get('ipAddress'),
        startDate: searchParams.get('startDate') ? new Date(searchParams.get('startDate')!) : null,
        endDate: searchParams.get('endDate') ? new Date(searchParams.get('endDate')!) : null,
        isActive: isActiveParam === 'true' ? true : isActiveParam === 'false' ? false : null,
        page: page_num,
        limit: limit_num,
      })

      return NextResponse.json({
        success: true,
        data: result,
      })
    } catch (supabaseErr: any) {
      console.warn('[Supabase REST] login-logs GET 回退至 SQL 执行:', supabaseErr.message)
      await ensureSystemSettingsTables()
      // 计算偏移量
      const offset = (page_num - 1) * limit_num

      // 执行查询
      const [logs, totalCountResult] = await safeQuery(() =>
        Promise.all([
          systemSettingsDb
            .select()
            .from(loginLogs)
            .where(conditions.length > 0 ? and(...conditions) : undefined)
            .orderBy(desc(loginLogs.loginTime))
            .limit(limit_num)
            .offset(offset),
          systemSettingsDb
            .select({ count: sql<number>`count(*)` })
            .from(loginLogs)
            .where(conditions.length > 0 ? and(...conditions) : undefined)
        ])
      )

      const totalCount = Number(totalCountResult[0]?.count || 0)

      return NextResponse.json({
        success: true,
        data: {
          logs: logs,
          pagination: {
            page: page_num,
            limit: limit_num,
            total: totalCount,
            totalPages: Math.ceil(totalCount / limit_num) || 1
          }
        }
      })
    }
  } catch (error: any) {
    console.error('获取登录日志失败:', error)
    return NextResponse.json(
      { success: false, error: '获取登录日志失败: ' + (error?.message || '未知错误') },
      { status: 500 }
    )
  }
}