import { execFile } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { describe, expect, it } from 'vitest'
import { minimalTextPdf } from './pdfFixture.ts'

const execFileP = promisify(execFile)
const HERE = dirname(fileURLToPath(import.meta.url))
const LEGAL = join(HERE, '..', '..', '..')

// C5 smoke：真实 CLI（§127：timeout 30s + mkdtemp/try-finally rmSync）
describe('C5 smoke：lexctl pdf extract 真实进程', () => {
  it('文本层 PDF → exit 0+文本；损坏 → exit 1', async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'lexccl-pdf-'))
    try {
      const good = join(tmp, 'good.pdf')
      writeFileSync(good, minimalTextPdf('Smoke Test 577'))
      const { stdout } = await execFileP(
        process.execPath,
        [join(LEGAL, 'lexctl.ts'), 'pdf', 'extract', '--file', good, '--json'],
        { timeout: 30_000 },
      )
      const out = JSON.parse(stdout) as { text: string; source: string }
      expect(out.text).toBe('Smoke Test 577')
      expect(out.source).toBe('text-layer')

      const bad = join(tmp, 'bad.pdf')
      writeFileSync(bad, 'garbage')
      const err = await execFileP(
        process.execPath,
        [join(LEGAL, 'lexctl.ts'), 'pdf', 'extract', '--file', bad, '--json'],
        { timeout: 30_000 },
      ).catch(e => e as { code: number })
      expect((err as { code: number }).code).toBe(1)
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  }, 45_000)
})
