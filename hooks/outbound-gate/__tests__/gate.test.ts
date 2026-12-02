import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { appendAudit, auditLogPath, readAudit } from '../../../audit/log.ts'
import type { CiteCheckResult } from '../../../citation/gate/gate.ts'
import { isOutboundAction } from '../detect.ts'
import { LoopError, mechanicalPrecheck, step, type LoopState } from '../loopback.ts'
import { approve, GateError, park, reject, type GateOptions } from '../queue.ts'

const tmp = mkdtempSync(join(tmpdir(), 'lexccl-gate-'))
afterAll(() => rmSync(tmp, { recursive: true, force: true }))

// ── C1: 对外动作识别矩阵 ─────────────────────────────────────────
describe('C1 outbound 识别', () => {
  it('对外类 → true', () => {
    expect(isOutboundAction({ tool: 'SendEmail' })).toBe(true)
    expect(isOutboundAction({ tool: 'Bash', command: 'curl -X POST https://x.com' })).toBe(true)
    expect(isOutboundAction({ tool: 'Bash', command: 'git push origin main' })).toBe(true)
    expect(isOutboundAction({ tool: 'Bash', command: 'scp draft.docx a@b:/tmp' })).toBe(true)
  })
  it('本地类 → false', () => {
    expect(isOutboundAction({ tool: 'Read' })).toBe(false)
    expect(isOutboundAction({ tool: 'Write' })).toBe(false)
    expect(isOutboundAction({ tool: 'Bash', command: 'lexctl vault check --dir v' })).toBe(false)
    expect(isOutboundAction({ tool: 'Bash', command: 'git status' })).toBe(false)
  })
  it('未知 fail-closed → true', () => {
    expect(isOutboundAction({ tool: 'MysteryTool' })).toBe(true)
    expect(isOutboundAction({ tool: 'Bash', command: 'some-unknown-binary --flag' })).toBe(true)
    expect(isOutboundAction({ tool: 'Bash' })).toBe(true)
  })
})

// ── C2: park/approve 状态机 ──────────────────────────────────────
describe('C2 审批状态机', () => {
  const opts: GateOptions = { queueDir: join(tmp, 'q1'), approvers: ['lawyer:zhang', 'lawyer:li'] }
  const mk = (id: string, sensitivity: 'medium' | 'high') =>
    park(opts, {
      id, matterId: 'M-2026-0142', sensitivity,
      description: '发送审查意见给对方律师',
      action: { tool: 'SendEmail' },
      createdAt: '2026-07-07T00:00:00Z',
    })

  it('medium：单人 approve 即放行', () => {
    mk('a1', 'medium')
    const a = approve(opts, 'a1', 'lawyer:zhang', '2026-07-07T01:00:00Z')
    expect(a.status).toBe('approved')
  })
  it('high：双人審——一人后仍 pending，同人二审拒绝，二人后放行', () => {
    mk('a2', 'high')
    expect(approve(opts, 'a2', 'lawyer:zhang', 't1').status).toBe('pending')
    expect(() => approve(opts, 'a2', 'lawyer:zhang', 't2')).toThrow(GateError)
    expect(approve(opts, 'a2', 'lawyer:li', 't3').status).toBe('approved')
  })
  it('owner-only：未授权人 → unauthorized；终态不可再裁', () => {
    mk('a3', 'medium')
    expect(() => approve(opts, 'a3', 'intruder', 't')).toThrow(/owner-only|授权名单/)
    reject(opts, 'a3', 'lawyer:li', 't')
    expect(() => approve(opts, 'a3', 'lawyer:zhang', 't')).toThrow(/终态/)
  })
})

// ── C2b: id 路径穿越（Lisa R2 安全修复回归）──────────────────────
describe('C2b 队列 id fail-closed', () => {
  const opts: GateOptions = { queueDir: join(tmp, 'q-sec'), approvers: ['lawyer:zhang'] }
  it.each(['../escaped', 'a/b', 'a\\b', '..', '.hidden', '', 'x'.repeat(80)])(
    '非法 id 拒绝: %s',
    bad => {
      expect(() =>
        park(opts, {
          id: bad, matterId: 'M-2026-0142', sensitivity: 'medium',
          description: 'x', action: { tool: 'SendEmail' }, createdAt: 't0',
        }),
      ).toThrow(/非法队列 id|bad-id/)
      expect(() => approve(opts, bad, 'lawyer:zhang', 't')).toThrow(/非法队列 id|bad-id/)
    },
  )
})

// ── C3: 审计 append-only ─────────────────────────────────────────
describe('C3 审计 JSONL', () => {
  const auditDir = join(tmp, 'audit')
  it('追加不改写：两次写→两行且首行字节不变；含四要素', () => {
    appendAudit(auditDir, 'M-2026-0142', {
      actor: 'agent', ts: '2026-07-07T00:00:00Z', kind: 'cite-check',
      basis: 'minfadian-577@2021-01-01 命中',
    })
    const firstLine = readFileSync(auditLogPath(auditDir, 'M-2026-0142'), 'utf-8').split('\n')[0]!
    appendAudit(auditDir, 'M-2026-0142', {
      actor: 'human', ts: '2026-07-07T01:00:00Z', kind: 'outbound-approve',
      basis: '审批人 lawyer:zhang 放行 a1',
    })
    const lines = readAudit(auditDir, 'M-2026-0142')
    expect(lines.length).toBe(2)
    expect(readFileSync(auditLogPath(auditDir, 'M-2026-0142'), 'utf-8').split('\n')[0]).toBe(firstLine)
    expect(lines[0]!.actor).toBe('agent')
    expect(lines[1]!.actor).toBe('human')
  })
  it('缺必填字段 → 拒绝写入', () => {
    expect(() =>
      appendAudit(auditDir, 'M-2026-0142', { actor: 'agent', ts: '', kind: 'x', basis: 'y' }),
    ).toThrow(/必填/)
  })
})

// ── C4: 回环状态机 ───────────────────────────────────────────────
describe('C4 drafter/reviewer 回环（FR-6.2）', () => {
  it('一轮 NEEDS_WORK 回环合法路径', () => {
    let s: LoopState = 'drafting'
    s = step(s, { kind: 'submit-draft' })
    s = step(s, { kind: 'review', verdict: 'needs-work' })
    s = step(s, { kind: 'fix' })
    s = step(s, { kind: 'submit-draft' })
    s = step(s, { kind: 'review', verdict: 'pass' })
    s = step(s, { kind: 'consensus' })
    expect(s).toBe('consensus')
  })
  it('PASS 前 consensus 非法；needs-work 后跳过 fix 非法', () => {
    expect(() => step('in-review', { kind: 'consensus' })).toThrow(LoopError)
    expect(() => step('needs-work', { kind: 'submit-draft' })).toThrow(LoopError)
  })
  it('机械前置：核查门 blocked → needs-work', () => {
    const blocked = { blocked: true, violations: [], stats: { citations: 1, hits: 0, external: 1, tierBCreated: 0 }, tierBCreated: [] } as CiteCheckResult
    const clean = { ...blocked, blocked: false }
    expect(mechanicalPrecheck(blocked)).toBe('needs-work')
    expect(mechanicalPrecheck(clean)).toBe('proceed')
  })
})
