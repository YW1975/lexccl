/**
 * flk.npc.gov.cn /law-search/* API 客户端（S1-2 RESEARCH 实测接口，2026-07）。
 * fetch 注入式设计：测试传录制回放实现，生产传 globalThis.fetch 包装。
 * fail-closed：HTTP 非 200 / body.code≠200 / 结构异常一律抛 MirrorError（NFR-8）。
 */

export class MirrorError extends Error {
  readonly reason: string
  constructor(reason: string, message: string) {
    super(`[${reason}] ${message}`)
    this.name = 'MirrorError'
    this.reason = reason
  }
}

export interface FlkSearchRow {
  bbbs: string
  title: string
  gbrq: string
  sxrq: string
  sxx: number
  flxz: string
  zdjgName: string
  flfgCodeId?: number
}

export interface FlkContentNode {
  id: string
  parentId: string
  title: string
  index: number
  children: FlkContentNode[]
}

export interface FlkDetails {
  bbbs: string
  title: string
  gbrq: string
  sxrq: string
  sxx: number
  flxz: string
  zdjgName: string
  content: FlkContentNode
}

export interface FlkResponseLike {
  status: number
  json(): Promise<unknown>
}

export type FetchLike = (
  url: string,
  init?: { method?: string; headers?: Record<string, string>; body?: string },
) => Promise<FlkResponseLike>

function asRecord(v: unknown, ctx: string): Record<string, unknown> {
  if (v === null || typeof v !== 'object') {
    throw new MirrorError('bad-response', `${ctx}: 响应不是对象`)
  }
  return v as Record<string, unknown>
}

export class FlkClient {
  private readonly fetchImpl: FetchLike
  private readonly baseUrl: string
  constructor(fetchImpl: FetchLike, baseUrl = 'https://flk.npc.gov.cn') {
    this.fetchImpl = fetchImpl
    this.baseUrl = baseUrl
  }

  private async request(path: string, init?: Parameters<FetchLike>[1]): Promise<Record<string, unknown>> {
    let res: FlkResponseLike
    try {
      res = await this.fetchImpl(this.baseUrl + path, init)
    } catch (err) {
      throw new MirrorError('network', `${path}: ${(err as Error).message}`)
    }
    if (res.status !== 200) {
      throw new MirrorError('http-status', `${path}: HTTP ${res.status}（fail-closed）`)
    }
    const body = asRecord(await res.json(), path)
    // highSearch 成功响应无 code 字段（{total,rows}）；有 code 时必须为 200
    if ('code' in body && body['code'] !== 200) {
      throw new MirrorError('api-code', `${path}: code=${String(body['code'])} msg=${String(body['msg'] ?? '')}`)
    }
    return body
  }

  /** POST /law-search/highSearch/highSearch — 按标题检索（元数据+bbbs 权威源） */
  async highSearch(title: string, page = 1, pageSize = 10): Promise<FlkSearchRow[]> {
    const body = await this.request('/law-search/highSearch/highSearch', {
      method: 'post',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        dataList: [{ fieldName: 'title', values: [title], link: 0, searchType: 1 }],
        pageNum: page,
        pageSize,
      }),
    })
    const rows = body['rows']
    if (!Array.isArray(rows)) {
      throw new MirrorError('bad-response', 'highSearch: rows 缺失')
    }
    return rows.map((r, i) => {
      const rec = asRecord(r, `highSearch rows[${i}]`)
      const row: FlkSearchRow = {
        bbbs: String(rec['bbbs'] ?? ''),
        // title 含 <em> 高亮标签，剥除
        title: String(rec['title'] ?? '').replace(/<[^>]+>/g, ''),
        gbrq: String(rec['gbrq'] ?? ''),
        sxrq: String(rec['sxrq'] ?? ''),
        sxx: Number(rec['sxx']),
        flxz: String(rec['flxz'] ?? ''),
        zdjgName: String(rec['zdjgName'] ?? ''),
      }
      if (rec['flfgCodeId'] !== undefined) row.flfgCodeId = Number(rec['flfgCodeId'])
      if (!row.bbbs || Number.isNaN(row.sxx)) {
        throw new MirrorError('bad-response', `highSearch rows[${i}]: bbbs/sxx 缺失`)
      }
      return row
    })
  }

  /** GET /law-search/search/flfgDetails?bbbs=… — 详情（元数据 + 条文树骨架） */
  async flfgDetails(bbbs: string): Promise<FlkDetails> {
    const body = await this.request(`/law-search/search/flfgDetails?bbbs=${encodeURIComponent(bbbs)}`)
    const data = asRecord(body['data'], 'flfgDetails.data')
    const content = data['content']
    if (content === null || typeof content !== 'object') {
      throw new MirrorError('bad-response', 'flfgDetails: content 条文树缺失')
    }
    return {
      bbbs: String(data['bbbs'] ?? bbbs),
      title: String(data['title'] ?? ''),
      gbrq: String(data['gbrq'] ?? ''),
      sxrq: String(data['sxrq'] ?? ''),
      sxx: Number(data['sxx']),
      flxz: String(data['flxz'] ?? ''),
      zdjgName: String(data['zdjgName'] ?? ''),
      content: content as FlkContentNode,
    }
  }
}
