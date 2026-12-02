#!/usr/bin/env node
/** eval 入口：--suite <citation|contract> 分派（S1-6/S2-7 共用；spec 命令口径） */
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const argv = process.argv.slice(2)
const si = argv.indexOf('--suite')
const suite = si >= 0 ? argv[si + 1] : 'citation'
const json = argv.includes('--json') ? ['--json'] : []

if (suite === 'contract') {
  const { runContractEval } = await import('./contract/runner.ts')
  const card = await runContractEval(join(HERE, '..', 'fixtures', 'mini-vault'))
  if (json.length) process.stdout.write(JSON.stringify(card, null, 2) + '\n')
  else process.stdout.write(`eval contract: 高危召回=${(card.highRiskRecall*100).toFixed(1)}% 整体召回=${(card.overallRecall*100).toFixed(1)}% → ${card.nfr.pass?'PASS':'FAIL'}\n`)
  process.exit(card.nfr.pass ? 0 : 1)
} else {
  const { runEval } = await import('./citation/runner.ts')
  const card = await runEval(join(HERE, 'citation', 'dataset.json'), join(HERE, '..', 'fixtures', 'mini-vault'))
  if (json.length) process.stdout.write(JSON.stringify(card, null, 2) + '\n')
  else process.stdout.write(`eval citation: 拦截率=${(card.interceptionRate*100).toFixed(1)}% 误拦率=${(card.falseBlockRate*100).toFixed(2)}% → ${card.nfr2.pass?'PASS':'FAIL'}\n`)
  process.exit(card.nfr2.pass ? 0 : 1)
}
