/**
 * graph.json 编译（S3-2）：vault → nodes/edges/indices。
 * 正文 wikilink [[id]] → inferred cites 边；ADR-7 mergeEdges 复用 S3-1（confirmed 保留）。
 */

import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { deriveEdgeId } from '../extract/extractor.ts'
import { mergeEdges } from '../extract/merge.ts'
import { loadEdges } from '../extract/persist.ts'
import { parseNodeMarkdown } from '../../vault-schema/frontmatter.ts'
import { NodeFrontmatterSchema } from '../../vault-schema/node.ts'
import type { EdgeRecord } from '../../vault-schema/edge.ts'
import { detectCommunities, type Community, type GraphAdjacency } from './leiden.ts'

export interface GraphNode {
  id: string
  slug: string
  type: string
  tier: string
  status: string
  effective_from: string
  effective_to: string | null
  title: string
}

export interface GraphJson {
  schema_version: 1
  nodes: GraphNode[]
  edges: EdgeRecord[]
  indices: {
    byId: Record<string, number>
    bySlug: Record<string, string[]>
    adjFrom: Record<string, string[]>
    adjTo: Record<string, string[]>
  }
  communities: Community[]
}

/** 每节点解析结果（增量复用单元） */
export interface ParsedNode {
  node: GraphNode
  body: string
  /** 文件内容 hash（增量变更检测） */
  contentHash: string
}

function slugOf(id: string): string {
  return id.split('@')[0]!
}

/** 正文 wikilink [[id]] 扫描 → inferred cites 边 */
export function scanWikilinks(fromId: string, body: string, baseDate: string): EdgeRecord[] {
  const out: EdgeRecord[] = []
  const seen = new Set<string>()
  for (const m of body.matchAll(/\[\[([^\]]+)\]\]/g)) {
    const to = m[1]!.trim()
    const id = deriveEdgeId(fromId, to, 'cites')
    if (seen.has(id)) continue
    seen.add(id)
    out.push({
      id, from: fromId, to, rel: 'cites', state: 'inferred', confidence: 'inferred',
      evidence: { quote: `[[${to}]]`, locator: 'wikilink' },
      created_by: 'graph-compile@v1', valid_from: baseDate, valid_to: null,
    } as EdgeRecord)
  }
  return out.sort((a, b) => a.id.localeCompare(b.id))
}

function nodeFiles(vaultDir: string): string[] {
  const out: string[] = []
  for (const tier of ['tier-a', 'tier-b']) {
    const dir = join(vaultDir, tier)
    try {
      for (const f of readdirSync(dir, { recursive: true, encoding: 'utf-8' })) {
        if (f.endsWith('.md')) out.push(join(dir, f))
      }
    } catch { /* 目录不存在 */ }
  }
  return out.sort()
}

/** 解析单文件 → ParsedNode（null=schema 不过） */
function parseFile(path: string): ParsedNode | null {
  const raw = readFileSync(path, 'utf-8')
  const { frontmatter, body } = parseNodeMarkdown(raw)
  const parsed = NodeFrontmatterSchema.safeParse(frontmatter)
  if (!parsed.success) return null
  const n = parsed.data
  return {
    node: {
      id: n.id, slug: slugOf(n.id), type: n.type, tier: n.tier, status: n.status,
      effective_from: n.effective_from, effective_to: n.effective_to, title: n.title,
    },
    body,
    contentHash: createHash('sha256').update(raw).digest('hex'),
  }
}

/** 从 ParsedNode 集合组装 GraphJson（纯确定性——全量/增量共用，保证结果一致） */
export function assembleGraph(vaultDir: string, parsedByPath: Map<string, ParsedNode>): GraphJson {
  const parsed = [...parsedByPath.values()].sort((a, b) => a.node.id.localeCompare(b.node.id))
  const nodes = parsed.map(p => p.node)

  const existing = loadEdges(vaultDir)
  const wikilinkEdges: EdgeRecord[] = []
  for (const p of parsed) wikilinkEdges.push(...scanWikilinks(p.node.id, p.body, '2026-07-01'))
  wikilinkEdges.sort((a, b) => a.id.localeCompare(b.id))
  const { edges } = mergeEdges(existing, wikilinkEdges)

  const byId: Record<string, number> = {}
  const bySlug: Record<string, string[]> = {}
  nodes.forEach((n, i) => {
    byId[n.id] = i
    ;(bySlug[n.slug] ??= []).push(n.id)
  })
  const adjFrom: Record<string, string[]> = {}
  const adjTo: Record<string, string[]> = {}
  for (const e of edges) {
    ;(adjFrom[e.from] ??= []).push(e.id)
    ;(adjTo[e.to] ??= []).push(e.id)
  }

  const nodeSet = new Set(nodes.map(n => n.id))
  const adjacency: GraphAdjacency = {
    nodes: nodes.map(n => n.id),
    edges: edges
      .filter(e => nodeSet.has(e.from) && nodeSet.has(e.to) && e.state !== 'rejected' && e.state !== 'stale')
      .map(e => ({ a: e.from, b: e.to })),
  }
  const communities = detectCommunities(adjacency)

  return { schema_version: 1, nodes, edges, indices: { byId, bySlug, adjFrom, adjTo }, communities }
}

/** 全量：解析全部文件 → assemble */
export function buildGraph(vaultDir: string): GraphJson {
  const parsedByPath = new Map<string, ParsedNode>()
  for (const path of nodeFiles(vaultDir)) {
    const p = parseFile(path)
    if (p) parsedByPath.set(path, p)
  }
  return assembleGraph(vaultDir, parsedByPath)
}

/** 增量支撑：返回 path→ParsedNode（供 incremental 缓存复用），并暴露 parseFile/nodeFiles */
export { nodeFiles, parseFile }
