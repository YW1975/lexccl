import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { extractCitations } from '../../../citation/extractor/extractor.ts'
import { researchMemo, type ResearchSource } from '../engine.ts'

const HERE = dirname(fileURLToPath(import.meta.url))
const VAULT = join(HERE, '..', '..', '..', 'fixtures', 'mini-vault')
const OPTS = { vaultDir: VAULT, baseDate: '2026-07-01' }

// 现行 vault 真实法条引用（过核查门）
const GOOD: ResearchSource[] = [
  { point: '违约方应承担继续履行或赔偿损失的违约责任', citation: '《民法典》第577条' },
  { point: '合同解释应结合目的与诚信原则', citation: '《民法典》第509条' },
]

describe('C1 /research 备忘录', () => {
  it('每论点带引用 + 备忘录过核查门（真实引用 blocked=false）', async () => {
    const r = await researchMemo('违约责任如何认定？', GOOD, OPTS)
    expect(r.memo).toContain('第577条')
    // 备忘录引用可被 S1-4 抽取
    const slugs = extractCitations(r.memo).map(c => c.normalized_slug)
    expect(slugs).toContain('minfadian-577')
    expect(r.blocked).toBe(false)
  })
  it('幻觉引用 → blocked=true', async () => {
    const bad: ResearchSource[] = [{ point: '虚构论点', citation: '《民法典》第9999条' }]
    expect((await researchMemo('x', bad, OPTS)).blocked).toBe(true)
  })
  it('SKILL.md 契约（D8）', () => {
    const s = readFileSync(join(HERE, '..', 'SKILL.md'), 'utf-8')
    expect(s).toContain('name: research')
    expect(s).toContain('cite check'); expect(s).toContain('审批闸'); expect(s).toContain('免责')
  })
})
