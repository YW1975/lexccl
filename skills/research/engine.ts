/** /research 法律研究备忘录（S3-7，FR-5.2）：检索（mock 回放）→ 核查 → 成文。 */
import { runCiteCheck, type CiteCheckResult } from '../../citation/gate/gate.ts'

export interface ResearchSource { point: string; citation: string }
export interface ResearchResult { memo: string; citeCheck: CiteCheckResult; blocked: boolean }
export interface ResearchOptions { vaultDir: string; baseDate: string }

export function renderMemo(query: string, sources: ResearchSource[]): string {
  const lines = [`# 法律研究备忘录`, `## 问题`, query, '', `## 分析`]
  sources.forEach((s, i) => lines.push(`${i + 1}. ${s.point} 依据${s.citation}。`))
  lines.push('', '---', '> ⚖️ 本内容由 AI 辅助生成，仅为辅助材料，不构成法律意见；须经执业律师复核。')
  return lines.join('\n')
}

export async function researchMemo(query: string, sources: ResearchSource[], opts: ResearchOptions): Promise<ResearchResult> {
  const memo = renderMemo(query, sources)
  const citeCheck = await runCiteCheck(memo, { vaultDir: opts.vaultDir, baseDate: opts.baseDate })
  return { memo, citeCheck, blocked: citeCheck.blocked }
}
