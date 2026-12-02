/**
 * 正文规范化 + snapshot_hash（跨 slice 共享：S1-2 镜像管线写入、S1-5 核查门比对）。
 *
 * 规则：NFKC 归一（全角→半角、兼容字符折叠）→ **删除全部空白**。
 * 空白全删（而非折叠为单空格）的原因：核查门的引文可能跨行折行（FR-1.2
 * 原文一致性按子串匹配），换行/缩进/全角空格都是排版噪声，不得影响 hash
 * 与匹配（Lisa S1-2 R7 定案的语义）。中文法条语料无空格分词依赖，删除安全。
 */

import { createHash } from 'node:crypto'

export function normalizeLegalText(text: string): string {
  return text.normalize('NFKC').replace(/\s+/g, '')
}

/** 规范化后 sha256，格式 `sha256:<64hex>`（NodeFrontmatterSchema.snapshot_hash 同格） */
export function computeSnapshotHash(text: string): string {
  return 'sha256:' + createHash('sha256').update(normalizeLegalText(text)).digest('hex')
}
