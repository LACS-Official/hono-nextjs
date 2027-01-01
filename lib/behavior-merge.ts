/**
 * 用户行为统计合并（故障转移运行时的封装）。
 *
 * 把备用库在故障转移期间新增的用户行为记录（software_usage / device_connections / behavior_stats）
 * 幂等合并到当前主库；默认目标为当前活跃库，来源为另一个已启用的业务候选库。
 * 具体合并规则见 lib/behavior-merge-core.ts。
 */

import { getFailoverConfigView, getFailoverStatusEnsured, withCandidatePool } from './db-failover'
import {
  runBehaviorMergeCore,
  type BehaviorMergeSummary,
  type SqlPoolLike,
  type SqlRunner,
} from './behavior-merge-core'

export class BehaviorMergeError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'BehaviorMergeError'
  }
}

export interface BehaviorMergeTargetInfo {
  id: string
  name: string
  host: string
  database: string
  active: boolean
}

export interface BehaviorMergeResult extends BehaviorMergeSummary {
  source: BehaviorMergeTargetInfo
  target: BehaviorMergeTargetInfo
}

export interface BehaviorMergeInput {
  sourceId?: string
  targetId?: string
}

async function resolveCandidates(input: BehaviorMergeInput): Promise<{
  sourceId: string
  targetId: string
  source: BehaviorMergeTargetInfo
  target: BehaviorMergeTargetInfo
}> {
  const status = await getFailoverStatusEnsured()
  const enabled = (status.candidates || []).filter((c) => c.enabled)
  if (enabled.length < 2) {
    throw new BehaviorMergeError('至少需要两个已启用的业务数据库（主库和备用库）才能合并')
  }

  // 目标库优先取「配置的主库」，而不是运行时当前活跃库：刚把主库切回来、探测尚未执行时，
  // 运行时活跃库可能仍指向备用库，按配置的主库可避免合并方向反了。
  const configuredPrimary = getFailoverConfigView().primary || ''
  const targetId = String(
    input.targetId ||
      [configuredPrimary, status.activeId || ''].find((id) => id && enabled.some((c) => c.id === id)) ||
      ''
  ).trim()
  if (!targetId) throw new BehaviorMergeError('无法确定目标库（未配置主库且当前活跃库为空）')
  let sourceId = String(input.sourceId || '').trim()
  if (!sourceId) {
    const inactive = enabled.find((c) => c.id !== targetId)
    if (!inactive) throw new BehaviorMergeError('没有可用的备用库作为合并来源')
    sourceId = inactive.id
  }
  if (sourceId === targetId) throw new BehaviorMergeError('来源库与目标库不能是同一个库')

  const targetState = enabled.find((c) => c.id === targetId)
  if (!targetState) throw new BehaviorMergeError(`目标库不存在或未启用：${targetId}`)
  const sourceState = enabled.find((c) => c.id === sourceId)
  if (!sourceState) throw new BehaviorMergeError(`来源库不存在或未启用：${sourceId}`)

  return {
    sourceId,
    targetId,
    source: {
      id: sourceState.id,
      name: sourceState.name,
      host: sourceState.host,
      database: sourceState.database,
      active: Boolean(sourceState.isActive),
    },
    target: {
      id: targetState.id,
      name: targetState.name,
      host: targetState.host,
      database: targetState.database,
      active: Boolean(targetState.isActive),
    },
  }
}

async function runMerge(input: BehaviorMergeInput, dryRun: boolean): Promise<BehaviorMergeResult> {
  const { sourceId, targetId, source, target } = await resolveCandidates(input)

  const summary = await withCandidatePool(sourceId, async (sourcePool) => {
    return withCandidatePool(targetId, async (targetPool) => {
      const sourceRunner: SqlRunner = {
        async query(text: string, values?: any[]) {
          const res = await sourcePool.query(text, values)
          return { rows: res.rows || [] }
        },
      }
      return runBehaviorMergeCore({
        source: sourceRunner,
        targetPool: targetPool as unknown as SqlPoolLike,
        sourceId,
        dryRun,
      })
    })
  })

  return { ...summary, source, target }
}

/** 只读预览：计算待合并/新增/更新数量，不写任何数据 */
export function previewBehaviorMerge(input: BehaviorMergeInput = {}): Promise<BehaviorMergeResult> {
  return runMerge(input, true)
}

/** 执行合并：目标库单事务写入，重复执行不会重复累加 */
export function applyBehaviorMerge(input: BehaviorMergeInput = {}): Promise<BehaviorMergeResult> {
  return runMerge(input, false)
}
