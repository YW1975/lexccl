/**
 * golden docx 程序化生成器（R0-Q3：确定性、零授权；ISO/IEC 29500 最小合法结构，
 * 部件模型经 [RESEARCH] 核实：[Content_Types].xml + _rels/.rels + word/document.xml
 * (+ word/footnotes.xml + word/_rels/document.xml.rels)）。
 */

import JSZip from 'jszip'

const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'

function contentTypes(withFootnotes: boolean): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
${withFootnotes ? '<Override PartName="/word/footnotes.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml"/>' : ''}
</Types>`
}

const ROOT_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`

const DOC_RELS_WITH_FOOTNOTES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footnotes" Target="footnotes.xml"/>
</Relationships>`

export function p(text: string): string {
  return `<w:p><w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`
}

export function pWithFootnote(text: string, footnoteId: number): string {
  return `<w:p><w:r><w:t xml:space="preserve">${text}</w:t></w:r><w:r><w:footnoteReference w:id="${footnoteId}"/></w:r></w:p>`
}

export function tbl(rows: string[][]): string {
  const trs = rows
    .map(
      cells =>
        `<w:tr>${cells.map(c => `<w:tc>${p(c)}</w:tc>`).join('')}</w:tr>`,
    )
    .join('')
  return `<w:tbl>${trs}</w:tbl>`
}

export function docXml(bodyChildren: string[]): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="${W_NS}" xmlns:r="${R_NS}"><w:body>${bodyChildren.join('')}</w:body></w:document>`
}

export function footnotesXml(notes: Array<{ id: number; text: string }>): string {
  const items = notes
    .map(n => `<w:footnote w:id="${n.id}">${p(n.text)}</w:footnote>`)
    .join('')
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:footnotes xmlns:w="${W_NS}">${items}</w:footnotes>`
}

export interface BuildOptions {
  bodyChildren: string[]
  footnotes?: Array<{ id: number; text: string }>
  /** 测试损坏场景：不写 document.xml */
  omitDocumentXml?: boolean
}

export async function buildDocx(opts: BuildOptions): Promise<Buffer> {
  const zip = new JSZip()
  zip.file('[Content_Types].xml', contentTypes(!!opts.footnotes))
  zip.file('_rels/.rels', ROOT_RELS)
  if (!opts.omitDocumentXml) {
    zip.file('word/document.xml', docXml(opts.bodyChildren))
  }
  if (opts.footnotes) {
    zip.file('word/_rels/document.xml.rels', DOC_RELS_WITH_FOOTNOTES)
    zip.file('word/footnotes.xml', footnotesXml(opts.footnotes))
  }
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
}
