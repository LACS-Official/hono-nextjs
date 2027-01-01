/**
 * 版本管理工具
 * 自动化版本检测和管理功能
 */

import { unifiedDb as db, software, softwareVersionHistory } from '@/lib/unified-db-connection'
import { eq, desc, and, inArray } from 'drizzle-orm'

/**
 * 版本比较函数
 * 支持语义化版本号比较 (如: 1.0.0, 1.0.1, 2.0.0)
 */
export function compareVersions(version1: string, version2: string): number {
  const v1Parts = version1.split('.').map(Number)
  const v2Parts = version2.split('.').map(Number)
  
  const maxLength = Math.max(v1Parts.length, v2Parts.length)
  
  for (let i = 0; i < maxLength; i++) {
    const v1Part = v1Parts[i] || 0
    const v2Part = v2Parts[i] || 0
    
    if (v1Part > v2Part) return 1
    if (v1Part < v2Part) return -1
  }
  
  return 0
}

/**
 * 获取软件的最新版本号
 */
export async function getLatestVersion(softwareId: number): Promise<string | null> {
  try {
    const versions = await db
      .select({ version: softwareVersionHistory.version })
      .from(softwareVersionHistory)
      .where(
        and(
          eq(softwareVersionHistory.softwareId, softwareId),
          eq(softwareVersionHistory.isStable, true)
        )
      )
      .orderBy(desc(softwareVersionHistory.releaseDate))

    if (versions.length === 0) return null

    // 按版本号排序，获取最新版本
    const sortedVersions = versions
      .map(v => v.version)
      .sort((a, b) => compareVersions(b, a))

    return sortedVersions[0]
  } catch (error) {
    console.error('获取最新版本失败:', error)
    return null
  }
}

/**
 * 获取软件的最新版本ID和版本号
 */
export async function getLatestVersionWithId(softwareId: number): Promise<{ id: number; version: string } | null> {
  try {
    const versions = await db
      .select({
        id: softwareVersionHistory.id,
        version: softwareVersionHistory.version,
        releaseDate: softwareVersionHistory.releaseDate
      })
      .from(softwareVersionHistory)
      .where(
        and(
          eq(softwareVersionHistory.softwareId, softwareId),
          eq(softwareVersionHistory.isStable, true)
        )
      )
      .orderBy(desc(softwareVersionHistory.releaseDate))

    if (versions.length === 0) return null

    // 按版本号排序，获取最新版本
    const sortedVersions = versions.sort((a, b) => compareVersions(b.version, a.version))

    return {
      id: sortedVersions[0].id,
      version: sortedVersions[0].version
    }
  } catch (error) {
    console.error('获取最新版本ID失败:', error)
    return null
  }
}

/**
 * 批量获取多个软件的最新版本ID和版本号（单条 SQL 解决 N+1 瓶颈）
 */
export async function getLatestVersionsForSoftwareIds(
  softwareIds: number[]
): Promise<Map<number, { id: number; version: string; releaseDate: Date }>> {
  const result = new Map<number, { id: number; version: string; releaseDate: Date }>()
  if (!softwareIds || softwareIds.length === 0) return result

  try {
    const versions = await db
      .select({
        id: softwareVersionHistory.id,
        softwareId: softwareVersionHistory.softwareId,
        version: softwareVersionHistory.version,
        releaseDate: softwareVersionHistory.releaseDate
      })
      .from(softwareVersionHistory)
      .where(
        and(
          inArray(softwareVersionHistory.softwareId, softwareIds),
          eq(softwareVersionHistory.isStable, true)
        )
      )
      .orderBy(desc(softwareVersionHistory.releaseDate))

    const grouped = new Map<number, typeof versions>()
    for (const v of versions) {
      if (!grouped.has(v.softwareId)) grouped.set(v.softwareId, [])
      grouped.get(v.softwareId)!.push(v)
    }

    for (const [sId, sVersions] of grouped.entries()) {
      const sorted = sVersions.sort((a, b) => compareVersions(b.version, a.version))
      if (sorted.length > 0) {
        result.set(sId, {
          id: sorted[0].id,
          version: sorted[0].version,
          releaseDate:
            sorted[0].releaseDate instanceof Date
              ? sorted[0].releaseDate
              : new Date(sorted[0].releaseDate)
        })
      }
    }

    return result
  } catch (error) {
    console.error('批量获取最新版本失败:', error)
    return result
  }
}


/**
 * 获取软件的最新版本完整信息（包括下载链接）
 */
export async function getLatestVersionWithDownloadUrl(softwareId: number): Promise<{
  id: number;
  version: string;
  releaseDate: Date;
  downloadUrl: string | null
} | null> {
  try {
    const versions = await db
      .select({
        id: softwareVersionHistory.id,
        version: softwareVersionHistory.version,
        releaseDate: softwareVersionHistory.releaseDate,
        downloadLinks: softwareVersionHistory.downloadLinks
      })
      .from(softwareVersionHistory)
      .where(
        and(
          eq(softwareVersionHistory.softwareId, softwareId),
          eq(softwareVersionHistory.isStable, true)
        )
      )
      .orderBy(desc(softwareVersionHistory.releaseDate))

    if (versions.length === 0) return null

    // 按版本号排序，获取最新版本
    const sortedVersions = versions.sort((a, b) => compareVersions(b.version, a.version))
    const latestVersion = sortedVersions[0]

    // 提取最优下载链接
    let downloadUrl: string | null = null
    if (latestVersion.downloadLinks) {
      const links = latestVersion.downloadLinks as any
      // 优先级：official > quark > pan123 > baidu > thunderPan > thunder > backup[0]
      downloadUrl = links.official ||
                   links.quark ||
                   links.pan123 ||
                   links.baidu ||
                   links.thunderPan ||
                   links.thunder ||
                   (links.backup && links.backup.length > 0 ? links.backup[0] : null)
    }

    return {
      id: latestVersion.id,
      version: latestVersion.version,
      releaseDate:
        latestVersion.releaseDate instanceof Date
          ? latestVersion.releaseDate
          : new Date(latestVersion.releaseDate),
      downloadUrl
    }
  } catch (error) {
    console.error('获取最新版本下载链接失败:', error)
    return null
  }
}

/**
 * 获取软件最新稳定版本的发布日期（用于「最新更新时间」，不受访问量、元数据编辑影响）
 */
export async function getLatestVersionReleaseDate(softwareId: number): Promise<Date | null> {
  try {
    const info = await getLatestVersionWithDownloadUrl(softwareId)
    return info?.releaseDate || null
  } catch (error) {
    console.error('获取最新版本发布日期失败:', error)
    return null
  }
}

/**
 * 将 software.updated_at 同步为最新稳定版本的发布日期；没有稳定版本时保持原值
 */
export async function syncSoftwareUpdatedAt(softwareId: number): Promise<Date | null> {
  try {
    const releaseDate = await getLatestVersionReleaseDate(softwareId)
    if (!releaseDate) return null
    await db
      .update(software)
      .set({ updatedAt: releaseDate })
      .where(eq(software.id, softwareId))
    return releaseDate
  } catch (error) {
    console.warn(`同步软件 ${softwareId} 更新时间失败:`, error)
    return null
  }
}

/**
 * 自动更新软件的最新版本号
 */
export async function updateLatestVersion(softwareId: number): Promise<boolean> {
  try {
    const latestVersion = await getLatestVersion(softwareId)
    
    if (!latestVersion) {
      console.warn(`软件 ${softwareId} 没有找到稳定版本`)
      return false
    }

    // 更新软件表中的当前版本（如果最新版本更新的话）
    const [currentSoftware] = await db
      .select({ currentVersion: software.currentVersion })
      .from(software)
      .where(eq(software.id, softwareId))

    if (!currentSoftware) {
      console.error(`软件 ${softwareId} 不存在`)
      return false
    }

    // 如果最新版本比当前版本新，则更新
    if (compareVersions(latestVersion, currentSoftware.currentVersion) > 0) {
      const releaseDate = await getLatestVersionReleaseDate(softwareId)
      await db
        .update(software)
        .set({
          currentVersion: latestVersion,
          ...(releaseDate ? { updatedAt: releaseDate } : {})
        })
        .where(eq(software.id, softwareId))

      console.log(`软件 ${softwareId} 版本已更新为 ${latestVersion}`)
      return true
    }

    return false
  } catch (error) {
    console.error('更新最新版本失败:', error)
    return false
  }
}

/**
 * 批量更新所有软件的最新版本号
 */
export async function updateAllLatestVersions(): Promise<{
  updated: number;
  failed: number;
  total: number;
}> {
  try {
    const allSoftware = await db
      .select({ id: software.id, name: software.name })
      .from(software)
      .where(eq(software.isActive, true))

    let updated = 0
    let failed = 0

    for (const sw of allSoftware) {
      try {
        const success = await updateLatestVersion(sw.id)
        if (success) {
          updated++
        }
      } catch (error) {
        console.error(`更新软件 ${sw.name} (${sw.id}) 失败:`, error)
        failed++
      }
    }

    return {
      updated,
      failed,
      total: allSoftware.length
    }
  } catch (error) {
    console.error('批量更新版本失败:', error)
    throw error
  }
}

/**
 * 检查版本号格式是否有效
 */
export function isValidVersion(version: string): boolean {
  // 支持语义化版本号格式: x.y.z 或 x.y.z-beta.1 等
  const versionRegex = /^\d+\.\d+\.\d+(-[a-zA-Z0-9.-]+)?$/
  return versionRegex.test(version)
}

/**
 * 获取版本类型
 */
export function getVersionType(version: string): 'release' | 'beta' | 'alpha' | 'rc' {
  const lowerVersion = version.toLowerCase()
  
  if (lowerVersion.includes('alpha')) return 'alpha'
  if (lowerVersion.includes('beta')) return 'beta'
  if (lowerVersion.includes('rc')) return 'rc'
  
  return 'release'
}

/**
 * 获取软件的版本历史统计
 */
export async function getVersionStats(softwareId: number) {
  try {
    const versions = await db
      .select()
      .from(softwareVersionHistory)
      .where(eq(softwareVersionHistory.softwareId, softwareId))
      .orderBy(desc(softwareVersionHistory.releaseDate))

    const stats = {
      total: versions.length,
      stable: versions.filter(v => v.isStable).length,
      beta: versions.filter(v => v.isBeta).length,
      prerelease: versions.filter(v => v.isPrerelease).length,
      latest: versions[0]?.version || null,
      oldest: versions[versions.length - 1]?.version || null,
      releaseFrequency: calculateReleaseFrequency(versions)
    }

    return stats
  } catch (error) {
    console.error('获取版本统计失败:', error)
    return null
  }
}

/**
 * 计算发布频率（天数）
 */
function calculateReleaseFrequency(versions: any[]): number | null {
  if (versions.length < 2) return null

  const dates = versions.map(v => new Date(v.releaseDate)).sort((a, b) => a.getTime() - b.getTime())
  const totalDays = (dates[dates.length - 1].getTime() - dates[0].getTime()) / (1000 * 60 * 60 * 24)
  
  return Math.round(totalDays / (versions.length - 1))
}

/**
 * 自动检测并建议版本号
 */
export async function suggestNextVersion(
  softwareId: number, 
  changeType: 'major' | 'minor' | 'patch' = 'patch'
): Promise<string | null> {
  try {
    const latestVersion = await getLatestVersion(softwareId)
    
    if (!latestVersion) return '1.0.0'

    const parts = latestVersion.split('.').map(Number)
    
    switch (changeType) {
      case 'major':
        return `${parts[0] + 1}.0.0`
      case 'minor':
        return `${parts[0]}.${parts[1] + 1}.0`
      case 'patch':
        return `${parts[0]}.${parts[1]}.${parts[2] + 1}`
      default:
        return `${parts[0]}.${parts[1]}.${parts[2] + 1}`
    }
  } catch (error) {
    console.error('建议版本号失败:', error)
    return null
  }
}
