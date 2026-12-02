import { execFile } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { describe, expect, it } from 'vitest'
import { completeNda } from './ndaFixture.ts'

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

// C7 smoke（§127：timeout 30s + mkdtemp/rmSync）
describe('C7 smoke：lexctl review 真实进程', () => {
  it('干净 NDA → exit 0 + 报告 JSON', async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'lexccl-review-smoke-'))
    try {
      const matter = join(tmp, 'M-2026-0142'); mkdirSync(matter, { recursive: true })
      writeFileSync(join(matter, 'MATTER.md'), MATTER_MD)
      const nda = join(matter, 'nda.docx')
      writeFileSync(nda, await completeNda())
      const { stdout } = await execFileP(
        process.execPath,
        [join(LEGAL, 'lexctl.ts'), 'review', '--file', nda, '--matter', matter, '--vault', VAULT, '--json'],
        { timeout: 30_000 },
      )
      const report = JSON.parse(stdout) as { items: unknown[]; blocked: boolean }
      expect(report.items.length).toBe(4)
      expect(report.blocked).toBe(false)
      // 幻觉 playbook → cite gate blocked → exit 1
      const badPb = join(tmp, 'bad-playbook.json')
      writeFileSync(badPb, JSON.stringify({
        name: 'bad', version: 'v1', matterType: '合同审查',
        checkItems: [{ id: 'x', clauseKeywords: ['保密'], requirement: 'r', riskIfMissing: 'high', requiredCitations: ['minfadian-9999'] }],
      }))
      const err = await execFileP(
        process.execPath,
        [join(LEGAL, 'lexctl.ts'), 'review', '--file', nda, '--matter', matter, '--vault', VAULT, '--playbook', badPb, '--json'],
        { timeout: 30_000 },
      ).catch(e => e as { code: number; stdout: string })
      expect((err as { code: number }).code).toBe(1)
      const badReport = JSON.parse((err as { stdout: string }).stdout) as { blocked: boolean }
      expect(badReport.blocked).toBe(true)
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  }, 45_000)
})
