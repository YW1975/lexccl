/**
 * PDF 提取入口（S2-3）：文本层直取；无文本层且配置了 OCR 引擎 → OCR 兜底。
 */

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { extractPdfText, PdfError } from './extract.ts'
import type { OcrEngine } from './ocr.ts'

export interface ExtractPdfResult {
  text: string
  source: 'text-layer' | 'ocr'
  pageCount?: number
}

export async function extractPdf(
  buffer: Buffer,
  opts: { ocr?: OcrEngine } = {},
): Promise<ExtractPdfResult> {
  try {
    const r = await extractPdfText(buffer)
    return { text: r.text, source: 'text-layer', pageCount: r.pageCount }
  } catch (err) {
    if (err instanceof PdfError && err.reason === 'needs-ocr' && opts.ocr) {
      // OCR 兜底：临时文件交给本地引擎（§127：try/finally 清理）
      const tmp = mkdtempSync(join(tmpdir(), 'lexccl-ocr-'))
      try {
        const p = join(tmp, 'input.pdf')
        writeFileSync(p, buffer)
        const text = await opts.ocr.recognize(p)
        return { text, source: 'ocr' }
      } finally {
        rmSync(tmp, { recursive: true, force: true })
      }
    }
    throw err
  }
}

export { extractPdfText, PdfError } from './extract.ts'
export { CommandOcrEngine, OcrError, type OcrEngine } from './ocr.ts'
