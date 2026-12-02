import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { extractPdfText, PdfError } from '../extract.ts'
import { CommandOcrEngine, OcrError } from '../ocr.ts'
import { emptyPagePdf, minimalTextPdf } from './pdfFixture.ts'

const HERE = dirname(fileURLToPath(import.meta.url))
const FAKE = join(HERE, 'fake-ocr-engine.mjs')

// ── C1: 文本层 golden ────────────────────────────────────────────
describe('C1 文本层提取', () => {
  it('最小 PDF → 全文提取（RESEARCH 实证结构）', async () => {
    const r = await extractPdfText(minimalTextPdf('Hello LexCCL Article 577'))
    expect(r.text).toBe('Hello LexCCL Article 577')
    expect(r.pageCount).toBe(1)
  })
})

// ── C2: fail-closed ──────────────────────────────────────────────
describe('C2 fail-closed', () => {
  it('坏 PDF → PdfError(bad-pdf)', async () => {
    await expect(extractPdfText(Buffer.from('not a pdf'))).rejects.toThrow(PdfError)
  })
  it('空文件 → 抛错', async () => {
    await expect(extractPdfText(Buffer.alloc(0))).rejects.toThrow()
  })
  it('无文本层 → needs-ocr（不返回空串）', async () => {
    await expect(extractPdfText(emptyPagePdf())).rejects.toThrow(/needs-ocr|OCR/)
  })
})

// ── C3: OCR 接口契约 ─────────────────────────────────────────────
describe('C3 OCR 契约 fail-closed', () => {
  it('引擎命令缺失 → OcrError(engine-missing)', async () => {
    const e = new CommandOcrEngine({ command: '/nonexistent/ocr-engine-xyz' })
    await expect(e.recognize('/tmp/x.pdf')).rejects.toThrow(OcrError)
  })
  it('非零退出 → engine-failed（含 stderr 摘要）', async () => {
    const e = new CommandOcrEngine({ command: process.execPath, args: [FAKE, '--fail'] })
    await expect(e.recognize('/tmp/x.pdf')).rejects.toThrow(/退出码 3/)
  })
  it('坏 JSON 输出 → bad-output', async () => {
    const e = new CommandOcrEngine({ command: process.execPath, args: [FAKE, '--garbage'] })
    await expect(e.recognize('/tmp/x.pdf')).rejects.toThrow(/非法 JSON/)
  })
  it('合法输出 → 文本返回', async () => {
    const e = new CommandOcrEngine({ command: process.execPath, args: [FAKE] })
    await expect(e.recognize('/tmp/x.pdf')).resolves.toContain('本合同经双方签署生效')
  })
})
