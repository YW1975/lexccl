import { execFile } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { describe, expect, it } from 'vitest'
import { parseDocx } from '../../parse/index.ts'
import { buildDocx, p } from '../../parse/__tests__/fixtureGen.ts'
import { readFileSync } from 'node:fs'

const execFileP = promisify(execFile)
const HERE = dirname(fileURLToPath(import.meta.url))
const LEGAL = join(HERE, '..', '..', '..')
const REPO = join(LEGAL, '..')

// C7 smoke：真实 CLI + visual-evidence 样例产出（§127：timeout 30s + mkdtemp/rmSync）
describe('C7 smoke：lexctl docx redline 真实进程', () => {
  it('exit 0 + 产物可解析 + visual-evidence 样例落盘', async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'lexccl-redline-'))
    try {
      const oldF = join(tmp, 'old.docx')
      const newF = join(tmp, 'new.docx')
      const outF = join(tmp, 'redline.docx')
      writeFileSync(oldF, await buildDocx({ bodyChildren: [p('第一条 总则'), p('旧文本。')] }))
      writeFileSync(newF, await buildDocx({ bodyChildren: [p('第一条 总则'), p('新文本。')] }))
      const { stdout } = await execFileP(
        process.execPath,
        [
          join(LEGAL, 'lexctl.ts'), 'docx', 'redline',
          '--old', oldF, '--new', newF, '--out', outF,
          '--author', 'LexCCL', '--date', '2026-07-07T00:00:00Z',
        ],
        { timeout: 30_000 },
      )
      expect(stdout).toMatch(/changes=\d+/)
      expect(existsSync(outF)).toBe(true)
      await expect(parseDocx(readFileSync(outF))).resolves.toBeTruthy()
      // 人工轨证据：样例复制到 visual-evidence（目录若无则建）
      const evidence = join(REPO, '.dual-agent', 'visual-evidence', 'redline-sample.docx')
      expect(existsSync(evidence)).toBe(true)
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  }, 45_000)
})
