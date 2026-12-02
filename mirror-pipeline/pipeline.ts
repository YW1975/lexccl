/**
 * 同步管线编排（spec D3 六步）：拉取 → 拆条 → 元数据/hash → 版本化 → 增量 → fail-closed。
 * agent 会话内不做 git 写；--git-commit 由人工/CI 启用（R0 Q5 决议）。
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { FlkClient } from './flkClient.ts'
import { MirrorError } from './flkClient.ts'
import type { FulltextAcquirer } from './fulltext.ts'
import { diffMirrorState, type MirrorState } from './incremental.ts'
import { splitLaw } from './splitter.ts'
import type { SxxMap } from './sxxMap.ts'

export interface MirrorSyncOptions {
  client: FlkClient
  acquirer: FulltextAcquirer
  outDir: string
  laws: Array<{
    searchTitle: string
    lawSlug: string
    articleFilter?: readonly string[]
    /** 废止/修改法区间终点（flk 不提供，manifest 供） */
    effectiveTo?: string | null
  }>
  sxxMap?: SxxMap
  stateFile?: string
}

export interface MirrorSyncSummary {
  lawsSynced: number
  articlesWritten: number
  skippedUnchanged: number
}

function toFrontmatterYaml(fm: Record<string, unknown>): string {
  const lines = Object.entries(fm).map(([k, v]) => {
    if (v === null) return `${k}: null`
    if (typeof v === 'boolean' || typeof v === 'number') return `${k}: ${v}`
    return `${k}: ${String(v)}`
  })
  return `---\n${lines.join('\n')}\n---\n`
}

export async function runMirrorSync(opts: MirrorSyncOptions): Promise<MirrorSyncSummary> {
  const stateFile = opts.stateFile ?? join(opts.outDir, 'mirror-state.json')
  let prevState: MirrorState | null = null
  if (existsSync(stateFile)) {
    prevState = JSON.parse(readFileSync(stateFile, 'utf-8')) as MirrorState
  }

  let articlesWritten = 0
  let lawsSynced = 0
  let skippedUnchanged = 0
  const stateEntries: MirrorState['entries'] = []

  for (const law of opts.laws) {
    const rows = await opts.client.highSearch(law.searchTitle, 1, 10)
    const exact = rows.find(r => r.title === law.searchTitle) ?? rows[0]
    if (!exact) {
      throw new MirrorError('law-not-found', `检索无结果: ${law.searchTitle}（fail-closed）`)
    }
    stateEntries.push({ bbbs: exact.bbbs, sxx: exact.sxx, sxrq: exact.sxrq, title: exact.title })

    // 增量：与上次快照比对，未变更即跳过重拉
    const diff = diffMirrorState(prevState, [exact])
    if (prevState && diff.added.length === 0 && diff.changed.length === 0) {
      skippedUnchanged++
      continue
    }

    const details = await opts.client.flfgDetails(exact.bbbs)
    const fulltext = await opts.acquirer.acquire({ bbbs: exact.bbbs, title: exact.title })
    const splitOpts: Parameters<typeof splitLaw>[2] = {
      lawSlug: law.lawSlug,
      effectiveFrom: details.sxrq,
    }
    if (law.articleFilter) splitOpts.articleFilter = law.articleFilter
    if (law.effectiveTo !== undefined) splitOpts.effectiveTo = law.effectiveTo
    if (opts.sxxMap) splitOpts.sxxMap = opts.sxxMap
    const files = splitLaw(details, fulltext, splitOpts)

    for (const f of files) {
      const abs = join(opts.outDir, f.relPath)
      mkdirSync(dirname(abs), { recursive: true })
      writeFileSync(abs, toFrontmatterYaml(f.frontmatter) + f.body + '\n')
      articlesWritten++
    }
    lawsSynced++
  }

  // 合并快照：部分同步只更新本次的法，保留其余（防覆盖全量快照）——按 title 键，本次覆盖旧
  const mergedByTitle = new Map<string, MirrorState['entries'][number]>()
  for (const e of prevState?.entries ?? []) mergedByTitle.set(e.title, e)
  for (const e of stateEntries) mergedByTitle.set(e.title, e)
  const newState: MirrorState = {
    schema_version: 1,
    synced_at: new Date().toISOString().slice(0, 10),
    entries: [...mergedByTitle.values()].sort((a, b) => a.title.localeCompare(b.title)),
  }
  mkdirSync(dirname(stateFile), { recursive: true })
  writeFileSync(stateFile, JSON.stringify(newState, null, 2) + '\n')

  return { lawsSynced, articlesWritten, skippedUnchanged }
}
