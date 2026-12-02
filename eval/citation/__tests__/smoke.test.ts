import { execFile } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { describe, expect, it } from 'vitest'

const execFileP = promisify(execFile)
const HERE = dirname(fileURLToPath(import.meta.url))
const LEGAL = join(HERE, '..', '..', '..')

// C5 smoke：npm run eval（§127：timeout 60s SIGTERM；只读无残留）
describe('C5 smoke：npm run eval 真实进程', () => {
  it('exit 0 + JSON 记分卡含 NFR-2 双指标与分项', async () => {
    const { stdout } = await execFileP('npm', ['run', 'eval', '--prefix', LEGAL, '--silent', '--', '--suite', 'citation', '--json'], {
      timeout: 60_000,
    })
    const card = JSON.parse(stdout) as {
      total: number
      interceptionRate: number
      falseBlockRate: number
      perKind: Record<string, unknown>
      nfr2: { pass: boolean }
    }
    expect(card.total).toBeGreaterThanOrEqual(100)
    expect(card.interceptionRate).toBe(1)
    expect(card.falseBlockRate).toBeLessThan(0.05)
    expect(Object.keys(card.perKind).length).toBeGreaterThanOrEqual(4)
    expect(card.nfr2.pass).toBe(true)
  }, 90_000)
})
