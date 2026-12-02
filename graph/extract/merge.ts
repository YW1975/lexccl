import type { EdgeRecord } from '../../vault-schema/edge.ts'

export interface MergeResult {
  edges: EdgeRecord[]
  stats: { preserved: number; updated: number; added: number; discarded: number }
}

const MANUAL_STATES = new Set(['confirmed', 'rejected'])

export function mergeEdges(existing: EdgeRecord[], reExtracted: EdgeRecord[]): MergeResult {
  const byId = new Map(existing.map(e => [e.id, e]))
  let preserved = 0, updated = 0, added = 0, discarded = 0

  for (const re of reExtracted) {
    const ex = byId.get(re.id)
    if (!ex) {
      byId.set(re.id, re)
      added++
    } else if (MANUAL_STATES.has(ex.state)) {
      // ADR-7 wholesale：confirmed/rejected 整条保留，重抽丢弃
      discarded++
    } else {
      // inferred 可被重抽替换
      byId.set(re.id, re)
      updated++
    }
  }
  // 统计 existing 中 manual 边（保留计数——未被任何重抽触碰的也算保留）
  for (const ex of existing) {
    if (MANUAL_STATES.has(ex.state) && reExtracted.some(re => re.id === ex.id)) preserved++
  }
  return {
    edges: [...byId.values()].sort((a, b) => a.id.localeCompare(b.id)),
    stats: { preserved, updated, added, discarded },
  }
}
