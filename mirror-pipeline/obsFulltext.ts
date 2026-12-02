/**
 * 生产正文获取器（S1-2 后续，2026-07 实测）：flk 条文正文的真实通道。
 *
 * RESEARCH 结论（真实端点，本机实测）：
 *  1. flfgDetails 只给条文树骨架（编/章/条 标题），无正文。
 *  2. 正文在对象存储 OBS（flkoss.obs-bj2.cucloud.cn，联通云），公网直取 NoSuchKey。
 *  3. 真实下载流程：GET /law-search/download/pc?bbbs=<bbbs>&format=word&fileId=
 *     → { code:200, data:{ url:<签名OBS URL> } } → 下载 .docx（Word 全文）
 *     → S2-1 parseDocx 解析为 1260 条款节点 → numbering(第N条)→heading(正文) 映射。
 *
 * 注入式设计（对齐 FlkClient）：测试传录制回放，生产传真实 fetch + 二进制下载。
 */

import { parseChineseNumeral } from '../vault-schema/chineseNumeral.ts'
import { MirrorError } from './flkClient.ts'
import type { FulltextAcquirer } from './fulltext.ts'

/** JSON 端点获取（download/pc） */
export type JsonFetch = (url: string) => Promise<{ status: number; json(): Promise<unknown> }>
/** 二进制下载（OBS 签名 URL → docx bytes） */
export type BinFetch = (url: string) => Promise<{ status: number; bytes(): Promise<Buffer> }>

export interface ObsFulltextOptions {
  jsonFetch: JsonFetch
  binFetch: BinFetch
  baseUrl?: string
  format?: 'word' | 'pdf'
}

export class ObsFulltextAcquirer implements FulltextAcquirer {
  private readonly jsonFetch: JsonFetch
  private readonly binFetch: BinFetch
  private readonly baseUrl: string
  private readonly format: string

  constructor(opts: ObsFulltextOptions) {
    this.jsonFetch = opts.jsonFetch
    this.binFetch = opts.binFetch
    this.baseUrl = opts.baseUrl ?? 'https://flk.npc.gov.cn'
    this.format = opts.format ?? 'word'
  }

  async acquire(law: { bbbs: string; title: string }): Promise<Map<string, string>> {
    // ① download/pc → 签名 URL
    const dlUrl = `${this.baseUrl}/law-search/download/pc?bbbs=${encodeURIComponent(law.bbbs)}&format=${this.format}&fileId=`
    let meta: { status: number; json(): Promise<unknown> }
    try {
      meta = await this.jsonFetch(dlUrl)
    } catch (err) {
      throw new MirrorError('fulltext-unavailable', `download/pc: ${(err as Error).message}（${law.title} 正文获取失败，fail-closed）`)
    }
    if (meta.status !== 200) {
      throw new MirrorError('fulltext-unavailable', `download/pc: HTTP ${meta.status}（${law.title}，fail-closed）`)
    }
    const body = (await meta.json()) as { code?: number; data?: { url?: string } }
    if (body.code !== 200 || !body.data?.url) {
      throw new MirrorError('fulltext-unavailable', `download/pc: code=${body.code} 无签名 URL（${law.title}，fail-closed）`)
    }
    const signedUrl = body.data.url

    // ② 下载 docx
    let dl: { status: number; bytes(): Promise<Buffer> }
    try {
      dl = await this.binFetch(signedUrl)
    } catch (err) {
      throw new MirrorError('fulltext-unavailable', `OBS 下载: ${(err as Error).message}（${law.title}，fail-closed）`)
    }
    if (dl.status !== 200) {
      throw new MirrorError('fulltext-unavailable', `OBS 下载: HTTP ${dl.status}（${law.title}，fail-closed）`)
    }
    const docxBytes = await dl.bytes()

    // ③ S2-1 解析 → 条号→正文（动态 import 避免 pipeline 顶层依赖 doc-tools）
    const { parseDocx } = await import('../doc-tools/parse/index.ts')
    const { tree } = await parseDocx(docxBytes)
    const map = new Map<string, string>()
    for (const node of tree.children) {
      const m = (node.numbering ?? '').match(/^第([一二三四五六七八九十百千零两]+)条$/)
      if (!m) continue
      const num = parseChineseNumeral(m[1]!)
      if (num === null) continue
      const text = ((node.heading ?? '') + (node.paragraphs ?? []).join('')).trim()
      if (text) map.set(String(num), text)
    }
    if (map.size === 0) {
      throw new MirrorError('fulltext-unavailable', `${law.title}: docx 解析出 0 条正文（fail-closed）`)
    }
    return map
  }
}
