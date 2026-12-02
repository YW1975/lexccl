import { execFile } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { describe, expect, it } from 'vitest'
import { buildDocx, p } from './fixtureGen.ts'

const execFileP = promisify(execFile)
const HERE = dirname(fileURLToPath(import.meta.url))
const LEGAL = join(HERE, '..', '..', '..')

// C8 smoke：真实 CLI（§127：timeout 30s SIGTERM + mkdtemp/try-finally rmSync）
describe('C8 smoke：lexctl docx parse 真实进程', () => {
  it('golden → exit 0 + 条款树 JSON；损坏文件 → exit 1', async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'lexccl-docx-'))
    try {
      const good = join(tmp, 'good.docx')
      writeFileSync(good, await buildDocx({ bodyChildren: [p('第一条 总则'), p('正文。')] }))
      const { stdout } = await execFileP(
        process.execPath,
        [join(LEGAL, 'lexctl.ts'), 'docx', 'parse', '--file', good, '--json'],
        { timeout: 30_000 },
      )
      const out = JSON.parse(stdout) as { tree: { children: Array<{ numbering: string }> } }
      expect(out.tree.children[0]!.numbering).toBe('第一条')

      const bad = join(tmp, 'bad.docx')
      writeFileSync(bad, 'not a zip')
      const err = await execFileP(
        process.execPath,
        [join(LEGAL, 'lexctl.ts'), 'docx', 'parse', '--file', bad, '--json'],
        { timeout: 30_000 },
      ).catch(e => e as { code: number })
      expect((err as { code: number }).code).toBe(1)
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })
})
