import { describe, expect, it } from 'vitest'
import type { EdgeRecord } from '../../../vault-schema/edge.ts'
import { EdgeRecordSchema } from '../../../vault-schema/edge.ts'
import type { NodeFrontmatter } from '../../../vault-schema/node.ts'
import { NodeFrontmatterSchema } from '../../../vault-schema/node.ts'
import { computeSnapshotHash } from '../../../vault-schema/normalize.ts'
import { confirmEdge, rejectEdge } from '../confirm.ts'
import { deriveEdgeId, RuleExtractor, type EdgeExtractor } from '../extractor.ts'
import { mergeEdges } from '../merge.ts'
import { detectStaleEdges } from '../stale.ts'

function edge(id: string, patch: Partial<EdgeRecord> = {}): EdgeRecord {
  return {
    id,
    from: 'sifajieshi-hetong-65@2023-12-05',
    to: 'minfadian-577@2021-01-01',
    rel: 'interprets',
    state: 'inferred',
    confidence: 'extracted',
    evidence: { quote: '依据民法典第五百七十七条', locator: '第65条' },
    created_by: 'llm-extract@v1',
    valid_from: '2023-12-05',
    valid_to: null,
    ...patch,
  } as EdgeRecord
}

function node(id: string, patch: Partial<NodeFrontmatter> = {}): NodeFrontmatter {
  return NodeFrontmatterSchema.parse({
    id,
    type: 'statute-article',
    title: `节点 ${id}`,
    tier: 'A',
    source: '国家法律法规数据库',
    source_url: 'https://flk.npc.gov.cn/x',
    effective_from: id.split('@')[1],
    effective_to: null,
    status: 'effective',
    jurisdiction: 'CN-national',
    snapshot_hash: computeSnapshotHash('正文'),
    ...patch,
  })
}

// ── C1: RuleExtractor 确定性 + id 派生 ───────────────────────────
describe('C1 RuleExtractor', () => {
  const input = {
    fromId: 'sifajieshi-hetong-65@2023-12-05',
    body: '本条依据《民法典》第五百七十七条对违约责任作出解释。',
    baseDate: '2026-07-01',
  }
  it('确定性：同输入两跑一致', () => {
    const e = new RuleExtractor()
    expect(JSON.stringify(e.extract(input))).toBe(JSON.stringify(e.extract(input)))
  })
  it('抽出 inferred 边（rel/from/to/confidence/evidence）', () => {
    const edges = new RuleExtractor().extract(input)
    expect(edges.length).toBeGreaterThan(0)
    const e = edges[0]!
    expect(e.state).toBe('inferred')
    expect(e.from).toBe(input.fromId)
    expect(e.evidence.quote.length).toBeGreaterThan(0)
    expect(EdgeRecordSchema.safeParse(e).success).toBe(true)
  })
  it('每条抽出边满足 id === deriveEdgeId(from,to,rel)（Lisa R5：id 与三元组一致）', () => {
    const edges = new RuleExtractor().extract(input)
    for (const e of edges) {
      expect(e.id, `${e.from}→${e.to}#${e.rel}`).toBe(deriveEdgeId(e.from, e.to, e.rel))
    }
  })
  it('id 由 from+to+rel 派生（非随机；相同三元组同 id）', () => {
    const a = deriveEdgeId('x@2021-01-01', 'y@2020-01-01', 'cites')
    const b = deriveEdgeId('x@2021-01-01', 'y@2020-01-01', 'cites')
    expect(a).toBe(b)
    expect(a).toMatch(/^e-[0-9a-f]{12}$/)
    expect(deriveEdgeId('x@2021-01-01', 'y@2020-01-01', 'interprets')).not.toBe(a)
  })
})

// ── C2: ADR-7 wholesale（用户特别强调）─────────────────────────
describe('C2 ADR-7 confirmed/rejected byte-identical 保留', () => {
  const confirmed = edge('e-abc', {
    state: 'confirmed', confirmed_by: 'lawyer:zhang', confirmed_at: '2026-07-01',
    confidence: 'inferred', evidence: { quote: '人工确认的引文', locator: '第65条' },
  })
  const rejected = edge('e-def', {
    state: 'rejected', confirmed_by: 'lawyer:li', confirmed_at: '2026-06-01',
  })

  it('confirmed 边经重抽后整条 byte-identical（含 evidence/confidence 派生字段）', () => {
    const snapshot = JSON.stringify(confirmed)
    const reExtracted = [edge('e-abc', { // 同 id，不同 evidence/confidence——试图覆盖
      confidence: 'ambiguous', evidence: { quote: '重抽的不同引文', locator: '第99条' },
    })]
    const { edges, stats } = mergeEdges([confirmed], reExtracted)
    const merged = edges.find(e => e.id === 'e-abc')!
    expect(JSON.stringify(merged)).toBe(snapshot) // 逐字节不变
    expect(stats.preserved).toBe(1)
    expect(stats.discarded).toBe(1)
  })
  it('rejected 边同样 wholesale 保留', () => {
    const snapshot = JSON.stringify(rejected)
    const { edges } = mergeEdges([rejected], [edge('e-def', { confidence: 'ambiguous' })])
    expect(JSON.stringify(edges.find(e => e.id === 'e-def'))).toBe(snapshot)
  })
})

// ── C3: inferred 可更新 ──────────────────────────────────────────
describe('C3 mergeEdges inferred 更新/追加', () => {
  it('existing inferred 被重抽替换；新 inferred 追加；计数正确', () => {
    const existingInferred = edge('e-old', { confidence: 'extracted' })
    const reNew = edge('e-old', { confidence: 'ambiguous', evidence: { quote: '更新引文', locator: 'L2' } })
    const brandNew = edge('e-new', { from: 'minfadian-497@2021-01-01', to: 'minfadian-496@2021-01-01', rel: 'cites' })
    const { edges, stats } = mergeEdges([existingInferred], [reNew, brandNew])
    expect(edges.find(e => e.id === 'e-old')!.confidence).toBe('ambiguous') // 被更新
    expect(edges.find(e => e.id === 'e-new')).toBeDefined() // 追加
    expect(stats.updated).toBe(1)
    expect(stats.added).toBe(1)
  })
})

// ── C4: confirm/reject 状态机 ────────────────────────────────────
describe('C4 confirm/reject', () => {
  const opts = { by: 'lawyer:zhang', at: '2026-07-07' }
  it('inferred → confirmed 写留痕', () => {
    const c = confirmEdge(edge('e-1'), opts)
    expect(c.state).toBe('confirmed')
    expect(c.confirmed_by).toBe('lawyer:zhang')
    expect(c.confirmed_at).toBe('2026-07-07')
  })
  it('inferred → rejected；已终态再 confirm 拒绝', () => {
    expect(rejectEdge(edge('e-2'), opts).state).toBe('rejected')
    expect(() => confirmEdge(edge('e-3', { state: 'confirmed', confirmed_by: 'x', confirmed_at: 't' }), opts)).toThrow()
  })
  it('EdgeExtractor seam：注入自定义抽取器（接口契约）', () => {
    const custom: EdgeExtractor = { extract: () => [] }
    expect(custom.extract({ fromId: 'x', body: '', baseDate: '2026-07-01' })).toEqual([])
  })
})

// ── C5: stale 检测 ───────────────────────────────────────────────
describe('C5 detectStaleEdges', () => {
  it('指向节点有更新版本 → stale；confirmed 转 stale 保留 confirmed_by', () => {
    const nodes = [
      node('gongsifa-16@2018-10-26', { status: 'amended', effective_to: '2024-06-30' }),
      node('gongsifa-15@2024-07-01'),
    ]
    // 边指向旧版 gongsifa-16，存在更新版本 gongsifa-15（同 slug? 不同 slug——用同 slug 场景）
    const nodes2 = [
      node('gongsifa-16@2018-10-26', { status: 'amended', effective_to: '2024-06-30' }),
      node('gongsifa-16@2024-07-01'),
    ]
    const confirmedEdge = edge('e-s', {
      to: 'gongsifa-16@2018-10-26', rel: 'applies',
      state: 'confirmed', confirmed_by: 'lawyer:wang', confirmed_at: '2026-01-01',
    })
    const stale = detectStaleEdges([confirmedEdge], nodes2)
    expect(stale.length).toBe(1)
    expect(stale[0]!.state).toBe('stale')
    expect(stale[0]!.confirmed_by).toBe('lawyer:wang') // 人工历史不丢
    // 无更新版本 → 不动
    expect(detectStaleEdges([edge('e-t', { to: 'gongsifa-15@2024-07-01' })], nodes)).toEqual([])
  })
})

// ── 本法第X条 同法内引用（graph-intralaw-edges）──────────────────
describe('本法第X条 同法内引用', () => {
  it('本法第一百四十二条 → 同法同版本节点边（中文数字解析）', () => {
    const edges = new RuleExtractor().extract({
      fromId: 'minfadian-466@2021-01-01',
      body: '当事人对合同条款的理解有争议的，应当依据本法第一百四十二条第一款的规定确定。',
      baseDate: '2026-07-01',
    })
    const intra = edges.find(e => e.to === 'minfadian-142@2021-01-01')
    expect(intra, '应抽出 本法第一百四十二条 → minfadian-142@2021-01-01').toBeDefined()
    expect(intra!.rel).toBe('cites')
    expect(intra!.state).toBe('inferred')
    expect(intra!.id).toBe(deriveEdgeId(intra!.from, intra!.to, intra!.rel)) // id 三元组一致
  })
  it('自引用（本法引自身条号）跳过', () => {
    const edges = new RuleExtractor().extract({
      fromId: 'minfadian-142@2021-01-01',
      body: '依据本法第一百四十二条自身规定。',
      baseDate: '2026-07-01',
    })
    expect(edges.some(e => e.to === 'minfadian-142@2021-01-01')).toBe(false)
  })
  it('版本取来源节点版本（公司法 2024 版）', () => {
    const edges = new RuleExtractor().extract({
      fromId: 'gongsifa-20@2024-07-01',
      body: '违反本法第二十一条规定的，承担责任。',
      baseDate: '2026-07-01',
    })
    expect(edges.find(e => e.to === 'gongsifa-21@2024-07-01')).toBeDefined() // 同版本 2024-07-01
  })
  it('保留《法名》跨法引证 + 两类边共存去重', () => {
    const edges = new RuleExtractor().extract({
      fromId: 'sifajieshi-hetong-65@2023-12-05',
      body: '本条依据《民法典》第五百七十七条，并参照本法第六十六条。',
      baseDate: '2026-07-01',
    })
    // 《》跨法边保留（S3-1 原契约 @2021-01-01）
    expect(edges.some(e => e.to === 'minfadian-577@2021-01-01')).toBe(true)
    // 本法边（同法同版本）
    expect(edges.some(e => e.to === 'sifajieshi-hetong-66@2023-12-05')).toBe(true)
    // 去重：无重复 id
    expect(new Set(edges.map(e => e.id)).size).toBe(edges.length)
  })
})
