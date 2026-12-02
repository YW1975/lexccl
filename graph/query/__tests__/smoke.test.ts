import { execFile } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { describe, expect, it } from 'vitest'

const execFileP = promisify(execFile)
const HERE = dirname(fileURLToPath(import.meta.url))
const LEGAL = join(HERE, '..', '..', '..')
const VAULT = join(LEGAL, 'fixtures', 'mini-vault')

// C8 smoke（§127：timeout 30s + mkdtemp/rmSync）
describe('C8 smoke：lexctl graph impact 真实进程', () => {
  it('graph build → graph impact --transitive --json → exit 0 + affected/byType', async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'lexccl-impact-smoke-'))
    try {
      await execFileP(process.execPath, [join(LEGAL, 'lexctl.ts'), 'graph', 'build', '--vault', VAULT, '--out', tmp], { timeout: 30_000 })
      const graphPath = join(tmp, 'graph.json')
      const { stdout } = await execFileP(process.execPath,
        [join(LEGAL, 'lexctl.ts'), 'graph', 'impact', 'minfadian-577@2021-01-01', '--graph', graphPath, '--transitive', '--json'],
        { timeout: 30_000 })
      const r = JSON.parse(stdout) as { root: string; affected: unknown[]; byType: Record<string, number> }
      expect(r.root).toBe('minfadian-577@2021-01-01')
      expect(Array.isArray(r.affected)).toBe(true)
      expect(typeof r.byType).toBe('object')
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  }, 45_000)
})
