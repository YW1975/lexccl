import { execFile } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { describe, expect, it } from 'vitest'

const execFileP = promisify(execFile)
const HERE = dirname(fileURLToPath(import.meta.url))
const LEGAL = join(HERE, '..', '..')
const MINI_VAULT = join(LEGAL, 'fixtures', 'mini-vault')

// C9 smoke：真实 CLI 进程（§127：timeout 30s SIGTERM + mkdtemp/try-finally rmSync）
describe('C9 smoke：lexctl vault check 真实进程', () => {
  const run = (args: string[]) =>
    execFileP(process.execPath, [join(LEGAL, 'lexctl.ts'), ...args], { timeout: 30_000 })

  it('干净 mini-vault → exit 0 + stdout 摘要 OK', async () => {
    const { stdout } = await run(['vault', 'check', '--dir', MINI_VAULT])
    expect(stdout).toMatch(/vault check: nodes=\d+ edges=\d+ errors=0/)
    expect(stdout).toContain('→ OK')
  })

  it('破坏副本 → exit 1 + FAIL 摘要', async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'lexccl-vaultci-smoke-'))
    try {
      const broken = join(tmp, 'v')
      cpSync(MINI_VAULT, broken, { recursive: true })
      const f = join(broken, 'tier-a', '法律', '民法典', '第577条@2021-01-01.md')
      writeFileSync(f, readFileSync(f, 'utf-8') + '\n篡改\n')
      await expect(run(['vault', 'check', '--dir', broken])).rejects.toMatchObject({
        code: 1,
      })
    } finally {
      rmSync(tmp, { recursive: true, force: true }) // §127 cleanup
    }
  })
})
