import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import { NodeFrontmatterSchema } from '../../../vault-schema/node.ts'
import type { Citation } from '../../extractor/extractor.ts'
import { createTierBNode, FailClosedVerifier, MockVerifier, type ExternalHit } from '../external.ts'
import { runCiteCheck, type CiteCheckResult } from '../gate.ts'
import { decideCitationGate } from '../hook.ts'
import { resolveCitation } from '../resolve.ts'
import { buildVaultIndex, type VaultIndex } from '../vaultIndex.ts'

const HERE = dirname(fileURLToPath(import.meta.url))
const VAULT = join(HERE, '..', '..', '..', 'fixtures', 'mini-vault')

let index: VaultIndex
beforeAll(() => {
  index = buildVaultIndex(VAULT)
})

const check = (text: string, patch: Record<string, unknown> = {}): Promise<CiteCheckResult> =>
  runCiteCheck(text, { vaultDir: VAULT, baseDate: '2026-07-01', index, ...patch })

// ── C1: resolve①（区间选版本；与 vault-ci C4 同一区间约定）────────
describe('C1 resolve：slug+base_date 区间选版本', () => {
  it('现行版本命中（minfadian-577 @ 2026）', () => {
    expect(resolveCitation(index, 'minfadian-577', '2026-07-01')).toEqual({
      status: 'hit',
      nodeId: 'minfadian-577@2021-01-01',
    })
  })
  it('跨修订基准日各选对（gongsifa-16：2010→2005版；2020→2018版）', () => {
    expect(resolveCitation(index, 'gongsifa-16', '2010-06-01')).toEqual({
      status: 'hit',
      nodeId: 'gongsifa-16@2005-10-27',
    })
    expect(resolveCitation(index, 'gongsifa-16', '2020-01-01')).toEqual({
      status: 'hit',
      nodeId: 'gongsifa-16@2018-10-26',
    })
  })
  it('区间外 → expired（gongsifa-16 @ 2026：两版均已终止）', () => {
    const r = resolveCitation(index, 'gongsifa-16', '2026-07-01')
    expect(r.status).toBe('expired')
  })
  it('无版本 → miss（外部核验路径）', () => {
    expect(resolveCitation(index, 'minfadian-9999', '2026-07-01').status).toBe('miss')
    expect(resolveCitation(index, 'shuju-anquan-fa-21', '2026-07-01').status).toBe('miss')
  })
})

// ── C2: 原文一致性② ──────────────────────────────────────────────
describe('C2 quote 一致性', () => {
  it('精确引文（含排版空白差异）→ 过', async () => {
    const r = await check(
      '《民法典》第五百七十七条："当事人一方不履行合同义务或者履行合同义务不符合约定的，\n应当承担继续履行、采取补救措施或者赔偿损失等违约责任。"',
    )
    expect(r.blocked).toBe(false)
    expect(r.violations.filter(v => v.rule === 'quote')).toEqual([])
  })
  it('篡改引文 → BLOCK（rule=quote, severity=block）', async () => {
    const r = await check('《民法典》第五百七十七条："当事人可以随时解除合同而不承担任何责任。"')
    expect(r.blocked).toBe(true)
    const v = r.violations.find(x => x.rule === 'quote')!
    expect(v.severity).toBe('block')
  })
  it('无引文 → 跳过一致性检验', async () => {
    const r = await check('《民法典》第五百七十七条 确立违约责任框架。')
    expect(r.violations.filter(v => v.rule === 'quote')).toEqual([])
  })
  it('节选（含省略号）不完全命中 → warn 不 BLOCK', async () => {
    const r = await check('《民法典》第五百七十七条："当事人一方不履行合同义务……赔偿损失等违约责任。"')
    const v = r.violations.find(x => x.rule === 'quote')
    expect(v?.severity).toBe('warn')
    expect(r.blocked).toBe(false)
  })
})

// ── C3: 时效性③ ──────────────────────────────────────────────────
describe('C3 时效性', () => {
  it('base_date 在旧版区间内引旧版 → 过（历史文书合法）', async () => {
    const r = await check('依据《公司法》第十六条作出决议。', { baseDate: '2020-01-01' })
    expect(r.blocked).toBe(false)
  })
  it('base_date 超区间引已修订版本 → BLOCK（rule=temporal）', async () => {
    const r = await check('依据《公司法》第十六条作出决议。', { baseDate: '2026-07-01' })
    expect(r.blocked).toBe(true)
    expect(r.violations.find(v => v.rule === 'temporal')).toBeDefined()
  })
})

// ── C4: 外部核验（Mock 建档 + fail-closed 桩）────────────────────
describe('C4 外部核验', () => {
  const hit: ExternalHit = {
    slug: 'shuju-anquan-fa-21',
    title: '中华人民共和国数据安全法 第二十一条',
    sourceUrl: 'https://flk.npc.gov.cn/fixture/shuju-21',
    source: '国家法律法规数据库（外部核验）',
    effectiveFrom: '2021-09-01',
    excerpt: '国家建立数据分类分级保护制度。',
  }

  it('Mock 核到 → 建 Tier B 节点（schema 合规）并标 inferred，不 BLOCK', async () => {
    const r = await check('《数据安全法》第二十一条 确立分类分级制度。', {
      verifier: new MockVerifier({ 'shuju-anquan-fa-21': hit, '《数据安全法》第二十一条': hit }),
    })
    expect(r.blocked).toBe(false)
    expect(r.stats.tierBCreated).toBe(1)
    expect(r.tierBCreated.length).toBe(1)
  })

  it('createTierBNode 产物过 S1-1 schema（pointer/verified_at）', () => {
    const citation: Citation = {
      raw: '《数据安全法》第二十一条',
      kind: 'statute',
      lawName: '数据安全法',
      normalized_slug: 'shuju-anquan-fa-21',
      article: { num: '21' },
      offset: 0,
    }
    const file = createTierBNode(citation, hit, '2026-07-01')
    const parsed = NodeFrontmatterSchema.safeParse(file.frontmatter)
    expect(parsed.success, JSON.stringify(file.frontmatter)).toBe(true)
    if (parsed.success) {
      expect(parsed.data.tier).toBe('B')
      expect(parsed.data.pointer).toBe(true)
      expect(parsed.data.verified_at).toBe('2026-07-01')
    }
    expect(file.relPath.startsWith('tier-b/')).toBe(true)
  })

  it('fail-closed 桩核不到 → BLOCK 标疑似幻觉（rule=external）', async () => {
    const r = await check('依据《民法典》第九千九百九十九条。', {
      verifier: new FailClosedVerifier(),
    })
    expect(r.blocked).toBe(true)
    const v = r.violations.find(x => x.rule === 'external')!
    expect(v.severity).toBe('block')
    expect(v.reason).toContain('疑似幻觉')
  })

  it('verifier 缺省 = fail-closed 桩（生产默认）', async () => {
    const r = await check('依据《民法典》第九千九百九十九条。')
    expect(r.blocked).toBe(true)
  })
})

// ── C5: 违规清单结构 ─────────────────────────────────────────────
describe('C5 违规清单结构化', () => {
  it('每项含 citation/rule/severity/reason/offset；任一 block→整体 blocked', async () => {
    const r = await check('《民法典》第九千九百九十九条 与 《民法典》第五百七十七条 并用。')
    expect(r.blocked).toBe(true)
    for (const v of r.violations) {
      expect(v.citation.raw.length).toBeGreaterThan(0)
      expect(['resolve', 'quote', 'temporal', 'external']).toContain(v.rule)
      expect(['block', 'warn']).toContain(v.severity)
      expect(typeof v.reason).toBe('string')
      expect(typeof v.offset).toBe('number')
    }
    expect(r.stats.citations).toBe(2)
  })
})

// ── C6: fail-closed 与空文书 ─────────────────────────────────────
describe('C6 fail-closed 语义', () => {
  it('外部核验器抛错 → BLOCK 而非放行（NFR-8）', async () => {
    const throwing = {
      verify: async () => {
        throw new Error('外部源超时')
      },
    }
    const r = await check('依据《民法典》第九千九百九十九条。', { verifier: throwing })
    expect(r.blocked).toBe(true)
    expect(r.violations.find(v => v.rule === 'external')!.reason).toContain('外部源')
  })
  it('空文书 → 0 引证 0 违规不 BLOCK', async () => {
    const r = await check('本段没有任何法律引用。')
    expect(r.blocked).toBe(false)
    expect(r.stats.citations).toBe(0)
    expect(r.violations).toEqual([])
  })
})

// ── C7: 输出 hook（单一实现两处挂载）─────────────────────────────
describe('C7 输出 hook', () => {
  const opts = { vaultDir: VAULT, baseDate: '2026-07-01' }

  it('违规输出 → decision:block + reason 含违规摘要', async () => {
    const d = await decideCitationGate(
      { tool_response: '依据《民法典》第九千九百九十九条，本合同无效。' },
      { ...opts, index },
    )
    expect(d.decision).toBe('block')
    expect(d.reason).toContain('9999')
  })
  it('干净输出 → 放行（无 decision）', async () => {
    const d = await decideCitationGate(
      { tool_response: '《民法典》第五百七十七条 确立违约责任。' },
      { ...opts, index },
    )
    expect(d.decision).toBeUndefined()
  })
  it('非文本载荷 → 放行（无可核查内容不阻塞正常工具流）', async () => {
    const d = await decideCitationGate({ tool_response: { binary: true } }, { ...opts, index })
    expect(d.decision).toBeUndefined()
  })
})
