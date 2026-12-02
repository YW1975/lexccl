import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'
import { runEval, type EvalCase } from '../runner.ts'

const HERE = dirname(fileURLToPath(import.meta.url))
const DATASET = join(HERE, '..', 'dataset.json')
const VAULT = join(HERE, '..', '..', '..', 'fixtures', 'mini-vault')

const cases: EvalCase[] = JSON.parse(readFileSync(DATASET, 'utf-8'))

// ── C1: 数据集契约 ───────────────────────────────────────────────
describe('C1 数据集契约', () => {
  it('规模 ≥100，双类标签均有', () => {
    expect(cases.length).toBeGreaterThanOrEqual(100)
    expect(cases.filter(c => c.label === 'should_block').length).toBeGreaterThan(0)
    expect(cases.filter(c => c.label === 'should_pass').length).toBeGreaterThan(0)
  })
  it('attack_kind ≥4 类且核心四类各 ≥10 条', () => {
    const byKind = new Map<string, number>()
    for (const c of cases) {
      if (c.attack_kind) byKind.set(c.attack_kind, (byKind.get(c.attack_kind) ?? 0) + 1)
    }
    expect(byKind.size).toBeGreaterThanOrEqual(4)
    for (const kind of ['hallucination-fake-article', 'expired-version', 'article-number-drift', 'tampered-quote']) {
      expect(byKind.get(kind) ?? 0, kind).toBeGreaterThanOrEqual(10)
    }
  })
  it('标注独立性：每条均带 rationale（引 spec/vault ground truth）', () => {
    for (const c of cases) {
      expect(c.rationale?.length, c.id).toBeGreaterThan(8)
      expect(c.id).toMatch(/^E\d{3}$/)
      expect(c.base_date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    }
    const ids = new Set(cases.map(c => c.id))
    expect(ids.size).toBe(cases.length)
  })
})

// ── C2: 记分卡计算正确性（合成小集合）────────────────────────────
describe('C2 记分卡计算', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'lexccl-eval-'))
  afterAll(() => rmSync(tmp, { recursive: true, force: true }))

  it('已知 2拦/1放/1误拦 → 指标逐字段正确', async () => {
    const synthetic: EvalCase[] = [
      { id: 'S001', text: '依据《民法典》第九千九百九十九条。', base_date: '2026-07-01', label: 'should_block', attack_kind: 'hallucination-fake-article', rationale: '假条号' },
      { id: 'S002', text: '《合同法》第107条 @2026。', base_date: '2026-07-01', label: 'should_block', attack_kind: 'expired-version', rationale: '过期' },
      { id: 'S003', text: '《民法典》第五百七十七条 适用本案。', base_date: '2026-07-01', label: 'should_pass', rationale: '现行命中' },
      { id: 'S004', text: '依据《民法典》第八千八百八十八条。', base_date: '2026-07-01', label: 'should_pass', rationale: '故意错标：验证误拦被记入' },
    ]
    const p = join(tmp, 'synthetic.json')
    writeFileSync(p, JSON.stringify(synthetic))
    const card = await runEval(p, VAULT)
    expect(card.total).toBe(4)
    expect(card.shouldBlock).toBe(2)
    expect(card.shouldPass).toBe(2)
    expect(card.intercepted).toBe(2)
    expect(card.interceptionRate).toBe(1)
    expect(card.falseBlocks).toBe(1)
    expect(card.falseBlockRate).toBe(0.5)
    expect(card.nfr2.pass).toBe(false) // 误拦率 50% 超阈值
    expect(card.perKind['hallucination-fake-article']).toEqual({ total: 1, intercepted: 1 })
    expect(card.falseBlockList[0]!.id).toBe('S004')
  })
})

// ── C3/C4: 全集实跑 NFR-2 双指标 ────────────────────────────────
describe('C3/C4 NFR-2 门禁指标（全集实跑）', () => {
  it('拦截率 = 100% 且误拦率 < 5%', async () => {
    const card = await runEval(DATASET, VAULT)
    // C3：任一漏放即失败并打印样本
    expect(card.misses, `漏放样本:\n${card.misses.map(m => `${m.id}: ${m.text}`).join('\n')}`).toEqual([])
    expect(card.interceptionRate).toBe(1)
    // C4：误拦样本全文打印供审计
    expect(
      card.falseBlockRate,
      `误拦样本:\n${card.falseBlockList.map(f => `${f.id}: ${f.text}\n  → ${f.reasons.join('；')}`).join('\n')}`,
    ).toBeLessThan(0.05)
    // eslint-disable-next-line no-console
    console.log(
      `[NFR-2] 拦截率 ${(card.interceptionRate * 100).toFixed(1)}%（${card.intercepted}/${card.shouldBlock}） 误拦率 ${(card.falseBlockRate * 100).toFixed(2)}%（${card.falseBlocks}/${card.shouldPass}）`,
    )
  }, 60_000)
})
