import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { NodeFrontmatterSchema } from '../../../vault-schema/node.ts'
import { parseNodeMarkdown } from '../../../vault-schema/frontmatter.ts'
import { readAudit } from '../../../audit/log.ts'
import { promoteToTierB, type VerifiedSource } from '../promote.ts'
import { calibrateHotcore } from '../calibrate.ts'
import type { GraphJson, GraphNode } from '../../build/compile.ts'

const VERIFIED: VerifiedSource = {
  slug: 'shenzhen-shuju-tiaoli-20', version: '2022-01-01', title: '深圳经济特区数据条例 第二十条',
  type: 'regulation', source: '北大法宝（外部核验）', source_url: 'https://www.pkulaw.com/fixture/sz-20',
  jurisdiction: 'CN-深圳', effective_from: '2022-01-01', effective_to: null, status: 'effective',
  snapshot: '（关键段落快照）自然人对其个人数据依法享有权利。', verified_at: '2026-07-01',
}

const tmps: string[] = []
function vault(): string { const t = mkdtempSync(join(tmpdir(), 'lexccl-promote-')); tmps.push(t); return t }
afterEach(() => { while (tmps.length) rmSync(tmps.pop()!, { recursive: true, force: true }) })

// ── C1: promoteToTierB 建 Tier B 节点 ────────────────────────────
describe('C1 promoteToTierB', () => {
  it('外部核验 → Tier B 节点（pointer/快照/版本）过 schema', () => {
    const v = vault()
    const r = promoteToTierB(VERIFIED, v)
    expect(r.created).toBe(true)
    expect(r.nodeId).toBe('shenzhen-shuju-tiaoli-20@2022-01-01')
    expect(existsSync(r.path)).toBe(true)
    const { frontmatter } = parseNodeMarkdown(readFileSync(r.path, 'utf-8'))
    const parsed = NodeFrontmatterSchema.safeParse(frontmatter)
    expect(parsed.success, JSON.stringify(parsed.error?.issues)).toBe(true)
    expect(parsed.data!.tier).toBe('B')
    expect(parsed.data!.pointer).toBe(true)
    expect(parsed.data!.verified_at).toBe('2026-07-01')
  })
})

// ── C2: 账本快路径 + 去重 ────────────────────────────────────────
describe('C2 账本去重', () => {
  it('同 slug@version 再晋升 → alreadyPresent（不重复建）', () => {
    const v = vault()
    expect(promoteToTierB(VERIFIED, v).created).toBe(true)
    const second = promoteToTierB(VERIFIED, v)
    expect(second.created).toBe(false)
    expect(second.alreadyPresent).toBe(true)
  })
})

// ── C3: 度数榜校准 ───────────────────────────────────────────────
describe('C3 calibrateHotcore', () => {
  function node(id: string, tier: 'A' | 'B'): GraphNode {
    return { id, slug: id.split('@')[0]!, type: 'statute-article', tier, status: 'effective', effective_from: '2021-01-01', effective_to: null, title: id }
  }
  it('度数榜 top-N 中 Tier B → 建议 promote-to-A（确定性）', () => {
    const nodes = [node('hotB@2022-01-01', 'B'), node('coldB@2022-01-01', 'B'), node('hotA@2021-01-01', 'A')]
    // hotB 度数 3，hotA 度数 2，coldB 度数 0
    const edges = [
      { id: 'e1', from: 'x', to: 'hotB@2022-01-01' }, { id: 'e2', from: 'y', to: 'hotB@2022-01-01' },
      { id: 'e3', from: 'hotB@2022-01-01', to: 'hotA@2021-01-01' }, { id: 'e4', from: 'z', to: 'hotA@2021-01-01' },
    ] as never[]
    const g: GraphJson = { schema_version: 1, nodes, edges, indices: { byId: {}, bySlug: {}, adjFrom: {}, adjTo: {} }, communities: [] }
    const sug = calibrateHotcore(g, 10)
    expect(sug.map(s => s.id)).toContain('hotB@2022-01-01') // 高度数 Tier B 建议晋升
    expect(sug.map(s => s.id)).not.toContain('hotA@2021-01-01') // Tier A 不建议
    expect(sug.every(s => s.suggestion === 'promote-to-A')).toBe(true)
    expect(JSON.stringify(calibrateHotcore(g, 10))).toBe(JSON.stringify(calibrateHotcore(g, 10))) // 确定性
  })
})

// ── C4: 溯源 + 审计 ──────────────────────────────────────────────
describe('C4 溯源 + 审计', () => {
  it('晋升节点带 source_url/snapshot_hash + tier-promote 审计事件', () => {
    const v = vault()
    const auditDir = join(v, 'audit')
    const r = promoteToTierB(VERIFIED, v, { auditDir, auditTs: '2026-07-01T00:00:00Z' })
    const { frontmatter } = parseNodeMarkdown(readFileSync(r.path, 'utf-8'))
    expect((frontmatter as Record<string, unknown>)['source_url']).toBe('https://www.pkulaw.com/fixture/sz-20')
    expect(String((frontmatter as Record<string, unknown>)['snapshot_hash'])).toMatch(/^sha256:[0-9a-f]{64}$/)
    const trail = readAudit(auditDir, 'M-LEDGER')
    expect(trail.some(e => e.kind === 'tier-promote')).toBe(true)
    expect(trail[0]!.basis).toContain('shenzhen-shuju-tiaoli-20')
  })
})
