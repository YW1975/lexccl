/**
 * PreToolUse graph-route 提示（S3-4，spec FR-3.4 :377）：
 * Grep/Glob/Read 命中 vault/matter 路径 → 非阻塞一次性"建议改用图查询"hint。
 * 绝不 deny（非阻塞）；同 session 重复命中仅首次提示（去重）。
 */

export interface PreToolUsePayload {
  tool_name?: string
  tool_input?: Record<string, unknown>
}

export interface GraphRouteOutput {
  hookSpecificOutput: {
    hookEventName: 'PreToolUse'
    permissionDecision: 'allow'
    permissionDecisionReason: string
    additionalContext?: string
  }
}

const ROUTE_TOOLS = new Set(['Grep', 'Glob', 'Read'])

/** 从 tool_input 提取目标路径（各工具字段不同） */
function extractTargets(toolName: string, input: Record<string, unknown>): string[] {
  const out: string[] = []
  const push = (v: unknown): void => { if (typeof v === 'string' && v) out.push(v) }
  if (toolName === 'Grep') { push(input['path']); push(input['glob']) }
  else if (toolName === 'Glob') { push(input['path']); push(input['pattern']) }
  else if (toolName === 'Read') { push(input['file_path']) }
  return out
}

/** 路径是否在 vault 或 matter 区域内 */
function inGraphScope(target: string, vaultDir: string, matterDir: string): 'vault' | 'matter' | null {
  const norm = (p: string) => p.replace(/\/+$/, '')
  if (vaultDir && (target === vaultDir || target.startsWith(norm(vaultDir) + '/'))) return 'vault'
  if (matterDir && (target === matterDir || target.startsWith(norm(matterDir) + '/'))) return 'matter'
  return null
}

export interface RouteContext {
  vaultDir: string
  matterDir: string
  /** session 级已提示区域（去重）；命中后本函数会写入 */
  hinted: Set<string>
}

const ALLOW = (reason: string, additionalContext?: string): GraphRouteOutput => ({
  hookSpecificOutput: {
    hookEventName: 'PreToolUse',
    permissionDecision: 'allow',
    permissionDecisionReason: reason,
    ...(additionalContext ? { additionalContext } : {}),
  },
})

/** 决策：命中且未提示过 → hint；否则 allow 无 hint（永不 deny） */
export function decideGraphRoute(payload: PreToolUsePayload | null, ctx: RouteContext): GraphRouteOutput {
  if (!payload || typeof payload !== 'object') return ALLOW('lexccl graph-route: 无效载荷，放行')
  const toolName = payload.tool_name
  if (typeof toolName !== 'string' || !ROUTE_TOOLS.has(toolName)) return ALLOW('lexccl graph-route: 非路由工具，放行')
  const input = payload.tool_input
  if (!input || typeof input !== 'object') return ALLOW('lexccl graph-route: 无 tool_input，放行')

  let scope: 'vault' | 'matter' | null = null
  for (const t of extractTargets(toolName, input)) {
    scope = inGraphScope(t, ctx.vaultDir, ctx.matterDir)
    if (scope) break
  }
  if (!scope) return ALLOW('lexccl graph-route: 目标不在图谱范围，放行')
  if (ctx.hinted.has(scope)) return ALLOW('lexccl graph-route: 本 session 已提示，放行')

  ctx.hinted.add(scope) // 去重：本 session 该区域只提示一次
  const hint = scope === 'vault'
    ? '提示：正在检索法律知识库（vault）。图谱查询往往更精准——试试 `lexctl graph query/path/impact` 直接查引用关系与影响面，而非纯文本 Grep。（一次性提示，非阻塞）'
    : '提示：正在检索案件目录（matter）。可用 `lexctl graph impact <法条>` 查看本案关联法条的修订影响面。（一次性提示，非阻塞）'
  return ALLOW('lexccl graph-route: 建议图查询（非阻塞）', hint)
}
