/**
 * 增量检测（spec D3.5）：官方列表快照（bbbs+sxx+sxrq）与 mirror-state.json diff，
 * 只重拉变更法源。
 */

import type { FlkSearchRow } from './flkClient.ts'

export interface MirrorStateEntry {
  bbbs: string
  sxx: number
  sxrq: string
  title: string
}

export interface MirrorState {
  schema_version: 1
  synced_at: string
  entries: MirrorStateEntry[]
}

export interface DiffResult {
  /** 新出现的 bbbs */
  added: string[]
  /** sxx 或 sxrq 变化的 bbbs */
  changed: string[]
  /** 官方列表不再出现的 bbbs */
  removed: string[]
}

export function diffMirrorState(prev: MirrorState | null, current: FlkSearchRow[]): DiffResult {
  const prevMap = new Map((prev?.entries ?? []).map(e => [e.bbbs, e]))
  const added: string[] = []
  const changed: string[] = []
  const seen = new Set<string>()

  for (const row of current) {
    seen.add(row.bbbs)
    const old = prevMap.get(row.bbbs)
    if (!old) {
      added.push(row.bbbs)
    } else if (old.sxx !== row.sxx || old.sxrq !== row.sxrq) {
      changed.push(row.bbbs)
    }
  }
  const removed = [...prevMap.keys()].filter(b => !seen.has(b))
  return { added, changed, removed }
}
