/**
 * 版本链解析（ADR-10）：沿节点 supersedes 指针成链（可跨 slug，
 * 如 minfadian-577@2021-01-01 supersedes hetongfa-107@1999-10-01）。
 * 提供环检测与断链（dangling supersedes）报告——供 fixture 校验与 S1-3 vault-ci 复用。
 */

import type { NodeFrontmatter } from './node.ts'

export interface VersionChainReport {
  /** 每条链按时间旧→新排列（链首为最老版本） */
  chains: string[][]
  /** supersedes 指向不存在节点的 (节点id, 悬空目标) 对 */
  dangling: Array<{ nodeId: string; missingTarget: string }>
  /** 检出的环（按发现路径列出成员） */
  cycles: string[][]
}

type NodeLike = Pick<NodeFrontmatter, 'id' | 'supersedes'>

export function analyzeVersionChains(nodes: NodeLike[]): VersionChainReport {
  const byId = new Map<string, NodeLike>(nodes.map(n => [n.id, n]))
  const dangling: VersionChainReport['dangling'] = []
  const cycles: string[][] = []

  // 被 supersede 的节点集合（链的非末端）
  const superseded = new Set<string>()
  for (const n of nodes) {
    if (n.supersedes === undefined) continue
    if (!byId.has(n.supersedes)) {
      dangling.push({ nodeId: n.id, missingTarget: n.supersedes })
    } else {
      superseded.add(n.supersedes)
    }
  }

  // 环检测：沿 supersedes 走，路径内重复即环
  const inCycle = new Set<string>()
  for (const n of nodes) {
    if (inCycle.has(n.id)) continue
    const path: string[] = []
    const seen = new Set<string>()
    let cur: NodeLike | undefined = n
    while (cur) {
      if (seen.has(cur.id)) {
        const start = path.indexOf(cur.id)
        const cycle = path.slice(start)
        cycles.push(cycle)
        for (const id of cycle) inCycle.add(id)
        break
      }
      seen.add(cur.id)
      path.push(cur.id)
      cur = cur.supersedes !== undefined ? byId.get(cur.supersedes) : undefined
    }
  }

  // 成链：从链尾（最新版本 = 没有被任何节点 supersede 且自身有 supersedes 或被指向）回溯
  const chains: string[][] = []
  for (const n of nodes) {
    if (inCycle.has(n.id)) continue
    const isHead = !superseded.has(n.id) // 没人 supersede 它 → 它是最新
    if (!isHead || n.supersedes === undefined) continue
    const chain: string[] = []
    let cur: NodeLike | undefined = n
    while (cur) {
      chain.push(cur.id)
      cur = cur.supersedes !== undefined ? byId.get(cur.supersedes) : undefined
    }
    chains.push(chain.reverse()) // 旧→新
  }

  return { chains, dangling, cycles }
}
