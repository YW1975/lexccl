import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { PlaybookSchema, type Playbook } from '../../review-contract/playbook.ts'
import { completeNda, ndaMissingBreach } from '../../review-contract/__tests__/ndaFixture.ts'
import { runBatchDd } from '../batch.ts'

const HERE = dirname(fileURLToPath(import.meta.url))
const VAULT = join(HERE, '..', '..', '..', 'fixtures', 'mini-vault')
const PLAYBOOK: Playbook = PlaybookSchema.parse(
  JSON.parse(readFileSync(join(HERE, '..', '..', 'review-contract', 'playbooks', 'nda-review-v1.json'), 'utf-8')),
)
const OPTS = { playbook: PLAYBOOK, matterId: 'M-DD', baseDate: '2026-07-01', vaultDir: VAULT }

const tmps: string[] = []
async function writeContracts(specs: Array<{ name: string; buf: Buffer | string }>): Promise<string[]> {
  const t = mkdtempSync(join(tmpdir(), 'lexccl-dd-')); tmps.push(t)
  const files: string[] = []
  for (const s of specs) { const p = join(t, s.name); writeFileSync(p, s.buf); files.push(p) }
  return files
}
afterEach(() => { while (tmps.length) rmSync(tmps.pop()!, { recursive: true, force: true }) })

// ── C1: runBatchDd 基本 ──────────────────────────────────────────
describe('C1 runBatchDd', () => {
  it('N 份合同 → 每份 report + summary（确定性文件序）', async () => {
    const files = await writeContracts([
      { name: 'b.docx', buf: await completeNda() },
      { name: 'a.docx', buf: await ndaMissingBreach() },
    ])
    const r = await runBatchDd(files, OPTS)
    expect(r.per.length).toBe(2)
    expect(r.per.map(p => p.file)).toEqual(['a.docx', 'b.docx']) // 确定性排序
    expect(r.per.every(p => p.status === 'reviewed')).toBe(true)
  })
})

// ── C2: 单份失败隔离（NFR-6）─────────────────────────────────────
describe('C2 单份失败隔离', () => {
  it('损坏 docx → status=failed，其余继续完成', async () => {
    const files = await writeContracts([
      { name: 'good.docx', buf: await completeNda() },
      { name: 'broken.docx', buf: 'not a real docx' },
    ])
    const r = await runBatchDd(files, OPTS)
    const broken = r.per.find(p => p.file === 'broken.docx')!
    const good = r.per.find(p => p.file === 'good.docx')!
    expect(broken.status).toBe('failed')
    expect(broken.error).toBeTruthy()
    expect(good.status).toBe('reviewed') // 不阻塞
    expect(r.summary.failed).toBe(1)
    expect(r.summary.reviewed).toBe(1)
  })
})

// ── C3: 汇总一致性 ───────────────────────────────────────────────
describe('C3 汇总表', () => {
  it('byRisk = 各成功份加总；blocked/failed 计数正确', async () => {
    const files = await writeContracts([
      { name: 'c1.docx', buf: await completeNda() },
      { name: 'c2.docx', buf: await ndaMissingBreach() },
      { name: 'c3.docx', buf: 'broken' },
    ])
    const r = await runBatchDd(files, OPTS)
    expect(r.summary.total).toBe(3)
    expect(r.summary.reviewed).toBe(2)
    expect(r.summary.failed).toBe(1)
    // byRisk 加总 = 两成功份 items 数（各 4 检查项）
    const totalRisk = Object.values(r.summary.byRisk).reduce((a, b) => a + b, 0)
    const reviewedItems = r.per.filter(p => p.status === 'reviewed').reduce((a, p) => a + (p.report?.items.length ?? 0), 0)
    expect(totalRisk).toBe(reviewedItems)
    // ndaMissingBreach 缺违约责任 → 至少一个 high 风险
    expect(r.summary.byRisk.high).toBeGreaterThanOrEqual(1)
  })
})

// ── C4: SKILL.md 契约 ────────────────────────────────────────────
describe('C4 SKILL.md 契约', () => {
  it('CCL 目录格式 + D8 纪律字样', () => {
    const skill = readFileSync(join(HERE, '..', 'SKILL.md'), 'utf-8')
    expect(skill).toContain('name: dd')
    expect(skill).toContain('description:')
    expect(skill).toContain('lexctl cite check')
    expect(skill).toContain('审批闸')
    expect(skill).toContain('免责')
  })
})
