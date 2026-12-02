/**
 * SessionStart hook：进入案件目录自动注入 MATTER.md（FR-5.6）。
 * S0-2 G3 绕行路径：CLAUDE.md 文件名在内核硬编码（utils/claudemd.ts 六处），
 * 用 additionalContext 注入实现零内核改动。
 */

import { findMatterDir, loadMatter } from './discover.ts'

export interface SessionStartDecision {
  additionalContext?: string
}

/** hook 载荷（含 cwd）→ additionalContext；非 matter 目录 → {}（零注入零干扰） */
export function decideSessionStart(payload: unknown): SessionStartDecision {
  if (payload === null || typeof payload !== 'object') return {}
  const cwd = (payload as Record<string, unknown>)['cwd']
  if (typeof cwd !== 'string' || cwd === '') return {}

  const matterDir = findMatterDir(cwd)
  if (!matterDir) return {}

  let matter
  try {
    matter = loadMatter(matterDir)
  } catch (err) {
    // 坏 MATTER.md：注入错误提示而非静默——让会话第一时间暴露问题
    return {
      additionalContext: `⚠️ 当前目录属于案件工作区（${matterDir}）但 MATTER.md 校验失败：${(err as Error).message}`,
    }
  }
  const fm = matter.frontmatter
  return {
    additionalContext: [
      `# 案件上下文（MATTER.md 自动加载）`,
      `- matter_id: ${fm.matter_id} | 类型: ${fm.matter_type} | 敏感级: ${fm.sensitivity}${fm.sensitivity === 'high' ? '（对外动作需双人审）' : ''}`,
      `- 我方: ${fm.parties.our_side} | 对方: ${fm.parties.counterparty}`,
      `- 时效基准日 base_date: ${fm.base_date}（引用核查以此日校验）`,
      fm.playbooks.length ? `- playbooks: ${fm.playbooks.join(', ')}` : '',
      '',
      matter.body,
    ]
      .filter(Boolean)
      .join('\n'),
  }
}
