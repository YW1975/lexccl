/**
 * D4 表 7 检查项（docs/legal-agent-spec.md:306-320），每项独立函数。
 * 全部纯函数：输入 LoadedVault，输出 Diagnostic[]。
 */

import { computeSnapshotHash } from '../vault-schema/normalize.ts'
import type { Diagnostic, LoadedVault } from './loadVault.ts'

/** ① 死链：边端点 + 正文 wikilink [[id]] 指向不存在节点 → error */
export function checkDeadLinks(v: LoadedVault): Diagnostic[] {
  const out: Diagnostic[] = []
  const ids = new Set(v.nodes.map(n => n.frontmatter.id))
  for (const e of v.edges) {
    for (const [end, id] of [['from', e.from], ['to', e.to]] as const) {
      if (!ids.has(id)) {
        out.push({
          severity: 'error',
          check: 'dead-link',
          file: `edges(${e.id})`,
          message: `边 ${e.id} 的 ${end} 指向不存在节点: ${id}`,
        })
      }
    }
  }
  for (const n of v.nodes) {
    for (const m of n.body.matchAll(/\[\[([^\]]+)\]\]/g)) {
      const target = m[1]!.trim()
      if (!ids.has(target)) {
        out.push({
          severity: 'error',
          check: 'dead-link',
          file: n.relPath,
          message: `正文 wikilink 悬空: [[${target}]]`,
        })
      }
    }
  }
  return out
}

/** ② snapshot_hash 与正文不符 → error */
export function checkSnapshotHashes(v: LoadedVault): Diagnostic[] {
  const out: Diagnostic[] = []
  for (const n of v.nodes) {
    const actual = computeSnapshotHash(n.body)
    if (actual !== n.frontmatter.snapshot_hash) {
      out.push({
        severity: 'error',
        check: 'hash-mismatch',
        file: n.relPath,
        message: `snapshot_hash 与正文不符（声明 ${n.frontmatter.snapshot_hash.slice(0, 20)}…，实际 ${actual.slice(0, 20)}…）`,
      })
    }
  }
  return out
}

/**
 * ③ repealed/amended 节点仍被 confirmed 边引用且边未标 stale → error。
 * 豁免 rel ∈ {amends, repeals}：这类边记录的就是"新版修正旧版/新法废止旧法"
 * 的变迁本身，指向 amended/repealed 目标是其定义而非失效引用——报错的对象是
 * cites/applies/interprets 等"持续适用"语义的边。
 */
const TRANSITION_RELS: ReadonlySet<string> = new Set(['amends', 'repeals'])

export function checkStaleReferences(v: LoadedVault): Diagnostic[] {
  const out: Diagnostic[] = []
  const inactive = new Map(
    v.nodes
      .filter(n => n.frontmatter.status === 'repealed' || n.frontmatter.status === 'amended')
      .map(n => [n.frontmatter.id, n.frontmatter.status]),
  )
  for (const e of v.edges) {
    if (e.state !== 'confirmed') continue
    if (TRANSITION_RELS.has(e.rel)) continue
    const status = inactive.get(e.to)
    if (status) {
      out.push({
        severity: 'error',
        check: 'inactive-still-cited',
        file: `edges(${e.id})`,
        message: `confirmed 边 ${e.id} 仍引用 ${status} 节点 ${e.to}，且未标 stale`,
      })
    }
  }
  return out
}

/** ④ 同 slug 多版本生效区间重叠（歧义指向）→ error */
export function checkVersionAmbiguity(v: LoadedVault): Diagnostic[] {
  const out: Diagnostic[] = []
  const bySlug = new Map<string, Array<{ id: string; from: string; to: string | null; file: string }>>()
  for (const n of v.nodes) {
    const slug = n.frontmatter.id.split('@')[0]!
    const list = bySlug.get(slug) ?? []
    list.push({
      id: n.frontmatter.id,
      from: n.frontmatter.effective_from,
      to: n.frontmatter.effective_to,
      file: n.relPath,
    })
    bySlug.set(slug, list)
  }
  for (const [slug, versions] of bySlug) {
    if (versions.length < 2) continue
    const sorted = [...versions].sort((a, b) => a.from.localeCompare(b.from))
    for (let i = 0; i < sorted.length - 1; i++) {
      const cur = sorted[i]!
      const next = sorted[i + 1]!
      // 前版区间开放（to=null）或终点晚于后版起点 → 区间重叠，引用歧义
      if (cur.to === null || cur.to >= next.from) {
        out.push({
          severity: 'error',
          check: 'version-ambiguity',
          file: cur.file,
          message: `slug=${slug} 版本区间重叠：${cur.id}（至 ${cur.to ?? '现行'}）与 ${next.id}（起 ${next.from}）无法按基准日消歧`,
        })
      }
    }
  }
  return out
}

/** ⑥ 孤儿节点（无任何边，Tier B）→ warning */
export function checkOrphans(v: LoadedVault): Diagnostic[] {
  const out: Diagnostic[] = []
  const linked = new Set<string>()
  for (const e of v.edges) {
    linked.add(e.from)
    linked.add(e.to)
  }
  for (const n of v.nodes) {
    if (n.frontmatter.tier === 'B' && !linked.has(n.frontmatter.id)) {
      out.push({
        severity: 'warning',
        check: 'orphan',
        file: n.relPath,
        message: `Tier B 孤儿节点（无任何边）: ${n.frontmatter.id}`,
      })
    }
  }
  return out
}

/** ⑦ confirmed 边缺 evidence.quote → error（CI 层独立复查，防手改 JSONL 绕 schema） */
export function checkConfirmedEvidence(v: LoadedVault): Diagnostic[] {
  const out: Diagnostic[] = []
  for (const e of v.edges) {
    if (e.state === 'confirmed' && (!e.evidence.quote || e.evidence.quote.trim() === '')) {
      out.push({
        severity: 'error',
        check: 'confirmed-no-quote',
        file: `edges(${e.id})`,
        message: `confirmed 边 ${e.id} 缺 evidence.quote（FR-6.3 溯源）`,
      })
    }
  }
  return out
}

/** ⑤ schema 检查由 loadVault 加载期完成（loadDiagnostics），此处汇总全部检查 */
export function runAllChecks(v: LoadedVault): Diagnostic[] {
  return [
    ...v.loadDiagnostics,
    ...checkDeadLinks(v),
    ...checkSnapshotHashes(v),
    ...checkStaleReferences(v),
    ...checkVersionAmbiguity(v),
    ...checkOrphans(v),
    ...checkConfirmedEvidence(v),
  ]
}
