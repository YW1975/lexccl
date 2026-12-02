/**
 * 三重校验之 ①可解析性 + ③时效性（spec D5.2；区间约定与 vault-ci C4 一致）。
 * hit：base_date 落在某版本 [effective_from, effective_to|∞] 区间 →
 *      该版本"在当时有效"，即使后被 amended（历史文书引旧版合法）。
 * expired：slug 有版本但无区间覆盖 base_date（时效违规 → BLOCK）。
 * miss：slug 无任何版本（未命中 → 外部核验路径）。
 */

import type { VaultIndex } from './vaultIndex.ts'

export type ResolveResult =
  | { status: 'hit'; nodeId: string }
  | { status: 'expired'; nearestId: string; reason: string }
  | { status: 'miss' }

export function resolveCitation(
  index: VaultIndex,
  slug: string,
  baseDate: string,
): ResolveResult {
  const versions = index.versionsBySlug.get(slug)
  if (!versions || versions.length === 0) return { status: 'miss' }

  for (const v of versions) {
    if (v.from <= baseDate && (v.to === null || baseDate <= v.to)) {
      return { status: 'hit', nodeId: v.node.frontmatter.id }
    }
  }
  const latest = versions[versions.length - 1]!
  return {
    status: 'expired',
    nearestId: latest.node.frontmatter.id,
    reason: `基准日 ${baseDate} 不在 ${slug} 任何版本的生效区间内（最近版本 ${latest.node.frontmatter.id}，状态 ${latest.node.frontmatter.status}，区间至 ${latest.to ?? '现行'}）`,
  }
}
