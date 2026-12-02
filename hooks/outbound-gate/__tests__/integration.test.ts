import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { appendAudit, readAudit } from '../../../audit/log.ts'
import { isOutboundAction } from '../detect.ts'
import { approve, park, type GateOptions } from '../queue.ts'

// C5：outbound→park→audit→双人审→放行→audit（全链回放）
describe('C5 集成：审批闸全链', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'lexccl-gate-int-'))
  afterAll(() => rmSync(tmp, { recursive: true, force: true }))

  it('high 敏感动作全链审计可回放', () => {
    const opts: GateOptions = { queueDir: join(tmp, 'queue'), approvers: ['lawyer:zhang', 'lawyer:li'] }
    const auditDir = join(tmp, 'audit')
    const M = 'M-2026-0142'
    const action = { tool: 'Bash', command: 'curl -X POST https://opposing-counsel.example/upload' }

    // 1) 识别 → park + audit
    expect(isOutboundAction(action)).toBe(true)
    park(opts, { id: 'ob-1', matterId: M, sensitivity: 'high', description: '外发审查意见', action, createdAt: 't0' })
    appendAudit(auditDir, M, { actor: 'agent', ts: 't0', kind: 'outbound-park', basis: 'ob-1: curl 外呼识别为对外动作' })
    // 2) 双人审 + audit
    approve(opts, 'ob-1', 'lawyer:zhang', 't1')
    appendAudit(auditDir, M, { actor: 'human', ts: 't1', kind: 'outbound-approve', basis: 'ob-1 第一审 lawyer:zhang' })
    const done = approve(opts, 'ob-1', 'lawyer:li', 't2')
    appendAudit(auditDir, M, { actor: 'human', ts: 't2', kind: 'outbound-approve', basis: 'ob-1 第二审 lawyer:li → 放行' })

    expect(done.status).toBe('approved')
    expect(done.approvals).toEqual(['lawyer:zhang', 'lawyer:li'])
    // 3) 审计回放核对
    const trail = readAudit(auditDir, M)
    expect(trail.map(e => e.kind)).toEqual(['outbound-park', 'outbound-approve', 'outbound-approve'])
    expect(trail.map(e => e.actor)).toEqual(['agent', 'human', 'human'])
  })
})
