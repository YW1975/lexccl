/**
 * 版本化（spec D3.4 / ADR-10）：修订 → 新节点（新 id）+ 旧节点 status=amended
 * + effective_to + amends 边（inferred）。
 */

import type { EdgeRecord } from '../vault-schema/edge.ts'
import { EdgeRecordSchema } from '../vault-schema/edge.ts'
import type { NodeFrontmatter } from '../vault-schema/node.ts'
import { NodeFrontmatterSchema } from '../vault-schema/node.ts'
import { MirrorError } from './flkClient.ts'

export interface RevisionResult {
  newNode: NodeFrontmatter
  /** 旧节点更新副本（status=amended，effective_to=新版生效日前一天） */
  updatedOldNode: NodeFrontmatter
  /** 新→旧 amends 边（state=inferred，confidence=inferred） */
  amendsEdge: EdgeRecord
}

/** ISO 日期减一天（UTC，避免时区漂移） */
function dayBefore(iso: string): string {
  const d = new Date(iso + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() - 1)
  return d.toISOString().slice(0, 10)
}

export function applyRevision(
  oldNode: NodeFrontmatter,
  newNode: NodeFrontmatter,
  evidence: { quote: string; locator: string },
): RevisionResult {
  if (newNode.effective_from <= oldNode.effective_from) {
    throw new MirrorError(
      'revision-order',
      `新版生效日（${newNode.effective_from}）必须晚于旧版（${oldNode.effective_from}）`,
    )
  }
  const updatedOldNode = NodeFrontmatterSchema.parse({
    ...oldNode,
    status: 'amended',
    effective_to: dayBefore(newNode.effective_from),
  })
  const linkedNewNode = NodeFrontmatterSchema.parse({
    ...newNode,
    supersedes: oldNode.id,
  })
  const amendsEdge = EdgeRecordSchema.parse({
    id: `e-amends-${linkedNewNode.id.replace('@', '-')}`,
    from: linkedNewNode.id,
    to: oldNode.id,
    rel: 'amends',
    state: 'inferred',
    confidence: 'inferred',
    evidence,
    created_by: 'mirror-pipeline@v1',
    valid_from: linkedNewNode.effective_from,
    valid_to: null,
  })
  return { newNode: linkedNewNode, updatedOldNode, amendsEdge }
}
