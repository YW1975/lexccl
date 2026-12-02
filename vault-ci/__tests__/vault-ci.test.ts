import { describe, expect, it } from 'vitest'
import type { EdgeRecord } from '../../vault-schema/edge.ts'
import type { NodeFrontmatter } from '../../vault-schema/node.ts'
import { computeSnapshotHash } from '../../vault-schema/normalize.ts'
import {
  checkConfirmedEvidence,
  checkDeadLinks,
  checkOrphans,
  checkSnapshotHashes,
  checkStaleReferences,
  checkVersionAmbiguity,
} from '../checks.ts'
import type { LoadedVault } from '../loadVault.ts'

function node(id: string, patch: Partial<NodeFrontmatter> = {}, body = '正文'): LoadedVault['nodes'][number] {
  return {
    frontmatter: {
      id,
      type: 'statute-article',
      title: `节点 ${id}`,
      tier: 'A',
      source: '国家法律法规数据库',
      source_url: 'https://flk.npc.gov.cn/x',
      effective_from: id.split('@')[1]!,
      effective_to: null,
      status: 'effective',
      jurisdiction: 'CN-national',
      snapshot_hash: computeSnapshotHash(body),
      ...patch,
    } as NodeFrontmatter,
    body,
    relPath: `tier-a/${id}.md`,
  }
}

function edge(id: string, from: string, to: string, patch: Partial<EdgeRecord> = {}): EdgeRecord {
  return {
    id,
    from,
    to,
    rel: 'cites',
    state: 'inferred',
    confidence: 'extracted',
    evidence: { quote: '引用原文', locator: '第1条' },
    created_by: 'test',
    valid_from: '2021-01-01',
    valid_to: null,
    ...patch,
  } as EdgeRecord
}

const vault = (nodes: LoadedVault['nodes'], edges: EdgeRecord[]): LoadedVault => ({
  nodes,
  edges,
  loadDiagnostics: [],
})

// ── C1: 死链 ─────────────────────────────────────────────────────
describe('C1 死链检测', () => {
  const a = node('a-1@2021-01-01')
  it('边端点悬空 → error；端点齐全 → 通过', () => {
    const b = node('b-1@2021-01-01')
    expect(checkDeadLinks(vault([a, b], [edge('e-1', a.frontmatter.id, b.frontmatter.id)]))).toEqual([])
    const bad = checkDeadLinks(vault([a], [edge('e-1', a.frontmatter.id, 'ghost-1@2020-01-01')]))
    expect(bad).toHaveLength(1)
    expect(bad[0]!.check).toBe('dead-link')
    expect(bad[0]!.severity).toBe('error')
  })

  it('正文 wikilink 悬空 → error；指向存在节点 → 通过', () => {
    const b = node('b-1@2021-01-01', {}, '参见 [[a-1@2021-01-01]]。')
    expect(checkDeadLinks(vault([a, b], []))).toEqual([])
    const c = node('c-1@2021-01-01', {}, '参见 [[ghost-9@1999-01-01]]。')
    const bad = checkDeadLinks(vault([a, c], []))
    expect(bad).toHaveLength(1)
    expect(bad[0]!.message).toContain('ghost-9')
  })
})

// ── C2: hash 失配 ────────────────────────────────────────────────
describe('C2 snapshot_hash 校验', () => {
  it('一致 → 通过；篡改正文 → error', () => {
    const good = node('a-1@2021-01-01', {}, '当事人应当承担违约责任。')
    expect(checkSnapshotHashes(vault([good], []))).toEqual([])
    const tampered = { ...good, body: '正文被篡改了' }
    const bad = checkSnapshotHashes(vault([tampered], []))
    expect(bad).toHaveLength(1)
    expect(bad[0]!.check).toBe('hash-mismatch')
  })
})

// ── C3: 失效仍被 confirmed 引用 ──────────────────────────────────
describe('C3 repealed/amended 仍被 confirmed 边引用', () => {
  const old = node('old-1@2000-01-01', { status: 'repealed', effective_to: '2020-12-31' })
  const cur = node('cur-1@2021-01-01')
  const confirmedPatch: Partial<EdgeRecord> = {
    state: 'confirmed',
    confirmed_by: 'lawyer:x',
    confirmed_at: '2026-01-01',
  }

  it('confirmed 边指向 repealed 且未 stale → error', () => {
    const bad = checkStaleReferences(
      vault([old, cur], [edge('e-1', cur.frontmatter.id, old.frontmatter.id, confirmedPatch)]),
    )
    expect(bad).toHaveLength(1)
    expect(bad[0]!.check).toBe('inactive-still-cited')
  })

  it('边已标 stale → 通过；指向 effective → 通过', () => {
    expect(
      checkStaleReferences(
        vault([old, cur], [edge('e-1', cur.frontmatter.id, old.frontmatter.id, { state: 'stale' })]),
      ),
    ).toEqual([])
    expect(
      checkStaleReferences(
        vault([old, cur], [edge('e-2', old.frontmatter.id, cur.frontmatter.id, confirmedPatch)]),
      ),
    ).toEqual([])
  })
})

// ── C4: 版本区间歧义 ─────────────────────────────────────────────
describe('C4 同 slug 版本区间重叠', () => {
  it('前版开放区间（to=null）+ 后版存在 → error', () => {
    const v1 = node('law-1@2010-01-01') // to=null 现行
    const v2 = node('law-1@2020-01-01')
    const bad = checkVersionAmbiguity(vault([v1, v2], []))
    expect(bad).toHaveLength(1)
    expect(bad[0]!.check).toBe('version-ambiguity')
  })

  it('区间正确衔接 → 通过', () => {
    const v1 = node('law-1@2010-01-01', { status: 'amended', effective_to: '2019-12-31' })
    const v2 = node('law-1@2020-01-01')
    expect(checkVersionAmbiguity(vault([v1, v2], []))).toEqual([])
  })

  it('区间终点=后版起点（同日双现行）→ error', () => {
    const v1 = node('law-1@2010-01-01', { status: 'amended', effective_to: '2020-01-01' })
    const v2 = node('law-1@2020-01-01')
    expect(checkVersionAmbiguity(vault([v1, v2], []))).toHaveLength(1)
  })
})

// ── C6: 孤儿节点 ─────────────────────────────────────────────────
describe('C6 Tier B 孤儿节点', () => {
  const tierB = node('ptr-1@2022-01-01', {
    tier: 'B',
    pointer: true,
    verified_at: '2026-07-01',
  })
  const tierA = node('a-1@2021-01-01')

  it('Tier B 无边 → warning（不阻塞）；Tier A 无边 → 无诊断', () => {
    const diags = checkOrphans(vault([tierB, tierA], []))
    expect(diags).toHaveLength(1)
    expect(diags[0]!.severity).toBe('warning')
    expect(diags[0]!.check).toBe('orphan')
  })

  it('Tier B 有边 → 无 warning', () => {
    expect(
      checkOrphans(vault([tierB, tierA], [edge('e-1', tierA.frontmatter.id, tierB.frontmatter.id)])),
    ).toEqual([])
  })
})

// ── C7: confirmed 边缺 quote（手改 JSONL 绕 schema 场景）─────────
describe('C7 confirmed 边缺 evidence.quote', () => {
  const a = node('a-1@2021-01-01')
  const b = node('b-1@2021-01-01')

  it('quote 为空白 → error（CI 层独立于 schema 复查）', () => {
    const tampered = edge('e-1', a.frontmatter.id, b.frontmatter.id, {
      state: 'confirmed',
      confirmed_by: 'x',
      confirmed_at: '2026-01-01',
      evidence: { quote: '   ', locator: 'L1' } as EdgeRecord['evidence'],
    })
    const bad = checkConfirmedEvidence(vault([a, b], [tampered]))
    expect(bad).toHaveLength(1)
    expect(bad[0]!.check).toBe('confirmed-no-quote')
  })

  it('quote 完整 → 通过', () => {
    const good = edge('e-1', a.frontmatter.id, b.frontmatter.id, {
      state: 'confirmed',
      confirmed_by: 'x',
      confirmed_at: '2026-01-01',
    })
    expect(checkConfirmedEvidence(vault([a, b], [good]))).toEqual([])
  })
})
