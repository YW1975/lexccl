import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'
import { PlaybookSchema, type Playbook } from '../../review-contract/playbook.ts'
import { completeNda, ndaMissingBreach } from '../../review-contract/__tests__/ndaFixture.ts'
import { runBatchDd } from '../batch.ts'

const HERE = dirname(fileURLToPath(import.meta.url))
const VAULT = join(HERE, '..', '..', '..', 'fixtures', 'mini-vault')
const PLAYBOOK: Playbook = PlaybookSchema.parse(
  JSON.parse(readFileSync(join(HERE, '..', '..', 'review-contract', 'playbooks', 'nda-review-v1.json'), 'utf-8')),
)

// C5：10 份 fan-out（含缺条款 + 损坏）汇总 golden
describe('C5 集成：10 份 fan-out 汇总', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'lexccl-dd-int-'))
  afterAll(() => rmSync(tmp, { recursive: true, force: true }))

  it('10 份（8 完整 + 1 缺条款 + 1 损坏）→ 汇总 golden', async () => {
    const files: string[] = []
    for (let i = 0; i < 8; i++) {
      const p = join(tmp, `complete-${i}.docx`); writeFileSync(p, await completeNda()); files.push(p)
    }
    const miss = join(tmp, 'missing.docx'); writeFileSync(miss, await ndaMissingBreach()); files.push(miss)
    const broken = join(tmp, 'broken.docx'); writeFileSync(broken, 'corrupt'); files.push(broken)

    const r = await runBatchDd(files, { playbook: PLAYBOOK, matterId: 'M-DD', baseDate: '2026-07-01', vaultDir: VAULT })
    // golden 汇总
    expect(r.summary.total).toBe(10)
    expect(r.summary.reviewed).toBe(9) // 8 完整 + 1 缺条款
    expect(r.summary.failed).toBe(1)   // 损坏
    expect(r.summary.blocked).toBe(0)  // 引用真实无幻觉
    // byRisk：9 份 × 4 检查项 = 36 项；缺条款份有 high 风险
    const totalRisk = Object.values(r.summary.byRisk).reduce((a, b) => a + b, 0)
    expect(totalRisk).toBe(36)
    expect(r.summary.byRisk.high).toBeGreaterThanOrEqual(1)
    // 损坏份不阻塞：per 有 10 条
    expect(r.per.length).toBe(10)
    expect(r.per.find(p => p.file === 'broken.docx')!.status).toBe('failed')
  })
})
