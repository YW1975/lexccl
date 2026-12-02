import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  analyzeVersionChains,
  EDGE_RELS,
  EDGE_STATES,
  EdgeRecordSchema,
  isLegalTransition,
  isNodeId,
  NodeFrontmatterSchema,
  parseEdgeJsonl,
  parseNodeId,
  parseNodeMarkdown,
  type EdgeState,
  type NodeFrontmatter,
} from '../index.ts'

const HERE = dirname(fileURLToPath(import.meta.url))
const VAULT = join(HERE, '..', '..', 'fixtures', 'mini-vault')

const HASH = 'sha256:' + 'a'.repeat(64)

const validTierA = {
  id: 'minfadian-577@2021-01-01',
  type: 'statute-article',
  title: '中华人民共和国民法典 第五百七十七条',
  tier: 'A',
  source: '国家法律法规数据库',
  source_url: 'https://flk.npc.gov.cn/detail2.html?x=1',
  effective_from: '2021-01-01',
  effective_to: null,
  status: 'effective',
  jurisdiction: 'CN-national',
  snapshot_hash: HASH,
}

const validEdge = {
  id: 'e-8f3a',
  from: 'sifajieshi-hetong-65@2023-12-05',
  to: 'minfadian-577@2021-01-01',
  rel: 'interprets',
  state: 'confirmed',
  confidence: 'extracted',
  evidence: { quote: '依据民法典第五百七十七条…', locator: '第65条' },
  created_by: 'llm-extract@v2',
  confirmed_by: 'lawyer:zhang',
  confirmed_at: '2026-07-01',
  valid_from: '2023-12-05',
  valid_to: null,
}

// ── C1: 节点 schema 正例 ─────────────────────────────────────────
describe('C1 节点 schema 正例（D2.1 全字段）', () => {
  it('Tier A 最小合法节点', () => {
    expect(NodeFrontmatterSchema.parse(validTierA).id).toBe(validTierA.id)
  })

  it('Tier A + supersedes 版本链字段', () => {
    const n = NodeFrontmatterSchema.parse({
      ...validTierA,
      supersedes: 'hetongfa-107@1999-10-01',
    })
    expect(n.supersedes).toBe('hetongfa-107@1999-10-01')
  })

  it('amended 节点（带 effective_to）', () => {
    const n = NodeFrontmatterSchema.parse({
      ...validTierA,
      id: 'gongsifa-16@2018-10-26',
      effective_from: '2018-10-26',
      effective_to: '2024-06-30',
      status: 'amended',
    })
    expect(n.status).toBe('amended')
  })

  it('Tier B pointer 节点（pointer + verified_at）', () => {
    const n = NodeFrontmatterSchema.parse({
      ...validTierA,
      id: 'shanghai-shuju-tiaoli-15@2022-01-01',
      effective_from: '2022-01-01',
      tier: 'B',
      jurisdiction: 'CN-上海',
      pointer: true,
      verified_at: '2026-07-01',
    })
    expect(n.pointer).toBe(true)
  })

  it('全部 7 种 type 均可用', () => {
    for (const type of ['statute-article', 'regulation', 'judicial-interpretation', 'case', 'clause', 'template', 'matter-doc']) {
      expect(NodeFrontmatterSchema.safeParse({ ...validTierA, type }).success).toBe(true)
    }
  })
})

// ── C2: 节点 schema 反例 ─────────────────────────────────────────
describe('C2 节点 schema 反例：拒绝并报出字段', () => {
  const reject = (patch: Record<string, unknown>, field: string) => {
    const r = NodeFrontmatterSchema.safeParse({ ...validTierA, ...patch })
    expect(r.success).toBe(false)
    if (!r.success) {
      expect(JSON.stringify(r.error.issues)).toContain(field)
    }
  }

  it('非法 id 格式', () => {
    reject({ id: 'MinFaDian@2021-01-01' }, 'id')
    reject({ id: 'minfadian-577' }, 'id')
    reject({ id: 'minfadian-577@2021-13-40' }, 'id')
  })
  it('未知 type/status/tier', () => {
    reject({ type: 'statute' }, 'type')
    reject({ status: 'active' }, 'status')
    reject({ tier: 'C' }, 'tier')
  })
  it('id 版本日 ≠ effective_from', () => {
    reject({ effective_from: '2020-01-01' }, 'effective_from')
  })
  it('effective_to 早于 effective_from', () => {
    reject({ effective_to: '2020-12-31' }, 'effective_to')
  })
  it('amended/repealed 缺 effective_to', () => {
    reject({ status: 'amended' }, 'effective_to')
    reject({ status: 'repealed' }, 'effective_to')
  })
  it('snapshot_hash 无 sha256: 前缀或长度不对', () => {
    reject({ snapshot_hash: 'md5:abc' }, 'snapshot_hash')
    reject({ snapshot_hash: 'sha256:abc' }, 'snapshot_hash')
  })
  it('Tier B 缺 pointer/verified_at；Tier A 冒用 pointer', () => {
    reject({ tier: 'B' }, 'pointer')
    reject({ tier: 'B', pointer: true }, 'verified_at')
    reject({ pointer: true }, 'pointer')
  })
  it('jurisdiction 非 CN- 前缀 / 未知字段拒绝（strict）', () => {
    reject({ jurisdiction: 'US-federal' }, 'jurisdiction')
    reject({ extra_field: 1 }, 'extra_field')
  })
})

// ── C3: 边 schema ────────────────────────────────────────────────
describe('C3 边 schema：8 rel 正例 + 人工裁决留痕反例', () => {
  it.each([...EDGE_RELS])('rel=%s 正例', rel => {
    expect(EdgeRecordSchema.safeParse({ ...validEdge, rel }).success).toBe(true)
  })

  it('confirmed 缺 evidence.quote → 拒绝', () => {
    const r = EdgeRecordSchema.safeParse({
      ...validEdge,
      evidence: { quote: '', locator: '第65条' },
    })
    expect(r.success).toBe(false)
  })

  it('confirmed/rejected 缺 confirmed_by/confirmed_at → 拒绝', () => {
    for (const state of ['confirmed', 'rejected']) {
      const { confirmed_by: _b, confirmed_at: _a, ...rest } = validEdge
      const r = EdgeRecordSchema.safeParse({ ...rest, state })
      expect(r.success).toBe(false)
    }
  })

  it('inferred 无需 confirmed_by（正例）', () => {
    const { confirmed_by: _b, confirmed_at: _a, ...rest } = validEdge
    expect(EdgeRecordSchema.safeParse({ ...rest, state: 'inferred' }).success).toBe(true)
  })

  it('未知 rel/state、自环、valid_to 倒挂 → 拒绝', () => {
    expect(EdgeRecordSchema.safeParse({ ...validEdge, rel: 'refers' }).success).toBe(false)
    expect(EdgeRecordSchema.safeParse({ ...validEdge, state: 'pending' }).success).toBe(false)
    expect(EdgeRecordSchema.safeParse({ ...validEdge, to: validEdge.from }).success).toBe(false)
    expect(EdgeRecordSchema.safeParse({ ...validEdge, valid_to: '2020-01-01' }).success).toBe(false)
  })

  it('parseEdgeJsonl：坏行报行号', () => {
    const good = JSON.stringify(validEdge)
    expect(parseEdgeJsonl(`${good}\n${good}\n`)).toHaveLength(2)
    expect(() => parseEdgeJsonl(`${good}\nnot-json\n`)).toThrow(/第 2 行/)
    expect(() => parseEdgeJsonl(`${good}\n{"id":"e-x"}\n`)).toThrow(/第 2 行 schema/)
  })
})

// ── C4: 版本链 ───────────────────────────────────────────────────
describe('C4 版本链：parseNodeId + 链解析 + 环检测', () => {
  it('parseNodeId 正反例', () => {
    expect(parseNodeId('minfadian-577@2021-01-01')).toEqual({
      slug: 'minfadian-577',
      versionDate: '2021-01-01',
    })
    expect(isNodeId('e-8f3a')).toBe(false)
    expect(() => parseNodeId('民法典577@2021-01-01')).toThrow(/非法节点 id/)
    expect(() => parseNodeId('minfadian-577@2021-02-30')).toThrow() // 非法历法日期
  })

  it('supersedes 成环 → 检出', () => {
    const report = analyzeVersionChains([
      { id: 'a-1@2020-01-01', supersedes: 'a-1@2022-01-01' },
      { id: 'a-1@2022-01-01', supersedes: 'a-1@2020-01-01' },
    ])
    expect(report.cycles.length).toBeGreaterThan(0)
  })

  it('悬空 supersedes → dangling 报告', () => {
    const report = analyzeVersionChains([
      { id: 'b-1@2021-01-01', supersedes: 'b-1@1999-01-01' },
    ])
    expect(report.dangling).toEqual([
      { nodeId: 'b-1@2021-01-01', missingTarget: 'b-1@1999-01-01' },
    ])
  })

  it('跨 slug 链（民法典577 承继 合同法107）', () => {
    const report = analyzeVersionChains([
      { id: 'minfadian-577@2021-01-01', supersedes: 'hetongfa-107@1999-10-01' },
      { id: 'hetongfa-107@1999-10-01' },
    ])
    expect(report.chains).toEqual([
      ['hetongfa-107@1999-10-01', 'minfadian-577@2021-01-01'],
    ])
  })
})

// ── C5: 状态机 4×4 全矩阵 ────────────────────────────────────────
describe('C5 状态机全矩阵（合法仅 5 格；同态非转移）', () => {
  const LEGAL = new Set([
    'inferred→confirmed',
    'inferred→rejected',
    'inferred→stale',
    'confirmed→stale',
    'rejected→stale',
  ])
  for (const from of EDGE_STATES) {
    for (const to of EDGE_STATES) {
      const key = `${from}→${to}`
      it(`${key} → ${LEGAL.has(key) ? '合法' : '非法'}`, () => {
        expect(isLegalTransition(from as EdgeState, to as EdgeState)).toBe(LEGAL.has(key))
      })
    }
  }
})

// ── C6: mini-vault fixture 完整性 ────────────────────────────────
describe('C6 mini-vault fixture 完整性', () => {
  const mdFiles = (dir: string): string[] =>
    readdirSync(dir, { recursive: true, encoding: 'utf-8' })
      .filter(f => f.endsWith('.md'))
      .map(f => join(dir, f))

  const nodes: NodeFrontmatter[] = [
    ...mdFiles(join(VAULT, 'tier-a')),
    ...mdFiles(join(VAULT, 'tier-b')),
  ].map(f => {
    const { frontmatter, body } = parseNodeMarkdown(readFileSync(f, 'utf-8'))
    expect(body.length, `${f} 正文为空`).toBeGreaterThan(0)
    return NodeFrontmatterSchema.parse(frontmatter)
  })

  it('≥30 节点全过 schema，tier-b ≥2', () => {
    expect(nodes.length).toBeGreaterThanOrEqual(30)
    expect(nodes.filter(n => n.tier === 'B').length).toBeGreaterThanOrEqual(2)
  })

  it('节点 id 全局唯一', () => {
    const ids = nodes.map(n => n.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('≥3 条版本链，无环、无断链', () => {
    const report = analyzeVersionChains(nodes)
    expect(report.chains.length).toBeGreaterThanOrEqual(3)
    expect(report.cycles).toEqual([])
    expect(report.dangling).toEqual([])
  })

  it('边 JSONL 全部可解析；8 rel + 4 state 全覆盖；端点均指向存在节点', () => {
    const edgeFiles = readdirSync(join(VAULT, 'edges')).filter(f => f.endsWith('.jsonl'))
    const edges = edgeFiles.flatMap(f =>
      parseEdgeJsonl(readFileSync(join(VAULT, 'edges', f), 'utf-8')),
    )
    expect(edges.length).toBeGreaterThanOrEqual(8)

    const rels = new Set(edges.map(e => e.rel))
    expect([...rels].sort()).toEqual([...EDGE_RELS].sort())

    const states = new Set(edges.map(e => e.state))
    expect([...states].sort()).toEqual([...EDGE_STATES].sort())

    const nodeIds = new Set(nodes.map(n => n.id))
    for (const e of edges) {
      expect(nodeIds.has(e.from), `边 ${e.id} 的 from 悬空: ${e.from}`).toBe(true)
      expect(nodeIds.has(e.to), `边 ${e.id} 的 to 悬空: ${e.to}`).toBe(true)
    }

    const edgeIds = edges.map(e => e.id)
    expect(new Set(edgeIds).size).toBe(edgeIds.length)
  })
})
