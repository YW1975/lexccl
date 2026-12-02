/**
 * drafter/reviewer 回环协议（FR-6.2，迁移 RLL PASS/NEEDS_WORK 语义）。
 * 状态机：drafting → in-review → (needs-work → drafting)* → passed → consensus。
 * reviewer 的机械前置 = 核查门结果（S1-5 CiteCheckResult.blocked → 直接 NEEDS_WORK）。
 */

import type { CiteCheckResult } from '../../citation/gate/gate.ts'

export type LoopState = 'drafting' | 'in-review' | 'needs-work' | 'passed' | 'consensus'

export type LoopEvent =
  | { kind: 'submit-draft' }
  | { kind: 'review'; verdict: 'pass' | 'needs-work' }
  | { kind: 'fix' }
  | { kind: 'consensus' }

const LEGAL_TRANSITIONS: Record<LoopState, Partial<Record<LoopEvent['kind'], LoopState>>> = {
  drafting: { 'submit-draft': 'in-review' },
  'in-review': {}, // review 事件按 verdict 分流（见 step）
  'needs-work': { fix: 'drafting' },
  passed: { consensus: 'consensus' },
  consensus: {},
}

export class LoopError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'LoopError'
  }
}

export function step(state: LoopState, event: LoopEvent): LoopState {
  if (event.kind === 'review') {
    if (state !== 'in-review') {
      throw new LoopError(`review 事件仅在 in-review 态合法（当前 ${state}）`)
    }
    return event.verdict === 'pass' ? 'passed' : 'needs-work'
  }
  const next = LEGAL_TRANSITIONS[state][event.kind]
  if (!next) {
    throw new LoopError(`非法转移: ${state} + ${event.kind}（PASS 前不得 consensus；NEEDS_WORK 后必须 fix）`)
  }
  return next
}

/** reviewer 机械前置：核查门 blocked → 直接 needs-work（语义审查无需启动） */
export function mechanicalPrecheck(cite: CiteCheckResult): 'proceed' | 'needs-work' {
  return cite.blocked ? 'needs-work' : 'proceed'
}
