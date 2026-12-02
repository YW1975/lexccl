import { execFile } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { describe, expect, it } from 'vitest'

const execFileP = promisify(execFile)
const HERE = dirname(fileURLToPath(import.meta.url))
const LEGAL = join(HERE, '..', '..', '..')

// C5 smoke：spec 命令 npm run eval -- --suite contract（§127：timeout 60s）
describe('C5 smoke：npm run eval --suite contract', () => {
  it('exit 0 + JSON 记分卡含 highRiskRecall/overallRecall/precision/perContract', async () => {
    const { stdout } = await execFileP(
      'npm', ['run', 'eval', '--prefix', LEGAL, '--silent', '--', '--suite', 'contract', '--json'],
      { timeout: 60_000 },
    )
    const card = JSON.parse(stdout) as {
      total: number; highRiskRecall: number; overallRecall: number; precision: number
      perContract: unknown[]; nfr: { pass: boolean }
    }
    expect(card.total).toBeGreaterThanOrEqual(20)
    expect(card.highRiskRecall).toBe(1)
    expect(card.overallRecall).toBeGreaterThanOrEqual(0.95)
    expect(card.perContract.length).toBeGreaterThanOrEqual(20)
    expect(card.nfr.pass).toBe(true)
  }, 90_000)
})
