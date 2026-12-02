import { describe, expect, it } from 'vitest'
import { parseDocx, serializeTree } from '../index.ts'
import { buildDocx, p, pWithFootnote, tbl } from './fixtureGen.ts'

// C7: 复杂 golden（多级编号+表格+脚注混排）全字段快照
describe('C7 集成：复杂 golden docx', () => {
  it('条款树全字段 golden', async () => {
    const buf = await buildDocx({
      bodyChildren: [
        p('保密协议'),
        p('第一条 定义'),
        p('本协议所称保密信息包括但不限于技术资料。'),
        p('（一）技术信息'),
        p('源代码与设计文档。'),
        p('（二）商业信息'),
        pWithFootnote('客户名单与报价体系。', 2),
        p('第二条 保密期限'),
        tbl([
          ['信息类别', '期限'],
          ['技术信息', '五年'],
          ['商业信息', '三年'],
        ]),
        p('期限自披露之日起算。'),
      ],
      footnotes: [{ id: 2, text: '报价体系以年度框架协议为准。' }],
    })
    const { tree, warnings } = await parseDocx(buf)
    expect(warnings).toEqual([])

    const golden = {
      level: 0,
      numbering: '',
      heading: '',
      paragraphs: ['保密协议'],
      tables: [],
      footnotes: [],
      children: [
        {
          level: 1, numbering: '第一条', heading: '定义',
          paragraphs: ['本协议所称保密信息包括但不限于技术资料。'],
          tables: [], footnotes: [],
          children: [
            { level: 3, numbering: '（一）', heading: '技术信息', paragraphs: ['源代码与设计文档。'], tables: [], footnotes: [], children: [] },
            { level: 3, numbering: '（二）', heading: '商业信息', paragraphs: ['客户名单与报价体系。'], tables: [], footnotes: ['报价体系以年度框架协议为准。'], children: [] },
          ],
        },
        {
          level: 1, numbering: '第二条', heading: '保密期限',
          paragraphs: ['期限自披露之日起算。'],
          tables: [[['信息类别', '期限'], ['技术信息', '五年'], ['商业信息', '三年']]],
          footnotes: [], children: [],
        },
      ],
    }
    expect(JSON.parse(serializeTree(tree))).toEqual(golden)
  })
})
