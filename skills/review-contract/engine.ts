/**
 * 审查引擎（S2-5）：条款树 × playbook → ReviewReport。
 * 每项风险必须带引用依据；报告整体过核查门（FR-5.1 验收）。
 */

import { runCiteCheck } from '../../citation/gate/gate.ts'
import type { CiteCheckResult } from '../../citation/gate/gate.ts'
import type { ClauseNode } from '../../doc-tools/parse/clauseTree.ts'
import { RuleMatcher, type ClauseMatcher } from './matcher.ts'
import type { CheckItem, Playbook } from './playbook.ts'

export interface ReviewItem {
  checkId: string
  /** 命中条款编号；缺失条款为 null */
  clauseNumbering: string | null
  finding: 'present' | 'missing'
  risk: 'high' | 'medium' | 'low' | 'none'
  requirement: string
  /** 规范引证（S1-4 可抽取格式） */
  citations: string[]
}

export interface ReviewReport {
  matterId: string
  playbook: string
  items: ReviewItem[]
  citeCheck: CiteCheckResult | null
  /** 核查门 blocked → 报告不可放行 */
  blocked: boolean
}

export interface ReviewOptions {
  matterId: string
  baseDate: string
  vaultDir: string
  matcher?: ClauseMatcher
  /** 提供则审查完成写 contract-review 审计事件（FR-6.3 产品级审计路径） */
  auditDir?: string
  /** 审计时间戳（确定性；缺省用调用时刻 ISO） */
  auditTs?: string
}

/** slug（minfadian-577）→ 规范引证（《民法典》第577条）——报告引用格式，S1-4 可抽取 */
const SLUG_TO_CITATION: Record<string, string> = {
  minfadian: '民法典',
  gongsifa: '公司法',
  hetongfa: '合同法',
}
function slugToCitation(slug: string): string {
  const m = slug.match(/^([a-z-]+?)-(\d+)$/)
  if (!m) return slug
  const lawName = SLUG_TO_CITATION[m[1]!] ?? m[1]!
  return `《${lawName}》第${m[2]}条`
}

function assessItem(item: CheckItem, matched: ReturnType<ClauseMatcher['match']>): ReviewItem {
  const citations = [...item.requiredCitations] // 存 slug；显示格式在 renderReport 转换
  if (!matched) {
    return {
      checkId: item.id,
      clauseNumbering: null,
      finding: 'missing',
      risk: item.riskIfMissing,
      requirement: item.requirement,
      citations,
    }
  }
  return {
    checkId: item.id,
    clauseNumbering: matched.clause.numbering,
    finding: 'present',
    risk: 'none', // 命中且满足要求（本期规则版不做违背程度精判——LLM 精排 seam）
    requirement: item.requirement,
    citations,
  }
}

export async function reviewContract(
  tree: ClauseNode,
  playbook: Playbook,
  opts: ReviewOptions,
): Promise<ReviewReport> {
  const matcher = opts.matcher ?? new RuleMatcher()
  const items = playbook.checkItems.map(item =>
    assessItem(item, matcher.match(tree, item.clauseKeywords)),
  )
  const report: ReviewReport = {
    matterId: opts.matterId,
    playbook: `${playbook.name}-${playbook.version}`,
    items,
    citeCheck: null,
    blocked: false,
  }
  // 报告全文过核查门（S1-5）：每项风险的引用依据必须可核
  const citeCheck = await runCiteCheck(renderReport(report), {
    vaultDir: opts.vaultDir,
    baseDate: opts.baseDate,
  })
  report.citeCheck = citeCheck
  report.blocked = citeCheck.blocked

  // 产品级审计写路径（Lisa R5：审计必须由审查流产生，非测试后补）
  if (opts.auditDir) {
    const { appendAudit } = await import('../../audit/log.ts')
    appendAudit(opts.auditDir, opts.matterId, {
      actor: 'agent',
      ts: opts.auditTs ?? new Date().toISOString(),
      kind: 'contract-review',
      basis: `playbook=${report.playbook} items=${report.items.length} blocked=${report.blocked}`,
      detail: { risks: report.items.map(i => ({ checkId: i.checkId, risk: i.risk })) },
    })
  }
  return report
}

/** 报告渲染为规范文本（引证格式保证 S1-4 可抽取） */
export function renderReport(report: ReviewReport): string {
  const lines = [
    `# 合同审查报告`,
    `- 案件: ${report.matterId} | playbook: ${report.playbook}`,
    '',
  ]
  for (const item of report.items) {
    lines.push(`## ${item.checkId}（风险: ${item.risk}）`)
    lines.push(`- 要求: ${item.requirement}`)
    lines.push(
      item.finding === 'missing'
        ? `- 发现: 合同缺失该条款`
        : `- 发现: 见第${item.clauseNumbering}条`,
    )
    lines.push(`- 依据: ${item.citations.map(slugToCitation).join('、')}`)
    lines.push('')
  }
  lines.push('---')
  lines.push('> ⚖️ 本内容由 AI 辅助生成，仅为辅助材料，不构成法律意见；对外使用前须经执业律师复核确认。')
  return lines.join('\n')
}
