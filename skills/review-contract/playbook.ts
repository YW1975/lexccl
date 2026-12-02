/**
 * playbook schema（S2-5 R0-Q2）：逐条款对照立场清单（spec D8）。
 */

import { z } from 'zod'

export const CheckItemSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
    /** 条款匹配关键词（RuleMatcher 输入） */
    clauseKeywords: z.array(z.string().min(1)).min(1),
    /** 立场要求描述 */
    requirement: z.string().min(1),
    /** 该项缺失时的风险级 */
    riskIfMissing: z.enum(['high', 'medium', 'low']),
    /** 本项审查意见必须援引的法源（规范引证格式，S1-4 可抽取） */
    requiredCitations: z.array(z.string().min(1)).default([]),
  })
  .strict()

export const PlaybookSchema = z
  .object({
    name: z.string().min(1),
    version: z.string().min(1),
    matterType: z.string().min(1),
    checkItems: z.array(CheckItemSchema).min(1),
  })
  .strict()

export type Playbook = z.infer<typeof PlaybookSchema>
export type CheckItem = z.infer<typeof CheckItemSchema>
