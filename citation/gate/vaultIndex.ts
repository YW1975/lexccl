/**
 * vault 一次性内存索引（R0-Q5：graph.json 归 S3-2，本 slice 用内存索引满足 NFR-1）。
 * 构建 O(n)，查询 O(1)/O(v)；全程离线零网络。
 */

import { parseNodeId } from '../../vault-schema/nodeId.ts'
import { normalizeLegalText } from '../../vault-schema/normalize.ts'
import { loadVault, type LoadedNode } from '../../vault-ci/loadVault.ts'

export interface VersionEntry {
  node: LoadedNode
  from: string
  to: string | null
}

export interface VaultIndex {
  /** slug（不含 @版本日）→ 按 from 升序的版本列表 */
  versionsBySlug: Map<string, VersionEntry[]>
  /** 节点 id → 规范化正文（normalize 全删空白） */
  normalizedBodyById: Map<string, string>
  nodeById: Map<string, LoadedNode>
  nodeCount: number
}

export function buildVaultIndex(vaultDir: string): VaultIndex {
  const { nodes } = loadVault(vaultDir)
  const versionsBySlug = new Map<string, VersionEntry[]>()
  const normalizedBodyById = new Map<string, string>()
  const nodeById = new Map<string, LoadedNode>()

  for (const n of nodes) {
    const { slug } = parseNodeId(n.frontmatter.id)
    const list = versionsBySlug.get(slug) ?? []
    list.push({ node: n, from: n.frontmatter.effective_from, to: n.frontmatter.effective_to })
    versionsBySlug.set(slug, list)
    normalizedBodyById.set(n.frontmatter.id, normalizeLegalText(n.body))
    nodeById.set(n.frontmatter.id, n)
  }
  for (const list of versionsBySlug.values()) {
    list.sort((a, b) => a.from.localeCompare(b.from))
  }
  return { versionsBySlug, normalizedBodyById, nodeById, nodeCount: nodes.length }
}
