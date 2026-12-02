/**
 * markdown frontmatter 拆分 + YAML 解析（薄实现，fixture/vault 校验用）。
 * 节点文件格式（FR-2.2）：`---\n<yaml>\n---\n<正文>`。
 */

import { parse as parseYaml } from 'yaml'

export interface ParsedMarkdownNode {
  frontmatter: unknown
  body: string
}

export function parseNodeMarkdown(content: string): ParsedMarkdownNode {
  const m = content.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/)
  if (!m) {
    throw new Error('节点文件缺少 frontmatter（须以 --- 包裹 YAML 头）')
  }
  let frontmatter: unknown
  try {
    frontmatter = parseYaml(m[1]!)
  } catch (err) {
    throw new Error(`frontmatter YAML 解析失败: ${(err as Error).message}`)
  }
  return { frontmatter, body: m[2]!.trim() }
}
