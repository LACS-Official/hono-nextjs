import { NextRequest } from 'next/server'
import { unifiedDb as db, software } from '@/lib/unified-db-connection'
import { eq, sql } from 'drizzle-orm'
import { corsResponse, handleOptions } from '@/lib/cors'
import { authenticateRequest, isAuthorizedAdmin } from '@/lib/auth'
import { getLatestVersionWithId, getLatestVersionWithDownloadUrl } from '@/lib/version-manager'
import { getClientIP, checkRateLimit, detectAnomalousPattern } from '@/lib/anti-spam'

// OPTIONS 处理
export async function OPTIONS(request: NextRequest) {
  const origin = request.headers.get('Origin')
  const userAgent = request.headers.get('User-Agent')
  return handleOptions(origin, userAgent)
}

// GET /app/software/id/[id] - 根据ID获取软件详情
export async function GET(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  const origin = request.headers.get('origin')
  const userAgent = request.headers.get('user-agent')

  try {
    const { id } = params

    if (!id) {
      return corsResponse({
        success: false,
        error: '软件ID参数缺失'
      }, { status: 400 }, origin, userAgent)
    }

    const softwareId = parseInt(id)
    if (isNaN(softwareId)) {
      return corsResponse({
        success: false,
        error: '无效的软件ID格式'
      }, { status: 400 }, origin, userAgent)
    }

    // 防刷机制检查
    const clientIP = getClientIP(request)
    const rateLimitResult = checkRateLimit(clientIP, softwareId)

    if (!rateLimitResult.allowed) {
      return corsResponse({
        success: false,
        error: rateLimitResult.reason || '访问频率过高',
        retryAfter: rateLimitResult.retryAfter
      }, {
        status: 429,
        headers: rateLimitResult.retryAfter ? {
          'Retry-After': rateLimitResult.retryAfter.toString()
        } : undefined
      }, origin, userAgent)
    }

    // 异常模式检测
    const anomalyResult = detectAnomalousPattern(clientIP, softwareId)
    if (anomalyResult.isAnomalous && anomalyResult.confidence > 0.7) {
      console.warn(`检测到异常访问模式: IP=${clientIP}, 软件ID=${softwareId}, 原因=${anomalyResult.reason}`)
      // 对于异常模式，我们记录日志但不阻止访问，只是不增加访问量
    }

    // 查询软件信息
    const [softwareInfo] = await db
      .select()
      .from(software)
      .where(eq(software.id, softwareId))
      .limit(1)

    if (!softwareInfo) {
      return corsResponse({
        success: false,
        error: '未找到指定的软件'
      }, { status: 404 }, origin, userAgent)
    }

    // 原子性地递增访问计数（仅在非异常访问时）
    let updatedSoftwareInfo = softwareInfo
    const shouldIncrementViewCount = !anomalyResult.isAnomalous || anomalyResult.confidence <= 0.7

    if (shouldIncrementViewCount) {
      try {
        // 使用原子性的 SQL 操作来递增访问计数
        const [updated] = await db
          .update(software)
          .set({
            viewCount: sql`${software.viewCount} + 1`
          })
          .where(eq(software.id, softwareId))
          .returning()

        if (updated) {
          updatedSoftwareInfo = updated
        }
      } catch (error) {
        // 访问计数更新失败不影响软件详情的返回
        // 记录错误但继续返回软件信息
        console.warn(`更新软件 ${softwareId} 访问计数失败:`, error)
        // 保持原始的软件信息，只是访问计数不会增加
      }
    } else {
      console.info(`跳过访问计数递增: IP=${clientIP}, 软件ID=${softwareId}, 原因=异常访问模式`)
    }

    // 获取最新版本ID和下载链接
    let currentVersionId = null
    let latestDownloadUrl = null
    let latestVersionReleaseDate: Date | null = null
    try {
      const latestVersionInfo = await getLatestVersionWithDownloadUrl(softwareId)
      currentVersionId = latestVersionInfo?.id || null
      latestDownloadUrl = latestVersionInfo?.downloadUrl || null
      latestVersionReleaseDate = latestVersionInfo?.releaseDate || null
    } catch (error) {
      console.warn(`获取软件 ${softwareId} 最新版本信息失败:`, error)
    }

    // 方案 4：动态永久下载端点与自动重定向
    const dynamicDownloadUrl = `${request.nextUrl.origin}/app/software/id/${softwareId}/download`
    const ghMeta = (updatedSoftwareInfo.metadata as any)?.github

    // 若配置了 GitHub 且开启动态最新重定向 (或本地尚无已入库下载链接)，使用永久动态下载端点
    if (ghMeta?.repo && (ghMeta?.autoRedirectDownload !== false || !latestDownloadUrl)) {
      latestDownloadUrl = dynamicDownloadUrl
    }

    return corsResponse({
      success: true,
      data: {
        ...updatedSoftwareInfo,
        // 更新时间取最新稳定版本的发布日期，避免访问量变化导致时间不断刷新
        updatedAt: latestVersionReleaseDate || updatedSoftwareInfo.updatedAt,
        lastVersionUpdatedAt: latestVersionReleaseDate,
        currentVersionId,
        latestDownloadUrl,
        dynamicDownloadUrl,
      }
    }, undefined, origin, userAgent)
    
  } catch (error) {
    console.error('获取软件详情失败:', error)
    return corsResponse({
      success: false,
      error: '服务器内部错误'
    }, { status: 500 }, origin, userAgent)
  }
}

// PUT /app/software/id/[id] - 更新软件信息
export async function PUT(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  const origin = request.headers.get('origin')
  const userAgent = request.headers.get('user-agent')

  try {
    // Supabase认证检查（需要管理员权限）
    const authResult = await authenticateRequest(request)
    if (!authResult.success || !authResult.user || !isAuthorizedAdmin(authResult.user)) {
      return corsResponse({
        success: false,
        error: authResult.error || 'Authentication required for software management operations'
      }, { status: 401 }, origin, userAgent)
    }

    // 记录操作日志
    const logInfo = `User: ${authResult.user.email}`
    console.log(`[SOFTWARE_UPDATE] ${logInfo} - IP: ${request.headers.get('x-forwarded-for') || 'unknown'} - Time: ${new Date().toISOString()}`)

    const { id } = params
    const body = await request.json()

    if (!id) {
      return corsResponse({
        success: false,
        error: '软件ID参数缺失'
      }, { status: 400 }, origin, userAgent)
    }

    const softwareId = parseInt(id)
    if (isNaN(softwareId)) {
      return corsResponse({
        success: false,
        error: '无效的软件ID格式'
      }, { status: 400 }, origin, userAgent)
    }

    // 查找要更新的软件
    const [existingSoftware] = await db
      .select()
      .from(software)
      .where(eq(software.id, softwareId))
      .limit(1)
    
    if (!existingSoftware) {
      return corsResponse({
        success: false,
        error: '软件不存在'
      }, { status: 404 }, origin, userAgent)
    }
    
    // 更新软件信息
    const {
      name,
      nameEn,
      description,
      descriptionEn,
      currentVersion,
      latestVersion,
      downloadUrl,
      downloadUrlBackup,
      officialWebsite,
      category,
      tags,
      systemRequirements,
      openname,
      filetype,
      fileSize,
      isActive,
      sortOrder,
      logoUrl,
      metadata
    } = body
    
    // 合并元数据，避免直接覆盖清空
    const mergedMetadata = metadata !== undefined
      ? { ...((existingSoftware.metadata as Record<string, any>) || {}), ...metadata }
      : existingSoftware.metadata

    const [updatedSoftware] = await db
      .update(software)
      .set({
        ...(name && { name }),
        ...(nameEn && { nameEn }),
        ...(description && { description }),
        ...(descriptionEn && { descriptionEn }),
        ...(currentVersion && { currentVersion }),
        ...(latestVersion && { latestVersion }),
        ...(downloadUrl && { downloadUrl }),
        ...(downloadUrlBackup && { downloadUrlBackup }),
        ...(officialWebsite && { officialWebsite }),
        ...(category && { category }),
        ...(tags && { tags }),
        ...(systemRequirements && { systemRequirements }),
        ...(openname !== undefined && { openname }),
        ...(filetype !== undefined && { filetype }),
        ...(fileSize && { fileSize }),
        ...(typeof isActive === 'boolean' && { isActive }),
        ...(typeof sortOrder === 'number' && { sortOrder }),
        ...(logoUrl !== undefined && { logoUrl }),
        metadata: mergedMetadata
      })
      .where(eq(software.id, softwareId))
      .returning()
    
    return corsResponse({
      success: true,
      data: updatedSoftware
    }, undefined, origin, userAgent)
    
  } catch (error) {
    console.error('更新软件失败:', error)
    return corsResponse({
      success: false,
      error: '服务器内部错误'
    }, { status: 500 }, origin, userAgent)
  }
}

// DELETE /app/software/id/[id] - 删除软件
export async function DELETE(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  const origin = request.headers.get('origin')
  const userAgent = request.headers.get('user-agent')

  try {
    // Supabase认证检查（需要管理员权限）
    const authResult = await authenticateRequest(request)
    if (!authResult.success || !authResult.user || !isAuthorizedAdmin(authResult.user)) {
      return corsResponse({
        success: false,
        error: authResult.error || 'Authentication required for software management operations'
      }, { status: 401 }, origin, userAgent)
    }

    // 记录操作日志
    const logInfo = `User: ${authResult.user.email}`
    console.log(`[SOFTWARE_DELETE] ${logInfo} - IP: ${request.headers.get('x-forwarded-for') || 'unknown'} - Time: ${new Date().toISOString()}`)

    const { id } = params

    if (!id) {
      return corsResponse({
        success: false,
        error: '软件ID参数缺失'
      }, { status: 400 }, origin, userAgent)
    }

    const softwareId = parseInt(id)
    if (isNaN(softwareId)) {
      return corsResponse({
        success: false,
        error: '无效的软件ID格式'
      }, { status: 400 }, origin, userAgent)
    }

    // 查找要删除的软件
    const [existingSoftware] = await db
      .select()
      .from(software)
      .where(eq(software.id, softwareId))
      .limit(1)
    
    if (!existingSoftware) {
      return corsResponse({
        success: false,
        error: '软件不存在'
      }, { status: 404 }, origin, userAgent)
    }
    
    // 删除软件
    await db
      .delete(software)
      .where(eq(software.id, softwareId))
    
    return corsResponse({
      success: true,
      message: '软件删除成功'
    }, undefined, origin, userAgent)
    
  } catch (error) {
    console.error('删除软件失败:', error)
    return corsResponse({
      success: false,
      error: '服务器内部错误'
    }, { status: 500 }, origin, userAgent)
  }
}
