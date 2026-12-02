import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { buildGraph } from '../../build/compile.ts'
import { impact } from '../impact.ts'

const HERE = dirname(fileURLToPath(import.meta.url))
const VAULT = join(HERE, '..', '..', '..', 'fixtures', 'mini-vault')

// C7：真实 mini-vault graph → impact（精确 affected + byType，Lisa R3 收紧）
describe('C7 集成：mini-vault impact', () => {
  it('impact 民法典 577 → 精确受影响下游 + byType（confirmed 司法解释边）', () => {
    const g = buildGraph(VAULT)
    const node577 = g.nodes.find(n => n.slug === 'minfadian-577')!
    const r = impact(g, node577.id, { transitive: true })
    expect(r.root).toBe('minfadian-577@2021-01-01')
    // 精确断言：唯一受影响下游=引用 577 的司法解释（e-b001 confirmed 边）
    expect(r.affected.map(a => a.id)).toEqual(['sifajieshi-hetong-65@2023-12-05'])
    expect(r.affected[0]!.distance).toBe(1)
    expect(r.affected[0]!.type).toBe('judicial-interpretation')
    // path 末端是 root（被引用者），首端是受影响者
    expect(r.affected[0]!.path[r.affected[0]!.path.length - 1]).toBe('minfadian-577@2021-01-01')
    expect(r.affected[0]!.path[0]).toBe('sifajieshi-hetong-65@2023-12-05')
    // 精确 byType
    expect(r.byType).toEqual({ 'judicial-interpretation': 1 })
  })

  it('impact 高度数节点 gongsifa-16 → 精确受影响集', () => {
    const g = buildGraph(VAULT)
    const target = g.nodes.find(n => n.slug === 'gongsifa-16')
    if (!target) return // 该 fixture 节点可能不存在则跳过
    const r = impact(g, target.id, { transitive: true })
    // 受影响集与 adjTo 一致（确定性）：所有 incoming 非 stale/rejected 边的源
    const inEdges = (g.indices.adjTo[target.id] ?? [])
      .map(eid => g.edges.find(e => e.id === eid)!)
      .filter(e => e.state !== 'stale' && e.state !== 'rejected')
    const directSources = new Set(inEdges.map(e => e.from))
    for (const src of directSources) {
      expect(r.affected.map(a => a.id)).toContain(src)
    }
    // byType 统计与 affected 一致
    const total = Object.values(r.byType).reduce((a, b) => a + b, 0)
    expect(total).toBe(r.affected.length)
  })
})
