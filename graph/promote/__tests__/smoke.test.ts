import { execFile } from 'node:child_process'
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { describe, expect, it } from 'vitest'

const execFileP = promisify(execFile)
const HERE = dirname(fileURLToPath(import.meta.url))
const LEGAL = join(HERE, '..', '..', '..')
const MINI_VAULT = join(LEGAL, 'fixtures', 'mini-vault')

const VERIFIED = {
  slug: 'ningbo-shuju-tiaoli-5', version: '2023-06-01', title: '宁波市数据条例 第五条',
  type: 'regulation', source: '外部核验', source_url: 'https://www.pkulaw.com/fixture/nb-5',
  jurisdiction: 'CN-宁波', effective_from: '2023-06-01', effective_to: null, status: 'effective',
  snapshot: '（快照）数据处理者应履行安全保护义务。', verified_at: '2026-07-01',
}

// C6 smoke（§127：timeout 30s + mkdtemp/rmSync）
describe('C6 smoke：lexctl promote 真实进程', () => {
  it('promote → Tier B 节点落盘过 vault check', async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'lexccl-promote-smoke-'))
    try {
      const vault = join(tmp, 'vault'); cpSync(MINI_VAULT, vault, { recursive: true })
      const vf = join(tmp, 'verified.json'); writeFileSync(vf, JSON.stringify(VERIFIED))
      const { stdout } = await execFileP(process.execPath,
        [join(LEGAL, 'lexctl.ts'), 'promote', '--slug', VERIFIED.slug, '--verified', vf, '--vault', vault],
        { timeout: 30_000 })
      expect(stdout).toContain('tier=B')
      // vault check 仍过（晋升节点合法）
      const check = await execFileP(process.execPath,
        [join(LEGAL, 'lexctl.ts'), 'vault', 'check', '--dir', vault], { timeout: 30_000 })
      expect(check.stdout).toContain('OK')
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  }, 45_000)
})
