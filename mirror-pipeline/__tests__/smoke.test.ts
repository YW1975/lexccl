import { execFile } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { describe, expect, it } from 'vitest'

const execFileP = promisify(execFile)
const HERE = dirname(fileURLToPath(import.meta.url))
const LEGAL = join(HERE, '..', '..')

// C9 smoke：真实 CLI 进程（§127 cleanup：timeout 30s SIGTERM + try/finally rmSync）
describe('C9 smoke：lexctl mirror sync --replay 真实进程', () => {
  it('exit 0 + stdout 摘要 + 输出目录含民法典条文', async () => {
    const outDir = mkdtempSync(join(tmpdir(), 'lexccl-smoke-'))
    try {
      const { stdout } = await execFileP(
        process.execPath,
        [
          join(LEGAL, 'lexctl.ts'),
          'mirror',
          'sync',
          '--replay',
          join(LEGAL, 'fixtures', 'recorded'),
          '--out',
          outDir,
        ],
        { timeout: 30_000 }, // §127: 超时 → SIGTERM 强杀，无残留
      )
      // stdout 摘要：节点数 > 0
      const m = stdout.match(/articles[=:]\s*(\d+)|条文\s*(\d+)/)
      expect(m, `stdout 应含同步摘要，实际: ${stdout.slice(0, 200)}`).toBeTruthy()
      const n = parseInt(m![1] ?? m![2] ?? '0', 10)
      expect(n).toBeGreaterThan(0)
      // 输出目录含民法典条文文件（tier-a/ 前缀，对齐读取端布局）
      expect(existsSync(join(outDir, 'tier-a', '法律', '民法典'))).toBe(true)
      const files = readdirSync(join(outDir, 'tier-a', '法律', '民法典'))
      expect(files.some(f => f.includes('第577条'))).toBe(true)
    } finally {
      rmSync(outDir, { recursive: true, force: true }) // ENOENT 容错由 force 保证
    }
  }, 45_000)
})
