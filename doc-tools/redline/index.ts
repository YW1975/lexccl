/**
 * S2-2 docx-redline：两版条款树 diff → track-changes 写回（expert）。
 * XML 契约（ISO-29500，RESEARCH 锁定）：w:ins 内 w:t；w:del 内 w:delText。
 * 写回策略（R0-Q3）：原包（旧版）原位改写——仅替换 word/document.xml。
 */

import JSZip from 'jszip'
import { parseDocx } from '../parse/index.ts'
import type { ClauseNode } from '../parse/clauseTree.ts'

export interface RedlineOptions {
  author?: string
  /** ISO-8601 UTC，如 2026-07-07T00:00:00Z（确定性测试） */
  date: string
}

export type ClauseChangeKind = 'modified' | 'added' | 'removed'

export interface ClauseChange {
  kind: ClauseChangeKind
  numbering: string
  /** 对齐方式（audit）：exact-number | title-similarity | unmatched */
  alignedBy: string
}

export interface RedlineResult {
  buffer: Buffer
  changes: ClauseChange[]
}

export class RedlineError extends Error {
  readonly reason: string
  constructor(reason: string, message: string) {
    super(`[${reason}] ${message}`)
    this.name = 'RedlineError'
    this.reason = reason
  }
}

export interface AlignedPair {
  old: ClauseNode | null
  next: ClauseNode | null
  alignedBy: string
}

/** 两版条款树对齐（C1）：编号精确匹配 → 标题相似度兜底 → 未配对按增/删 */
export function alignClauses(oldTree: ClauseNode, newTree: ClauseNode): AlignedPair[] {
  const olds = [...oldTree.children]
  const news = [...newTree.children]
  const pairs: AlignedPair[] = []
  const usedOld = new Set<number>()
  const usedNew = new Set<number>()

  // 1) 编号精确匹配
  for (let i = 0; i < news.length; i++) {
    const j = olds.findIndex((o, jj) => !usedOld.has(jj) && o.numbering === news[i]!.numbering)
    if (j >= 0) {
      usedOld.add(j)
      usedNew.add(i)
      pairs.push({ old: olds[j]!, next: news[i]!, alignedBy: 'exact-number' })
    }
  }
  // 2) 标题相似度兜底（标题非空且完全一致；防误配不做模糊猜测）
  for (let i = 0; i < news.length; i++) {
    if (usedNew.has(i)) continue
    const h = news[i]!.heading.trim()
    if (h === '') continue
    const j = olds.findIndex((o, jj) => !usedOld.has(jj) && o.heading.trim() === h)
    if (j >= 0) {
      usedOld.add(j)
      usedNew.add(i)
      pairs.push({ old: olds[j]!, next: news[i]!, alignedBy: 'title-similarity' })
    }
  }
  // 3) 未配对：不猜测，按增/删
  for (let j = 0; j < olds.length; j++) {
    if (!usedOld.has(j)) pairs.push({ old: olds[j]!, next: null, alignedBy: 'unmatched' })
  }
  for (let i = 0; i < news.length; i++) {
    if (!usedNew.has(i)) pairs.push({ old: null, next: news[i]!, alignedBy: 'unmatched' })
  }
  return pairs
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

const REV_ATTRS = (id: number, o: RedlineOptions): string =>
  `w:id="${id}" w:author="${esc(o.author ?? 'LexCCL')}" w:date="${esc(o.date)}"`

/** 修订 XML 片段（run 级；C3 契约）——调用方负责包 w:p */
export function emitIns(text: string, id: number, opts: RedlineOptions): string {
  return `<w:ins ${REV_ATTRS(id, opts)}><w:r><w:t xml:space="preserve">${esc(text)}</w:t></w:r></w:ins>`
}
export function emitDel(text: string, id: number, opts: RedlineOptions): string {
  return `<w:del ${REV_ATTRS(id, opts)}><w:r><w:delText xml:space="preserve">${esc(text)}</w:delText></w:r></w:del>`
}

const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'

function plainP(text: string): string {
  return `<w:p><w:r><w:t xml:space="preserve">${esc(text)}</w:t></w:r></w:p>`
}

function headingLine(c: ClauseNode): string {
  return c.heading ? `${c.numbering} ${c.heading}` : c.numbering
}

/** 条款正文行序列（编号行 + 段落；子条款递归；表格不在段流内单独处理） */
function clauseLines(c: ClauseNode): string[] {
  const lines = [headingLine(c), ...c.paragraphs]
  for (const ch of c.children) lines.push(...clauseLines(ch))
  return lines
}

function tableXml(rows: string[][]): string {
  return `<w:tbl>${rows
    .map(r => `<w:tr>${r.map(cell => `<w:tc>${plainP(cell)}</w:tc>`).join('')}</w:tr>`)
    .join('')}</w:tbl>`
}

export async function redlineDocx(
  oldBuf: Buffer,
  newBuf: Buffer,
  opts: RedlineOptions,
): Promise<RedlineResult> {
  const oldParsed = await parseDocx(oldBuf)
  const newParsed = await parseDocx(newBuf)
  const oldTree = oldParsed.tree
  const newTree = newParsed.tree

  const pairs = alignClauses(oldTree, newTree)
  const byOld = new Map<ClauseNode, AlignedPair>()
  const byNew = new Map<ClauseNode, AlignedPair>()
  for (const pr of pairs) {
    if (pr.old) byOld.set(pr.old, pr)
    if (pr.next) byNew.set(pr.next, pr)
  }

  const changes: ClauseChange[] = []
  const body: string[] = []
  let revId = 1
  const nextId = (): number => revId++

  // 段落对 diff：相同 → plain；不同 → del+ins 段对
  const diffParas = (oldLines: string[], newLines: string[]): { xml: string[]; changed: boolean } => {
    const xml: string[] = []
    let changed = false
    const n = Math.max(oldLines.length, newLines.length)
    for (let i = 0; i < n; i++) {
      const o = oldLines[i]
      const w = newLines[i]
      if (o !== undefined && w !== undefined) {
        if (o === w) {
          xml.push(plainP(w))
        } else {
          changed = true
          xml.push(`<w:p>${emitDel(o, nextId(), opts)}</w:p>`)
          xml.push(`<w:p>${emitIns(w, nextId(), opts)}</w:p>`)
        }
      } else if (o !== undefined) {
        changed = true
        xml.push(`<w:p>${emitDel(o, nextId(), opts)}</w:p>`)
      } else if (w !== undefined) {
        changed = true
        xml.push(`<w:p>${emitIns(w, nextId(), opts)}</w:p>`)
      }
    }
    return { xml, changed }
  }

  // 前言（根级段落）
  const preamble = diffParas(oldTree.paragraphs, newTree.paragraphs)
  body.push(...preamble.xml)
  if (preamble.changed) changes.push({ kind: 'modified', numbering: '', alignedBy: 'preamble' })

  // 删除条款的插入位置：旧序中跟在某匹配条款之后的未配对条款，紧随该条款输出
  const removedAfter = new Map<ClauseNode | null, ClauseNode[]>()
  let lastMatchedOld: ClauseNode | null = null
  for (const o of oldTree.children) {
    const pr = byOld.get(o)!
    if (pr.next) {
      lastMatchedOld = o
    } else {
      const list = removedAfter.get(lastMatchedOld) ?? []
      list.push(o)
      removedAfter.set(lastMatchedOld, list)
    }
  }

  const emitRemoved = (o: ClauseNode): void => {
    for (const line of clauseLines(o)) {
      body.push(`<w:p>${emitDel(line, nextId(), opts)}</w:p>`)
    }
    changes.push({ kind: 'removed', numbering: o.numbering, alignedBy: 'unmatched' })
  }

  // 开头即被删的条款（无前置匹配）
  for (const o of removedAfter.get(null) ?? []) emitRemoved(o)

  for (const c of newTree.children) {
    const pr = byNew.get(c)!
    if (!pr.old) {
      // 新增条款：全段 ins
      for (const line of clauseLines(c)) {
        body.push(`<w:p>${emitIns(line, nextId(), opts)}</w:p>`)
      }
      for (const t of c.tables) body.push(tableXml(t))
      changes.push({ kind: 'added', numbering: c.numbering, alignedBy: 'unmatched' })
    } else {
      const oldLines = clauseLines(pr.old)
      const newLines = clauseLines(c)
      const { xml, changed } = diffParas(oldLines, newLines)
      body.push(...xml)
      for (const t of c.tables) body.push(tableXml(t))
      if (changed) {
        changes.push({ kind: 'modified', numbering: c.numbering, alignedBy: pr.alignedBy })
      }
      // 该匹配条款之后被删的旧条款
      for (const o of removedAfter.get(pr.old) ?? []) emitRemoved(o)
    }
  }

  const docXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="${W_NS}"><w:body>${body.join('')}</w:body></w:document>`

  // 原包原位写回：仅替换 document.xml（C4 其余部件字节原样）
  const zip = await JSZip.loadAsync(oldBuf)
  zip.file('word/document.xml', docXml)
  const buffer = await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    // 固定生成参数保证确定性（C6）
    compressionOptions: { level: 6 },
  })

  return { buffer, changes }
}
