/**
 * 外部核验（FR-1.3）：未命中 vault 的引用走此路径。
 * R0-Q4：真实外部源归 S3-5；本 slice 提供接口 + Mock（测试）+
 * FailClosedVerifier（生产默认——核不到 → BLOCK 标疑似幻觉，NFR-8）。
 * 核到 → 建 Tier B pointer 节点入账本（S1-1 schema 合规）。
 */

import { computeSnapshotHash } from '../../vault-schema/normalize.ts'
import type { Citation } from '../extractor/extractor.ts'

export interface ExternalHit {
  /** 外部权威源给出的规范 slug（引证未归一时的建档身份来源） */
  slug: string
  title: string
  sourceUrl: string
  source: string
  effectiveFrom: string
  /** 关键段落快照 */
  excerpt: string
  jurisdiction?: string
}

export type ExternalVerifyResult = { found: true; hit: ExternalHit } | { found: false }

export interface ExternalVerifier {
  verify(citation: Citation): Promise<ExternalVerifyResult>
}

/** 生产默认：未接真实源前一律核不到（fail-closed） */
export class FailClosedVerifier implements ExternalVerifier {
  async verify(_c: Citation): Promise<ExternalVerifyResult> {
    return { found: false }
  }
}

/** 测试用：按 slug/raw 预置命中表 */
export class MockVerifier implements ExternalVerifier {
  private readonly table: Map<string, ExternalHit>
  constructor(table: Record<string, ExternalHit>) {
    this.table = new Map(Object.entries(table))
  }
  async verify(c: Citation): Promise<ExternalVerifyResult> {
    const hit = this.table.get(c.normalized_slug ?? c.raw)
    return hit ? { found: true, hit } : { found: false }
  }
}

export interface TierBNodeFile {
  relPath: string
  frontmatter: Record<string, unknown>
  body: string
}

/** 核到 → Tier B pointer 节点建档（写路径；S1-1 schema 合规） */
export function createTierBNode(
  citation: Citation,
  hit: ExternalHit,
  verifiedAt: string,
): TierBNodeFile {
  const slug = citation.normalized_slug ?? hit.slug
  const body = `（关键段落快照）${hit.excerpt}`
  const typeByKind: Record<string, string> = {
    statute: 'statute-article',
    'judicial-interpretation': 'judicial-interpretation',
    case: 'case',
    'guiding-case': 'case',
  }
  return {
    relPath: `tier-b/外部核验/${slug}.md`,
    frontmatter: {
      id: `${slug}@${hit.effectiveFrom}`,
      type: typeByKind[citation.kind] ?? 'statute-article',
      title: hit.title,
      tier: 'B',
      source: hit.source,
      source_url: hit.sourceUrl,
      effective_from: hit.effectiveFrom,
      effective_to: null,
      status: 'effective',
      jurisdiction: hit.jurisdiction ?? 'CN-national',
      snapshot_hash: computeSnapshotHash(body),
      pointer: true,
      verified_at: verifiedAt,
    },
    body,
  }
}
