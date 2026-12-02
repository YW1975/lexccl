/**
 * 条款匹配（R0-Q3）：ClauseMatcher seam + 确定性 RuleMatcher。
 * 注意：本模块不实现也不声称实现廉价/强模型路由——LLM 精排实现属产品化装配
 * （Lisa R1-Q3 条件三；模型路由归 CCL 网关配置层）。
 */

import type { ClauseNode } from '../../doc-tools/parse/clauseTree.ts'

export interface ClauseMatch {
  clause: ClauseNode
  /** 命中的关键词（审计可解释） */
  matchedKeywords: string[]
}

export interface ClauseMatcher {
  /** 在条款树中为关键词组找最佳条款；无匹配 → null */
  match(tree: ClauseNode, keywords: readonly string[]): ClauseMatch | null
}

/** 扁平化条款树为条款列表（前序遍历，顺序固定） */
export function flattenClauses(root: ClauseNode): ClauseNode[] {
  const out: ClauseNode[] = []
  const walk = (n: ClauseNode): void => {
    if (n.numbering !== '') out.push(n) // 根节点无编号，跳过
    for (const c of n.children) walk(c)
  }
  walk(root)
  return out
}

function clauseText(c: ClauseNode): string {
  return [c.heading, ...c.paragraphs].join(' ')
}

/** 确定性规则匹配：遍历序固定 + 得分并列取先出现者（同输入必同输出） */
export class RuleMatcher implements ClauseMatcher {
  match(tree: ClauseNode, keywords: readonly string[]): ClauseMatch | null {
    const clauses = flattenClauses(tree)
    let best: ClauseMatch | null = null
    let bestScore = 0
    for (const clause of clauses) {
      const text = clauseText(clause)
      const matched = keywords.filter(kw => text.includes(kw))
      if (matched.length > bestScore) {
        bestScore = matched.length
        best = { clause, matchedKeywords: matched }
      }
      // 并列不覆盖 → 先出现者胜（确定性）
    }
    return best
  }
}
