import { describe, expect, it } from 'vitest'
import { matchNumbering, serializeTree, type ClauseNode } from '../clauseTree.ts'
import { DocxParseError, parseDocx } from '../index.ts'
import { buildDocx, p, pWithFootnote, tbl } from './fixtureGen.ts'

/** 收集树内全部文本（内容守恒断言用） */
function allText(n: ClauseNode): string {
  return [
    n.numbering,
    n.heading,
    ...n.paragraphs,
    ...n.tables.flat(2),
    ...n.footnotes,
    ...n.children.map(allText),
  ].join('')
}

// ── C1: 最小文档 ─────────────────────────────────────────────────
describe('C1 最小文档（ISO-29500 最小合法结构）', () => {
  it('单段落 → 根节点 paragraphs', async () => {
    const buf = await buildDocx({ bodyChildren: [p('本合同由双方协商一致订立。')] })
    const { tree, warnings } = await parseDocx(buf)
    expect(warnings).toEqual([])
    expect(tree.level).toBe(0)
    expect(tree.paragraphs).toEqual(['本合同由双方协商一致订立。'])
    expect(tree.children).toEqual([])
  })
})

// ── C2: 多级中文编号 ─────────────────────────────────────────────
describe('C2 多级中文编号识别', () => {
  it('matchNumbering 规则表', () => {
    expect(matchNumbering('第三条 违约责任')).toEqual({ numbering: '第三条', heading: '违约责任', level: 1 })
    expect(matchNumbering('一、总则')).toEqual({ numbering: '一、', heading: '总则', level: 2 })
    expect(matchNumbering('（二）付款方式')).toEqual({ numbering: '（二）', heading: '付款方式', level: 3 })
    expect(matchNumbering('1. 定义')).toEqual({ numbering: '1.', heading: '定义', level: 4 })
    expect(matchNumbering('1.2 交付标准')).toEqual({ numbering: '1.2', heading: '交付标准', level: 5 })
    expect(matchNumbering('普通正文段落。')).toBeNull()
  })

  it('层级嵌套 + 未识别段落归最近条款', async () => {
    const buf = await buildDocx({
      bodyChildren: [
        p('第一条 总则'),
        p('本条为总则性规定。'),
        p('（一）适用范围'),
        p('适用于双方全部交易。'),
        p('第二条 价款'),
        p('价款以人民币结算。'),
      ],
    })
    const { tree } = await parseDocx(buf)
    expect(tree.children.length).toBe(2)
    const c1 = tree.children[0]!
    expect(c1.numbering).toBe('第一条')
    expect(c1.heading).toBe('总则')
    expect(c1.paragraphs).toEqual(['本条为总则性规定。'])
    expect(c1.children.length).toBe(1)
    expect(c1.children[0]!.numbering).toBe('（一）')
    expect(c1.children[0]!.paragraphs).toEqual(['适用于双方全部交易。'])
    expect(tree.children[1]!.numbering).toBe('第二条')
  })
})

// ── C3: 表格 ─────────────────────────────────────────────────────
describe('C3 表格保序归属', () => {
  it('条款内表格 → 该条款 tables，二维保序', async () => {
    const buf = await buildDocx({
      bodyChildren: [
        p('第一条 交付计划'),
        tbl([
          ['批次', '数量', '期限'],
          ['首批', '100', '30日内'],
        ]),
      ],
    })
    const { tree } = await parseDocx(buf)
    const c1 = tree.children[0]!
    expect(c1.tables).toEqual([
      [
        ['批次', '数量', '期限'],
        ['首批', '100', '30日内'],
      ],
    ])
  })
})

// ── C4: 脚注 ─────────────────────────────────────────────────────
describe('C4 脚注挂载', () => {
  it('footnoteReference → 所属条款 footnotes（按出现顺序）', async () => {
    const buf = await buildDocx({
      bodyChildren: [p('第一条 定义'), pWithFootnote('本条术语见附注。', 2)],
      footnotes: [{ id: 2, text: '术语表见附件一。' }],
    })
    const { tree } = await parseDocx(buf)
    expect(tree.children[0]!.footnotes).toEqual(['术语表见附件一。'])
  })
})

// ── C5: fail-closed 分级 + 内容守恒 ──────────────────────────────
describe('C5 fail-closed 分级', () => {
  it('坏 zip → DocxParseError', async () => {
    await expect(parseDocx(Buffer.from('not a zip at all'))).rejects.toThrow(DocxParseError)
  })
  it('缺 word/document.xml → DocxParseError（reason 含 document.xml）', async () => {
    const buf = await buildDocx({ bodyChildren: [], omitDocumentXml: true })
    await expect(parseDocx(buf)).rejects.toThrow(/document\.xml/)
  })
  it('非法 XML → DocxParseError', async () => {
    const JSZip = (await import('jszip')).default
    const zip = new JSZip()
    zip.file('[Content_Types].xml', '<Types/>')
    zip.file('_rels/.rels', '<Relationships/>')
    zip.file('word/document.xml', '<w:document><w:body><unclosed')
    const buf = await zip.generateAsync({ type: 'nodebuffer' })
    await expect(parseDocx(buf)).rejects.toThrow(DocxParseError)
  })
  it('未知 body 子元素 → warning 且内容守恒（Lisa R2 条件）', async () => {
    const buf = await buildDocx({
      bodyChildren: [
        p('第一条 保密'),
        '<w:sdt><w:sdtContent></w:sdtContent></w:sdt>', // 未知顶层子元素
        p('双方互负保密义务。'),
      ],
    })
    const { tree, warnings } = await parseDocx(buf)
    expect(warnings.length).toBeGreaterThanOrEqual(1)
    expect(warnings[0]).toContain('sdt')
    const text = allText(tree)
    expect(text).toContain('保密')
    expect(text).toContain('双方互负保密义务。') // 已知子集零丢失
  })
})

// ── C6: 确定性 ───────────────────────────────────────────────────
describe('C6 稳定序列化', () => {
  it('同一 fixture 两次解析 → serializeTree 逐字节一致', async () => {
    const buf = await buildDocx({
      bodyChildren: [p('第一条 总则'), p('正文。'), tbl([['a', 'b']])],
    })
    const r1 = await parseDocx(buf)
    const r2 = await parseDocx(buf)
    const s1 = serializeTree(r1.tree)
    const s2 = serializeTree(r2.tree)
    expect(s1).toBe(s2)
    expect(s1.length).toBeGreaterThan(10)
  })
})
