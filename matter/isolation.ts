/**
 * matter 隔离决策核（FR-6.4 利益冲突）：跨 matter 文件访问拒绝。
 * 纯函数（canUseTool/PermissionRequest 注入的决策核）；fail-closed。
 */

import { resolve, sep } from 'node:path'

export interface MatterAccessDecision {
  decision: 'allow' | 'deny'
  reason?: string
}

function within(child: string, parent: string): boolean {
  const c = resolve(child)
  const p = resolve(parent)
  return c === p || c.startsWith(p + sep)
}

/**
 * @param targetPath 待访问文件/目录
 * @param currentMatterDir 当前会话锁定的 matter 目录（null=非 matter 会话）
 * @param matterRoots 已知全部 matter 目录（发行版装配时由 matter 注册表提供）
 */
export function decideMatterAccess(
  targetPath: string,
  currentMatterDir: string | null,
  matterRoots: readonly string[],
): MatterAccessDecision {
  if (typeof targetPath !== 'string' || targetPath.trim() === '') {
    return { decision: 'deny', reason: 'matter 隔离：目标路径为空（fail-closed）' }
  }
  let target: string
  try {
    target = resolve(targetPath)
  } catch {
    return { decision: 'deny', reason: 'matter 隔离：目标路径非法（fail-closed）' }
  }

  for (const root of matterRoots) {
    if (!within(target, root)) continue
    // 目标在某 matter 内：仅允许当前 matter 自身
    if (currentMatterDir !== null && within(root, currentMatterDir) && within(currentMatterDir, root)) {
      return { decision: 'allow' }
    }
    return {
      decision: 'deny',
      reason: `matter 隔离（FR-6.4 利益冲突）：目标属于其它案件工作区 ${root}，当前会话${currentMatterDir ? `锁定于 ${currentMatterDir}` : '未锁定任何案件'}，跨案件访问被拒绝`,
    }
  }
  // 公共区（vault/模板等非 matter 路径）：放行
  return { decision: 'allow' }
}
