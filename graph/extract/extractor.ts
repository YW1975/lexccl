import { createHash } from 'node:crypto'
import { extractCitations } from '../../citation/extractor/extractor.ts'
import { parseChineseNumeral } from '../../vault-schema/chineseNumeral.ts'
import type { EdgeRecord } from '../../vault-schema/edge.ts'

export interface ExtractInput { fromId: string; body: string; baseDate: string }
export interface EdgeExtractor { extract(input: ExtractInput): EdgeRecord[] }

export function deriveEdgeId(from: string, to: string, rel: string): string {
  const h = createHash('sha1').update(`${from}|${to}|${rel}`).digest('hex')
  return `e-${h.slice(0, 12)}`
}

/** 引证 kind → 边 rel */
function relOf(kind: string): EdgeRecord['rel'] {
  if (kind === 'judicial-interpretation') return 'interprets'
  return 'cites'
}

/** 从节点 id 解析本法 slug + 版本：minfadian-509@2021-01-01 → {slug:minfadian, version:2021-01-01} */
function parseFrom(fromId: string): { lawSlug: string; version: string } {
  const at = fromId.indexOf('@')
  const idPart = at >= 0 ? fromId.slice(0, at) : fromId
  const version = at >= 0 ? fromId.slice(at + 1) : ''
  const lawSlug = idPart.replace(/-\d+$/, '')
  return { lawSlug, version }
}

const INTRALAW_RE = /本法第([一二三四五六七八九十百千零两]+)条/g

export class RuleExtractor implements EdgeExtractor {
  extract(input: ExtractInput): EdgeRecord[] {
    const edges: EdgeRecord[] = []
    const seen = new Set<string>()
    const push = (to: string, rel: EdgeRecord['rel'], quote: string, locator: string): void => {
      if (to === input.fromId) return // 自引用跳过
      const id = deriveEdgeId(input.fromId, to, rel)
      if (seen.has(id)) return
      seen.add(id)
      edges.push({
        id, from: input.fromId, to, rel, state: 'inferred', confidence: 'extracted',
        evidence: { quote, locator }, created_by: 'rule-extract@v1', valid_from: input.baseDate, valid_to: null,
      } as EdgeRecord)
    }

    // ① 《法名》跨法引证（S3-1 原契约：to 用现行版本约定 @2021-01-01）
    for (const c of extractCitations(input.body)) {
      if (!c.normalized_slug) continue
      push(`${c.normalized_slug}@2021-01-01`, relOf(c.kind), c.raw, '正文引证')
    }

    // ② 本法第X条 同法内引用：to = 本法 slug + 条号 @ 同版本（来源节点版本）
    const { lawSlug, version } = parseFrom(input.fromId)
    if (lawSlug && version) {
      for (const m of input.body.matchAll(INTRALAW_RE)) {
        const num = parseChineseNumeral(m[1]!)
        if (num === null) continue
        push(`${lawSlug}-${num}@${version}`, 'cites', `本法第${m[1]}条`, '同法内引')
      }
    }

    return edges.sort((a, b) => a.id.localeCompare(b.id)) // 确定性序
  }
}
