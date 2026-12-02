import { execFile } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { describe, expect, it } from 'vitest'

const execFileP = promisify(execFile)
const HERE = dirname(fileURLToPath(import.meta.url))
const LEGAL = join(HERE, '..', '..')

// C6 smoke（§127：timeout 30s + mkdtemp/try-finally rmSync）
describe('C6 smoke：lexctl matter check 真实进程', () => {
  it('合法 → exit 0+摘要；坏 frontmatter → exit 1', async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'lexccl-matter-smoke-'))
    try {
      const good = join(tmp, 'good'); mkdirSync(good)
      writeFileSync(join(good, 'MATTER.md'), `---
matter_id: M-2026-0142
parties:
  our_side: 甲公司
  counterparty: 乙公司
matter_type: 合同审查
jurisdiction: CN-national
base_date: 2026-07-01
sensitivity: high
---
案情摘要。`)
      const { stdout } = await execFileP(
        process.execPath,
        [join(LEGAL, 'lexctl.ts'), 'matter', 'check', '--dir', good],
        { timeout: 30_000 },
      )
      expect(stdout).toContain('M-2026-0142')
      expect(stdout).toContain('base_date=2026-07-01')
      expect(stdout).toContain('sensitivity=high')

      const bad = join(tmp, 'bad'); mkdirSync(bad)
      writeFileSync(join(bad, 'MATTER.md'), '---\nmatter_id: NOPE\n---\nx')
      const err = await execFileP(
        process.execPath,
        [join(LEGAL, 'lexctl.ts'), 'matter', 'check', '--dir', bad],
        { timeout: 30_000 },
      ).catch(e => e as { code: number })
      expect((err as { code: number }).code).toBe(1)
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })
})
