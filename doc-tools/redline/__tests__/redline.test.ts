import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import JSZip from 'jszip'
import { parseDocx } from '../../parse/index.ts'
import { buildDocx, p } from '../../parse/__tests__/fixtureGen.ts'
import { alignClauses, emitDel, emitIns, redlineDocx } from '../index.ts'

const OPTS = { author: 'LexCCL', date: '2026-07-07T00:00:00Z' }

async function treeOf(children: string[]) {
  const { tree } = await parseDocx(await buildDocx({ bodyChildren: children }))
  return tree
}

// ── C1: 条款树对齐 ───────────────────────────────────────────────
describe('C1 条款对齐三态', () => {
  it('编号精确配对 + 新增 + 删除', async () => {
    const oldT = await treeOf([p('第一条 总则'), p('旧总则。'), p('第二条 价款'), p('价款条。')])
    const newT = await treeOf([p('第一条 总则'), p('新总则。'), p('第三条 违约'), p('违约条。')])
    const pairs = alignClauses(oldT, newT)
    const byKey = new Map(pairs.map(pr => [`${pr.old?.numbering ?? ''}→${pr.next?.numbering ?? ''}`, pr]))
    expect(byKey.has('第一条→第一条')).toBe(true)
    expect(byKey.get('第一条→第一条')!.alignedBy).toBe('exact-number')
    expect(byKey.has('第二条→')).toBe(true) // 删除
    expect(byKey.has('→第三条')).toBe(true) // 新增
  })

  it('标题相似度兜底（编号重排）+ 未配对不猜测', async () => {
    const oldT = await treeOf([p('第一条 保密义务'), p('内容甲。')])
    const newT = await treeOf([p('第二条 保密义务'), p('内容甲。')])
    const pairs = alignClauses(oldT, newT)
    const matched = pairs.find(pr => pr.old && pr.next)
    expect(matched).toBeDefined()
    expect(matched!.alignedBy).toBe('title-similarity')
    // 完全无关的条款不得猜测配对
    const oldU = await treeOf([p('第一条 交付'), p('甲。')])
    const newU = await treeOf([p('第二条 争议解决'), p('乙。')])
    const pairsU = alignClauses(oldU, newU)
    expect(pairsU.every(pr => !(pr.old && pr.next))).toBe(true)
  })
})

// ── C3: XML 契约（RESEARCH 锁定 + 反向 oracle）───────────────────
describe('C3 修订 XML 契约', () => {
  it('emitIns：w:ins 包 w:r/w:t + id/author/date + xml:space', () => {
    const xml = emitIns('新增文本 ', 7, OPTS)
    expect(xml).toContain('<w:ins ')
    expect(xml).toContain('w:id="7"')
    expect(xml).toContain('w:author="LexCCL"')
    expect(xml).toContain('w:date="2026-07-07T00:00:00Z"')
    expect(xml).toMatch(/<w:t xml:space="preserve">新增文本 <\/w:t>/)
    expect(xml).not.toContain('w:delText')
  })

  it('emitDel：w:del 包 w:r/w:delText（反向 oracle：绝不含 w:t 文本节点）', () => {
    const xml = emitDel('被删文本', 8, OPTS)
    expect(xml).toContain('<w:del ')
    expect(xml).toContain('w:id="8"')
    expect(xml).toContain('<w:delText')
    expect(xml).toContain('被删文本')
    expect(xml).not.toMatch(/<w:t[ >]/) // ISO-29500：del 内文本必须 delText
  })

  it('redlineDocx 产物：全部 w:del 内零 w:t（全文档反向 oracle）+ id 唯一递增', async () => {
    const oldBuf = await buildDocx({ bodyChildren: [p('第一条 总则'), p('旧文。')] })
    const newBuf = await buildDocx({ bodyChildren: [p('第一条 总则'), p('新文。')] })
    const { buffer } = await redlineDocx(oldBuf, newBuf, OPTS)
    const zip = await JSZip.loadAsync(buffer)
    const doc = await zip.file('word/document.xml')!.async('string')
    // 反向 oracle：任一 w:del 块内出现 <w:t → 违反规范
    for (const m of doc.matchAll(/<w:del [^>]*>([\s\S]*?)<\/w:del>/g)) {
      expect(m[1]).not.toMatch(/<w:t[ >]/)
      expect(m[1]).toContain('<w:delText')
    }
    const ids = [...doc.matchAll(/w:id="(\d+)"/g)].map(m => parseInt(m[1]!, 10))
    expect(new Set(ids).size).toBe(ids.length) // 唯一
  })
})

// ── C2: 段级 diff ────────────────────────────────────────────────
describe('C2 段级 diff', () => {
  it('变更段 → del+ins 对；未变段零标记', async () => {
    const oldBuf = await buildDocx({ bodyChildren: [p('第一条 总则'), p('不变段。'), p('旧内容。')] })
    const newBuf = await buildDocx({ bodyChildren: [p('第一条 总则'), p('不变段。'), p('新内容。')] })
    const { buffer, changes } = await redlineDocx(oldBuf, newBuf, OPTS)
    const doc = await (await JSZip.loadAsync(buffer)).file('word/document.xml')!.async('string')
    expect(doc).toContain('旧内容。') // delText 保留旧文
    expect(doc).toContain('新内容。')
    // 未变段不得进任何修订块
    const revBlocks = [...doc.matchAll(/<w:(ins|del) [^>]*>[\s\S]*?<\/w:\1>/g)].map(m => m[0])
    expect(revBlocks.some(b => b.includes('不变段。'))).toBe(false)
    expect(changes).toEqual([{ kind: 'modified', numbering: '第一条', alignedBy: 'exact-number' }])
  })

  it('新增/删除条款 → 全段 ins/del', async () => {
    const oldBuf = await buildDocx({ bodyChildren: [p('第一条 总则'), p('甲。'), p('第二条 弃用'), p('乙。')] })
    const newBuf = await buildDocx({ bodyChildren: [p('第一条 总则'), p('甲。'), p('第三条 新增'), p('丙。')] })
    const { buffer, changes } = await redlineDocx(oldBuf, newBuf, OPTS)
    const doc = await (await JSZip.loadAsync(buffer)).file('word/document.xml')!.async('string')
    const kinds = changes.map(c => `${c.kind}:${c.numbering}`).sort()
    expect(kinds).toEqual(['added:第三条', 'removed:第二条'])
    // 删除条款的编号行也在 del 内；新增条款编号行在 ins 内
    expect(doc).toMatch(/<w:del [^>]*>[\s\S]*?第二条[\s\S]*?<\/w:del>/)
    expect(doc).toMatch(/<w:ins [^>]*>[\s\S]*?第三条[\s\S]*?<\/w:ins>/)
  })
})

// ── C4: 原位写回样式保留 ─────────────────────────────────────────
describe('C4 部件字节保留', () => {
  it('除 document.xml 外全部部件 hash 原样', async () => {
    const oldBuf = await buildDocx({
      bodyChildren: [p('第一条 总则'), p('旧。')],
      footnotes: [{ id: 2, text: '注。' }],
    })
    const newBuf = await buildDocx({ bodyChildren: [p('第一条 总则'), p('新。')] })
    const { buffer } = await redlineDocx(oldBuf, newBuf, OPTS)
    const before = await JSZip.loadAsync(oldBuf)
    const after = await JSZip.loadAsync(buffer)
    const names = Object.keys(before.files).filter(n => !before.files[n]!.dir)
    for (const name of names) {
      const a = createHash('sha256').update(await before.file(name)!.async('nodebuffer')).digest('hex')
      const fAfter = after.file(name)
      expect(fAfter, `部件丢失: ${name}`).toBeTruthy()
      const b = createHash('sha256').update(await fAfter!.async('nodebuffer')).digest('hex')
      if (name !== 'word/document.xml') {
        expect(b, `部件被改动: ${name}`).toBe(a)
      }
    }
  })
})

// ── C5: 往返验证 ─────────────────────────────────────────────────
describe('C5 往返可解析', () => {
  it('redline 产物被 parseDocx 重新解析不抛错', async () => {
    const oldBuf = await buildDocx({ bodyChildren: [p('第一条 总则'), p('旧。')] })
    const newBuf = await buildDocx({ bodyChildren: [p('第一条 总则'), p('新。'), p('第二条 增补'), p('增。')] })
    const { buffer } = await redlineDocx(oldBuf, newBuf, OPTS)
    const { tree } = await parseDocx(buffer)
    expect(tree.children.length).toBeGreaterThan(0)
  })
})
