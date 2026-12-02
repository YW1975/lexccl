import { cpSync, mkdtempSync, rmSync } from 'node:fs'
import { readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'
import { readAudit } from '../../../audit/log.ts'
import { confirmEdge } from '../confirm.ts'
import { loadEdges, saveEdges } from '../persist.ts'
import { mergeEdges } from '../merge.ts'

const HERE = dirname(fileURLToPath(import.meta.url))
const MINI_VAULT = join(HERE, '..', '..', '..', 'fixtures', 'mini-vault')

// C6：抽取→持久化→confirm→重抽→ADR-7 不被覆盖→审计
describe('C6 集成：边流水线端到端', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'lexccl-edge-int-'))
  afterAll(() => rmSync(tmp, { recursive: true, force: true }))

  it('confirm 后重抽 → confirmed 读回 byte-identical + 审计事件', () => {
    const vault = join(tmp, 'vault')
    cpSync(MINI_VAULT, vault, { recursive: true })
    const auditDir = join(tmp, 'audit')

    // 现有边（含 confirmed）
    // 幂等性（Lisa R5）：saveEdges(loadEdges) 不增边不改分片集
    const edges = loadEdges(vault)
    const originalCount = edges.length
    saveEdges(vault, edges)
    const reloaded = loadEdges(vault)
    expect(reloaded.length).toBe(originalCount)
    expect(new Set(reloaded.map(e => e.id)).size).toBe(reloaded.length) // 无重复 id
    const target = edges.find(e => e.state === 'confirmed')!
    expect(target).toBeDefined()

    // confirm 另一条 inferred
    const inferred = edges.find(e => e.state === 'inferred')!
    const confirmed = confirmEdge(inferred, {
      by: 'lawyer:test', at: '2026-07-07', auditDir, matterId: 'M-EVAL',
    })
    const nextEdges = edges.map(e => (e.id === confirmed.id ? confirmed : e))
    saveEdges(vault, nextEdges)

    // 快照 confirmed 边
    const beforeSnapshot = JSON.stringify(loadEdges(vault).find(e => e.id === confirmed.id))

    // 重抽同 id → merge → 不覆盖
    const reExtracted = [{ ...inferred, confidence: 'ambiguous' as const, evidence: { quote: '重抽引文', locator: 'X' } }]
    const { edges: merged } = mergeEdges(loadEdges(vault), reExtracted)
    saveEdges(vault, merged)

    const afterSnapshot = JSON.stringify(loadEdges(vault).find(e => e.id === confirmed.id))
    expect(afterSnapshot).toBe(beforeSnapshot) // ADR-7：confirmed 读回 byte-identical

    // 审计事件（confirmEdge 写）
    const trail = readAudit(auditDir, 'M-EVAL')
    expect(trail.some(e => e.kind === 'edge-confirm')).toBe(true)
  })
})
