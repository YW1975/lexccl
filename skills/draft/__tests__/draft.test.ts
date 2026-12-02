import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { extractCitations } from '../../../citation/extractor/extractor.ts'
import { draftContract, type DraftClause } from '../engine.ts'

const HERE = dirname(fileURLToPath(import.meta.url))
const VAULT = join(HERE, '..', '..', '..', 'fixtures', 'mini-vault')
const OPTS = { vaultDir: VAULT, baseDate: '2026-07-01', title: '保密协议' }

const CLAUSES: DraftClause[] = [
  { heading: '违约责任', body: '违约方支付违约金', citation: '《民法典》第577条' },
  { heading: '合同解释', body: '按诚信原则解释', citation: '《民法典》第509条' },
]

describe('C2 /draft 起草', () => {
  it('产出引用规范可抽取 + 过核查门', async () => {
    const r = await draftContract(CLAUSES, OPTS)
    expect(r.text).toContain('保密协议')
    expect(extractCitations(r.text).map(c => c.normalized_slug)).toContain('minfadian-577')
    expect(r.blocked).toBe(false)
  })
  it('幻觉引用 → blocked=true', async () => {
    const bad: DraftClause[] = [{ heading: 'x', body: 'y', citation: '《民法典》第9999条' }]
    expect((await draftContract(bad, OPTS)).blocked).toBe(true)
  })
  it('SKILL.md 契约（D8）', () => {
    const s = readFileSync(join(HERE, '..', 'SKILL.md'), 'utf-8')
    expect(s).toContain('name: draft')
    expect(s).toContain('cite check'); expect(s).toContain('审批闸'); expect(s).toContain('免责')
  })
})
