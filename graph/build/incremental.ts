/**
 * 增量构建（S3-2，R0-Q5）：hash 检测变更文件，仅重解析变更/新增文件，
 * 复用 cache（上一轮持久化解析结果）中未变文件，再走同一 assembleGraph（结果与全量一致）。
 */

import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { assembleGraph, nodeFiles, parseFile, type GraphJson, type ParsedNode } from './compile.ts'

export interface IncrementalCache {
  /** path → { contentHash, parsed } */
  byPath: Map<string, ParsedNode>
}

export interface IncrementalStats {
  /** 本次重解析（变更/新增）文件数 */
  reparsed: number
  /** 命中缓存（未变）文件数 */
  reused: number
}

/**
 * 增量构建：以 cache（上一轮持久化解析结果）为 baseline，hash 未变文件复用缓存跳过解析，
 * 仅变更/新增文件重解析，再走同一 assembleGraph（结果与全量一致）。
 * stats（可选）回填重解析/复用计数，供断言"未变时零重解析"。
 */
export function buildGraphIncremental(
  vaultDir: string,
  _prev: GraphJson | null,
  cache?: IncrementalCache,
  stats?: IncrementalStats,
): GraphJson {
  const parsedByPath = new Map<string, ParsedNode>()
  const prevCache = cache?.byPath ?? new Map<string, ParsedNode>()
  let reparsed = 0
  let reused = 0

  for (const path of nodeFiles(vaultDir)) {
    const raw = readFileSync(path, 'utf-8')
    const hash = createHash('sha256').update(raw).digest('hex')
    const cached = prevCache.get(path)
    if (cached && cached.contentHash === hash) {
      parsedByPath.set(path, cached) // 未变：复用（跳过 parseNodeMarkdown + schema）
      reused++
    } else {
      const p = parseFile(path)
      if (p) {
        parsedByPath.set(path, p)
        reparsed++
      }
    }
  }
  if (cache) cache.byPath = parsedByPath // 更新缓存供下次
  if (stats) {
    stats.reparsed = reparsed
    stats.reused = reused
  }
  return assembleGraph(vaultDir, parsedByPath)
}

/** 构建初始缓存（全量解析，供首次增量 baseline） */
export function buildCache(vaultDir: string): IncrementalCache {
  const byPath = new Map<string, ParsedNode>()
  for (const path of nodeFiles(vaultDir)) {
    const p = parseFile(path)
    if (p) byPath.set(path, p)
  }
  return { byPath }
}

/** 持久化缓存到磁盘（path→ParsedNode JSON），供跨进程增量 baseline */
export function saveCache(cachePath: string, cache: IncrementalCache): void {
  const obj: Record<string, ParsedNode> = {}
  for (const [k, v] of cache.byPath) obj[k] = v
  writeFileSync(cachePath, JSON.stringify(obj))
}

/** 读持久化缓存（不存在→null，触发全量 baseline） */
export function loadCache(cachePath: string): IncrementalCache | null {
  if (!existsSync(cachePath)) return null
  const obj = JSON.parse(readFileSync(cachePath, 'utf-8')) as Record<string, ParsedNode>
  return { byPath: new Map(Object.entries(obj)) }
}
