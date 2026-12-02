/** query 算子（S3-3）：节点过滤 */
import type { GraphJson, GraphNode } from '../build/compile.ts'

export interface NodeFilter {
  type?: string
  tier?: string
  status?: string
  slug?: string
}

export function queryNodes(graph: GraphJson, filter: NodeFilter): GraphNode[] {
  return graph.nodes
    .filter(n =>
      (filter.type === undefined || n.type === filter.type) &&
      (filter.tier === undefined || n.tier === filter.tier) &&
      (filter.status === undefined || n.status === filter.status) &&
      (filter.slug === undefined || n.slug === filter.slug),
    )
    .sort((a, b) => a.id.localeCompare(b.id))
}
