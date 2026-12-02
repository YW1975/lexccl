/**
 * ObsFulltextAcquirer 测试（录制回放，零真实网络）：
 * download/pc → 签名 URL → OBS docx → S2-1 解析 → 条号→正文映射。
 */
import { describe, expect, it } from 'vitest'
import { ObsFulltextAcquirer } from '../obsFulltext.ts'
import { buildDocx, p } from '../../doc-tools/parse/__tests__/fixtureGen.ts'
import { MirrorError } from '../flkClient.ts'

// 录制的 download/pc 响应（真实结构）
function jsonOk(signedUrl: string) {
  return async () => ({ status: 200, json: async () => ({ code: 200, msg: '操作成功', data: { url: signedUrl } }) })
}
// 录制的 OBS docx（用 S2-1 fixtureGen 造：numbering=第N条，正文在段落）
async function docxBytes() {
  return buildDocx({ bodyChildren: [
    p('第一条'), p('为了保护民事主体的合法权益，制定本法。'),
    p('第五百七十七条'), p('当事人一方不履行合同义务的，应当承担违约责任。'),
  ] })
}

const SIGNED = 'https://flkoss.obs-bj2.cucloud.cn/prod/x/y.docx?sig=abc'

describe('ObsFulltextAcquirer 录制回放', () => {
  it('download/pc → OBS docx → 条号→正文映射', async () => {
    const docx = await docxBytes()
    const acq = new ObsFulltextAcquirer({
      jsonFetch: jsonOk(SIGNED) as never,
      binFetch: (async (url: string) => {
        expect(url).toBe(SIGNED) // 用了 download/pc 返回的签名 URL
        return { status: 200, bytes: async () => docx }
      }) as never,
    })
    const map = await acq.acquire({ bbbs: 'ff80', title: '中华人民共和国民法典' })
    expect(map.get('1')).toContain('保护民事主体')
    expect(map.get('577')).toContain('违约责任') // 中文数字条号正确解析
  })

  it('download/pc 无签名 URL → fail-closed', async () => {
    const acq = new ObsFulltextAcquirer({
      jsonFetch: (async () => ({ status: 200, json: async () => ({ code: 500, data: {} }) })) as never,
      binFetch: (async () => ({ status: 200, bytes: async () => Buffer.alloc(0) })) as never,
    })
    await expect(acq.acquire({ bbbs: 'x', title: 'T' })).rejects.toBeInstanceOf(MirrorError)
  })

  it('OBS 下载 HTTP 非 200 → fail-closed', async () => {
    const acq = new ObsFulltextAcquirer({
      jsonFetch: jsonOk(SIGNED) as never,
      binFetch: (async () => ({ status: 403, bytes: async () => Buffer.alloc(0) })) as never,
    })
    await expect(acq.acquire({ bbbs: 'x', title: 'T' })).rejects.toThrow(/HTTP 403/)
  })
})
