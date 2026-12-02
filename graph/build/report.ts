/**
 * GRAPH_REPORT.md（S3-2）：度数榜/社区/异常连接/建议查询，确定性生成。
 */

import type { GraphJson } from './compile.ts'

export function renderGraphReport(graph: GraphJson): string {
  // 度数（入+出）；确定性排序：度数降序，并列 id 升序
  const degree = new Map<string, number>()
  for (const n of graph.nodes) degree.set(n.id, 0)
  for (const e of graph.edges) {
    degree.set(e.from, (degree.get(e.from) ?? 0) + 1)
    degree.set(e.to, (degree.get(e.to) ?? 0) + 1)
  }
  const ranked = [...degree.entries()]
    .sort((a, b) => (b[1] - a[1]) || a[0].localeCompare(b[0]))
    .slice(0, 10)

  // 异常连接：confirmed 边指向 repealed/amended 节点（复用 vault-ci 语义）
  const statusById = new Map(graph.nodes.map(n => [n.id, n.status]))
  const anomalies = graph.edges
    .filter(e => e.state === 'confirmed' && ['repealed', 'amended'].includes(statusById.get(e.to) ?? ''))
    .map(e => `- ${e.id}: confirmed 边指向 ${statusById.get(e.to)} 节点 ${e.to}`)
    .sort()

  const lines = [
    '# GRAPH_REPORT',
    '',
    `节点数: ${graph.nodes.length} | 边数: ${graph.edges.length} | 社区数: ${graph.communities.length}`,
    '',
    '## 度数榜（god nodes，入度+出度 Top 10）',
    ...ranked.map(([id, d], i) => `${i + 1}. ${id} — 度数 ${d}`),
    '',
    '## 社区聚类',
    ...graph.communities.map(c => `- 社区 ${c.id}（${c.members.length} 节点）: ${c.members.slice(0, 5).join(', ')}${c.members.length > 5 ? ' …' : ''}`),
    '',
    '## 异常连接（confirmed 指向失效节点）',
    ...(anomalies.length ? anomalies : ['- 无']),
    '',
    '## 建议查询',
    `- lexctl graph impact ${ranked[0]?.[0] ?? '<id>'} --transitive  # 度数最高节点的修订影响面`,
  ]
  return lines.join('\n') + '\n'
}
