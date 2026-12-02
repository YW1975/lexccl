import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { parseDocx } from '../../../doc-tools/parse/index.ts'
import { buildDocx, p } from '../../../doc-tools/parse/__tests__/fixtureGen.ts'
import { redlineAnalysis } from '../engine.ts'

const HERE = dirname(fileURLToPath(import.meta.url))
const VAULT = join(HERE, '..', '..', '..', 'fixtures', 'mini-vault')
const OPTS = { vaultDir: VAULT, baseDate: '2026-07-01' }

async function tree(children: ReturnType<typeof p>[]) {
  return (await parseDocx(await buildDocx({ bodyChildren: children }))).tree
}

describe('C3 /redline 变更影响', () => {
  it('两版对比 → 变更清单 + 变更引用过核查门', async () => {
    const oldT = await tree([p('第一条 违约责任'), p('违约方支付违约金十万元。')])
    const newT = await tree([p('第一条 违约责任'), p('违约方支付违约金二十万元，依据《民法典》第577条。')])
    const r = await redlineAnalysis(oldT, newT, OPTS)
    expect(r.changes.length).toBeGreaterThan(0)
    expect(r.changes[0]!.kind).toBe('modified')
    expect(r.citedStatutes).toContain('minfadian-577') // 变更引用的法条
    expect(r.blocked).toBe(false) // 真实引用
  })
  it('变更含幻觉引用 → blocked=true', async () => {
    const oldT = await tree([p('第一条 条款'), p('原文。')])
    const newT = await tree([p('第一条 条款'), p('新文，依据《民法典》第9999条。')])
    expect((await redlineAnalysis(oldT, newT, OPTS)).blocked).toBe(true)
  })
  it('SKILL.md 契约（D8）', () => {
    const s = readFileSync(join(HERE, '..', 'SKILL.md'), 'utf-8')
    expect(s).toContain('name: redline')
    expect(s).toContain('cite check'); expect(s).toContain('审批闸'); expect(s).toContain('免责')
  })
})
