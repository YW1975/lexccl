/**
 * 批量尽调 fan-out（S3-6，FR-5.5/NFR-6）：合同集 → 逐份 review（S2-5）→ 汇总。
 * 单份失败隔离：损坏份 status=failed 不阻塞整批。
 */
import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import { parseDocx } from '../../doc-tools/parse/index.ts'
import { reviewContract, type ReviewReport } from '../review-contract/engine.ts'
import type { Playbook } from '../review-contract/playbook.ts'

export interface DdItem {
  file: string
  status: 'reviewed' | 'failed'
  report?: ReviewReport
  error?: string
}

export interface DdSummary {
  total: number
  reviewed: number
  failed: number
  blocked: number
  byRisk: Record<string, number>
}

export interface BatchResult {
  per: DdItem[]
  summary: DdSummary
}

export interface BatchDdOptions {
  playbook: Playbook
  matterId: string
  baseDate: string
  vaultDir: string
}

export async function runBatchDd(files: string[], opts: BatchDdOptions): Promise<BatchResult> {
  const sorted = [...files].sort() // 确定性文件序
  const per: DdItem[] = []
  for (const file of sorted) {
    try {
      const tree = (await parseDocx(readFileSync(file))).tree
      const report = await reviewContract(tree, opts.playbook, {
        matterId: opts.matterId, baseDate: opts.baseDate, vaultDir: opts.vaultDir,
      })
      per.push({ file: basename(file), status: 'reviewed', report })
    } catch (err) {
      // NFR-6：单份失败隔离，不抛出中断整批
      per.push({ file: basename(file), status: 'failed', error: (err as Error).message })
    }
  }
  // 汇总
  const byRisk: Record<string, number> = {}
  let blocked = 0
  for (const item of per) {
    if (item.status !== 'reviewed' || !item.report) continue
    if (item.report.blocked) blocked++
    for (const ri of item.report.items) byRisk[ri.risk] = (byRisk[ri.risk] ?? 0) + 1
  }
  const reviewed = per.filter(i => i.status === 'reviewed').length
  const failed = per.filter(i => i.status === 'failed').length
  return { per, summary: { total: per.length, reviewed, failed, blocked, byRisk } }
}
