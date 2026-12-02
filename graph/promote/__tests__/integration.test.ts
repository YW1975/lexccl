import { cpSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'
import { buildVaultIndex } from '../../../citation/gate/vaultIndex.ts'
import { resolveCitation } from '../../../citation/gate/resolve.ts'
import { readAudit } from '../../../audit/log.ts'
import { promoteToTierB, type VerifiedSource } from '../promote.ts'

const HERE = dirname(fileURLToPath(import.meta.url))
const MINI_VAULT = join(HERE, '..', '..', '..', 'fixtures', 'mini-vault')

const VERIFIED: VerifiedSource = {
  slug: 'hangzhou-shuju-tiaoli-8', version: '2023-03-01', title: '杭州市数据条例 第八条',
  type: 'regulation', source: '北大法宝（外部核验）', source_url: 'https://www.pkulaw.com/fixture/hz-8',
  jurisdiction: 'CN-杭州', effective_from: '2023-03-01', effective_to: null, status: 'effective',
  snapshot: '（关键段落快照）公共数据应当依法开放。', verified_at: '2026-07-01',
}

// C5：飞轮闭环 cite miss → promote → 快路径命中
describe('C5 集成：晋升飞轮闭环', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'lexccl-promote-int-'))
  afterAll(() => rmSync(tmp, { recursive: true, force: true }))

  it('miss → promoteToTierB → 再 resolve 走本地快路径命中 + 审计', () => {
    const vault = join(tmp, 'vault')
    cpSync(MINI_VAULT, vault, { recursive: true })
    const auditDir = join(tmp, 'audit')

    // 晋升前：resolve miss
    const before = resolveCitation(buildVaultIndex(vault), 'hangzhou-shuju-tiaoli-8', '2026-07-01')
    expect(before.status).toBe('miss')

    // 外部核验 → 晋升
    const r = promoteToTierB(VERIFIED, vault, { auditDir, auditTs: '2026-07-01T00:00:00Z' })
    expect(r.created).toBe(true)

    // 晋升后：重建索引 → resolve 快路径命中
    const after = resolveCitation(buildVaultIndex(vault), 'hangzhou-shuju-tiaoli-8', '2026-07-01')
    expect(after.status).toBe('hit')
    expect(after.status === 'hit' && after.nodeId).toBe('hangzhou-shuju-tiaoli-8@2023-03-01')

    // 审计
    expect(readAudit(auditDir, 'M-LEDGER').some(e => e.kind === 'tier-promote')).toBe(true)
  })
})
