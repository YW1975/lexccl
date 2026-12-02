import { describe, expect, it } from 'vitest'
import { decideGraphRoute, type RouteContext } from '../route.ts'

const VAULT = '/work/vault'
const MATTER = '/work/matters/M-2026-0142'
const ctx = (): RouteContext => ({ vaultDir: VAULT, matterDir: MATTER, hinted: new Set() })

const hasHint = (o: ReturnType<typeof decideGraphRoute>) => !!o.hookSpecificOutput.additionalContext
const isAllow = (o: ReturnType<typeof decideGraphRoute>) => o.hookSpecificOutput.permissionDecision === 'allow'

// ── C1: vault 路径触发 ───────────────────────────────────────────
describe('C1 vault 路径触发 hint', () => {
  it('Grep/Glob/Read 命中 vault → 非阻塞 hint', () => {
    for (const [tool, input] of [
      ['Grep', { path: `${VAULT}/tier-a`, pattern: '违约' }],
      ['Glob', { path: VAULT, pattern: '**/*.md' }],
      ['Read', { file_path: `${VAULT}/tier-a/民法典/第577条.md` }],
    ] as const) {
      const o = decideGraphRoute({ tool_name: tool, tool_input: input }, ctx())
      expect(isAllow(o)).toBe(true)
      expect(hasHint(o), tool).toBe(true)
      expect(o.hookSpecificOutput.additionalContext).toContain('graph')
    }
  })
})

// ── C2: matter 路径触发 ──────────────────────────────────────────
describe('C2 matter 路径触发 hint', () => {
  it('Read 命中 matter → hint（impact 提示）', () => {
    const o = decideGraphRoute({ tool_name: 'Read', tool_input: { file_path: `${MATTER}/合同.docx` } }, ctx())
    expect(hasHint(o)).toBe(true)
    expect(o.hookSpecificOutput.additionalContext).toContain('impact')
  })
})

// ── C3: 不触发矩阵 ───────────────────────────────────────────────
describe('C3 不触发', () => {
  it('repo/vault 外路径 → 不触发', () => {
    const o = decideGraphRoute({ tool_name: 'Grep', tool_input: { path: '/work/src', pattern: 'x' } }, ctx())
    expect(hasHint(o)).toBe(false)
    expect(isAllow(o)).toBe(true) // 仍放行
  })
  it('非 Grep/Glob/Read 工具（Bash/Write）→ 不触发', () => {
    expect(hasHint(decideGraphRoute({ tool_name: 'Bash', tool_input: { command: `cat ${VAULT}/x` } }, ctx()))).toBe(false)
    expect(hasHint(decideGraphRoute({ tool_name: 'Write', tool_input: { file_path: `${VAULT}/x.md` } }, ctx()))).toBe(false)
  })
  it('无效载荷/缺字段 → 放行不报错', () => {
    expect(isAllow(decideGraphRoute(null, ctx()))).toBe(true)
    expect(isAllow(decideGraphRoute({ tool_name: 'Grep' }, ctx()))).toBe(true) // 缺 tool_input
  })
})

// ── C4: 一次性去重 + 非阻塞 ──────────────────────────────────────
describe('C4 一次性去重 + 非阻塞', () => {
  it('同 session 重复命中 vault → 仅首次 hint', () => {
    const c = ctx()
    const first = decideGraphRoute({ tool_name: 'Grep', tool_input: { path: VAULT, pattern: 'a' } }, c)
    const second = decideGraphRoute({ tool_name: 'Read', tool_input: { file_path: `${VAULT}/b.md` } }, c)
    expect(hasHint(first)).toBe(true)
    expect(hasHint(second)).toBe(false) // 去重
  })
  it('vault 与 matter 独立去重（各首次）', () => {
    const c = ctx()
    decideGraphRoute({ tool_name: 'Grep', tool_input: { path: VAULT, pattern: 'a' } }, c)
    const m = decideGraphRoute({ tool_name: 'Read', tool_input: { file_path: `${MATTER}/x` } }, c)
    expect(hasHint(m)).toBe(true) // matter 首次仍提示
  })
  it('绝不 deny（非阻塞语义）', () => {
    for (const p of [
      { tool_name: 'Grep', tool_input: { path: VAULT, pattern: 'x' } },
      { tool_name: 'Bash', tool_input: { command: 'rm' } },
      null,
    ]) {
      expect(decideGraphRoute(p, ctx()).hookSpecificOutput.permissionDecision).toBe('allow')
    }
  })
})
