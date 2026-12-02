/** /redline 变更对比+影响分析（S3-7，FR-5.4）：复用 S2-2 redline + S1-5 核查门。 */
import { runCiteCheck, type CiteCheckResult } from '../../citation/gate/gate.ts'
import { extractCitations } from '../../citation/extractor/extractor.ts'
import { alignClauses, type ClauseChange } from '../../doc-tools/redline/index.ts'
import type { ClauseNode } from '../../doc-tools/parse/clauseTree.ts'

export interface RedlineAnalysisResult {
  changes: ClauseChange[]
  citedStatutes: string[]
  citeCheck: CiteCheckResult
  blocked: boolean
}
export interface RedlineAnalysisOptions { vaultDir: string; baseDate: string }

function clauseText(c: ClauseNode): string { return [c.heading, ...c.paragraphs].join(' ') }

export async function redlineAnalysis(oldTree: ClauseNode, newTree: ClauseNode, opts: RedlineAnalysisOptions): Promise<RedlineAnalysisResult> {
  const pairs = alignClauses(oldTree, newTree)
  const changes: ClauseChange[] = []
  const changedText: string[] = []
  for (const p of pairs) {
    if (p.old && p.next) {
      if (clauseText(p.old) !== clauseText(p.next)) {
        changes.push({ kind: 'modified', numbering: p.next.numbering, alignedBy: p.alignedBy })
        changedText.push(clauseText(p.next))
      }
    } else if (p.next) {
      changes.push({ kind: 'added', numbering: p.next.numbering, alignedBy: p.alignedBy })
      changedText.push(clauseText(p.next))
    } else if (p.old) {
      changes.push({ kind: 'removed', numbering: p.old.numbering, alignedBy: p.alignedBy })
    }
  }
  // 变更条款引用的法条（影响分析入口）
  const citedStatutes = [...new Set(changedText.flatMap(t => extractCitations(t).map(c => c.normalized_slug).filter((s): s is string => !!s)))].sort()
  // 变更全文过核查门
  const citeCheck = await runCiteCheck(changedText.join('\n'), { vaultDir: opts.vaultDir, baseDate: opts.baseDate })
  return { changes, citedStatutes, citeCheck, blocked: citeCheck.blocked }
}
