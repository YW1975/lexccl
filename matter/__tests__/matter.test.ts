import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { findMatterDir, loadMatter } from '../discover.ts'
import { decideSessionStart } from '../hook.ts'
import { decideMatterAccess } from '../isolation.ts'
import { MatterFrontmatterSchema } from '../schema.ts'

const FM = {
  matter_id: 'M-2026-0142',
  parties: { our_side: '甲公司', counterparty: '乙公司' },
  matter_type: '合同审查',
  jurisdiction: 'CN-national',
  base_date: '2026-07-01',
  playbooks: ['nda-review-v3'],
  sensitivity: 'high',
}

const MATTER_MD = `---
matter_id: M-2026-0142
parties:
  our_side: 甲公司
  counterparty: 乙公司
matter_type: 合同审查
jurisdiction: CN-national
base_date: 2026-07-01
playbooks:
  - nda-review-v3
sensitivity: high
---
## 案情摘要
乙公司拟向甲公司采购设备，需审查采购合同。

## 我方立场
买方立场，重点关注质保与违约条款。
`

// ── C1: schema ───────────────────────────────────────────────────
describe('C1 MATTER.md schema', () => {
  it('D2.3 全字段正例', () => {
    const r = MatterFrontmatterSchema.parse(FM)
    expect(r.matter_id).toBe('M-2026-0142')
    expect(r.sensitivity).toBe('high')
  })
  it('缺省字段默认值（playbooks=[] / sensitivity=medium）', () => {
    const { playbooks: _p, sensitivity: _s, ...min } = FM
    const r = MatterFrontmatterSchema.parse(min)
    expect(r.playbooks).toEqual([])
    expect(r.sensitivity).toBe('medium')
  })
  it('反例：坏 matter_id/坏 base_date/未知字段/缺当事人', () => {
    expect(MatterFrontmatterSchema.safeParse({ ...FM, matter_id: 'X-1' }).success).toBe(false)
    expect(MatterFrontmatterSchema.safeParse({ ...FM, base_date: '07/01/2026' }).success).toBe(false)
    expect(MatterFrontmatterSchema.safeParse({ ...FM, extra: 1 }).success).toBe(false)
    expect(
      MatterFrontmatterSchema.safeParse({ ...FM, parties: { our_side: '甲' } }).success,
    ).toBe(false)
  })
})

// ── 共享 fixture 目录树 ───────────────────────────────────────────
const tmp = mkdtempSync(join(tmpdir(), 'lexccl-matter-'))
const matterA = join(tmp, 'matters', 'M-2026-0142')
const matterB = join(tmp, 'matters', 'M-2026-0143')
const publicVault = join(tmp, 'vault')
mkdirSync(join(matterA, 'docs', 'drafts'), { recursive: true })
mkdirSync(matterB, { recursive: true })
mkdirSync(publicVault, { recursive: true })
writeFileSync(join(matterA, 'MATTER.md'), MATTER_MD)
writeFileSync(join(matterB, 'MATTER.md'), MATTER_MD.replace('M-2026-0142', 'M-2026-0143'))
writeFileSync(join(matterB, 'secret.md'), '对方案件材料')
afterAll(() => rmSync(tmp, { recursive: true, force: true }))

// ── C2: 目录发现 ─────────────────────────────────────────────────
describe('C2 目录发现', () => {
  it('嵌套子目录向上发现最近 MATTER.md', () => {
    expect(findMatterDir(join(matterA, 'docs', 'drafts'))).toBe(matterA)
    expect(findMatterDir(matterA)).toBe(matterA)
  })
  it('非 matter 目录 → null 不抛错', () => {
    expect(findMatterDir(publicVault)).toBeNull()
  })
  it('loadMatter：坏 frontmatter fail-closed 抛错', () => {
    const bad = join(tmp, 'bad-matter')
    mkdirSync(bad, { recursive: true })
    writeFileSync(join(bad, 'MATTER.md'), '---\nmatter_id: WRONG\n---\n正文')
    expect(() => loadMatter(bad)).toThrow(/schema 校验失败/)
  })
})

// ── C3: SessionStart hook ────────────────────────────────────────
describe('C3 SessionStart 注入', () => {
  it('matter 目录 → additionalContext 含结构化摘要+正文', () => {
    const d = decideSessionStart({ cwd: join(matterA, 'docs') })
    expect(d.additionalContext).toContain('M-2026-0142')
    expect(d.additionalContext).toContain('base_date: 2026-07-01')
    expect(d.additionalContext).toContain('对外动作需双人审') // sensitivity=high 提示
    expect(d.additionalContext).toContain('案情摘要')
  })
  it('非 matter 目录/畸形载荷 → 零注入', () => {
    expect(decideSessionStart({ cwd: publicVault })).toEqual({})
    expect(decideSessionStart(null)).toEqual({})
    expect(decideSessionStart({ cwd: 42 })).toEqual({})
  })
})

// ── C4: 跨 matter 隔离 ───────────────────────────────────────────
describe('C4 matter 隔离（FR-6.4）', () => {
  const roots = [matterA, matterB]
  it('跨 matter → deny 且理由含利益冲突', () => {
    const d = decideMatterAccess(join(matterB, 'secret.md'), matterA, roots)
    expect(d.decision).toBe('deny')
    expect(d.reason).toContain('利益冲突')
  })
  it('当前 matter 内 → allow；公共区 → allow', () => {
    expect(decideMatterAccess(join(matterA, 'docs', 'x.md'), matterA, roots).decision).toBe('allow')
    expect(decideMatterAccess(join(publicVault, 'law.md'), matterA, roots).decision).toBe('allow')
  })
  it('未锁定会话访问任一 matter → deny；畸形路径 fail-closed', () => {
    expect(decideMatterAccess(join(matterA, 'a.md'), null, roots).decision).toBe('deny')
    expect(decideMatterAccess('', matterA, roots).decision).toBe('deny')
  })
})
