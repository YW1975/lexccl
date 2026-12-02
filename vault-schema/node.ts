/**
 * 节点 frontmatter zod schema（spec D2.1 全字段，docs/legal-agent-spec.md:237-258）。
 * Tier A = 镜像层全文节点；Tier B = 账本层 pointer 节点（增 pointer/verified_at）。
 */

import { z } from 'zod'
import { isNodeId, parseNodeId } from './nodeId.ts'

export const NODE_TYPES = [
  'statute-article',
  'regulation',
  'judicial-interpretation',
  'case',
  'clause',
  'template',
  'matter-doc',
] as const

export const NODE_STATUSES = ['effective', 'amended', 'repealed', 'draft'] as const

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, '日期须为 YYYY-MM-DD')

const nodeIdField = z
  .string()
  .refine(isNodeId, { message: 'id 须为 <slug>@<YYYY-MM-DD> 格式' })

export const NodeFrontmatterSchema = z
  .object({
    id: nodeIdField,
    type: z.enum(NODE_TYPES),
    title: z.string().min(1, 'title 不能为空'),
    tier: z.enum(['A', 'B']),
    source: z.string().min(1, 'source 不能为空'),
    source_url: z.string().url('source_url 须为合法 URL'),
    effective_from: isoDate,
    effective_to: isoDate.nullable(),
    status: z.enum(NODE_STATUSES),
    jurisdiction: z
      .string()
      .regex(/^CN-.+$/, 'jurisdiction 须为 CN-national 或 CN-<省>'),
    snapshot_hash: z
      .string()
      .regex(/^sha256:[0-9a-f]{64}$/, 'snapshot_hash 须为 sha256:<64位hex>'),
    supersedes: nodeIdField.optional(),
    // Tier B 扩展（D2.1 末段）
    pointer: z.boolean().optional(),
    verified_at: isoDate.optional(),
  })
  .strict()
  .superRefine((node, ctx) => {
    // ADR-10：id 的版本生效日 = effective_from（id 本身非法时由字段级 refine 报错，此处跳过）
    if (!isNodeId(node.id)) return
    const { versionDate } = parseNodeId(node.id)
    if (versionDate !== node.effective_from) {
      ctx.addIssue({
        code: 'custom',
        path: ['effective_from'],
        message: `effective_from（${node.effective_from}）须等于 id 中的版本生效日（${versionDate}）`,
      })
    }
    // 生效区间方向
    if (node.effective_to !== null && node.effective_to < node.effective_from) {
      ctx.addIssue({
        code: 'custom',
        path: ['effective_to'],
        message: 'effective_to 不得早于 effective_from',
      })
    }
    // amended/repealed 必须有区间终点（时效校验的前提）
    if (
      (node.status === 'amended' || node.status === 'repealed') &&
      node.effective_to === null
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['effective_to'],
        message: `status=${node.status} 的节点 effective_to 不得为 null`,
      })
    }
    // Tier B 必带 pointer:true + verified_at；Tier A 不得声明 pointer:true
    if (node.tier === 'B') {
      if (node.pointer !== true) {
        ctx.addIssue({
          code: 'custom',
          path: ['pointer'],
          message: 'Tier B 节点须声明 pointer: true',
        })
      }
      if (!node.verified_at) {
        ctx.addIssue({
          code: 'custom',
          path: ['verified_at'],
          message: 'Tier B 节点须带 verified_at（外部核验时间）',
        })
      }
    } else if (node.pointer === true) {
      ctx.addIssue({
        code: 'custom',
        path: ['pointer'],
        message: 'Tier A 节点不得声明 pointer: true',
      })
    }
  })

export type NodeFrontmatter = z.infer<typeof NodeFrontmatterSchema>
