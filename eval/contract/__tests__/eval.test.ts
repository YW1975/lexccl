import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { GOLDEN_CONTRACTS } from '../dataset.ts'
import { computeScoreCard, runContractEval, type EvalTallies } from '../runner.ts'

const HERE = dirname(fileURLToPath(import.meta.url))
const VAULT = join(HERE, '..', '..', '..', 'fixtures', 'mini-vault')

// ── C1: 数据集契约 ───────────────────────────────────────────────
describe('C1 黄金合同集契约', () => {
  it('≥20 份 + 每份 knownIssues 覆盖四检查项 + id 唯一', () => {
    expect(GOLDEN_CONTRACTS.length).toBeGreaterThanOrEqual(20)
    const ids = GOLDEN_CONTRACTS.map(c => c.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const c of GOLDEN_CONTRACTS) {
      expect(c.knownIssues.length, c.id).toBe(4)
      expect(c.rationale.length, c.id).toBeGreaterThan(4)
    }
  })
  it('变体覆盖：齐全/单缺/多缺/全缺/乱序/表格 均存在', () => {
    const byMissing = (n: number) => GOLDEN_CONTRACTS.filter(c => c.knownIssues.filter(k => k.expected === 'missing').length === n)
    expect(byMissing(0).length).toBeGreaterThan(0) // 齐全
    expect(byMissing(1).length).toBeGreaterThan(0) // 单缺
    expect(byMissing(2).length).toBeGreaterThan(0) // 双缺
    expect(byMissing(4).length).toBeGreaterThan(0) // 全缺
    expect(GOLDEN_CONTRACTS.some(c => c.id.includes('reorder'))).toBe(true)
    expect(GOLDEN_CONTRACTS.some(c => c.id.includes('table'))).toBe(true)
  })
})

// ── C2: 记分卡计算 ───────────────────────────────────────────────
describe('C2 记分卡计算正确性（合成 TP/FP/FN 逐字段）', () => {
  it('已知输入 → 各指标精确值', () => {
    // 合成：应检 5 缺失（其中 3 高危），检出 4（高危检出 2/3，一个高危漏检）；1 个误报（FP）
    const tallies: EvalTallies = {
      total: 2,
      perContract: [
        { id: 'A', expectedMissing: 3, detectedMissing: 2, expectedHighMissing: 2, detectedHighMissing: 1, blocked: false },
        { id: 'B', expectedMissing: 2, detectedMissing: 2, expectedHighMissing: 1, detectedHighMissing: 1, blocked: false },
      ],
      expectedMissingTotal: 5,
      detectedMissingTotal: 4,
      expectedHighTotal: 3,
      detectedHighTotal: 2,
      falsePositives: 1,
      anyBlocked: false,
      highRiskMisses: [{ id: 'A', checkId: 'breach-liability' }],
    }
    const card = computeScoreCard(tallies)
    expect(card.highRiskRecall).toBeCloseTo(2 / 3, 10) // 高危 2/3
    expect(card.overallRecall).toBeCloseTo(4 / 5, 10) // 整体 4/5
    expect(card.precision).toBeCloseTo(4 / 5, 10)     // TP 4 / (TP4+FP1)
    expect(card.highRiskMisses).toEqual([{ id: 'A', checkId: 'breach-liability' }])
    expect(card.nfr.highRiskRecall100).toBe(false)
    expect(card.nfr.overallRecallFloor).toBe(false) // 0.8 < 0.95
    expect(card.nfr.pass).toBe(false)
  })

  it('完美输入 → 全 1 且 pass', () => {
    const perfect: EvalTallies = {
      total: 1,
      perContract: [{ id: 'A', expectedMissing: 2, detectedMissing: 2, expectedHighMissing: 2, detectedHighMissing: 2, blocked: false }],
      expectedMissingTotal: 2, detectedMissingTotal: 2, expectedHighTotal: 2, detectedHighTotal: 2,
      falsePositives: 0, anyBlocked: false, highRiskMisses: [],
    }
    const card = computeScoreCard(perfect)
    expect(card.highRiskRecall).toBe(1)
    expect(card.overallRecall).toBe(1)
    expect(card.precision).toBe(1)
    expect(card.nfr.pass).toBe(true)
  })

  it('零缺失/零误报边界 → 比率定义为 1（不除零）', () => {
    const empty: EvalTallies = {
      total: 0, perContract: [], expectedMissingTotal: 0, detectedMissingTotal: 0,
      expectedHighTotal: 0, detectedHighTotal: 0, falsePositives: 0, anyBlocked: false, highRiskMisses: [],
    }
    const card = computeScoreCard(empty)
    expect(card.highRiskRecall).toBe(1)
    expect(card.overallRecall).toBe(1)
    expect(card.precision).toBe(1)
  })

  it('blocked → nfr.pass=false（即使召回满分）', () => {
    const blocked: EvalTallies = {
      total: 1, perContract: [{ id: 'A', expectedMissing: 1, detectedMissing: 1, expectedHighMissing: 1, detectedHighMissing: 1, blocked: true }],
      expectedMissingTotal: 1, detectedMissingTotal: 1, expectedHighTotal: 1, detectedHighTotal: 1,
      falsePositives: 0, anyBlocked: true, highRiskMisses: [],
    }
    expect(computeScoreCard(blocked).nfr.pass).toBe(false)
  })
})

// ── C3: 召回门禁（高危 100% + 整体 ≥95%）─────────────────────────
describe('C3 召回率门禁（M2 出口）', () => {
  it('高危缺失召回 = 100%（零漏检）+ 整体召回 ≥ 95%', async () => {
    const card = await runContractEval(VAULT)
    expect(
      card.highRiskMisses,
      `高危漏检:\n${card.highRiskMisses.map(m => `${m.id}: ${m.checkId}`).join('\n')}`,
    ).toEqual([])
    expect(card.highRiskRecall).toBe(1)
    expect(card.overallRecall).toBeGreaterThanOrEqual(0.95)
    // eslint-disable-next-line no-console
    console.log(`[M2出口] 高危召回 ${(card.highRiskRecall * 100).toFixed(1)}% 整体召回 ${(card.overallRecall * 100).toFixed(1)}% 精确 ${(card.precision * 100).toFixed(1)}%`)
  }, 60_000)
})

// ── C4: 评测集引用自净 ───────────────────────────────────────────
describe('C4 评测集核查门自净', () => {
  it('每份报告过核查门零 blocked（评测集引用不含幻觉）', async () => {
    const card = await runContractEval(VAULT)
    const blocked = card.perContract.filter(c => c.blocked)
    expect(blocked, `blocked 合同: ${blocked.map(c => c.id).join(', ')}`).toEqual([])
    expect(card.nfr.noBlocked).toBe(true)
  }, 60_000)
})
