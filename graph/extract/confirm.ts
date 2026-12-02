import { appendAudit } from '../../audit/log.ts'
import type { EdgeRecord } from '../../vault-schema/edge.ts'
import { assertTransition } from '../../vault-schema/stateMachine.ts'

export interface ConfirmOptions { by: string; at: string; auditDir?: string; matterId?: string }

function audit(opts: ConfirmOptions, kind: string, edge: EdgeRecord): void {
  if (!opts.auditDir) return
  // 同步写审计（Lisa C6：读取时必须已落盘，不能 fire-and-forget）
  appendAudit(opts.auditDir, opts.matterId ?? 'M-GRAPH', {
    actor: 'human', ts: opts.at, kind,
    basis: `${edge.id} ${edge.from}→${edge.to} rel=${edge.rel} by=${opts.by}`,
  })
}

export function confirmEdge(edge: EdgeRecord, opts: ConfirmOptions): EdgeRecord {
  assertTransition(edge, 'confirmed')
  const updated: EdgeRecord = { ...edge, state: 'confirmed', confirmed_by: opts.by, confirmed_at: opts.at }
  audit(opts, 'edge-confirm', updated)
  return updated
}

export function rejectEdge(edge: EdgeRecord, opts: ConfirmOptions): EdgeRecord {
  assertTransition(edge, 'rejected')
  const updated: EdgeRecord = { ...edge, state: 'rejected', confirmed_by: opts.by, confirmed_at: opts.at }
  audit(opts, 'edge-reject', updated)
  return updated
}
