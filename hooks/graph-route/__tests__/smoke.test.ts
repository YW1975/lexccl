import { execFile } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const HERE = dirname(fileURLToPath(import.meta.url))
const LEGAL = join(HERE, '..', '..', '..')

// C6 smoke（§127：timeout 30s；stdin PreToolUse JSON）
describe('C6 smoke：lexctl hook graph-route 真实进程', () => {
  it('vault Grep 载荷 → exit 0 + hookSpecificOutput hint', async () => {
    const payload = JSON.stringify({
      tool_name: 'Grep',
      tool_input: { path: '/work/vault/tier-a', pattern: '违约' },
      _lexccl: { vaultDir: '/work/vault', matterDir: '/work/matters/M1' },
    })
    const out = await new Promise<string>((resolve, reject) => {
      const child = execFile(process.execPath, [join(LEGAL, 'lexctl.ts'), 'hook', 'graph-route'],
        { timeout: 30_000 }, (err, stdout) => (err ? reject(err) : resolve(stdout)))
      child.stdin!.write(payload)
      child.stdin!.end()
    })
    const o = JSON.parse(out) as { hookSpecificOutput: { permissionDecision: string; additionalContext?: string } }
    expect(o.hookSpecificOutput.permissionDecision).toBe('allow')
    expect(o.hookSpecificOutput.additionalContext).toContain('graph')
  })
})
