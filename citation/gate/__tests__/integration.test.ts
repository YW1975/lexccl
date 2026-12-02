import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { runCiteCheck } from '../gate.ts'

const HERE = dirname(fileURLToPath(import.meta.url))
const VAULT = join(HERE, '..', '..', '..', 'fixtures', 'mini-vault')

// C8: mini-vault 端到端（好/坏文书）
describe('C8 集成：mini-vault 端到端', () => {
  it('干净文书 → 不 BLOCK（577 精确引文 + 584 无引文 + 指导案例15）', async () => {
    const text = readFileSync(join(HERE, 'fixtures', 'good-doc.md'), 'utf-8')
    const r = await runCiteCheck(text, { vaultDir: VAULT, baseDate: '2026-07-01' })
    expect(r.blocked, JSON.stringify(r.violations, null, 1)).toBe(false)
    expect(r.stats.citations).toBe(3)
    expect(r.stats.hits).toBe(3)
  })

  it('坏文书 → blocked 且三类违规逐项命中（幻觉/过期/篡改）', async () => {
    const text = readFileSync(join(HERE, 'fixtures', 'bad-doc.md'), 'utf-8')
    const r = await runCiteCheck(text, { vaultDir: VAULT, baseDate: '2026-07-01' })
    expect(r.blocked).toBe(true)
    const rules = r.violations.filter(v => v.severity === 'block').map(v => v.rule).sort()
    expect(rules).toContain('external') // 幻觉引用（9999 条核不到）
    expect(rules).toContain('temporal') // 过期版本（公司法16 @ 2026）
    expect(rules).toContain('quote') // 篡改引文
  })
})
