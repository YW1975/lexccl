import { execFile } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { describe, expect, it } from 'vitest'

const execFileP = promisify(execFile)
const HERE = dirname(fileURLToPath(import.meta.url))
const LEGAL = join(HERE, '..', '..', '..')

// C7 smoke：lexctl edge confirm（§127：timeout 30s + mkdtemp/rmSync）
describe('C7 smoke：lexctl edge confirm 真实进程', () => {
  it('合法 confirm → exit 0；重复 → exit 1', async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'lexccl-edge-smoke-'))
    try {
      const edges = join(tmp, 'edges.jsonl')
      writeFileSync(edges, JSON.stringify({
        id: 'e-abc123', from: 'sifajieshi-hetong-65@2023-12-05', to: 'minfadian-577@2021-01-01',
        rel: 'interprets', state: 'inferred', confidence: 'extracted',
        evidence: { quote: '依据民法典第五百七十七条', locator: '第65条' },
        created_by: 'llm-extract@v1', valid_from: '2023-12-05', valid_to: null,
      }) + '\n')
      const run = () => execFileP(process.execPath,
        [join(LEGAL, 'lexctl.ts'), 'edge', 'confirm', 'e-abc123', '--by', 'lawyer:zhang', '--edges', edges],
        { timeout: 30_000 })
      const r1 = await run()
      expect(r1.stdout).toContain('confirmed')
      const dup = await run().catch(e => e as { code: number })
      expect((dup as { code: number }).code).toBe(1) // 已 confirmed 再 confirm
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })
})
