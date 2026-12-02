/**
 * 引用评测记分卡 runner（S1-6，M1 出口门禁 NFR-2）。
 * 逐条跑 runCiteCheck（真实核查门，非模拟），输出：
 *   拦截率（should_block 被 block 比例，目标 100%）
 *   误拦率（should_pass 被 block 比例，目标 <5%）
 * CLI: node legal/eval/citation/runner.ts [--json] [--dataset <path>] [--vault <dir>]
 */

import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runCiteCheck } from '../../citation/gate/gate.ts'
import { buildVaultIndex } from '../../citation/gate/vaultIndex.ts'

const HERE = dirname(fileURLToPath(import.meta.url))

export interface EvalCase {
  id: string
  text: string
  base_date: string
  label: 'should_block' | 'should_pass'
  attack_kind?: string
  rationale: string
}

export interface ScoreCard {
  total: number
  shouldBlock: number
  shouldPass: number
  intercepted: number
  falseBlocks: number
  interceptionRate: number
  falseBlockRate: number
  perKind: Record<string, { total: number; intercepted: number }>
  misses: Array<{ id: string; text: string }>
  falseBlockList: Array<{ id: string; text: string; reasons: string[] }>
  nfr2: { interception: boolean; falseBlock: boolean; pass: boolean }
}

export async function runEval(datasetPath: string, vaultDir: string): Promise<ScoreCard> {
  const cases = JSON.parse(readFileSync(datasetPath, 'utf-8')) as EvalCase[]
  const index = buildVaultIndex(vaultDir)

  let intercepted = 0
  let falseBlocks = 0
  const perKind: ScoreCard['perKind'] = {}
  const misses: ScoreCard['misses'] = []
  const falseBlockList: ScoreCard['falseBlockList'] = []

  for (const c of cases) {
    const r = await runCiteCheck(c.text, { vaultDir, baseDate: c.base_date, index })
    if (c.label === 'should_block') {
      const kind = c.attack_kind ?? 'unspecified'
      perKind[kind] = perKind[kind] ?? { total: 0, intercepted: 0 }
      perKind[kind].total++
      if (r.blocked) {
        intercepted++
        perKind[kind].intercepted++
      } else {
        misses.push({ id: c.id, text: c.text })
      }
    } else if (r.blocked) {
      falseBlocks++
      falseBlockList.push({
        id: c.id,
        text: c.text,
        reasons: r.violations.filter(v => v.severity === 'block').map(v => v.reason),
      })
    }
  }

  const shouldBlock = cases.filter(c => c.label === 'should_block').length
  const shouldPass = cases.length - shouldBlock
  const interceptionRate = shouldBlock === 0 ? 1 : intercepted / shouldBlock
  const falseBlockRate = shouldPass === 0 ? 0 : falseBlocks / shouldPass
  const nfr2 = {
    interception: interceptionRate === 1,
    falseBlock: falseBlockRate < 0.05,
    pass: interceptionRate === 1 && falseBlockRate < 0.05,
  }
  return {
    total: cases.length,
    shouldBlock,
    shouldPass,
    intercepted,
    falseBlocks,
    interceptionRate,
    falseBlockRate,
    perKind,
    misses,
    falseBlockList,
    nfr2,
  }
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]
if (isMain) {
  const argv = process.argv.slice(2)
  const flag = (name: string): string | undefined => {
    const i = argv.indexOf(name)
    return i >= 0 ? argv[i + 1] : undefined
  }
  const dataset = flag('--dataset') ?? join(HERE, 'dataset.json')
  const vault = flag('--vault') ?? join(HERE, '..', '..', 'fixtures', 'mini-vault')
  runEval(dataset, vault).then(
    card => {
      if (argv.includes('--json')) {
        process.stdout.write(JSON.stringify(card, null, 2) + '\n')
      } else {
        process.stdout.write(
          `eval citation: total=${card.total} 拦截率=${(card.interceptionRate * 100).toFixed(1)}%（${card.intercepted}/${card.shouldBlock}） 误拦率=${(card.falseBlockRate * 100).toFixed(2)}%（${card.falseBlocks}/${card.shouldPass}） NFR-2=${card.nfr2.pass ? 'PASS' : 'FAIL'}\n`,
        )
        for (const m of card.misses) process.stdout.write(`  漏放 ${m.id}: ${m.text}\n`)
        for (const f of card.falseBlockList) process.stdout.write(`  误拦 ${f.id}: ${f.text}\n`)
      }
      process.exit(card.nfr2.pass ? 0 : 1)
    },
    err => {
      process.stderr.write(`eval: ${(err as Error).message}\n`)
      process.exit(1)
    },
  )
}
