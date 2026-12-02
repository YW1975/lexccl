import { describe, expect, it } from 'vitest'
import { explainEdge, explainNode } from '../explain.ts'
import { impact } from '../impact.ts'
import { shortestPath } from '../path.ts'
import { queryNodes } from '../query.ts'
import { makeGraph } from './graphFixture.ts'

const G = makeGraph()

// ── C1: query 算子 ───────────────────────────────────────────────
describe('C1 queryNodes', () => {
  it('按 type 过滤 + 确定性 id 序', () => {
    const contracts = queryNodes(G, { type: 'contract' })
    expect(contracts.map(n => n.id)).toEqual([
      'contract-A@2026-01-01', 'expiredRef@2026-01-01', 'rejectedRef@2026-01-01', 'staleRef@2026-01-01',
    ])
  })
  it('组合过滤 type+status；空结果', () => {
    expect(queryNodes(G, { type: 'statute-article', status: 'effective' }).length).toBe(4)
    expect(queryNodes(G, { type: 'nonexistent' })).toEqual([])
  })
  it('按 slug 过滤', () => {
    expect(queryNodes(G, { slug: 'law-B' }).map(n => n.id)).toEqual(['law-B@2021-01-01'])
  })
})

// ── C2: path 算子 ────────────────────────────────────────────────
describe('C2 shortestPath', () => {
  it('引用链 BFS：contract-A → law-D（经 law-B）', () => {
    expect(shortestPath(G, 'contract-A@2026-01-01', 'law-D@2021-01-01')).toEqual([
      'contract-A@2026-01-01', 'law-B@2021-01-01', 'law-D@2021-01-01',
    ])
  })
  it('不可达 → null；自身 → 长度 1', () => {
    expect(shortestPath(G, 'law-D@2021-01-01', 'contract-A@2026-01-01')).toBeNull() // 反向不可达
    expect(shortestPath(G, 'law-B@2021-01-01', 'law-B@2021-01-01')).toEqual(['law-B@2021-01-01'])
  })
})

// ── C3: explain 算子 ─────────────────────────────────────────────
describe('C3 explain', () => {
  it('explainEdge：confirmed 边标人工确认', () => {
    const s = explainEdge(G, 'e-ab')!
    expect(s.edge.from).toBe('contract-A@2026-01-01')
    expect(s.humanConfirmed).toBe(true)
    expect(s.edge.evidence.quote.length).toBeGreaterThan(0)
    expect(explainEdge(G, 'e-cb')!.humanConfirmed).toBe(false)
  })
  it('explainNode：节点全部出边依据', () => {
    const steps = explainNode(G, 'contract-A@2026-01-01')
    expect(steps.length).toBe(1)
    expect(steps[0]!.edge.to).toBe('law-B@2021-01-01')
  })
})

// ── C4: impact 方向（用户强调核心）──────────────────────────────
describe('C4 impact 方向', () => {
  it('A cites B → impact(B) 含 A，不含 B 引用的 D', () => {
    const r = impact(G, 'law-B@2021-01-01')
    const ids = r.affected.map(a => a.id)
    expect(ids).toContain('contract-A@2026-01-01') // 引用 B 的合同受影响
    expect(ids).toContain('template-C@2026-01-01') // 引用 B 的模板受影响
    expect(ids).not.toContain('law-D@2021-01-01') // B 引用的下游不受 B 影响
  })
  it('impact(A) 不含 B（方向不可逆）', () => {
    expect(impact(G, 'contract-A@2026-01-01').affected.map(a => a.id)).not.toContain('law-B@2021-01-01')
  })
  it('一跳 vs --transitive', () => {
    // law-D 被 law-B 引用；law-B 被 A/C 引用 → impact(law-D) 一跳=law-B，transitive=+A,C
    const oneHop = impact(G, 'law-D@2021-01-01').affected.map(a => a.id)
    expect(oneHop).toEqual(['law-B@2021-01-01'])
    const trans = impact(G, 'law-D@2021-01-01', { transitive: true }).affected.map(a => a.id)
    expect(trans).toContain('contract-A@2026-01-01')
    expect(trans).toContain('template-C@2026-01-01')
  })
})

// ── C5: impact 时效过滤 ──────────────────────────────────────────
describe('C5 impact 时效', () => {
  it('rejected/stale 边不传播', () => {
    const ids = impact(G, 'law-B@2021-01-01', { transitive: true }).affected.map(a => a.id)
    expect(ids).not.toContain('staleRef@2026-01-01')
    expect(ids).not.toContain('rejectedRef@2026-01-01')
  })
  it('base_date 边界：已失效边（valid_to 过期）不传播', () => {
    // e-exp valid_to=2022-01-01；base_date 2026 → 失效，不含 expiredRef
    expect(impact(G, 'law-B@2021-01-01', { baseDate: '2026-07-01' }).affected.map(a => a.id))
      .not.toContain('expiredRef@2026-01-01')
    // base_date 2021 → e-exp 有效，含 expiredRef
    expect(impact(G, 'law-B@2021-01-01', { baseDate: '2021-06-01' }).affected.map(a => a.id))
      .toContain('expiredRef@2026-01-01')
  })
  it('--include-stale 显示但标记 viaStale', () => {
    const r = impact(G, 'law-B@2021-01-01', { includeStale: true })
    const stale = r.affected.find(a => a.id === 'staleRef@2026-01-01')
    expect(stale?.viaStale).toBe(true)
  })
})

// ── C6: impact 环处理 + 确定性 ───────────────────────────────────
describe('C6 impact 环 + 确定性', () => {
  it('环 A↔B 不死循环', () => {
    const r = impact(G, 'ringX@2021-01-01', { transitive: true })
    expect(r.affected.map(a => a.id)).toEqual(['ringY@2021-01-01']) // ringY 引用 ringX；不含自身
  })
  it('确定性排序（distance 升序 + id 升序）+ byType 统计', () => {
    const r = impact(G, 'law-B@2021-01-01', { transitive: true })
    const dists = r.affected.map(a => a.distance)
    expect([...dists]).toEqual([...dists].sort((a, b) => a - b)) // distance 升序
    expect(JSON.stringify(r)).toBe(JSON.stringify(impact(G, 'law-B@2021-01-01', { transitive: true }))) // 确定性
    expect(r.byType.contract).toBeGreaterThanOrEqual(1)
    expect(r.byType.template).toBe(1)
  })
})
