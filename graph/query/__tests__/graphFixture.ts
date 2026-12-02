/** 已知结构的测试 graph.json（含影响链 + 环 + stale/rejected + 时效边界） */

import type { EdgeRecord } from '../../../vault-schema/edge.ts'
import type { GraphJson, GraphNode } from '../../build/compile.ts'

function n(id: string, type: string, patch: Partial<GraphNode> = {}): GraphNode {
  return {
    id, slug: id.split('@')[0]!, type, tier: 'A', status: 'effective',
    effective_from: '2021-01-01', effective_to: null, title: `节点 ${id}`, ...patch,
  }
}

function e(id: string, from: string, to: string, patch: Partial<EdgeRecord> = {}): EdgeRecord {
  return {
    id, from, to, rel: 'cites', state: 'inferred', confidence: 'inferred',
    evidence: { quote: `${from} 引用 ${to}`, locator: 'x' },
    created_by: 'test', valid_from: '2021-01-01', valid_to: null, ...patch,
  } as EdgeRecord
}

/**
 * 结构：
 *   contract-A cites law-B（合同引法条）
 *   template-C cites law-B（模板引法条）
 *   law-B cites law-D（法条引下游法条）
 *   → impact(law-B) 应含 contract-A, template-C（反向：引用 B 的）；不含 law-D（B 引用的）
 *   ringX cites ringY, ringY cites ringX（环）
 *   staleRef cites law-B via stale 边（应排除）
 *   rejectedRef cites law-B via rejected 边（应排除）
 *   expiredRef cites law-B via 已失效边（valid_to 过期，base_date 过滤）
 */
export function makeGraph(): GraphJson {
  const nodes: GraphNode[] = [
    n('law-B@2021-01-01', 'statute-article'),
    n('law-D@2021-01-01', 'statute-article'),
    n('contract-A@2026-01-01', 'contract'),
    n('template-C@2026-01-01', 'template'),
    n('ringX@2021-01-01', 'statute-article'),
    n('ringY@2021-01-01', 'statute-article'),
    n('staleRef@2026-01-01', 'contract'),
    n('rejectedRef@2026-01-01', 'contract'),
    n('expiredRef@2026-01-01', 'contract'),
  ]
  const edges: EdgeRecord[] = [
    e('e-ab', 'contract-A@2026-01-01', 'law-B@2021-01-01', { state: 'confirmed', confirmed_by: 'lawyer:z', confirmed_at: '2026-06-01' }),
    e('e-cb', 'template-C@2026-01-01', 'law-B@2021-01-01'),
    e('e-bd', 'law-B@2021-01-01', 'law-D@2021-01-01'),
    e('e-xy', 'ringX@2021-01-01', 'ringY@2021-01-01'),
    e('e-yx', 'ringY@2021-01-01', 'ringX@2021-01-01'),
    e('e-stale', 'staleRef@2026-01-01', 'law-B@2021-01-01', { state: 'stale' }),
    e('e-rej', 'rejectedRef@2026-01-01', 'law-B@2021-01-01', { state: 'rejected' }),
    e('e-exp', 'expiredRef@2026-01-01', 'law-B@2021-01-01', { valid_from: '2020-01-01', valid_to: '2022-01-01' }),
  ]

  const byId: Record<string, number> = {}
  const bySlug: Record<string, string[]> = {}
  nodes.forEach((nd, i) => { byId[nd.id] = i; (bySlug[nd.slug] ??= []).push(nd.id) })
  const adjFrom: Record<string, string[]> = {}
  const adjTo: Record<string, string[]> = {}
  for (const ed of edges) { (adjFrom[ed.from] ??= []).push(ed.id); (adjTo[ed.to] ??= []).push(ed.id) }

  return { schema_version: 1, nodes, edges, indices: { byId, bySlug, adjFrom, adjTo }, communities: [] }
}
