import { execFile } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { describe, expect, it } from 'vitest'

const execFileP = promisify(execFile)
const HERE = dirname(fileURLToPath(import.meta.url))
const LEGAL = join(HERE, '..', '..', '..')

// C8 smoke：真实 CLI（§127：timeout 30s SIGTERM；只读无输出目录，无 tmpdir 需清理）
describe('C8 smoke：lexctl cite extract 真实进程', () => {
  it('--json 输出含全部预期引证 + exit 0', async () => {
    const { stdout } = await execFileP(
      process.execPath,
      [
        join(LEGAL, 'lexctl.ts'),
        'cite',
        'extract',
        '--file',
        join(HERE, 'fixtures', 'mixed-doc.md'),
        '--json',
      ],
      { timeout: 30_000 },
    )
    const out = JSON.parse(stdout) as { count: number; citations: Array<{ normalized_slug: string | null }> }
    expect(out.count).toBe(8)
    const slugs = out.citations.map(c => c.normalized_slug)
    expect(slugs).toContain('minfadian-577')
    expect(slugs).toContain('sifajieshi-hetong-65')
    expect(slugs).toContain('zhidao-anli-15')
  })
})
