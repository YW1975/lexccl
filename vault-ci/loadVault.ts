/**
 * vault 加载器：遍历 tier-a/tier-b .md + edges/*.jsonl。
 * 宽容加载：单文件解析/校验失败记入诊断（check=schema/load），不中断——
 * CI 要一次报出全量问题，而非首错即停。
 */

import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { EdgeRecordSchema, type EdgeRecord } from '../vault-schema/edge.ts'
import { parseNodeMarkdown } from '../vault-schema/frontmatter.ts'
import { NodeFrontmatterSchema, type NodeFrontmatter } from '../vault-schema/node.ts'

export type Severity = 'error' | 'warning'

export interface Diagnostic {
  severity: Severity
  /** 检查项标识，如 'schema' | 'dead-link' | 'hash-mismatch' | … */
  check: string
  /** vault 相对路径（edges 为 分片:行号） */
  file: string
  message: string
}

export interface LoadedNode {
  frontmatter: NodeFrontmatter
  body: string
  relPath: string
}

export interface LoadedVault {
  nodes: LoadedNode[]
  edges: EdgeRecord[]
  /** 加载期诊断（schema 失败/JSON 坏行等，全部 error） */
  loadDiagnostics: Diagnostic[]
}

function listFiles(dir: string, ext: string): string[] {
  try {
    return readdirSync(dir, { recursive: true, encoding: 'utf-8' })
      .filter(f => f.endsWith(ext))
      .map(f => join(dir, f))
  } catch {
    return [] // 目录不存在（如无 tier-b）非错误
  }
}

export function loadVault(vaultDir: string): LoadedVault {
  const nodes: LoadedNode[] = []
  const edges: EdgeRecord[] = []
  const loadDiagnostics: Diagnostic[] = []
  const rel = (abs: string): string => abs.slice(vaultDir.length + 1)

  for (const tier of ['tier-a', 'tier-b']) {
    for (const f of listFiles(join(vaultDir, tier), '.md')) {
      try {
        const { frontmatter, body } = parseNodeMarkdown(readFileSync(f, 'utf-8'))
        const parsed = NodeFrontmatterSchema.safeParse(frontmatter)
        if (!parsed.success) {
          for (const issue of parsed.error.issues) {
            loadDiagnostics.push({
              severity: 'error',
              check: 'schema',
              file: rel(f),
              message: `字段 ${issue.path.join('.') || '(root)'}: ${issue.message}`,
            })
          }
          continue
        }
        nodes.push({ frontmatter: parsed.data, body, relPath: rel(f) })
      } catch (err) {
        loadDiagnostics.push({
          severity: 'error',
          check: 'schema',
          file: rel(f),
          message: (err as Error).message,
        })
      }
    }
  }

  for (const f of listFiles(join(vaultDir, 'edges'), '.jsonl')) {
    const lines = readFileSync(f, 'utf-8').split('\n')
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!.trim()
      if (line === '') continue
      try {
        const raw: unknown = JSON.parse(line)
        const parsed = EdgeRecordSchema.safeParse(raw)
        if (!parsed.success) {
          loadDiagnostics.push({
            severity: 'error',
            check: 'schema',
            file: `${rel(f)}:${i + 1}`,
            message: parsed.error.issues.map(e => `${e.path.join('.')}: ${e.message}`).join('; '),
          })
          continue
        }
        edges.push(parsed.data)
      } catch {
        loadDiagnostics.push({
          severity: 'error',
          check: 'schema',
          file: `${rel(f)}:${i + 1}`,
          message: '非法 JSON 行',
        })
      }
    }
  }

  return { nodes, edges, loadDiagnostics }
}
