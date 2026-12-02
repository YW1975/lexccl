/**
 * 合同审查召回评测记分卡（S2-7，M2 出口门禁）。
 * 逐份跑 reviewContract（真引擎）→ 高危召回率/整体召回率/精确率 + per-contract breakdown。
 */

import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readFileSync } from 'node:fs'
import { parseDocx } from '../../doc-tools/parse/index.ts'
import { reviewContract } from '../../skills/review-contract/engine.ts'
import { PlaybookSchema, type Playbook } from '../../skills/review-contract/playbook.ts'
import { GOLDEN_CONTRACTS } from './dataset.ts'

const HERE = dirname(fileURLToPath(import.meta.url))

export interface ContractScore {
  id: string
  /** 应检出缺失项数 */
  expectedMissing: number
  /** 正确检出缺失项数（TP） */
  detectedMissing: number
  /** 高危应检出/正确检出 */
  expectedHighMissing: number
  detectedHighMissing: number
  blocked: boolean
}

export interface ContractScoreCard {
  total: number
  highRiskRecall: number
  overallRecall: number
  precision: number
  perContract: ContractScore[]
  highRiskMisses: Array<{ id: string; checkId: string }>
  nfr: { highRiskRecall100: boolean; overallRecallFloor: boolean; noBlocked: boolean; pass: boolean }
}

/** 纯计分：从累计计数 → 记分卡（C2 可对合成输入逐字段断言的 seam） */
export interface EvalTallies {
  perContract: ContractScore[]
  expectedMissingTotal: number
  detectedMissingTotal: number
  expectedHighTotal: number
  detectedHighTotal: number
  falsePositives: number
  anyBlocked: boolean
  highRiskMisses: Array<{ id: string; checkId: string }>
  total: number
}

export function computeScoreCard(t: EvalTallies): ContractScoreCard {
  const highRiskRecall = t.expectedHighTotal === 0 ? 1 : t.detectedHighTotal / t.expectedHighTotal
  const overallRecall = t.expectedMissingTotal === 0 ? 1 : t.detectedMissingTotal / t.expectedMissingTotal
  const denom = t.detectedMissingTotal + t.falsePositives
  const precision = denom === 0 ? 1 : t.detectedMissingTotal / denom
  const nfr = {
    highRiskRecall100: highRiskRecall === 1,
    overallRecallFloor: overallRecall >= 0.95,
    noBlocked: !t.anyBlocked,
    pass: highRiskRecall === 1 && overallRecall >= 0.95 && !t.anyBlocked,
  }
  return {
    total: t.total, highRiskRecall, overallRecall, precision,
    perContract: t.perContract, highRiskMisses: t.highRiskMisses, nfr,
  }
}

export async function runContractEval(vaultDir: string, baseDate = '2026-07-01'): Promise<ContractScoreCard> {
  const playbook: Playbook = PlaybookSchema.parse(
    JSON.parse(readFileSync(join(HERE, '..', '..', 'skills', 'review-contract', 'playbooks', 'nda-review-v1.json'), 'utf-8')),
  )

  let expectedMissingTotal = 0
  let detectedMissingTotal = 0
  let falsePositives = 0
  let expectedHighTotal = 0
  let detectedHighTotal = 0
  let anyBlocked = false
  const perContract: ContractScore[] = []
  const highRiskMisses: ContractScoreCard['highRiskMisses'] = []

  for (const c of GOLDEN_CONTRACTS) {
    const tree = (await parseDocx(await c.build())).tree
    const report = await reviewContract(tree, playbook, { matterId: 'M-EVAL', baseDate, vaultDir })
    if (report.blocked) anyBlocked = true

    const byCheck = new Map(report.items.map(i => [i.checkId, i]))
    let expMiss = 0, detMiss = 0, expHigh = 0, detHigh = 0
    for (const issue of c.knownIssues) {
      const item = byCheck.get(issue.checkId)!
      const actualMissing = item.finding === 'missing'
      if (issue.expected === 'missing') {
        expMiss++
        if (issue.expectedRisk === 'high') expHigh++
        if (actualMissing) {
          detMiss++
          if (issue.expectedRisk === 'high') detHigh++
        } else if (issue.expectedRisk === 'high') {
          highRiskMisses.push({ id: c.id, checkId: issue.checkId })
        }
      } else if (actualMissing) {
        falsePositives++ // 应 present 却报 missing
      }
    }
    expectedMissingTotal += expMiss
    detectedMissingTotal += detMiss
    expectedHighTotal += expHigh
    detectedHighTotal += detHigh
    perContract.push({
      id: c.id, expectedMissing: expMiss, detectedMissing: detMiss,
      expectedHighMissing: expHigh, detectedHighMissing: detHigh, blocked: report.blocked,
    })
  }

  return computeScoreCard({
    perContract, expectedMissingTotal, detectedMissingTotal,
    expectedHighTotal, detectedHighTotal, falsePositives, anyBlocked,
    highRiskMisses, total: GOLDEN_CONTRACTS.length,
  })
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]
if (isMain) {
  const vault = join(HERE, '..', '..', 'fixtures', 'mini-vault')
  runContractEval(vault).then(card => {
    if (process.argv.includes('--json')) {
      process.stdout.write(JSON.stringify(card, null, 2) + '\n')
    } else {
      process.stdout.write(
        `eval contract: total=${card.total} 高危召回=${(card.highRiskRecall * 100).toFixed(1)}% 整体召回=${(card.overallRecall * 100).toFixed(1)}% 精确=${(card.precision * 100).toFixed(1)}% → ${card.nfr.pass ? 'PASS' : 'FAIL'}\n`,
      )
      for (const m of card.highRiskMisses) process.stdout.write(`  高危漏检 ${m.id}: ${m.checkId}\n`)
    }
    process.exit(card.nfr.pass ? 0 : 1)
  }, err => { process.stderr.write(`eval: ${(err as Error).message}\n`); process.exit(1) })
}
