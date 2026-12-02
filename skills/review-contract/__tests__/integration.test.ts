import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'
import { readAudit } from '../../../audit/log.ts'
import { parseDocx } from '../../../doc-tools/parse/index.ts'
import { loadMatter } from '../../../matter/discover.ts'
import { reviewContract } from '../engine.ts'
import { PlaybookSchema, type Playbook } from '../playbook.ts'
import { ndaMissingBreach } from './ndaFixture.ts'

const HERE = dirname(fileURLToPath(import.meta.url))
const VAULT = join(HERE, '..', '..', '..', 'fixtures', 'mini-vault')
const PLAYBOOK: Playbook = PlaybookSchema.parse(
  JSON.parse(readFileSync(join(HERE, '..', 'playbooks', 'nda-review-v1.json'), 'utf-8')),
)

const MATTER_MD = `---
matter_id: M-2026-0142
parties:
  our_side: 甲公司
  counterparty: 乙公司
matter_type: 合同审查
jurisdiction: CN-national
base_date: 2026-07-01
playbooks:
  - nda-review-v1
sensitivity: medium
---
案情摘要。`

// C6：五组件全链（docx→MATTER.md→engine→核查门→审计由审查流产生）
describe('C6 集成：合同审查全链', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'lexccl-review-int-'))
  afterAll(() => rmSync(tmp, { recursive: true, force: true }))

  it('MATTER.md → review → 报告 + 审计事件（审计由 reviewContract 写，非测试后补）', async () => {
    // MATTER.md（S2-4）
    const matterDir = join(tmp, 'M-2026-0142'); mkdirSync(matterDir, { recursive: true })
    writeFileSync(join(matterDir, 'MATTER.md'), MATTER_MD)
    const matter = loadMatter(matterDir)
    expect(matter.frontmatter.base_date).toBe('2026-07-01')

    // docx(S2-1)
    const tree = (await parseDocx(await ndaMissingBreach())).tree
    expect(tree.children.length).toBe(3)

    // engine + 审计写路径（auditDir 由审查流消费）
    const auditDir = join(tmp, 'audit')
    const report = await reviewContract(tree, PLAYBOOK, {
      matterId: matter.frontmatter.matter_id,
      baseDate: matter.frontmatter.base_date,
      vaultDir: VAULT,
      auditDir,
      auditTs: '2026-07-07T00:00:00Z',
    })
    // 报告 JSON artifact
    expect(report.items.length).toBe(4)
    expect(report.items.every(i => i.citations.length > 0)).toBe(true)
    expect(report.items.map(i => i.risk)).toContain('high') // 缺违约责任
    expect(report.blocked).toBe(false)

    // 审计由审查流产生（测试不 append，只读取核对）
    const trail = readAudit(auditDir, 'M-2026-0142')
    expect(trail.length).toBe(1)
    expect(trail[0]!.kind).toBe('contract-review')
    expect(trail[0]!.actor).toBe('agent')
    expect(trail[0]!.basis).toContain('nda-review-v1')
  })
})
