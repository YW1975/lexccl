/** path 算子（S3-3）：两节点最短引用链 BFS（沿 outgoing cites 边） */
import type { EdgeRecord } from '../../vault-schema/edge.ts'
import type { GraphJson } from '../build/compile.ts'

export function shortestPath(graph: GraphJson, from: string, to: string): string[] | null {
  if (from === to) return [from]
  const edgeById = new Map(graph.edges.map(e => [e.id, e] as [string, EdgeRecord]))
  const queue: string[] = [from]
  const prev = new Map<string, string>()
  const visited = new Set<string>([from])
  while (queue.length) {
    const cur = queue.shift()!
    // outgoing 边（cur 引用谁），确定性按 edge id 序
    const outIds = (graph.indices.adjFrom[cur] ?? []).slice().sort()
    for (const eid of outIds) {
      const e = edgeById.get(eid)!
      if (e.state === 'rejected' || e.state === 'stale') continue
      const next = e.to
      if (visited.has(next)) continue
      visited.add(next)
      prev.set(next, cur)
      if (next === to) {
        const path = [to]
        let p = to
        while (prev.has(p)) { p = prev.get(p)!; path.unshift(p) }
        return path
      }
      queue.push(next)
    }
  }
  return null
}
