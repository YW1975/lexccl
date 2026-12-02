import { parseNodeId } from '../../vault-schema/nodeId.ts'
import type { EdgeRecord } from '../../vault-schema/edge.ts'
import type { NodeFrontmatter } from '../../vault-schema/node.ts'

export function detectStaleEdges(edges: EdgeRecord[], nodes: NodeFrontmatter[]): EdgeRecord[] {
  // slug → 最新版本 effective_from
  const latestBySlug = new Map<string, string>()
  for (const n of nodes) {
    const { slug, versionDate } = parseNodeId(n.id)
    const cur = latestBySlug.get(slug)
    if (!cur || versionDate > cur) latestBySlug.set(slug, versionDate)
  }
  const out: EdgeRecord[] = []
  for (const e of edges) {
    if (e.state === 'stale') continue
    const { slug, versionDate } = parseNodeId(e.to)
    const latest = latestBySlug.get(slug)
    if (latest && latest > versionDate) {
      // 边指向旧版本，存在更新版本 → stale（人工字段保留）
      out.push({ ...e, state: 'stale' })
    }
  }
  return out
}
