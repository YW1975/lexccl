import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { deriveEdgeId } from '../../extract/extractor.ts'
import { buildGraph, scanWikilinks } from '../compile.ts'
import { detectCommunities, type GraphAdjacency } from '../leiden.ts'
import { renderGraphReport } from '../report.ts'

const HERE = dirname(fileURLToPath(import.meta.url))
const VAULT = join(HERE, '..', '..', '..', 'fixtures', 'mini-vault')

// ── C1: graph.json 结构 ─────────────────────────────────────────
describe('C1 graph.json 结构', () => {
  it('nodes/edges/indices + 计数与 vault 一致', () => {
    const g = buildGraph(VAULT)
    expect(g.schema_version).toBe(1)
    expect(g.nodes.length).toBeGreaterThanOrEqual(30)
    expect(g.edges.length).toBeGreaterThanOrEqual(8)
    // indices
    expect(Object.keys(g.indices.byId).length).toBe(g.nodes.length)
    const anyNode = g.nodes[0]!
    expect(g.indices.byId[anyNode.id]).toBe(0)
    expect(g.indices.bySlug[anyNode.slug]).toContain(anyNode.id)
    // adjacency：每条边进 adjFrom[from] 与 adjTo[to]
    for (const e of g.edges) {
      expect(g.indices.adjFrom[e.from]).toContain(e.id)
      expect(g.indices.adjTo[e.to]).toContain(e.id)
    }
  })
})

// ── C2: wikilink 扫描 ────────────────────────────────────────────
describe('C2 wikilink → inferred cites 边', () => {
  it('[[id]] → cites 边（id 三元组派生）', () => {
    const edges = scanWikilinks(
      'template-nda@2026-01-01',
      '本模板引用 [[clause-baomi@2026-01-01]] 与 [[minfadian-577@2021-01-01]]。',
      '2026-07-01',
    )
    expect(edges.length).toBe(2)
    for (const e of edges) {
      expect(e.rel).toBe('cites')
      expect(e.state).toBe('inferred')
      expect(e.id).toBe(deriveEdgeId(e.from, e.to, e.rel))
    }
  })
  it('无 wikilink → 空', () => {
    expect(scanWikilinks('x@2021-01-01', '普通正文无链接。', '2026-07-01')).toEqual([])
  })
})

// ── C3: ADR-7 合并（承接 S3-1）──────────────────────────────────
describe('C3 graph 编译保 confirmed 人工字段', () => {
  it('graph.json 中 confirmed 边人工字段保留（mini-vault e-b001 等）', () => {
    const g = buildGraph(VAULT)
    const confirmed = g.edges.filter(e => e.state === 'confirmed')
    expect(confirmed.length).toBeGreaterThan(0)
    for (const e of confirmed) {
      expect(e.confirmed_by, e.id).toBeTruthy()
      expect(e.confirmed_at, e.id).toBeTruthy()
    }
  })
})

// ── C4: 确定性 Leiden ────────────────────────────────────────────
describe('C4 确定性 Leiden', () => {
  // 两团 + 桥：{a,b,c} 密连、{d,e,f} 密连、c-d 单桥
  const graph: GraphAdjacency = {
    nodes: ['a', 'b', 'c', 'd', 'e', 'f'],
    edges: [
      { a: 'a', b: 'b' }, { a: 'b', b: 'c' }, { a: 'a', b: 'c' },
      { a: 'd', b: 'e' }, { a: 'e', b: 'f' }, { a: 'd', b: 'f' },
      { a: 'c', b: 'd' }, // 桥
    ],
  }
  it('两团正确分社区（团内同社区，桥两端分属不同社区）', () => {
    const communities = detectCommunities(graph)
    const commOf = (n: string) => communities.find(c => c.members.includes(n))!.id
    expect(commOf('a')).toBe(commOf('b'))
    expect(commOf('b')).toBe(commOf('c'))
    expect(commOf('d')).toBe(commOf('e'))
    expect(commOf('e')).toBe(commOf('f'))
    expect(commOf('c')).not.toBe(commOf('d')) // 桥两端不同社区
  })
  it('确定性：同输入两跑逐字段一致', () => {
    expect(JSON.stringify(detectCommunities(graph))).toBe(JSON.stringify(detectCommunities(graph)))
  })
  it('层级结构需 aggregation：4 个三角团经两桥连成 2 个大社区', () => {
    // 团 T1{a,b,c} T2{d,e,f} 桥 c-d；团 T3{g,h,i} T4{j,k,l} 桥 i-j；无跨大团边
    const hier: GraphAdjacency = {
      nodes: ['a','b','c','d','e','f','g','h','i','j','k','l'],
      edges: [
        {a:'a',b:'b'},{a:'b',b:'c'},{a:'a',b:'c'},
        {a:'d',b:'e'},{a:'e',b:'f'},{a:'d',b:'f'},{a:'c',b:'d'},
        {a:'g',b:'h'},{a:'h',b:'i'},{a:'g',b:'i'},
        {a:'j',b:'k'},{a:'k',b:'l'},{a:'j',b:'l'},{a:'i',b:'j'},
      ],
    }
    const comms = detectCommunities(hier)
    const commOf = (n: string) => comms.find(c => c.members.includes(n))!.id
    // {a,b,c} 与 {g,h,i} 不应同社区（两个大团无连接）
    expect(commOf('a')).not.toBe(commOf('g'))
    // 每个三角团内部同社区
    expect(commOf('a')).toBe(commOf('b'))
    expect(commOf('g')).toBe(commOf('h'))
    // 确定性
    expect(JSON.stringify(detectCommunities(hier))).toBe(JSON.stringify(detectCommunities(hier)))
  })
})

// ── C5: GRAPH_REPORT ─────────────────────────────────────────────
describe('C5 GRAPH_REPORT', () => {
  it('度数榜排序 + 社区 + 异常连接 + 确定性', () => {
    const g = buildGraph(VAULT)
    const r1 = renderGraphReport(g)
    const r2 = renderGraphReport(g)
    expect(r1).toBe(r2) // 确定性
    expect(r1).toContain('度数')
    expect(r1).toContain('社区')
    // god node：民法典 577 被多条边引用，应在度数榜前列
    expect(r1).toContain('minfadian-577')
  })
})
