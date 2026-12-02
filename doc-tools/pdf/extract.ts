/**
 * PDF 文本层提取（S2-3；RESEARCH 实证锁定 API 形态）：
 * pdfjs-dist legacy build（Node 无需 worker）→ getTextContent → items[].str + hasEOL。
 * fail-closed：坏 PDF 抛错；文本层为空 → 抛 needs-ocr（绝不静默返回空串）。
 */

import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

export class PdfError extends Error {
  readonly reason: string
  constructor(reason: string, message: string) {
    super(`[${reason}] ${message}`)
    this.name = 'PdfError'
    this.reason = reason
  }
}

const require_ = createRequire(import.meta.url)

async function loadPdfjs(): Promise<typeof import('pdfjs-dist/legacy/build/pdf.mjs')> {
  return import('pdfjs-dist/legacy/build/pdf.mjs')
}

/** standard_fonts 目录（RESEARCH 发现：不传会告警） */
function standardFontDataUrl(): string {
  const pkg = require_.resolve('pdfjs-dist/package.json')
  return join(dirname(pkg), 'standard_fonts') + '/'
}

export interface PdfTextResult {
  text: string
  pageCount: number
}

export async function extractPdfText(buffer: Buffer | Uint8Array): Promise<PdfTextResult> {
  const pdfjs = await loadPdfjs()
  let doc
  try {
    doc = await pdfjs.getDocument({
      data: new Uint8Array(buffer),
      useWorkerFetch: false,
      standardFontDataUrl: standardFontDataUrl(),
    }).promise
  } catch (err) {
    throw new PdfError('bad-pdf', `PDF 解析失败: ${(err as Error).message}`)
  }

  const parts: string[] = []
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i)
    const tc = await page.getTextContent()
    for (const item of tc.items) {
      if ('str' in item) {
        parts.push(item.str)
        if (item.hasEOL) parts.push('\n')
      }
    }
    parts.push('\n')
  }
  const text = parts.join('').trim()
  if (text === '') {
    // 有页面但无文本层：扫描件——明确报需 OCR，不静默返回空串（C2）
    throw new PdfError(
      'needs-ocr',
      `PDF ${doc.numPages} 页均无文本层（疑似扫描件），需 OCR 引擎处理`,
    )
  }
  return { text, pageCount: doc.numPages }
}
