/** /draft 起草（S3-7，FR-5.3）：模板+条款库 → 起草合同 → 核查。 */
import { runCiteCheck, type CiteCheckResult } from '../../citation/gate/gate.ts'

export interface DraftClause { heading: string; body: string; citation?: string }
export interface DraftResult { text: string; citeCheck: CiteCheckResult; blocked: boolean }
export interface DraftOptions { vaultDir: string; baseDate: string; title: string }

export function renderDraft(clauses: DraftClause[], title: string): string {
  const lines = [`# ${title}`, '']
  clauses.forEach((c, i) => {
    lines.push(`第${i + 1}条 ${c.heading}`)
    lines.push(c.citation ? `${c.body}（依据${c.citation}）` : c.body)
    lines.push('')
  })
  lines.push('---', '> ⚖️ 本文书由 AI 辅助起草，仅为辅助材料，须经执业律师复核定稿。')
  return lines.join('\n')
}

export async function draftContract(clauses: DraftClause[], opts: DraftOptions): Promise<DraftResult> {
  const text = renderDraft(clauses, opts.title)
  const citeCheck = await runCiteCheck(text, { vaultDir: opts.vaultDir, baseDate: opts.baseDate })
  return { text, citeCheck, blocked: citeCheck.blocked }
}
