/**
 * flk sxx（时效性代码）→ NodeStatus 可配置映射。
 * 已实测确认：民法典 sxx=3 且现行有效 → 3='effective'。
 * 其余代码在真实核实前不预填——未知码 fail-closed 抛错（Lisa S1-2 R2 要求）。
 */

import type { NodeFrontmatter } from '../vault-schema/node.ts'
import { MirrorError } from './flkClient.ts'

export type NodeStatus = NodeFrontmatter['status']

export type SxxMap = Readonly<Record<number, NodeStatus>>

/** 默认映射：仅含实测核实过的代码 */
export const DEFAULT_SXX_MAP: SxxMap = {
  // 前端 L4e 映射逆向核实（2026-07）：已废止=1 / 已修改=2 / 有效=3 / 尚未生效=4
  1: 'repealed',
  2: 'amended',
  3: 'effective',
}

export function mapSxx(sxx: number, map: SxxMap = DEFAULT_SXX_MAP): NodeStatus {
  const status = map[sxx]
  if (status === undefined) {
    throw new MirrorError(
      'sxx-unknown',
      `未知时效性代码 sxx=${sxx}——映射表未核实该码，fail-closed（在 SxxMap 中显式配置后重试）`,
    )
  }
  return status
}
