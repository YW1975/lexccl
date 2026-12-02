/**
 * 核查门单一实现（spec D5.2/D5.3）：CLI 与输出 hook 共用 runCiteCheck。
 * 任一 block 级违规 → 整体 blocked（FR-1.3）；结构化违规清单供 reviewer/审计消费。
 */

import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { normalizeLegalText } from '../../vault-schema/normalize.ts'
import { extractCitations, type Citation } from '../extractor/extractor.ts'
import { createTierBNode, FailClosedVerifier, type ExternalVerifier } from './external.ts'
import { resolveCitation } from './resolve.ts'
import { buildVaultIndex, type VaultIndex } from './vaultIndex.ts'

export type ViolationRule = 'resolve' | 'quote' | 'temporal' | 'external'

export interface Violation {
  citation: Citation
  rule: ViolationRule
  severity: 'block' | 'warn'
  reason: string
  offset: number
}

export interface CiteCheckResult {
  blocked: boolean
  violations: Violation[]
  stats: { citations: number; hits: number; external: number; tierBCreated: number }
  tierBCreated: string[]
}

export interface CiteCheckOptions {
  vaultDir: string
  baseDate: string
  verifier?: ExternalVerifier
  writeTierB?: boolean
  index?: VaultIndex
}

/** 引证后紧邻的引文捕获：（：或空白）+ 中/英引号内文本 */
function attachQuote(text: string, citation: Citation): string | null {
  const tail = text.slice(citation.offset + citation.raw.length, citation.offset + citation.raw.length + 400)
  const m = tail.match(/^[\s]*(?:规定|指出|载明|明确)?[\s：:]{0,4}[“"「]([^”"」]+)[”"」]/)
  return m ? m[1]! : null
}

/** 省略号节选：引文按 …／…… 分段，全部分段命中 → 节选成立（warn 级别不阻塞） */
function quoteVerdict(normalizedBody: string, quote: string): 'ok' | 'excerpt' | 'mismatch' {
  const normalizedQuote = normalizeLegalText(quote)
  if (normalizedBody.includes(normalizedQuote)) return 'ok'
  const segments = normalizedQuote.split(/…+|\.{3,}/).filter(s => s.length > 0)
  if (segments.length > 1 && segments.every(s => normalizedBody.includes(s))) return 'excerpt'
  return 'mismatch'
}

export async function runCiteCheck(
  text: string,
  opts: CiteCheckOptions,
): Promise<CiteCheckResult> {
  const index = opts.index ?? buildVaultIndex(opts.vaultDir)
  const verifier = opts.verifier ?? new FailClosedVerifier() // 生产默认 fail-closed（R0-Q4）
  const citations = extractCitations(text)

  const violations: Violation[] = []
  const tierBCreated: string[] = []
  let hits = 0
  let external = 0

  for (const c of citations) {
    // ── ① 可解析性 + ③ 时效性 ────────────────────────────────
    let nodeId: string | null = null
    if (c.normalized_slug) {
      const r = resolveCitation(index, c.normalized_slug, opts.baseDate)
      if (r.status === 'hit') {
        nodeId = r.nodeId
        hits++
      } else if (r.status === 'expired') {
        violations.push({
          citation: c,
          rule: 'temporal',
          severity: 'block',
          reason: `时效违规：${r.reason}`,
          offset: c.offset,
        })
        continue
      }
      // miss → 落到外部核验
    }

    if (nodeId === null) {
      // ── 未命中 → 外部核验（FR-1.3）────────────────────────────
      external++
      let found = false
      try {
        const vr = await verifier.verify(c)
        if (vr.found) {
          found = true
          const file = createTierBNode(c, vr.hit, opts.baseDate)
          tierBCreated.push(file.relPath)
          if (opts.writeTierB) {
            const abs = join(opts.vaultDir, file.relPath)
            mkdirSync(dirname(abs), { recursive: true })
            const fm = Object.entries(file.frontmatter)
              .map(([k, v]) => `${k}: ${v === null ? 'null' : String(v)}`)
              .join('\n')
            writeFileSync(abs, `---\n${fm}\n---\n${file.body}\n`)
          }
        }
      } catch (err) {
        violations.push({
          citation: c,
          rule: 'external',
          severity: 'block',
          reason: `外部核验失败即拦截（fail-closed，NFR-8）：${(err as Error).message}`,
          offset: c.offset,
        })
        continue
      }
      if (!found) {
        violations.push({
          citation: c,
          rule: 'external',
          severity: 'block',
          reason: `疑似幻觉引用：${c.raw}（${c.normalized_slug ?? '未归一'}）未命中 vault 且外部核验未找到`,
          offset: c.offset,
        })
      }
      continue
    }

    // ── ② 原文一致性（若带引文）──────────────────────────────
    const quote = attachQuote(text, c)
    if (quote !== null) {
      const body = index.normalizedBodyById.get(nodeId) ?? ''
      const verdict = quoteVerdict(body, quote)
      if (verdict === 'mismatch') {
        violations.push({
          citation: c,
          rule: 'quote',
          severity: 'block',
          reason: `引文与 ${nodeId} 原文不符（规范化子串不命中）`,
          offset: c.offset,
        })
      } else if (verdict === 'excerpt') {
        violations.push({
          citation: c,
          rule: 'quote',
          severity: 'warn',
          reason: `节选引文（含省略号）分段命中但非连续原文：${nodeId}`,
          offset: c.offset,
        })
      }
    }
  }

  return {
    blocked: violations.some(v => v.severity === 'block'),
    violations,
    stats: { citations: citations.length, hits, external, tierBCreated: tierBCreated.length },
    tierBCreated,
  }
}
