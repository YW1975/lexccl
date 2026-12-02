/**
 * Tier B 晋升（S3-5，FR-1.3 飞轮）：外部核验结果 → Tier B 账本节点 → 快路径。
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { appendAudit } from '../../audit/log.ts'
import { computeSnapshotHash } from '../../vault-schema/normalize.ts'
import { NodeFrontmatterSchema, type NodeFrontmatter } from '../../vault-schema/node.ts'

export interface VerifiedSource {
  slug: string
  version: string
  title: string
  type: NodeFrontmatter['type']
  source: string
  source_url: string
  jurisdiction: string
  effective_from: string
  effective_to: string | null
  status: NodeFrontmatter['status']
  snapshot: string
  verified_at: string
}

export interface PromoteOptions {
  auditDir?: string
  auditTs?: string
}

export interface PromoteResult {
  nodeId: string
  path: string
  created: boolean
  alreadyPresent: boolean
}

function toFrontmatter(v: VerifiedSource): NodeFrontmatter {
  const fm = {
    id: `${v.slug}@${v.version}`,
    type: v.type,
    title: v.title,
    tier: 'B' as const,
    source: v.source,
    source_url: v.source_url,
    effective_from: v.effective_from,
    effective_to: v.effective_to,
    status: v.status,
    jurisdiction: v.jurisdiction,
    pointer: true,
    verified_at: v.verified_at,
    snapshot_hash: computeSnapshotHash(v.snapshot),
  }
  return NodeFrontmatterSchema.parse(fm) // 校验：Tier B 契约（pointer+verified_at）
}

function renderMarkdown(fm: NodeFrontmatter, snapshot: string): string {
  const lines = [
    '---',
    `id: ${fm.id}`,
    `type: ${fm.type}`,
    `title: ${fm.title}`,
    `tier: ${fm.tier}`,
    `source: ${fm.source}`,
    `source_url: ${fm.source_url}`,
    `effective_from: ${fm.effective_from}`,
    `effective_to: ${fm.effective_to ?? 'null'}`,
    `status: ${fm.status}`,
    `jurisdiction: ${fm.jurisdiction}`,
    `pointer: true`,
    `verified_at: ${fm.verified_at}`,
    `snapshot_hash: ${fm.snapshot_hash}`,
    '---',
    snapshot,
    '',
  ]
  return lines.join('\n')
}

export function promoteToTierB(verified: VerifiedSource, vaultDir: string, opts: PromoteOptions = {}): PromoteResult {
  const fm = toFrontmatter(verified)
  const dir = join(vaultDir, 'tier-b')
  mkdirSync(dir, { recursive: true })
  const path = join(dir, `${verified.slug}@${verified.version}.md`)
  if (existsSync(path)) {
    // 账本去重：同 slug@version 已存在 → 复用，不重复建
    return { nodeId: fm.id, path, created: false, alreadyPresent: true }
  }
  writeFileSync(path, renderMarkdown(fm, verified.snapshot))
  if (opts.auditDir) {
    // 审计留痕（复用 S2-6；同步写，S3-1 教训）
    appendAudit(opts.auditDir, 'M-LEDGER', {
      actor: 'agent', ts: opts.auditTs ?? verified.verified_at, kind: 'tier-promote',
      basis: `${fm.id} tier=B source=${verified.source_url} snapshot_hash=${fm.snapshot_hash}`,
    })
  }
  return { nodeId: fm.id, path, created: true, alreadyPresent: false }
}
