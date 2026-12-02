/**
 * 边状态机（FR-2.3）：inferred → (confirmed | rejected)；任何 state → stale。
 * 合法转移仅 5 条；同态（a→a）不是转移（Lisa R1 确认口径）；
 * stale 是终态（版本变更触发后须由重抽取产生新 inferred 边，不原地复活）。
 * 重建不得覆盖 confirmed/rejected 的 merge 策略属 S3-1/S3-2，不在此实现。
 */

import type { EdgeRecord } from './edge.ts'
import { EDGE_STATES } from './edge.ts'

export type EdgeState = (typeof EDGE_STATES)[number]

const LEGAL_TRANSITIONS: ReadonlySet<string> = new Set([
  'inferred→confirmed',
  'inferred→rejected',
  'inferred→stale',
  'confirmed→stale',
  'rejected→stale',
])

export function isLegalTransition(from: EdgeState, to: EdgeState): boolean {
  return LEGAL_TRANSITIONS.has(`${from}→${to}`)
}

/** 校验一次状态变更；非法转移抛错（含转移对，便于审计日志引用） */
export function assertTransition(edge: EdgeRecord, to: EdgeState): void {
  if (!isLegalTransition(edge.state, to)) {
    throw new Error(
      `非法状态转移: ${edge.id} ${edge.state}→${to}（合法：inferred→confirmed|rejected，任意→stale，同态非转移）`,
    )
  }
}
