import { execFile } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { describe, expect, it } from 'vitest'

const execFileP = promisify(execFile)
const HERE = dirname(fileURLToPath(import.meta.url))
const LEGAL = join(HERE, '..', '..', '..')

// C6 smoke：lexctl approve（§127：timeout 30s + mkdtemp/rmSync）
describe('C6 smoke：lexctl approve 真实进程', () => {
  it('high 双人审：二人先后 approve exit 0；同人二审 exit 1', async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'lexccl-approve-'))
    try {
      const q = join(tmp, 'queue'); mkdirSync(q, { recursive: true })
      writeFileSync(join(q, 'ob-9.json'), JSON.stringify({
        id: 'ob-9', matterId: 'M-2026-0142', sensitivity: 'high',
        description: '外发', action: { tool: 'SendEmail' },
        status: 'pending', approvals: [], createdAt: 't0',
      }))
      const run = (approver: string) =>
        execFileP(process.execPath, [join(LEGAL, 'lexctl.ts'), 'approve', 'ob-9', '--approver', approver, '--queue', q, '--approvers', 'lawyer:zhang,lawyer:li'], { timeout: 30_000 })
      const r1 = await run('lawyer:zhang')
      expect(r1.stdout).toContain('pending') // 一审后仍待第二人
      const dup = await run('lawyer:zhang').catch(e => e as { code: number })
      expect((dup as { code: number }).code).toBe(1) // 同人二审拒绝
      const r2 = await run('lawyer:li')
      expect(r2.stdout).toContain('approved')
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })
})
