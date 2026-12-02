import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { findMatterDir, loadMatter } from '../discover.ts'
import { decideMatterAccess } from '../isolation.ts'

// C5：目录树端到端（发现→schema→隔离矩阵）
describe('C5 集成：matter 目录树', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'lexccl-matter-int-'))
  const mA = join(tmp, 'A'); const mB = join(tmp, 'B'); const pub = join(tmp, 'shared')
  mkdirSync(join(mA, 'sub'), { recursive: true }); mkdirSync(mB, { recursive: true }); mkdirSync(pub, { recursive: true })
  const md = (id: string) => `---
matter_id: ${id}
parties:
  our_side: 甲
  counterparty: 乙
matter_type: 诉讼
jurisdiction: CN-national
base_date: 2026-06-01
---
案情。`
  writeFileSync(join(mA, 'MATTER.md'), md('M-2026-0001'))
  writeFileSync(join(mB, 'MATTER.md'), md('M-2026-0002'))
  afterAll(() => rmSync(tmp, { recursive: true, force: true }))

  it('发现→加载→隔离矩阵逐格', () => {
    const dirA = findMatterDir(join(mA, 'sub'))!
    expect(loadMatter(dirA).frontmatter.matter_id).toBe('M-2026-0001')
    const roots = [mA, mB]
    const matrix: Array<[string, string | null, 'allow' | 'deny']> = [
      [join(mA, 'x.md'), mA, 'allow'],
      [join(mB, 'x.md'), mA, 'deny'],
      [join(pub, 'x.md'), mA, 'allow'],
      [join(mA, 'x.md'), mB, 'deny'],
      [join(pub, 'x.md'), null, 'allow'],
      [join(mA, 'x.md'), null, 'deny'],
    ]
    for (const [target, cur, want] of matrix) {
      expect(decideMatterAccess(target, cur, roots).decision, `${target} @ ${cur}`).toBe(want)
    }
  })
})
