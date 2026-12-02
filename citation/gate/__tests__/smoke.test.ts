import { execFile } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { describe, expect, it } from 'vitest'

const execFileP = promisify(execFile)
const HERE = dirname(fileURLToPath(import.meta.url))
const LEGAL = join(HERE, '..', '..', '..')
const VAULT = join(LEGAL, 'fixtures', 'mini-vault')

// C9 smoke：真实 CLI（§127：timeout 30s SIGTERM；只读无残留）
describe('C9 smoke：lexctl cite check 真实进程', () => {
  const run = (file: string) =>
    execFileP(
      process.execPath,
      [
        join(LEGAL, 'lexctl.ts'),
        'cite',
        'check',
        '--file',
        join(HERE, 'fixtures', file),
        '--base-date',
        '2026-07-01',
        '--vault',
        VAULT,
        '--json',
      ],
      { timeout: 30_000 },
    )

  it('好文书 → exit 0 + blocked=false', async () => {
    const { stdout } = await run('good-doc.md')
    const out = JSON.parse(stdout) as { blocked: boolean }
    expect(out.blocked).toBe(false)
  })

  it('坏文书 → exit 1 + stdout 含结构化违规清单', async () => {
    const err = await run('bad-doc.md').catch(e => e as { code: number; stdout: string })
    expect((err as { code: number }).code).toBe(1)
    const out = JSON.parse((err as { stdout: string }).stdout) as {
      blocked: boolean
      violations: unknown[]
    }
    expect(out.blocked).toBe(true)
    expect(out.violations.length).toBeGreaterThanOrEqual(3)
  })
})
