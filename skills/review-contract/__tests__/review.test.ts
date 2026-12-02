import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { extractCitations } from '../../../citation/extractor/extractor.ts'
import { parseDocx } from '../../../doc-tools/parse/index.ts'
import { renderReport, reviewContract } from '../engine.ts'
import { RuleMatcher, type ClauseMatch, type ClauseMatcher } from '../matcher.ts'
import { PlaybookSchema, type Playbook } from '../playbook.ts'
import { completeNda, ndaMissingBreach } from './ndaFixture.ts'

const HERE = dirname(fileURLToPath(import.meta.url))
const PLAYBOOK: Playbook = PlaybookSchema.parse(
  JSON.parse(readFileSync(join(HERE, '..', 'playbooks', 'nda-review-v1.json'), 'utf-8')),
)
const VAULT = join(HERE, '..', '..', '..', 'fixtures', 'mini-vault')
const OPTS = { matterId: 'M-2026-0142', baseDate: '2026-07-01', vaultDir: VAULT }

async function treeOf(fixture: () => Promise<Buffer>) {
  return (await parseDocx(await fixture())).tree
}

// ── C1: playbook schema ──────────────────────────────────────────
describe('C1 playbook schema', () => {
  it('NDA v1 过 schema', () => {
    expect(PLAYBOOK.checkItems.length).toBe(4)
    expect(PLAYBOOK.checkItems[0]!.riskIfMissing).toBe('high')
  })
  it('反例：空 checkItems/坏 riskIfMissing/空 keywords/未知字段', () => {
    expect(PlaybookSchema.safeParse({ name: 'x', version: 'v1', matterType: 't', checkItems: [] }).success).toBe(false)
    expect(
      PlaybookSchema.safeParse({
        name: 'x', version: 'v1', matterType: 't',
        checkItems: [{ id: 'a', clauseKeywords: ['k'], requirement: 'r', riskIfMissing: 'urgent' }],
      }).success,
    ).toBe(false)
    expect(
      PlaybookSchema.safeParse({
        name: 'x', version: 'v1', matterType: 't',
        checkItems: [{ id: 'a', clauseKeywords: [], requirement: 'r', riskIfMissing: 'high' }],
      }).success,
    ).toBe(false)
    expect(PlaybookSchema.safeParse({ id: 'x', title: 't', checkItems: [] }).success).toBe(false)
  })
})

// ── C2: RuleMatcher 确定性 + seam + 不声称模型路由 ────────────────
describe('C2 匹配器（R0-Q3 三条件）', () => {
  it('RuleMatcher 确定性：同输入两跑一致', async () => {
    const tree = await treeOf(completeNda)
    const m = new RuleMatcher()
    const r1 = m.match(tree, ['违约责任', '违约金'])
    const r2 = m.match(tree, ['违约责任', '违约金'])
    expect(JSON.stringify(r1)).toBe(JSON.stringify(r2))
    expect(r1).not.toBeNull()
  })
  it('ClauseMatcher seam：注入自定义 matcher 生效（全返 null → 全缺失）', async () => {
    const tree = await treeOf(completeNda)
    const calls: number[] = []
    const custom: ClauseMatcher = {
      match: (_t, kw): ClauseMatch | null => {
        calls.push(kw.length)
        return null
      },
    }
    const report = await reviewContract(tree, PLAYBOOK, { ...OPTS, matcher: custom })
    expect(calls.length).toBe(PLAYBOOK.checkItems.length) // 每项都调自定义 matcher
    expect(report.items.every(i => i.finding === 'missing')).toBe(true)
  })
  it('不声称模型路由：RuleMatcher.match 为同步函数（零 LLM/网络）', () => {
    const m = new RuleMatcher()
    expect(m.match.constructor.name).toBe('Function') // 非 AsyncFunction
  })
})

// ── C3: 缺失条款检测 ─────────────────────────────────────────────
describe('C3 缺失条款', () => {
  it('缺违约责任 → finding=missing 且 risk=high（不静默）', async () => {
    const tree = await treeOf(ndaMissingBreach)
    const report = await reviewContract(tree, PLAYBOOK, OPTS)
    const breach = report.items.find(i => i.checkId === 'breach-liability')!
    expect(breach.finding).toBe('missing')
    expect(breach.risk).toBe('high')
    expect(breach.clauseNumbering).toBeNull()
  })
})

// ── C4: 报告引用可抽取 ───────────────────────────────────────────
describe('C4 报告引用契约', () => {
  it('每项 citations 非空 + 渲染文本被 S1-4 抽取全部引证', async () => {
    const tree = await treeOf(completeNda)
    const report = await reviewContract(tree, PLAYBOOK, OPTS)
    for (const item of report.items) {
      expect(item.citations.length, item.checkId).toBeGreaterThan(0)
    }
    const md = renderReport(report)
    const extractedSlugs = new Set(extractCitations(md).map(c => c.normalized_slug).filter(Boolean))
    for (const slug of report.items.flatMap(i => i.citations)) {
      expect(extractedSlugs.has(slug), `报告引用 ${slug} 未被抽取器识别`).toBe(true)
    }
  })
})

// ── C5: 核查门联动 ───────────────────────────────────────────────
describe('C5 核查门联动', () => {
  it('引用全命中现行 vault 条款 → blocked=false', async () => {
    const tree = await treeOf(completeNda)
    const report = await reviewContract(tree, PLAYBOOK, OPTS)
    expect(report.citeCheck).not.toBeNull()
    expect(report.blocked).toBe(false)
  })
  it('预埋幻觉引用 playbook → blocked=true', async () => {
    const badPlaybook: Playbook = {
      ...PLAYBOOK,
      checkItems: [{ ...PLAYBOOK.checkItems[0]!, requiredCitations: ['minfadian-9999'] }],
    }
    const tree = await treeOf(completeNda)
    const report = await reviewContract(tree, badPlaybook, OPTS)
    expect(report.blocked).toBe(true)
  })
})

// ── C8: SKILL.md 契约 ────────────────────────────────────────────
describe('C8 SKILL.md 契约', () => {
  it('CCL 目录格式 frontmatter + D8 纪律字样', () => {
    const skill = readFileSync(join(HERE, '..', 'SKILL.md'), 'utf-8')
    expect(skill).toContain('name: review-contract')
    expect(skill).toContain('description:')
    expect(skill).toContain('lexctl cite check')
    expect(skill).toContain('审批闸')
    expect(skill).toContain('免责')
  })
})
