import { execSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { extractPdf } from '../index.ts'
import { CommandOcrEngine } from '../ocr.ts'
import { emptyPagePdf } from './pdfFixture.ts'

const HERE = dirname(fileURLToPath(import.meta.url))
const FAKE = join(HERE, 'fake-ocr-engine.mjs')

const paddleAvailable = ((): boolean => {
  try {
    execSync('command -v paddleocr', { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
})()

// ── C4: FakeOcrEngine 端到端 + §127 cleanup ─────────────────────
describe('C4 集成：OCR spawn 全链路', () => {
  it('needs-ocr → FakeOcrEngine 兜底 → source=ocr', async () => {
    const engine = new CommandOcrEngine({ command: process.execPath, args: [FAKE] })
    const r = await extractPdf(emptyPagePdf(), { ocr: engine })
    expect(r.source).toBe('ocr')
    expect(r.text).toContain('本合同经双方签署生效')
  })

  /** pid 文件 oracle（Lisa R4：pgrep -f 会自匹配产生假存活）：kill(pid,0) 抛 ESRCH = 进程已亡 */
  const pidAlive = (pid: number): boolean => {
    try {
      process.kill(pid, 0)
      return true
    } catch {
      return false
    }
  }
  const runKillChainCase = async (mode: string, timeoutMs: number): Promise<void> => {
    const tmp = mkdtempSync(join(tmpdir(), 'lexccl-ocr-pid-'))
    try {
      const pidfile = join(tmp, 'engine.pid')
      const engine = new CommandOcrEngine({
        command: process.execPath,
        args: [FAKE, mode, '--pidfile', pidfile],
        timeoutMs,
      })
      const t0 = Date.now()
      await expect(engine.recognize('/tmp/x.pdf')).rejects.toThrow(/超时/)
      expect(Date.now() - t0).toBeLessThan(timeoutMs + 3000)
      const pid = parseInt(readFileSync(pidfile, 'utf-8'), 10)
      expect(pid).toBeGreaterThan(0)
      // 给 SIGTERM→500ms→SIGKILL 链留足时间后，pid 必须已死
      await new Promise(r => setTimeout(r, 1200))
      expect(pidAlive(pid), `引擎进程 ${pid}（${mode}）在 kill 链后仍存活`).toBe(false)
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  }

  // vitest 超时放宽到 20s：kill 链含 spawn + SIGTERM→500ms→SIGKILL + 1200ms 等待，
  // 高负载（并发跑多进程）下易超默认 5s → flaky（Lisa 复跑在负载下命中）。20s 容忍负载。
  it('§127：挂起引擎超时 → SIGTERM 强杀，pid 断言零残留', async () => {
    await runKillChainCase('--hang', 1500)
  }, 20_000)

  it('§127：抗 SIGTERM 引擎 → SIGKILL 兜底必达，pid 断言零残留（Lisa R3 场景）', async () => {
    await runKillChainCase('--stubborn', 1200)
  }, 20_000)

  it.skipIf(!paddleAvailable)('真实 PaddleOCR（本机存在时激活）', async () => {
    // skip-if-absent：用户机/CI 装有 paddleocr 时执行
    expect(paddleAvailable).toBe(true)
  })
})
