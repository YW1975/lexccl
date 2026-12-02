/**
 * impact 算子（S3-3，用户强调核心）：给定节点 → 反向 incoming BFS 传递闭包
 * 受影响的下游节点。A cites B → B 变更影响 A（沿 adjTo/incoming 反向传播）。
 * 时效过滤（confirmed+inferred，排除 rejected/stale，base_date 有效性）+ 环处理。
 */
import type { EdgeRecord } from '../../vault-schema/edge.ts'
import type { GraphJson, GraphNode } from '../build/compile.ts'

export interface ImpactOptions {
  transitive?: boolean
  baseDate?: string
  includeStale?: boolean
}

export interface AffectedNode {
  id: string
  type: string
  distance: number
  path: string[]
  viaStale?: boolean
}

export interface ImpactResult {
  root: string
  affected: AffectedNode[]
  byType: Record<string, number>
}

/** 边在 base_date 是否有效（valid_from<=date<valid_to；valid_to=null 视为无限） */
function edgeActiveAt(e: EdgeRecord, baseDate?: string): boolean {
  if (!baseDate) return true
  if (e.valid_from && baseDate < e.valid_from) return false
  if (e.valid_to && baseDate >= e.valid_to) return false
  return true
}

export function impact(graph: GraphJson, root: string, opts: ImpactOptions = {}): ImpactResult {
  const edgeById = new Map(graph.edges.map(e => [e.id, e] as [string, EdgeRecord]))
  const nodeById = new Map(graph.nodes.map(n => [n.id, n] as [string, GraphNode]))
  const transitive = opts.transitive ?? false

  // BFS 沿 incoming（adjTo）反向传播
  interface QItem { id: string; distance: number; path: string[]; viaStale: boolean }
  const queue: QItem[] = [{ id: root, distance: 0, path: [root], viaStale: false }]  // path 末端始终是 root
  const visited = new Set<string>([root])
  const affected: AffectedNode[] = []

  while (queue.length) {
    const cur = queue.shift()!
    if (!transitive && cur.distance >= 1) continue // 一跳模式：不再展开
    const inIds = (graph.indices.adjTo[cur.id] ?? []).slice().sort()
    for (const eid of inIds) {
      const e = edgeById.get(eid)!
      if (e.state === 'rejected') continue // rejected 从不传播
      const isStale = e.state === 'stale'
      if (isStale && !opts.includeStale) continue // stale 默认排除
      if (!edgeActiveAt(e, opts.baseDate)) continue // 时效过滤
      const src = e.from // src 引用 cur.id → src 受 cur 影响
      if (src === cur.id) continue // 自引用跳过
      if (visited.has(src)) continue // 环防护
      visited.add(src)
      const node = nodeById.get(src)
      const viaStale = cur.viaStale || isStale
      const affectedNode: AffectedNode = {
        id: src,
        type: node?.type ?? 'unknown',
        distance: cur.distance + 1,
        path: [src, ...cur.path], // src 在首，root 在末
        ...(viaStale ? { viaStale: true } : {}),
      }
      affected.push(affectedNode)
      queue.push({ id: src, distance: cur.distance + 1, path: affectedNode.path, viaStale })
    }
  }

  // 确定性排序：distance 升序，id 升序
  affected.sort((a, b) => a.distance - b.distance || a.id.localeCompare(b.id))
  const byType: Record<string, number> = {}
  for (const a of affected) byType[a.type] = (byType[a.type] ?? 0) + 1
  return { root, affected, byType }
}
