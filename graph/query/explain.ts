/** explain 算子（S3-3）：引用依据链回溯 */
import type { EdgeRecord } from '../../vault-schema/edge.ts'
import type { GraphJson } from '../build/compile.ts'

export interface ExplainStep {
  edge: EdgeRecord
  humanConfirmed: boolean
}

export function explainEdge(graph: GraphJson, edgeId: string): ExplainStep | null {
  const edge = graph.edges.find(e => e.id === edgeId)
  if (!edge) return null
  return { edge, humanConfirmed: edge.state === 'confirmed' }
}

export function explainNode(graph: GraphJson, nodeId: string): ExplainStep[] {
  const outIds = new Set(graph.indices.adjFrom[nodeId] ?? [])
  return graph.edges
    .filter(e => outIds.has(e.id))
    .sort((a, b) => a.id.localeCompare(b.id))
    .map(edge => ({ edge, humanConfirmed: edge.state === 'confirmed' }))
}
