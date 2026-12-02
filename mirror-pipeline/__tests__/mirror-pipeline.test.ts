import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { EdgeRecordSchema } from '../../vault-schema/edge.ts'
import { NodeFrontmatterSchema, type NodeFrontmatter } from '../../vault-schema/node.ts'
import { computeSnapshotHash, normalizeLegalText } from '../../vault-schema/normalize.ts'
import { FlkClient, MirrorError, type FetchLike, type FlkDetails } from '../flkClient.ts'
import { diffMirrorState, type MirrorState } from '../incremental.ts'
import { collectArticleNodes, parseArticleNumber, splitLaw } from '../splitter.ts'
import { runMirrorSync } from '../pipeline.ts'
import { DEFAULT_SXX_MAP, mapSxx } from '../sxxMap.ts'
import { applyRevision } from '../versioning.ts'

const HERE = dirname(fileURLToPath(import.meta.url))
const RECORDED = join(HERE, '..', '..', 'fixtures', 'recorded')

const highSearchFixture = JSON.parse(
  readFileSync(join(RECORDED, 'highSearch-minfadian.json'), 'utf-8'),
)
const detailsFixture = JSON.parse(
  readFileSync(join(RECORDED, 'flfgDetails-minfadian.json'), 'utf-8'),
)

/** 录制回放 fetch：URL → 固定录制响应；记录调用防真实网络 */
function replayFetch(calls: string[]): FetchLike {
  return async (url, _init) => {
    calls.push(url)
    if (url.includes('/law-search/highSearch/highSearch')) {
      return { status: 200, json: async () => highSearchFixture }
    }
    if (url.includes('/law-search/search/flfgDetails')) {
      return { status: 200, json: async () => detailsFixture }
    }
    throw new Error(`replayFetch: 未录制的 URL ${url}`)
  }
}

// ── C1: FlkClient 回放解析 ───────────────────────────────────────
describe('C1 FlkClient：录制 fixture 回放解析', () => {
  it('highSearch 解析 bbbs/元数据（golden 字段级断言）', async () => {
    const calls: string[] = []
    const client = new FlkClient(replayFetch(calls))
    const rows = await client.highSearch('中华人民共和国民法典', 1, 3)
    expect(rows.length).toBeGreaterThan(0)
    const mfd = rows[0]!
    expect(mfd.bbbs).toBe('ff808081729d1efe01729d50b5c500bf')
    expect(mfd.gbrq).toBe('2020-05-28')
    expect(mfd.sxrq).toBe('2021-01-01')
    expect(mfd.sxx).toBe(3)
    expect(mfd.flxz).toBe('法律')
    expect(calls.some(u => u.includes('highSearch'))).toBe(true)
  })

  it('flfgDetails 解析元数据 + 1400 节点条文树', async () => {
    const client = new FlkClient(replayFetch([]))
    const d = await client.flfgDetails('ff808081729d1efe01729d50b5c500bf')
    expect(d.title).toBe('中华人民共和国民法典')
    expect(d.sxx).toBe(3)
    expect(d.sxrq).toBe('2021-01-01')
    let count = 0
    const walk = (n: { children: unknown[] }): void => {
      count++
      for (const c of n.children as Array<{ children: unknown[] }>) walk(c)
    }
    walk(d.content)
    expect(count).toBe(1400)
  })

  it('HTTP 非 200 → MirrorError（fail-closed）', async () => {
    const bad: FetchLike = async () => ({ status: 503, json: async () => ({}) })
    const client = new FlkClient(bad)
    await expect(client.highSearch('x')).rejects.toThrow(MirrorError)
  })

  it('body.code≠200 → MirrorError（fail-closed）', async () => {
    const bad: FetchLike = async () => ({
      status: 200,
      json: async () => ({ code: 500, msg: null }),
    })
    const client = new FlkClient(bad)
    await expect(client.flfgDetails('x')).rejects.toThrow(MirrorError)
  })
})

// ── C2: 拆条器 ───────────────────────────────────────────────────
describe('C2 拆条器：树骨架 + 正文对齐 → 一条一文件', () => {
  const fulltext = new Map<string, string>(
    Object.entries(
      JSON.parse(readFileSync(join(RECORDED, 'fulltext-minfadian-sample.json'), 'utf-8')) as Record<string, string>,
    ),
  )
  const details = extractDetails()

  function extractDetails(): FlkDetails {
    const d = detailsFixture.data
    return {
      bbbs: d.bbbs, title: d.title, gbrq: d.gbrq, sxrq: d.sxrq,
      sxx: d.sxx, flxz: d.flxz, zdjgName: d.zdjgName, content: d.content,
    }
  }

  it('中文条号解析：第五百七十七条 → 577', () => {
    expect(parseArticleNumber('第五百七十七条')).toBe('577')
    expect(parseArticleNumber('第一条')).toBe('1')
    expect(parseArticleNumber('第十三条')).toBe('13')
    expect(parseArticleNumber('第一百四十三条')).toBe('143')
    expect(parseArticleNumber('第一千二百六十条')).toBe('1260')
    expect(() => parseArticleNumber('题注')).toThrow()
  })

  it('collectArticleNodes：民法典树收 1260 条', () => {
    const arts = collectArticleNodes(details.content)
    expect(arts.length).toBe(1260)
    expect(arts[0]!.title).toBe('第一条')
  })

  it('splitLaw golden：样例 16 条 → 文件路径/frontmatter/正文逐项匹配', () => {
    const files = splitLaw(details, fulltext, {
      lawSlug: 'minfadian',
      effectiveFrom: '2021-01-01',
      articleFilter: [...fulltext.keys()],
      jurisdiction: 'CN-national',
      sourceUrl: 'https://flk.npc.gov.cn/law-search/search/flfgDetails?bbbs=ff808081729d1efe01729d50b5c500bf',
    })
    expect(files.length).toBe(fulltext.size)
    const f577 = files.find(f => f.relPath.endsWith('第577条@2021-01-01.md'))!
    expect(f577).toBeDefined()
    // tier-a/ 前缀 + @版本 文件名：与 vault 读取端布局对齐（loadVault 仅扫 tier-a/tier-b）
    expect(f577.relPath).toBe('tier-a/法律/民法典/第577条@2021-01-01.md')
    expect(f577.frontmatter['id']).toBe('minfadian-577@2021-01-01')
    expect(f577.frontmatter['type']).toBe('statute-article')
    expect(f577.frontmatter['status']).toBe('effective')
    expect(f577.body).toContain('继续履行')
    // 全部产物过 S1-1 schema
    for (const f of files) {
      expect(NodeFrontmatterSchema.safeParse(f.frontmatter).success, f.relPath).toBe(true)
    }
  })

  it('articleFilter 内条目缺正文 → 抛错（fail-closed，C6 联动）', () => {
    expect(() =>
      splitLaw(details, fulltext, {
        lawSlug: 'minfadian',
        effectiveFrom: '2021-01-01',
        articleFilter: ['577', '9999'],
      }),
    ).toThrow(/9999/)
  })
})

// ── C3: 规范化 + snapshot_hash（共享函数 + S1-1 回归在全量套件） ──
describe('C3 规范化与 hash', () => {
  it('异形同文 → 同 hash', () => {
    const a = '当事人一方不履行合同义务的，应当承担违约责任。'
    const b = '当事人一方不履行合同义务的，\n  应当承担违约责任。'  // 多空白
    const c = '当事人一方不履行合同义务的，　应当承担违约责任。'    // 全角空格
    expect(computeSnapshotHash(a)).toBe(computeSnapshotHash(b))
    expect(computeSnapshotHash(a)).toBe(computeSnapshotHash(c))
    expect(normalizeLegalText(b)).toBe(normalizeLegalText(c))
  })

  it('不同文 → 不同 hash；格式合规', () => {
    const h = computeSnapshotHash('第五百七十七条正文')
    expect(h).toMatch(/^sha256:[0-9a-f]{64}$/)
    expect(h).not.toBe(computeSnapshotHash('第五百七十八条正文'))
  })

  it('与 mini-vault 既有 fixture hash 规则一致（不破坏 S1-1 消费者）', () => {
    const md = readFileSync(
      join(HERE, '..', '..', 'fixtures', 'mini-vault', 'tier-a', '法律', '民法典', '第577条@2021-01-01.md'),
      'utf-8',
    )
    const body = md.split('---')[2]!.trim()
    const declared = md.match(/snapshot_hash: (sha256:[0-9a-f]{64})/)![1]!
    expect(computeSnapshotHash(body)).toBe(declared)
  })
})

// ── C4: 版本化 ───────────────────────────────────────────────────
describe('C4 版本化：修订 → 新节点 + amended + amends 边', () => {
  const oldNode: NodeFrontmatter = NodeFrontmatterSchema.parse({
    id: 'gongsifa-16@2018-10-26',
    type: 'statute-article',
    title: '中华人民共和国公司法（2018修正） 第十六条',
    tier: 'A',
    source: '国家法律法规数据库',
    source_url: 'https://flk.npc.gov.cn/x',
    effective_from: '2018-10-26',
    effective_to: null,
    status: 'effective',
    jurisdiction: 'CN-national',
    snapshot_hash: computeSnapshotHash('旧文本'),
  })
  const newNode: NodeFrontmatter = NodeFrontmatterSchema.parse({
    id: 'gongsifa-15@2024-07-01',
    type: 'statute-article',
    title: '中华人民共和国公司法（2023修订） 第十五条',
    tier: 'A',
    source: '国家法律法规数据库',
    source_url: 'https://flk.npc.gov.cn/y',
    effective_from: '2024-07-01',
    effective_to: null,
    status: 'effective',
    jurisdiction: 'CN-national',
    snapshot_hash: computeSnapshotHash('新文本'),
  })

  it('产物全过 S1-1 schema 且语义正确', () => {
    const r = applyRevision(oldNode, newNode, { quote: '2023修订调整对外投资条款', locator: '修订说明' })
    expect(NodeFrontmatterSchema.safeParse(r.updatedOldNode).success).toBe(true)
    expect(EdgeRecordSchema.safeParse(r.amendsEdge).success).toBe(true)
    expect(r.updatedOldNode.status).toBe('amended')
    expect(r.updatedOldNode.effective_to).toBe('2024-06-30') // 新版生效日前一天
    expect(r.newNode.supersedes).toBe('gongsifa-16@2018-10-26')
    expect(r.amendsEdge.rel).toBe('amends')
    expect(r.amendsEdge.state).toBe('inferred')
    expect(r.amendsEdge.from).toBe(r.newNode.id)
    expect(r.amendsEdge.to).toBe(oldNode.id)
  })
})

// ── C5: 增量 diff ────────────────────────────────────────────────
describe('C5 增量 diff：mirror-state 快照对比', () => {
  const row = (bbbs: string, sxx: number, sxrq: string) => ({
    bbbs, sxx, sxrq, title: 't', gbrq: '2020-01-01', flxz: '法律', zdjgName: 'npc',
  })
  const prev: MirrorState = {
    schema_version: 1,
    synced_at: '2026-07-01',
    entries: [
      { bbbs: 'a', sxx: 3, sxrq: '2021-01-01', title: 't' },
      { bbbs: 'b', sxx: 3, sxrq: '2020-01-01', title: 't' },
      { bbbs: 'c', sxx: 3, sxrq: '2019-01-01', title: 't' },
    ],
  }

  it('added/changed/removed 三类正确', () => {
    const d = diffMirrorState(prev, [
      row('a', 3, '2021-01-01'), // 未变
      row('b', 5, '2020-01-01'), // sxx 变
      row('d', 3, '2026-01-01'), // 新增
    ])
    expect(d.added).toEqual(['d'])
    expect(d.changed).toEqual(['b'])
    expect(d.removed).toEqual(['c'])
  })

  it('无变更 → 空队列；prev=null → 全部 added', () => {
    const same = [row('a', 3, '2021-01-01'), row('b', 3, '2020-01-01'), row('c', 3, '2019-01-01')]
    const d = diffMirrorState(prev, same)
    expect(d.added).toEqual([])
    expect(d.changed).toEqual([])
    expect(d.removed).toEqual([])
    const first = diffMirrorState(null, same)
    expect(first.added.sort()).toEqual(['a', 'b', 'c'])
  })
})

// ── C6: fail-closed 矩阵（C1 已覆盖 HTTP/code；此处覆盖树空/正文缺失） ──
describe('C6 fail-closed 矩阵', () => {
  it('条文树为空 → 抛错', () => {
    const emptyTree: FlkDetails = {
      bbbs: 'x', title: 'x', gbrq: '2020-01-01', sxrq: '2021-01-01',
      sxx: 3, flxz: '法律', zdjgName: 'npc',
      content: { id: 'r', parentId: '0', title: 'x', index: 0, children: [] },
    }
    expect(() => splitLaw(emptyTree, new Map(), { lawSlug: 'x', effectiveFrom: '2021-01-01' })).toThrow()
  })

  it('无 articleFilter 且存在条目缺正文 → 抛错（错误信息含条号）', () => {
    const d = detailsFixtureToDetails()
    expect(() =>
      splitLaw(d, new Map([['577', '仅一条有正文']]), { lawSlug: 'minfadian', effectiveFrom: '2021-01-01' }),
    ).toThrow(/第|条/)
  })

  function detailsFixtureToDetails(): FlkDetails {
    const d = detailsFixture.data
    return { bbbs: d.bbbs, title: d.title, gbrq: d.gbrq, sxrq: d.sxrq, sxx: d.sxx, flxz: d.flxz, zdjgName: d.zdjgName, content: d.content }
  }
})

// ── C7: sxx 映射 ─────────────────────────────────────────────────
describe('C7 sxx 映射：已知映射 + 未知 fail-closed', () => {
  it('已知码映射正确', () => {
    expect(mapSxx(3)).toBe('effective')
    expect(mapSxx(3, DEFAULT_SXX_MAP)).toBe('effective')
    expect(mapSxx(5, { ...DEFAULT_SXX_MAP, 5: 'repealed' })).toBe('repealed')
  })

  it('未知码 → MirrorError（不默认放行）', () => {
    expect(() => mapSxx(99)).toThrow(MirrorError)
    expect(() => mapSxx(4)).toThrow(/4/) // sxx=4（尚未生效）仍未核实 → fail-closed
  })
})

// ── 废止/修改法 effective_to 回填（prod-repealed-law-handling）──────
describe('废止法 effective_to 回填', () => {
  // 本块自带 fixture（不依赖 C2 块作用域）
  const rfFulltext = new Map<string, string>(
    Object.entries(
      JSON.parse(readFileSync(join(RECORDED, 'fulltext-minfadian-sample.json'), 'utf-8')) as Record<string, string>,
    ),
  )
  const rfDetails: FlkDetails = (() => {
    const d = detailsFixture.data
    return { bbbs: d.bbbs, title: d.title, gbrq: d.gbrq, sxrq: d.sxrq, sxx: d.sxx, flxz: d.flxz, zdjgName: d.zdjgName, content: d.content }
  })()

  it('status=repealed 且 effectiveTo 提供 → 节点 effective_to=该值过 schema', () => {
    const files = splitLaw({ ...rfDetails, sxx: 1 }, rfFulltext, {
      lawSlug: 'minfadian', effectiveFrom: '2021-01-01', articleFilter: ['577'], effectiveTo: '2099-01-01',
    })
    const f = files[0]!
    expect(f.frontmatter['status']).toBe('repealed')
    expect(f.frontmatter['effective_to']).toBe('2099-01-01')
    expect(NodeFrontmatterSchema.safeParse(f.frontmatter).success, JSON.stringify(NodeFrontmatterSchema.safeParse(f.frontmatter).error?.issues)).toBe(true)
  })
  it('status=repealed 缺 effectiveTo → fail-closed（不静默写 null）', () => {
    expect(() => splitLaw({ ...rfDetails, sxx: 1 }, rfFulltext, {
      lawSlug: 'minfadian', effectiveFrom: '2021-01-01', articleFilter: ['577'],
    })).toThrow(/effectiveTo|effective-to-missing/)
  })
  it('status=effective 时 effective_to 保持 null（现行法回归）', () => {
    const files = splitLaw(rfDetails, rfFulltext, {
      lawSlug: 'minfadian', effectiveFrom: '2021-01-01', articleFilter: ['577'],
    })
    expect(files[0]!.frontmatter['status']).toBe('effective')
    expect(files[0]!.frontmatter['effective_to']).toBeNull()
  })
})

// ── 部分同步保留全量快照（prod-repealed-law-handling R5：状态合并）──
describe('mirror-state 部分同步合并', () => {
  it('已有多法快照时，单法同步只更新该法、保留其余（不覆盖全量）', async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'lexccl-state-merge-'))
    try {
      const stateFile = join(tmp, 'mirror-state.json')
      // 预置多法快照
      const prev = { schema_version: 1, synced_at: '2026-07-01', entries: [
        { bbbs: 'aaa', sxx: 3, sxrq: '2021-01-01', title: '中华人民共和国民法典' },
        { bbbs: 'bbb', sxx: 3, sxrq: '2024-07-01', title: '中华人民共和国公司法' },
      ] }
      writeFileSync(stateFile, JSON.stringify(prev))
      // 只同步民法典（回放 fixture 返回民法典）
      await runMirrorSync({
        client: new FlkClient(replayFetch([])),
        acquirer: { acquire: async () => new Map(Object.entries(JSON.parse(readFileSync(join(RECORDED, 'fulltext-minfadian-sample.json'), 'utf-8')) as Record<string, string>)) },
        outDir: tmp, stateFile,
        laws: [{ searchTitle: '中华人民共和国民法典', lawSlug: 'minfadian', articleFilter: ['577'] }],
      })
      const after = JSON.parse(readFileSync(stateFile, 'utf-8')) as { entries: Array<{ title: string }> }
      const titles = after.entries.map(e => e.title).sort()
      // 公司法条目未被抹掉
      expect(titles).toContain('中华人民共和国公司法')
      expect(titles).toContain('中华人民共和国民法典')
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })
})
