/**
 * 边记录 zod schema（spec D2.2，docs/legal-agent-spec.md:260-275）。
 * JSONL 分片存储 edges/<source-slug>.jsonl，一行一条。
 * 每条边必带 evidence.quote（pinpoint 溯源，FR-6.3）。
 */

import { z } from 'zod'
import { isNodeId } from './nodeId.ts'

export const EDGE_RELS = [
  'cites',
  'amends',
  'repeals',
  'overrules',
  'interprets',
  'applies',
  'excludes',
  'conflicts',
] as const

export const EDGE_STATES = ['inferred', 'confirmed', 'rejected', 'stale'] as const

export const EDGE_CONFIDENCES = ['extracted', 'inferred', 'ambiguous'] as const

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, '日期须为 YYYY-MM-DD')

const nodeIdField = z
  .string()
  .refine(isNodeId, { message: '须为 <slug>@<YYYY-MM-DD> 格式的节点 id' })

export const EdgeRecordSchema = z
  .object({
    id: z.string().regex(/^e-[a-z0-9][a-z0-9-]*$/, '边 id 须为 e-<hash/slug> 格式'),
    from: nodeIdField,
    to: nodeIdField,
    rel: z.enum(EDGE_RELS),
    state: z.enum(EDGE_STATES),
    confidence: z.enum(EDGE_CONFIDENCES),
    evidence: z
      .object({
        quote: z.string().min(1, 'evidence.quote 不能为空（FR-6.3 溯源）'),
        locator: z.string().min(1),
        hash: z.string().regex(/^sha256:[0-9a-f]{64}$/).optional(),
      })
      .strict(),
    created_by: z.string().min(1),
    confirmed_by: z.string().min(1).optional(),
    confirmed_at: isoDate.optional(),
    valid_from: isoDate,
    valid_to: isoDate.nullable(),
  })
  .strict()
  .superRefine((edge, ctx) => {
    // 人工裁决态（confirmed/rejected）必须留痕：谁、何时（FR-6.3；D4 预埋）
    if (edge.state === 'confirmed' || edge.state === 'rejected') {
      if (!edge.confirmed_by) {
        ctx.addIssue({
          code: 'custom',
          path: ['confirmed_by'],
          message: `state=${edge.state} 的边须带 confirmed_by（人工裁决留痕）`,
        })
      }
      if (!edge.confirmed_at) {
        ctx.addIssue({
          code: 'custom',
          path: ['confirmed_at'],
          message: `state=${edge.state} 的边须带 confirmed_at`,
        })
      }
    }
    if (edge.valid_to !== null && edge.valid_to < edge.valid_from) {
      ctx.addIssue({
        code: 'custom',
        path: ['valid_to'],
        message: 'valid_to 不得早于 valid_from',
      })
    }
    if (edge.from === edge.to) {
      ctx.addIssue({
        code: 'custom',
        path: ['to'],
        message: '不允许自环边（from === to）',
      })
    }
  })

export type EdgeRecord = z.infer<typeof EdgeRecordSchema>

/** 解析一个 JSONL 分片：逐行 JSON.parse + schema 校验；返回行号定位的错误 */
export function parseEdgeJsonl(content: string): EdgeRecord[] {
  const records: EdgeRecord[] = []
  const lines = content.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!.trim()
    if (line === '') continue
    let raw: unknown
    try {
      raw = JSON.parse(line)
    } catch {
      throw new Error(`edges JSONL 第 ${i + 1} 行不是合法 JSON`)
    }
    const parsed = EdgeRecordSchema.safeParse(raw)
    if (!parsed.success) {
      throw new Error(
        `edges JSONL 第 ${i + 1} 行 schema 校验失败: ${parsed.error.issues
          .map(e => `${e.path.join('.')}: ${e.message}`)
          .join('; ')}`,
      )
    }
    records.push(parsed.data)
  }
  return records
}
