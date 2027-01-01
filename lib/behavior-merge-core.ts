/**
 * 用户行为统计合并（纯 SQL 逻辑，不依赖 Next / 故障转移运行时）。
 *
 * 场景：故障转移期间业务写入落在备用库，主库恢复后需要把备用库期间新增/更新的行为统计
 * 合并回主库，同时不影响主库已有累计值。
 *
 * 合并表：
 *   - software_usage      自然键 (device_fingerprint, software_id)，used 累加
 *   - device_connections  自然键 device_serial，linked 累加
 *   - behavior_stats      自然键 (stat_type, software_id, stat_date, stat_period)，取 updated_at 较新者
 *
 * 幂等：目标库维护 _lacs_behavior_merge_ledger，记录每条源记录上次已合并的 used/linked 与 updated_at；
 * 重复执行只补差额（source.used - 上次已合并值），不会重复计数。
 *
 * 时间列均为 timestamp without time zone（存 UTC），统一用 to_char 读取为字符串后比较、以 ::timestamp 写回，
 * 避免 node-pg 序列化 Date 时按本地时区偏移。
 */

export interface SqlResultLike {
  rows: any[]
}

export interface SqlRunner {
  query(text: string, values?: any[]): Promise<SqlResultLike>
}

export interface SqlClientLike extends SqlRunner {
  release(): void
}

export interface SqlPoolLike extends SqlRunner {
  connect(): Promise<SqlClientLike>
}

export interface BehaviorMergeTableSummary {
  table: string
  sourceRows: number
  pendingRows: number
  inserted: number
  updated: number
  skipped: number
  deltaUsed: number
  deltaLinked: number
  notes: string[]
}

export interface BehaviorMergeSummary {
  dryRun: boolean
  sourceId: string
  mergedAt: string
  tables: BehaviorMergeTableSummary[]
  totals: {
    sourceRows: number
    pendingRows: number
    inserted: number
    updated: number
    skipped: number
    deltaUsed: number
    deltaLinked: number
  }
}

const LEDGER_TABLE = 'public._lacs_behavior_merge_ledger'
const TS_FORMAT = `'YYYY-MM-DD HH24:MI:SS.MS'`

function ts(col: string): string {
  return `to_char(${col}, ${TS_FORMAT})`
}

function emptyTableSummary(table: string): BehaviorMergeTableSummary {
  return {
    table,
    sourceRows: 0,
    pendingRows: 0,
    inserted: 0,
    updated: 0,
    skipped: 0,
    deltaUsed: 0,
    deltaLinked: 0,
    notes: [],
  }
}

interface LedgerEntry {
  table: string
  rowId: string
  appliedUsed: number | null
  appliedLinked: number | null
  sourceUpdatedAt: string | null
}

async function readLedger(runner: SqlRunner, sourceId: string): Promise<Map<string, LedgerEntry>> {
  const map = new Map<string, LedgerEntry>()
  try {
    const res = await runner.query(
      `SELECT table_name, row_id, applied_used, applied_linked, ${ts('source_updated_at')} AS source_updated_at_s
         FROM ${LEDGER_TABLE} WHERE source_id = $1`,
      [sourceId]
    )
    for (const r of res.rows || []) {
      map.set(`${r.table_name}:${r.row_id}`, {
        table: String(r.table_name),
        rowId: String(r.row_id),
        appliedUsed: r.applied_used === null || r.applied_used === undefined ? null : Number(r.applied_used),
        appliedLinked: r.applied_linked === null || r.applied_linked === undefined ? null : Number(r.applied_linked),
        sourceUpdatedAt: r.source_updated_at_s || null,
      })
    }
  } catch (err: any) {
    // 首次合并时账本表尚不存在，视为空账本
    if (!/does not exist|42P01/i.test(String(err?.message || err))) throw err
  }
  return map
}

async function writeLedger(
  target: SqlRunner,
  entry: {
    sourceId: string
    table: string
    rowId: string
    appliedUsed?: number | null
    appliedLinked?: number | null
    sourceUpdatedAt?: string | null
  }
): Promise<void> {
  await target.query(
    `INSERT INTO ${LEDGER_TABLE}
       (source_id, table_name, row_id, applied_used, applied_linked, source_updated_at, merged_at)
     VALUES ($1, $2, $3, $4, $5, $6::timestamp, now())
     ON CONFLICT (source_id, table_name, row_id) DO UPDATE SET
       applied_used = EXCLUDED.applied_used,
       applied_linked = EXCLUDED.applied_linked,
       source_updated_at = EXCLUDED.source_updated_at,
       merged_at = now()`,
    [
      entry.sourceId,
      entry.table,
      entry.rowId,
      entry.appliedUsed ?? null,
      entry.appliedLinked ?? null,
      entry.sourceUpdatedAt || null,
    ]
  )
}

function isUnchanged(
  prev: LedgerEntry | undefined,
  sourceUpdatedAt: string | null,
  sourceCount: number,
  appliedField: 'appliedUsed' | 'appliedLinked'
): boolean {
  if (!prev) return false
  if ((prev.sourceUpdatedAt || null) !== (sourceUpdatedAt || null)) return false
  return (prev[appliedField] ?? 0) >= sourceCount
}

async function mergeSoftwareUsage(
  source: SqlRunner,
  target: SqlRunner,
  ledger: Map<string, LedgerEntry>,
  sourceId: string,
  dryRun: boolean
): Promise<BehaviorMergeTableSummary> {
  const summary = emptyTableSummary('software_usage')
  let rows: any[]
  try {
    const res = await source.query(
      `SELECT id::text AS id, software_id, software_name, software_version, device_fingerprint,
              used, os_platform, client_ip,
              ${ts('used_at')} AS used_at_s, ${ts('created_at')} AS created_at_s, ${ts('updated_at')} AS updated_at_s
         FROM public.software_usage`
    )
    rows = res.rows || []
  } catch (err: any) {
    if (/does not exist|42P01/i.test(String(err?.message || err))) {
      summary.notes.push('源库缺少该表，已跳过')
      return summary
    }
    throw err
  }
  summary.sourceRows = rows.length

  for (const row of rows) {
    const prev = ledger.get(`software_usage:${row.id}`)
    const srcUpdated = String(row.updated_at_s || '')
    if (isUnchanged(prev, srcUpdated, Number(row.used || 0), 'appliedUsed')) {
      summary.skipped += 1
      continue
    }

    const tRes = await target.query(
      `SELECT id::text AS id, used,
              ${ts('used_at')} AS used_at_s, ${ts('created_at')} AS created_at_s, ${ts('updated_at')} AS updated_at_s
         FROM public.software_usage
        WHERE device_fingerprint = $1 AND software_id = $2
        LIMIT 1`,
      [row.device_fingerprint, row.software_id]
    )
    const targetRow = tRes.rows?.[0]

    if (!targetRow) {
      summary.inserted += 1
      summary.pendingRows += 1
      summary.deltaUsed += Number(row.used || 0)
      if (!dryRun) {
        await target.query(
          `INSERT INTO public.software_usage
             (id, software_id, software_name, software_version, device_fingerprint, used,
              used_at, created_at, updated_at, os_platform, client_ip)
           VALUES ($1::uuid, $2::int, $3::text, $4::text, $5::text, $6::int,
                   $7::timestamp, $8::timestamp, $9::timestamp, $10::text, $11::text)`,
          [
            row.id,
            row.software_id,
            row.software_name,
            row.software_version,
            row.device_fingerprint,
            Number(row.used || 0),
            row.used_at_s || row.created_at_s || row.updated_at_s,
            row.created_at_s || row.updated_at_s,
            row.updated_at_s || row.created_at_s,
            row.os_platform,
            row.client_ip,
          ]
        )
        await writeLedger(target, {
          sourceId,
          table: 'software_usage',
          rowId: row.id,
          appliedUsed: Number(row.used || 0),
          sourceUpdatedAt: srcUpdated,
        })
      }
      continue
    }

    const prevApplied = prev?.appliedUsed ?? 0
    const delta = Math.max(0, Number(row.used || 0) - prevApplied)
    summary.updated += 1
    summary.pendingRows += 1
    summary.deltaUsed += delta
    if (!dryRun) {
      // used 用 SQL 自增，避免覆盖合并期间主库新产生的累计值
      await target.query(
        `UPDATE public.software_usage SET
           used = used + $1::int,
           used_at = GREATEST(used_at, $2::timestamp),
           updated_at = GREATEST(updated_at, $3::timestamp),
           created_at = LEAST(created_at, $4::timestamp),
           software_name = COALESCE(NULLIF($5::text, ''), software_name),
           software_version = CASE WHEN $3::timestamp >= updated_at
             THEN COALESCE($6::text, software_version) ELSE software_version END,
           client_ip = CASE WHEN $1::int > 0
             THEN COALESCE(NULLIF($7::text, ''), client_ip)
             ELSE COALESCE(client_ip, NULLIF($7::text, '')) END,
           os_platform = CASE WHEN COALESCE($8::text, 'unknown') <> 'unknown' AND $3::timestamp >= updated_at
             THEN $8::text ELSE COALESCE(os_platform, NULLIF($8::text, '')) END
         WHERE id = $9::uuid`,
        [
          delta,
          row.used_at_s || row.updated_at_s,
          row.updated_at_s || row.created_at_s,
          row.created_at_s || row.updated_at_s,
          row.software_name,
          row.software_version,
          row.client_ip,
          row.os_platform,
          targetRow.id,
        ]
      )
      await writeLedger(target, {
        sourceId,
        table: 'software_usage',
        rowId: row.id,
        appliedUsed: Number(row.used || 0),
        sourceUpdatedAt: srcUpdated,
      })
    }
  }
  return summary
}

async function mergeDeviceConnections(
  source: SqlRunner,
  target: SqlRunner,
  ledger: Map<string, LedgerEntry>,
  sourceId: string,
  dryRun: boolean
): Promise<BehaviorMergeTableSummary> {
  const summary = emptyTableSummary('device_connections')
  let rows: any[]
  try {
    const res = await source.query(
      `SELECT id::text AS id, device_serial, device_brand, device_model, software_id,
              user_device_fingerprint, linked, os_platform,
              ${ts('created_at')} AS created_at_s, ${ts('updated_at')} AS updated_at_s
         FROM public.device_connections`
    )
    rows = res.rows || []
  } catch (err: any) {
    if (/does not exist|42P01/i.test(String(err?.message || err))) {
      summary.notes.push('源库缺少该表，已跳过')
      return summary
    }
    throw err
  }
  summary.sourceRows = rows.length

  for (const row of rows) {
    const prev = ledger.get(`device_connections:${row.id}`)
    const srcUpdated = String(row.updated_at_s || '')
    if (isUnchanged(prev, srcUpdated, Number(row.linked || 0), 'appliedLinked')) {
      summary.skipped += 1
      continue
    }

    const tRes = await target.query(
      `SELECT id::text AS id,
              ${ts('created_at')} AS created_at_s, ${ts('updated_at')} AS updated_at_s
         FROM public.device_connections
        WHERE device_serial = $1
        ORDER BY created_at ASC, id ASC
        LIMIT 1`,
      [row.device_serial]
    )
    const targetRow = tRes.rows?.[0]

    if (!targetRow) {
      summary.inserted += 1
      summary.pendingRows += 1
      summary.deltaLinked += Number(row.linked || 0)
      if (!dryRun) {
        await target.query(
          `INSERT INTO public.device_connections
             (id, device_serial, device_brand, device_model, software_id, user_device_fingerprint,
              created_at, updated_at, linked, os_platform)
           VALUES ($1::uuid, $2::text, $3::text, $4::text, $5::int, $6::text,
                   $7::timestamp, $8::timestamp, $9::int, $10::text)`,
          [
            row.id,
            row.device_serial,
            row.device_brand,
            row.device_model,
            row.software_id,
            row.user_device_fingerprint,
            row.created_at_s || row.updated_at_s,
            row.updated_at_s || row.created_at_s,
            Number(row.linked || 0),
            row.os_platform,
          ]
        )
        await writeLedger(target, {
          sourceId,
          table: 'device_connections',
          rowId: row.id,
          appliedLinked: Number(row.linked || 0),
          sourceUpdatedAt: srcUpdated,
        })
      }
      continue
    }

    const prevApplied = prev?.appliedLinked ?? 0
    const delta = Math.max(0, Number(row.linked || 0) - prevApplied)
    summary.updated += 1
    summary.pendingRows += 1
    summary.deltaLinked += delta
    if (!dryRun) {
      await target.query(
        `UPDATE public.device_connections SET
           linked = linked + $1::int,
           updated_at = GREATEST(updated_at, $2::timestamp),
           created_at = LEAST(created_at, $3::timestamp),
           device_brand = COALESCE(NULLIF($4::text, ''), device_brand),
           device_model = COALESCE(NULLIF($5::text, ''), device_model),
           user_device_fingerprint = COALESCE(NULLIF($6::text, ''), user_device_fingerprint),
           os_platform = CASE WHEN COALESCE($7::text, 'unknown') <> 'unknown' AND $2::timestamp >= updated_at
             THEN $7::text ELSE COALESCE(os_platform, NULLIF($7::text, '')) END
         WHERE id = $8::uuid`,
        [
          delta,
          row.updated_at_s || row.created_at_s,
          row.created_at_s || row.updated_at_s,
          row.device_brand,
          row.device_model,
          row.user_device_fingerprint,
          row.os_platform,
          targetRow.id,
        ]
      )
      await writeLedger(target, {
        sourceId,
        table: 'device_connections',
        rowId: row.id,
        appliedLinked: Number(row.linked || 0),
        sourceUpdatedAt: srcUpdated,
      })
    }
  }
  return summary
}

async function mergeBehaviorStats(
  source: SqlRunner,
  target: SqlRunner,
  ledger: Map<string, LedgerEntry>,
  sourceId: string,
  dryRun: boolean
): Promise<BehaviorMergeTableSummary> {
  const summary = emptyTableSummary('behavior_stats')
  let rows: any[]
  try {
    const res = await source.query(
      `SELECT id::text AS id, stat_type, software_id, stat_data, stat_period,
              ${ts('stat_date')} AS stat_date_s, ${ts('created_at')} AS created_at_s, ${ts('updated_at')} AS updated_at_s
         FROM public.behavior_stats`
    )
    rows = res.rows || []
  } catch (err: any) {
    if (/does not exist|42P01/i.test(String(err?.message || err))) {
      summary.notes.push('源库缺少该表，已跳过')
      return summary
    }
    throw err
  }
  summary.sourceRows = rows.length

  for (const row of rows) {
    const prev = ledger.get(`behavior_stats:${row.id}`)
    const srcUpdated = String(row.updated_at_s || '')
    if (prev && (prev.sourceUpdatedAt || null) === (srcUpdated || null)) {
      summary.skipped += 1
      continue
    }

    const tRes = await target.query(
      `SELECT id::text AS id, ${ts('updated_at')} AS updated_at_s
         FROM public.behavior_stats
        WHERE stat_type = $1 AND software_id = $2 AND stat_date = $3::timestamp AND stat_period = $4
        LIMIT 1`,
      [row.stat_type, row.software_id, row.stat_date_s, row.stat_period]
    )
    const targetRow = tRes.rows?.[0]

    if (!targetRow) {
      summary.inserted += 1
      summary.pendingRows += 1
      if (!dryRun) {
        await target.query(
          `INSERT INTO public.behavior_stats
             (id, stat_type, software_id, stat_data, stat_date, stat_period, created_at, updated_at)
           VALUES ($1::uuid, $2::text, $3::int, $4::text, $5::timestamp, $6::text, $7::timestamp, $8::timestamp)`,
          [
            row.id,
            row.stat_type,
            row.software_id,
            row.stat_data,
            row.stat_date_s,
            row.stat_period,
            row.created_at_s || row.updated_at_s,
            row.updated_at_s || row.created_at_s,
          ]
        )
        await writeLedger(target, {
          sourceId,
          table: 'behavior_stats',
          rowId: row.id,
          sourceUpdatedAt: srcUpdated,
        })
      }
      continue
    }

    const targetUpdated = String(targetRow.updated_at_s || '')
    if (targetUpdated >= srcUpdated) {
      summary.skipped += 1
      if (!dryRun) {
        await writeLedger(target, {
          sourceId,
          table: 'behavior_stats',
          rowId: row.id,
          sourceUpdatedAt: srcUpdated,
        })
      }
      continue
    }

    summary.updated += 1
    summary.pendingRows += 1
    if (!dryRun) {
      await target.query(
        `UPDATE public.behavior_stats SET
           stat_data = $1::text,
           updated_at = GREATEST(updated_at, $2::timestamp),
           created_at = LEAST(created_at, $3::timestamp)
         WHERE id = $4::uuid`,
        [row.stat_data, row.updated_at_s, row.created_at_s || row.updated_at_s, targetRow.id]
      )
      await writeLedger(target, {
        sourceId,
        table: 'behavior_stats',
        rowId: row.id,
        sourceUpdatedAt: srcUpdated,
      })
    }
  }
  return summary
}

/**
 * 执行合并。dryRun=true 时只读不写（也不创建账本表）。
 * 写入模式下目标库全部变更（数据 + 账本）在同一事务内，失败整体回滚。
 */
export async function runBehaviorMergeCore(input: {
  source: SqlRunner
  targetPool: SqlPoolLike
  sourceId: string
  dryRun?: boolean
}): Promise<BehaviorMergeSummary> {
  const dryRun = Boolean(input.dryRun)
  const { source, targetPool, sourceId } = input

  let client: SqlClientLike | null = null
  let summary: BehaviorMergeSummary

  if (!dryRun) {
    client = await targetPool.connect()
    await client.query('BEGIN')
    await client.query(`
      CREATE TABLE IF NOT EXISTS ${LEDGER_TABLE} (
        source_id text NOT NULL,
        table_name text NOT NULL,
        row_id text NOT NULL,
        applied_used integer,
        applied_linked integer,
        source_updated_at timestamp without time zone,
        merged_at timestamp without time zone NOT NULL DEFAULT now(),
        PRIMARY KEY (source_id, table_name, row_id)
      )
    `)
  }
  const target: SqlRunner = client || targetPool

  try {
    const ledger = await readLedger(target, sourceId)
    const tables: BehaviorMergeTableSummary[] = []
    tables.push(await mergeSoftwareUsage(source, target, ledger, sourceId, dryRun))
    tables.push(await mergeDeviceConnections(source, target, ledger, sourceId, dryRun))
    tables.push(await mergeBehaviorStats(source, target, ledger, sourceId, dryRun))

    const totals = tables.reduce(
      (acc, t) => ({
        sourceRows: acc.sourceRows + t.sourceRows,
        pendingRows: acc.pendingRows + t.pendingRows,
        inserted: acc.inserted + t.inserted,
        updated: acc.updated + t.updated,
        skipped: acc.skipped + t.skipped,
        deltaUsed: acc.deltaUsed + t.deltaUsed,
        deltaLinked: acc.deltaLinked + t.deltaLinked,
      }),
      { sourceRows: 0, pendingRows: 0, inserted: 0, updated: 0, skipped: 0, deltaUsed: 0, deltaLinked: 0 }
    )

    if (client) await client.query('COMMIT')
    summary = {
      dryRun,
      sourceId,
      mergedAt: new Date().toISOString(),
      tables,
      totals,
    }
  } catch (err) {
    if (client) await client.query('ROLLBACK').catch(() => {})
    throw err
  } finally {
    client?.release()
  }

  return summary
}
