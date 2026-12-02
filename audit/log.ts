/**
 * 审计日志（FR-6.3）：JSONL append-only。
 * 每行含 actor（human/agent）/ts/kind/basis（依据）——"每个结论可回答依据是什么"。
 */

import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

export interface AuditEvent {
  actor: 'human' | 'agent'
  /** ISO-8601 */
  ts: string
  /** 事件类型：cite-check | outbound-park | outbound-approve | outbound-reject | edge-confirm | … */
  kind: string
  /** 依据（法条版本/文件/命令输出等溯源信息） */
  basis: string
  detail?: Record<string, unknown>
}

export function auditLogPath(auditDir: string, matterId: string): string {
  return join(auditDir, matterId, 'log.jsonl')
}

export function appendAudit(auditDir: string, matterId: string, event: AuditEvent): void {
  if (!event.actor || !event.ts || !event.kind || !event.basis) {
    throw new Error('审计事件缺必填字段（actor/ts/kind/basis）——拒绝写入不完整审计')
  }
  const p = auditLogPath(auditDir, matterId)
  mkdirSync(dirname(p), { recursive: true })
  appendFileSync(p, JSON.stringify(event) + '\n') // 仅追加（append-only）
}

export function readAudit(auditDir: string, matterId: string): AuditEvent[] {
  const p = auditLogPath(auditDir, matterId)
  if (!existsSync(p)) return []
  return readFileSync(p, 'utf-8')
    .split('\n')
    .filter(l => l.trim() !== '')
    .map(l => JSON.parse(l) as AuditEvent)
}
