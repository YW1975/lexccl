/**
 * docx → 条款树（S2-1 入口）。
 * fail-closed 分级（R0-Q4 + Lisa R2 条件）：
 *   硬错（抛 DocxParseError）：坏 zip / 缺 word/document.xml / 非法 XML
 *   warning（不中断）：未知 body 顶层子元素——但内容守恒（已知子集文本零丢失）
 */

import { XMLParser } from 'fast-xml-parser'
import JSZip from 'jszip'
import {
  matchNumbering,
  serializeTree,
  type ClauseNode,
} from './clauseTree.ts'

export class DocxParseError extends Error {
  readonly reason: string
  constructor(reason: string, message: string) {
    super(`[${reason}] ${message}`)
    this.name = 'DocxParseError'
    this.reason = reason
  }
}

export interface ParseResult {
  tree: ClauseNode
  warnings: string[]
}

type XmlNode = Record<string, unknown>

const parser = new XMLParser({
  preserveOrder: true, // 条款树依赖段落顺序（RESEARCH 设计影响 1）
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
})

function newNode(level: number, numbering = '', heading = ''): ClauseNode {
  return { level, numbering, heading, paragraphs: [], tables: [], footnotes: [], children: [] }
}

/** preserveOrder 节点：{ 'w:p': [...children], ':@': {attrs} } */
function elemName(n: XmlNode): string {
  return Object.keys(n).find(k => k !== ':@') ?? ''
}
function elemChildren(n: XmlNode): XmlNode[] {
  const name = elemName(n)
  const v = n[name]
  return Array.isArray(v) ? (v as XmlNode[]) : []
}
function attr(n: XmlNode, name: string): string | undefined {
  const attrs = n[':@'] as Record<string, unknown> | undefined
  const v = attrs?.[`@_${name}`]
  return v === undefined ? undefined : String(v)
}

/** 收集元素内全部 w:t 文本（保序） */
function textOf(n: XmlNode): string {
  const name = elemName(n)
  if (name === 'w:t') {
    return elemChildren(n)
      .map(c => ('#text' in c ? String(c['#text']) : ''))
      .join('')
  }
  return elemChildren(n).map(textOf).join('')
}

/** 收集段落内脚注引用 id（保序） */
function footnoteRefs(n: XmlNode): string[] {
  const name = elemName(n)
  if (name === 'w:footnoteReference') {
    const id = attr(n, 'w:id')
    return id !== undefined ? [id] : []
  }
  return elemChildren(n).flatMap(footnoteRefs)
}

function parseTable(tblNode: XmlNode): string[][] {
  const rows: string[][] = []
  for (const tr of elemChildren(tblNode)) {
    if (elemName(tr) !== 'w:tr') continue
    const cells: string[] = []
    for (const tc of elemChildren(tr)) {
      if (elemName(tc) !== 'w:tc') continue
      cells.push(textOf(tc))
    }
    rows.push(cells)
  }
  return rows
}

function findElem(nodes: XmlNode[], name: string): XmlNode | undefined {
  return nodes.find(n => elemName(n) === name)
}

export async function parseDocx(buffer: Buffer | Uint8Array): Promise<ParseResult> {
  let zip: JSZip
  try {
    zip = await JSZip.loadAsync(buffer)
  } catch (err) {
    throw new DocxParseError('bad-zip', `无法解包 docx（非法 zip）: ${(err as Error).message}`)
  }

  const docFile = zip.file('word/document.xml')
  if (!docFile) {
    throw new DocxParseError('missing-part', '缺少 word/document.xml（非法 WordprocessingML 包）')
  }

  let docXml: XmlNode[]
  try {
    docXml = parser.parse(await docFile.async('string')) as XmlNode[]
  } catch (err) {
    throw new DocxParseError('bad-xml', `document.xml 解析失败: ${(err as Error).message}`)
  }

  // 脚注部件（可选）
  const footnoteById = new Map<string, string>()
  const fnFile = zip.file('word/footnotes.xml')
  if (fnFile) {
    try {
      const fnXml = parser.parse(await fnFile.async('string')) as XmlNode[]
      const fnRoot = findElem(fnXml, 'w:footnotes')
      for (const fn of fnRoot ? elemChildren(fnRoot) : []) {
        if (elemName(fn) !== 'w:footnote') continue
        const id = attr(fn, 'w:id')
        if (id !== undefined) footnoteById.set(id, textOf(fn))
      }
    } catch (err) {
      throw new DocxParseError('bad-xml', `footnotes.xml 解析失败: ${(err as Error).message}`)
    }
  }

  const document = findElem(docXml, 'w:document')
  const body = document ? findElem(elemChildren(document), 'w:body') : undefined
  if (!body) {
    throw new DocxParseError('bad-xml', 'document.xml 缺少 w:document/w:body')
  }

  const warnings: string[] = []
  const root = newNode(0)
  const stack: ClauseNode[] = [root]
  const top = (): ClauseNode => stack[stack.length - 1]!

  for (const child of elemChildren(body)) {
    const name = elemName(child)
    if (name === 'w:p') {
      const text = textOf(child)
      const refs = footnoteRefs(child)
      const m = text.trim() === '' ? null : matchNumbering(text)
      if (m) {
        // 新条款：弹栈到父层级
        while (stack.length > 1 && top().level >= m.level) stack.pop()
        const node = newNode(m.level, m.numbering, m.heading)
        top().children.push(node)
        stack.push(node)
      } else if (text.trim() !== '') {
        top().paragraphs.push(text)
      }
      for (const id of refs) {
        const fnText = footnoteById.get(id)
        if (fnText !== undefined) top().footnotes.push(fnText)
        else warnings.push(`脚注引用 w:id=${id} 在 footnotes.xml 中不存在`)
      }
    } else if (name === 'w:tbl') {
      top().tables.push(parseTable(child))
    } else if (name === 'w:sectPr') {
      // 章节属性：无文本内容，安全忽略
    } else if (name !== '') {
      warnings.push(`未知 body 子元素 <${name}> 已跳过（内容守恒仅承诺已知子集）`)
    }
  }

  return { tree: root, warnings }
}

export { serializeTree, type ClauseNode } from './clauseTree.ts'
