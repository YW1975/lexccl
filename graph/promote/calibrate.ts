/**
 * 度数榜校准热核（S3-5，§4.3）：graph 度数 top-N 的 Tier B 节点 → 建议晋升 Tier A。
 */
import type { GraphJson } from '../build/compile.ts'

export interface HotcoreSuggestion {
  id: string
  degree: number
  currentTier: string
  suggestion: 'promote-to-A'
}

export function calibrateHotcore(graph: GraphJson, topN = 10): HotcoreSuggestion[] {
  const degree = new Map<string, number>()
  for (const n of graph.nodes) degree.set(n.id, 0)
  for (const e of graph.edges) {
    degree.set(e.from, (degree.get(e.from) ?? 0) + 1)
    degree.set(e.to, (degree.get(e.to) ?? 0) + 1)
  }
  const tierById = new Map(graph.nodes.map(n => [n.id, n.tier]))
  // 度数榜（降序，并列 id 升序），取 top-N，筛 Tier B
  const ranked = [...degree.entries()]
    .sort((a, b) => (b[1] - a[1]) || a[0].localeCompare(b[0]))
    .slice(0, topN)
  return ranked
    .filter(([id]) => tierById.get(id) === 'B')
    .map(([id, deg]) => ({ id, degree: deg, currentTier: 'B', suggestion: 'promote-to-A' as const }))
}
