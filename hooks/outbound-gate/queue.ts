/**
 * 审批闸队列（FR-6.1 owner-only；sensitivity=high 双人审）。
 * park → <queueDir>/<id>.json；状态机 pending → approved | rejected（终态不可再变）。
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export interface ParkedAction {
  id: string
  matterId: string
  sensitivity: 'low' | 'medium' | 'high'
  description: string
  action: { tool: string; command?: string }
  status: 'pending' | 'approved' | 'rejected'
  /** 已裁决的 approver 列表（high 需两名不同 approver） */
  approvals: string[]
  createdAt: string
  decidedAt?: string
}

export class GateError extends Error {
  readonly reason: string
  constructor(reason: string, message: string) {
    super(`[${reason}] ${message}`)
    this.name = 'GateError'
    this.reason = reason
  }
}

export interface GateOptions {
  queueDir: string
  /** 授权 approver 名单（owner-only） */
  approvers: readonly string[]
}

/** id 白名单（fail-closed）：路径穿越/分隔符/空值一律拒绝（Lisa R2 安全修复） */
const ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/

function assertSafeId(id: string): void {
  if (!ID_RE.test(id)) {
    throw new GateError('bad-id', `非法队列 id "${id}"（仅允许字母数字/-/_，防路径穿越）`)
  }
}

function pathOf(opts: GateOptions, id: string): string {
  assertSafeId(id)
  return join(opts.queueDir, `${id}.json`)
}

function save(opts: GateOptions, a: ParkedAction): void {
  mkdirSync(opts.queueDir, { recursive: true })
  writeFileSync(pathOf(opts, a.id), JSON.stringify(a, null, 2) + '\n')
}

export function load(opts: GateOptions, id: string): ParkedAction {
  const p = pathOf(opts, id)
  if (!existsSync(p)) throw new GateError('not-found', `待审动作不存在: ${id}`)
  return JSON.parse(readFileSync(p, 'utf-8')) as ParkedAction
}

export function listQueue(opts: GateOptions): ParkedAction[] {
  if (!existsSync(opts.queueDir)) return []
  return readdirSync(opts.queueDir)
    .filter(f => f.endsWith('.json'))
    .map(f => JSON.parse(readFileSync(join(opts.queueDir, f), 'utf-8')) as ParkedAction)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
}

export function park(
  opts: GateOptions,
  input: Omit<ParkedAction, 'status' | 'approvals' | 'decidedAt'>,
): ParkedAction {
  assertSafeId(input.id)
  const a: ParkedAction = { ...input, status: 'pending', approvals: [] }
  save(opts, a)
  return a
}

/** 审批：owner-only + high 双人审（两名不同 approver）+ 终态不可再裁 */
export function approve(opts: GateOptions, id: string, approver: string, at: string): ParkedAction {
  if (!opts.approvers.includes(approver)) {
    throw new GateError('unauthorized', `审批人 ${approver} 不在授权名单（owner-only）`)
  }
  const a = load(opts, id)
  if (a.status !== 'pending') {
    throw new GateError('already-decided', `动作 ${id} 已为终态 ${a.status}，不可再裁决`)
  }
  if (a.approvals.includes(approver)) {
    throw new GateError('duplicate-approver', `审批人 ${approver} 已裁决过（high 双人审需两名不同审批人）`)
  }
  a.approvals.push(approver)
  const need = a.sensitivity === 'high' ? 2 : 1
  if (a.approvals.length >= need) {
    a.status = 'approved'
    a.decidedAt = at
  }
  save(opts, a)
  return a
}

export function reject(opts: GateOptions, id: string, approver: string, at: string): ParkedAction {
  if (!opts.approvers.includes(approver)) {
    throw new GateError('unauthorized', `审批人 ${approver} 不在授权名单（owner-only）`)
  }
  const a = load(opts, id)
  if (a.status !== 'pending') {
    throw new GateError('already-decided', `动作 ${id} 已为终态 ${a.status}`)
  }
  a.status = 'rejected'
  a.decidedAt = at
  save(opts, a)
  return a
}
