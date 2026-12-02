/**
 * MATTER.md frontmatter schema（spec D2.3，docs/legal-agent-spec.md:279-289）。
 * base_date 是核查门（S1-5）的时效校验基准日来源。
 */

import { z } from 'zod'

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, '日期须为 YYYY-MM-DD')

export const MatterFrontmatterSchema = z
  .object({
    matter_id: z.string().regex(/^M-\d{4}-\d{4}$/, 'matter_id 须为 M-YYYY-NNNN 格式'),
    parties: z
      .object({
        our_side: z.string().min(1),
        counterparty: z.string().min(1),
      })
      .strict(),
    matter_type: z.string().min(1),
    jurisdiction: z.string().regex(/^CN-.+$/, 'jurisdiction 须为 CN-national 或 CN-<省>'),
    base_date: isoDate,
    playbooks: z.array(z.string().min(1)).default([]),
    /** high 档触发双人审（FR-6.1；审批闸 S2-6 消费） */
    sensitivity: z.enum(['low', 'medium', 'high']).default('medium'),
  })
  .strict()

export type MatterFrontmatter = z.infer<typeof MatterFrontmatterSchema>
