import { describe, expect, it } from 'vitest'
import JSZip from 'jszip'
import { buildDocx, p } from '../../parse/__tests__/fixtureGen.ts'
import { redlineDocx } from '../index.ts'

const OPTS = { author: 'LexCCL', date: '2026-07-07T00:00:00Z' }

// C6: 两版 NDA golden 端到端 + 确定性
describe('C6 集成：NDA 两版 redline', () => {
  const oldNda = () =>
    buildDocx({
      bodyChildren: [
        p('保密协议'),
        p('第一条 定义'),
        p('保密信息指披露方标注为保密的信息。'),
        p('第二条 保密期限'),
        p('保密期限为三年。'),
        p('第三条 违约责任'),
        p('违约方支付违约金十万元。'),
      ],
    })
  const newNda = () =>
    buildDocx({
      bodyChildren: [
        p('保密协议'),
        p('第一条 定义'),
        p('保密信息指披露方标注为保密的信息。'),
        p('第二条 保密期限'),
        p('保密期限为五年。'), // 变更
        p('第四条 争议解决'), // 新增（第三条删除）
        p('争议提交北京仲裁委员会仲裁。'),
      ],
    })

  it('一变更+一新增+一删除 → 修订标记逐项断言', async () => {
    const { buffer, changes } = await redlineDocx(await oldNda(), await newNda(), OPTS)
    const doc = await (await JSZip.loadAsync(buffer)).file('word/document.xml')!.async('string')

    const kinds = changes.map(c => `${c.kind}:${c.numbering}`).sort()
    expect(kinds).toEqual(['added:第四条', 'modified:第二条', 'removed:第三条'])

    expect(doc).toMatch(/<w:del [^>]*>[\s\S]*?<w:delText[^>]*>保密期限为三年。<\/w:delText>/)
    expect(doc).toMatch(/<w:ins [^>]*>[\s\S]*?<w:t[^>]*>保密期限为五年。<\/w:t>/)
    expect(doc).toMatch(/<w:del [^>]*>[\s\S]*?违约方支付违约金十万元。/)
    expect(doc).toMatch(/<w:ins [^>]*>[\s\S]*?争议提交北京仲裁委员会仲裁。/)
    // 未变条款零修订
    const revBlocks = [...doc.matchAll(/<w:(ins|del) [^>]*>[\s\S]*?<\/w:\1>/g)].map(m => m[0])
    expect(revBlocks.some(b => b.includes('披露方标注为保密的信息'))).toBe(false)
  })

  it('确定性：同输入两跑 document.xml 逐字节一致', async () => {
    const r1 = await redlineDocx(await oldNda(), await newNda(), OPTS)
    const r2 = await redlineDocx(await oldNda(), await newNda(), OPTS)
    const d1 = await (await JSZip.loadAsync(r1.buffer)).file('word/document.xml')!.async('string')
    const d2 = await (await JSZip.loadAsync(r2.buffer)).file('word/document.xml')!.async('string')
    expect(d1).toBe(d2)
  })
})
