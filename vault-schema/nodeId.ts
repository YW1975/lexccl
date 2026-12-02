/**
 * vault 节点 id 语法唯一权威（ADR-10 版本即节点）：
 *   id = <slug>@<版本生效日 YYYY-MM-DD>
 * 例：minfadian-577@2021-01-01
 */

export interface ParsedNodeId {
  slug: string
  versionDate: string
}

const NODE_ID_RE = /^([a-z0-9][a-z0-9-]*)@(\d{4}-\d{2}-\d{2})$/

function isValidCalendarDate(iso: string): boolean {
  const d = new Date(iso + 'T00:00:00Z')
  if (Number.isNaN(d.getTime())) return false
  return d.toISOString().slice(0, 10) === iso
}

export function isNodeId(value: string): boolean {
  const m = value.match(NODE_ID_RE)
  return m !== null && isValidCalendarDate(m[2]!)
}

/** 解析节点 id；非法格式抛错（错误信息含原始值，便于 fixture 排错） */
export function parseNodeId(value: string): ParsedNodeId {
  const m = value.match(NODE_ID_RE)
  if (!m || !isValidCalendarDate(m[2]!)) {
    throw new Error(
      `非法节点 id: "${value}"（要求 <slug>@<YYYY-MM-DD>，slug 为小写字母/数字/连字符）`,
    )
  }
  return { slug: m[1]!, versionDate: m[2]! }
}
