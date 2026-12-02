/**
 * 条款树模型（R0-Q2）+ 中文条款编号多级识别（R0-Q4，表驱动规则）。
 */

export interface ClauseNode {
  /** 层级（0=文档根，1=第X条 等一级，依识别规则递增） */
  level: number
  /** 编号原文（如 '第三条'、'（一）'、'1.2'）；根与未编号块为 '' */
  numbering: string
  /** 条款标题（编号行去编号后的剩余文本） */
  heading: string
  /** 正文段（不含子条款文本） */
  paragraphs: string[]
  /** 表格：每表为 行×列 文本二维数组 */
  tables: string[][][]
  /** 脚注文本（按引用出现顺序挂在所属条款） */
  footnotes: string[]
  children: ClauseNode[]
}

export interface NumberingRule {
  /** 规则名（诊断用） */
  name: string
  /** 匹配段首编号；捕获组 1=编号原文 */
  re: RegExp
  /** 层级（数字越小越高） */
  level: number
}

/** 中文合同/文书常见编号体系（层级从高到低）；表驱动可扩充（R0 risk-3） */
export const DEFAULT_NUMBERING_RULES: NumberingRule[] = [
  { name: 'tiao', re: /^(第[零一二三四五六七八九十百千0-9]+条)/, level: 1 },
  { name: 'cn-dun', re: /^([一二三四五六七八九十]+、)/, level: 2 },
  { name: 'cn-paren', re: /^(（[一二三四五六七八九十]+）)/, level: 3 },
  { name: 'num-dot-num', re: /^(\d+\.\d+(?:\.\d+)*)\s*/, level: 5 },
  { name: 'num-dot', re: /^(\d+\.)(?!\d)\s*/, level: 4 },
]

export interface NumberingMatch {
  numbering: string
  heading: string
  level: number
}

/** 段落文本 → 编号匹配（null=普通正文段） */
export function matchNumbering(
  text: string,
  rules: NumberingRule[] = DEFAULT_NUMBERING_RULES,
): NumberingMatch | null {
  const trimmed = text.trim()
  for (const rule of rules) {
    const m = trimmed.match(rule.re)
    if (m) {
      return {
        numbering: m[1]!.trim(),
        heading: trimmed.slice(m[0]!.length).trim(),
        level: rule.level,
      }
    }
  }
  return null
}

/** 稳定序列化（快照断言用；键序固定） */
export function serializeTree(root: ClauseNode): string {
  const ordered = (n: ClauseNode): Record<string, unknown> => ({
    level: n.level,
    numbering: n.numbering,
    heading: n.heading,
    paragraphs: n.paragraphs,
    tables: n.tables,
    footnotes: n.footnotes,
    children: n.children.map(ordered),
  })
  return JSON.stringify(ordered(root))
}
