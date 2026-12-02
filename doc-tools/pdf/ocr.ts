/**
 * 本地 OCR 可插拔接口（S2-3；NFR-3 数据不出域——仅本地引擎，零网络）。
 *
 * CommandOcrEngine 契约（自有契约，R2 研究轮声明）：
 *   spawn: <command> [...args, inputFilePath]
 *   stdout: JSON {"text": string}
 *   非零退出 / 坏 JSON / 引擎缺失 → fail-closed 抛 OcrError（NFR-8）
 * §127 cleanup：超时 → SIGTERM → 500ms → SIGKILL；ESRCH/EPERM 容错；
 * 绝不触碰 process.pid/ppid；单直接子进程无 descendant sweep。
 */

import { spawn } from 'node:child_process'

export class OcrError extends Error {
  readonly reason: string
  constructor(reason: string, message: string) {
    super(`[${reason}] ${message}`)
    this.name = 'OcrError'
    this.reason = reason
  }
}

export interface OcrEngine {
  /** 输入文件（pdf/图片）路径 → 识别文本；失败抛 OcrError */
  recognize(inputPath: string): Promise<string>
}

export interface CommandOcrOptions {
  command: string
  args?: string[]
  /** 超时 ms（默认 60s） */
  timeoutMs?: number
}

export class CommandOcrEngine implements OcrEngine {
  private readonly opts: Required<CommandOcrOptions>
  constructor(opts: CommandOcrOptions) {
    this.opts = { args: [], timeoutMs: 60_000, ...opts }
  }

  async recognize(inputPath: string): Promise<string> {
    const { command, args, timeoutMs } = this.opts
    return new Promise<string>((resolve, reject) => {
      let child
      try {
        child = spawn(command, [...args, inputPath], { stdio: ['ignore', 'pipe', 'pipe'] })
      } catch (err) {
        reject(new OcrError('engine-missing', `OCR 引擎启动失败: ${(err as Error).message}`))
        return
      }

      let stdout = ''
      let stderr = ''
      let settled = false
      let killTimer: ReturnType<typeof setTimeout> | null = null

      // §127：超时 SIGTERM → 500ms → SIGKILL（ESRCH/EPERM 容错）。
      // kill 链与 promise 结算解耦（Lisa R3）：finish() 不得清 killTimer——
      // 抗 SIGTERM 的引擎必须等到 SIGKILL；链只在进程真正退出（close）时清理。
      const timeout = setTimeout(() => {
        try {
          child.kill('SIGTERM')
        } catch { /* ESRCH/EPERM 容错 */ }
        killTimer = setTimeout(() => {
          try {
            child.kill('SIGKILL')
          } catch { /* 容错 */ }
        }, 500)
        finish(new OcrError('timeout', `OCR 超时（${timeoutMs}ms），已发送终止信号`))
      }, timeoutMs)

      const finish = (err: OcrError | null, text?: string): void => {
        if (settled) return
        settled = true
        clearTimeout(timeout) // 仅清首发超时；killTimer 留给 close 清（进程退出才是链终点）
        if (err) reject(err)
        else resolve(text!)
      }

      child.stdout.on('data', (d: Buffer) => (stdout += d.toString()))
      child.stderr.on('data', (d: Buffer) => (stderr += d.toString()))
      child.on('error', err =>
        finish(new OcrError('engine-missing', `OCR 引擎不可用: ${err.message}`)),
      )
      child.on('close', code => {
        if (killTimer) clearTimeout(killTimer) // 进程已退出，kill 链终止
        if (settled) return
        if (code !== 0) {
          finish(new OcrError('engine-failed', `OCR 引擎退出码 ${code}: ${stderr.slice(0, 200)}`))
          return
        }
        try {
          const parsed = JSON.parse(stdout) as { text?: unknown }
          if (typeof parsed.text !== 'string') {
            finish(new OcrError('bad-output', 'OCR 输出缺少 text 字段（契约违规）'))
            return
          }
          finish(null, parsed.text)
        } catch {
          finish(new OcrError('bad-output', `OCR 输出非法 JSON: ${stdout.slice(0, 120)}`))
        }
      })
    })
  }
}
