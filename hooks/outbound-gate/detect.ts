/**
 * 对外动作识别（FR-6.1）：表驱动矩阵。
 * fail-closed：未知工具/命令无法判定为本地 → 按 outbound 处理
 * （漏放行的代价远高于误 park）。
 */

export interface ActionRequest {
  tool: string
  command?: string
  targetPath?: string
}

/** 明确本地/只读类：绝不 park */
const LOCAL_TOOLS = new Set(['Read', 'Grep', 'Glob', 'Write', 'Edit', 'Skill', 'Task', 'TodoWrite'])

/** 明确对外类工具名特征 */
const OUTBOUND_TOOL_RE = /send|mail|publish|post|upload|deploy|share|export/i

/** Bash 命令对外特征（外呼/发送/推送） */
const OUTBOUND_CMD_RE = /\b(curl|wget|http|mail|sendmail|mutt|scp|rsync\s+[^ ]+\s+\S+@|git\s+push|ssh)\b/

/** Bash 本地白名单前缀（S0-1 白名单口径的只读子集） */
const LOCAL_CMD_RE = /^(lexctl|git (status|log|diff|show))\b/

export function isOutboundAction(req: ActionRequest): boolean {
  if (LOCAL_TOOLS.has(req.tool)) return false
  if (OUTBOUND_TOOL_RE.test(req.tool)) return true
  if (req.tool === 'Bash') {
    const cmd = (req.command ?? '').trim()
    if (cmd === '') return true // 空命令无法判定 → fail-closed
    if (LOCAL_CMD_RE.test(cmd)) return false
    if (OUTBOUND_CMD_RE.test(cmd)) return true
    return true // 未知命令 fail-closed 视为 outbound
  }
  return true // 未知工具 fail-closed
}
