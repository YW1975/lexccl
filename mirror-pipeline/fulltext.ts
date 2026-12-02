/**
 * FulltextAcquirer：条文正文获取的可插拔接口（RESEARCH 结论——flk API 无正文，
 * 全文在 OSS 附件且公网受限 → 双通道：录制回放 / gov.cn 官方公报，仅官方免费源）。
 */

import { readFileSync } from 'node:fs'
import { MirrorError } from './flkClient.ts'

export interface FulltextAcquirer {
  /** 返回 条号数字字符串（如 "577"）→ 正文 的映射；获取失败抛 MirrorError */
  acquire(law: { bbbs: string; title: string }): Promise<Map<string, string>>
}

/** 录制回放实现：从 fixture JSON（{"577": "正文…"}）读取 */
export class RecordedAcquirer implements FulltextAcquirer {
  private readonly fixturePath: string
  constructor(fixturePath: string) {
    this.fixturePath = fixturePath
  }

  async acquire(law: { bbbs: string; title: string }): Promise<Map<string, string>> {
    let raw: string
    try {
      raw = readFileSync(this.fixturePath, 'utf-8')
    } catch (err) {
      throw new MirrorError(
        'fulltext-unavailable',
        `RecordedAcquirer: 无法读取 fixture ${this.fixturePath}（${(err as Error).message}）——${law.title} 正文获取失败（fail-closed）`,
      )
    }
    const obj = JSON.parse(raw) as Record<string, string>
    return new Map(Object.entries(obj))
  }
}
