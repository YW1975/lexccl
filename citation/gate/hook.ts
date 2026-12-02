/**
 * 输出侧 hook 挂载（FR-1.4 单一实现两处挂载之一）：
 * PostToolUse/Stop 载荷 → runCiteCheck → CCL hook 决策 JSON
 * （decision:'block' + reason，对齐 types/hooks.ts 输出 schema）。
 */

import { runCiteCheck, type CiteCheckOptions } from './gate.ts'

export interface HookDecision {
  decision?: 'block'
  reason?: string
}

function extractText(payload: unknown): string | null {
  if (payload === null || typeof payload !== 'object') return null
  const p = payload as Record<string, unknown>
  for (const key of ['tool_response', 'last_assistant_message', 'output', 'text']) {
    const v = p[key]
    if (typeof v === 'string' && v.trim() !== '') return v
  }
  return null
}

/** 从 hook 载荷提取待核查文本，跑门（同一 runCiteCheck），产出决策 */
export async function decideCitationGate(
  payload: unknown,
  opts: CiteCheckOptions,
): Promise<HookDecision> {
  const text = extractText(payload)
  if (text === null) return {} // 非文本载荷：无可核查内容，不阻塞正常工具流
  const result = await runCiteCheck(text, opts)
  if (!result.blocked) return {}
  const summary = result.violations
    .filter(v => v.severity === 'block')
    .slice(0, 5)
    .map(v => `[${v.rule}] ${v.citation.raw}: ${v.reason}`)
    .join('；')
  return { decision: 'block', reason: `引用核查门拦截（FR-1）：${summary}` }
}
