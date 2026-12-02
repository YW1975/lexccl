import { execFile } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { describe, expect, it } from 'vitest'
import { completeNda } from '../../review-contract/__tests__/ndaFixture.ts'

const execFileP = promisify(execFile)
const HERE = dirname(fileURLToPath(import.meta.url))
const LEGAL = join(HERE, '..', '..', '..')
const VAULT = join(LEGAL, 'fixtures', 'mini-vault')

const MATTER_MD = `---
matter_id: M-2026-0142
parties:
  our_side: 甲公司
  counterparty: 乙公司
matter_type: 合同审查
jurisdiction: CN-national
base_date: 2026-07-01
playbooks:
  - nda-review-v1
sensitivity: medium
---
案情。`

// C6 smoke（§127：timeout 60s + mkdtemp/rmSync）
describe('C6 smoke：lexctl dd 真实进程', () => {
  it('合同集 fan-out → exit 0 + summary JSON', async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'lexccl-dd-smoke-'))
    try {
      const matter = join(tmp, 'M-2026-0142'); mkdirSync(matter, { recursive: true })
      writeFileSync(join(matter, 'MATTER.md'), MATTER_MD)
      const ddDir = join(tmp, 'contracts'); mkdirSync(ddDir, { recursive: true })
      for (let i = 0; i < 3; i++) writeFileSync(join(ddDir, `c${i}.docx`), await completeNda())
      const { stdout } = await execFileP(process.execPath,
        [join(LEGAL, 'lexctl.ts'), 'dd', '--dir', ddDir, '--matter', matter, '--vault', VAULT, '--json'],
        { timeout: 60_000 })
      const r = JSON.parse(stdout) as { summary: { total: number; reviewed: number } }
      expect(r.summary.total).toBe(3)
      expect(r.summary.reviewed).toBe(3)
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  }, 75_000)
})
