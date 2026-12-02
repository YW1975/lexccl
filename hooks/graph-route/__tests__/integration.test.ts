import { describe, expect, it } from 'vitest'
import { decideGraphRoute, type RouteContext } from '../route.ts'

const VAULT = '/work/vault'
const MATTER = '/work/matters/M1'

// C5：模拟 PreToolUse 事件序列，去重跨调用生效
describe('C5 集成：事件序列去重', () => {
  it('vault Grep→vault Grep→repo Read→matter Read → vault 1次 + matter 1次 + repo 0', () => {
    const ctx: RouteContext = { vaultDir: VAULT, matterDir: MATTER, hinted: new Set() }
    const events = [
      { tool_name: 'Grep', tool_input: { path: `${VAULT}/tier-a`, pattern: 'x' } },
      { tool_name: 'Grep', tool_input: { path: `${VAULT}/tier-b`, pattern: 'y' } },
      { tool_name: 'Read', tool_input: { file_path: '/work/src/app.ts' } },
      { tool_name: 'Read', tool_input: { file_path: `${MATTER}/合同.docx` } },
    ]
    const hints = events.map(e => decideGraphRoute(e, ctx)).map(o => !!o.hookSpecificOutput.additionalContext)
    expect(hints).toEqual([true, false, false, true]) // vault 首次 / vault 去重 / repo 不触发 / matter 首次
    expect([...ctx.hinted].sort()).toEqual(['matter', 'vault'])
  })
})
