import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'
import { runVaultCheck } from '../index.ts'

const HERE = dirname(fileURLToPath(import.meta.url))
const MINI_VAULT = join(HERE, '..', '..', 'fixtures', 'mini-vault')

// C5（schema error 路径）+ C8：mini-vault 全量 + mkdtemp 副本注入破坏
describe('C8 集成：mini-vault 全量检查与破坏注入', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'lexccl-vaultci-'))
  afterAll(() => {
    rmSync(tmp, { recursive: true, force: true })
  })

  it('干净 mini-vault：0 error（孤儿 warning 允许，不阻塞）', () => {
    const r = runVaultCheck(MINI_VAULT)
    expect(r.errorCount, JSON.stringify(r.diagnostics, null, 1)).toBe(0)
    expect(r.ok).toBe(true)
    expect(r.nodeCount).toBeGreaterThanOrEqual(30)
    expect(r.edgeCount).toBeGreaterThanOrEqual(8)
  })

  it('注入 5 类破坏 → 对应 error 逐一命中', () => {
    const broken = join(tmp, 'broken-vault')
    cpSync(MINI_VAULT, broken, { recursive: true })

    // ① 篡改正文（hash 失配）
    const f577 = join(broken, 'tier-a', '法律', '民法典', '第577条@2021-01-01.md')
    writeFileSync(f577, readFileSync(f577, 'utf-8') + '\n（被篡改追加的一行）\n')
    // ② 死链边 + ⑦ confirmed 缺 quote（手改 JSONL 绕 schema——quote 空格）
    const edgeFile = join(broken, 'edges', 'tampered.jsonl')
    writeFileSync(
      edgeFile,
      JSON.stringify({
        id: 'e-ghost', from: 'minfadian-577@2021-01-01', to: 'ghost-1@1999-01-01',
        rel: 'cites', state: 'inferred', confidence: 'extracted',
        evidence: { quote: '任意', locator: 'L1' }, created_by: 't',
        valid_from: '2021-01-01', valid_to: null,
      }) + '\n' +
      JSON.stringify({
        id: 'e-noquote', from: 'minfadian-577@2021-01-01', to: 'minfadian-578@2021-01-01',
        rel: 'cites', state: 'confirmed', confidence: 'extracted',
        evidence: { quote: ' ', locator: 'L1' }, created_by: 't',
        confirmed_by: 'x', confirmed_at: '2026-01-01',
        valid_from: '2021-01-01', valid_to: null,
      }) + '\n',
    )
    // ③ schema 破坏（C5：非法 status）
    const fBad = join(broken, 'tier-a', '行政法规', 'qiye-dengji-tiaoli-12.md')
    writeFileSync(fBad, readFileSync(fBad, 'utf-8').replace('status: effective', 'status: zombie'))
    // ④ 版本歧义：买卖解释旧版改为开放区间（与 2021 新版重叠 → 同 slug 双现行）
    const fMm = join(broken, 'tier-a', '司法解释', '买卖合同解释', '第2条@2012-07-01.md')
    writeFileSync(
      fMm,
      readFileSync(fMm, 'utf-8')
        .replace('effective_to: 2020-12-31', 'effective_to: null')
        .replace('status: amended', 'status: effective'),
    )

    const r = runVaultCheck(broken)
    expect(r.ok).toBe(false)
    const checks = new Set(r.diagnostics.map(d => d.check))
    expect(checks).toContain('hash-mismatch')       // ①
    expect(checks).toContain('dead-link')            // ②
    expect(checks).toContain('confirmed-no-quote')   // ⑦
    expect(checks).toContain('schema')               // ③（C5：错误含文件+字段）
    expect(checks).toContain('version-ambiguity')    // ④
    const schemaDiag = r.diagnostics.find(d => d.check === 'schema')!
    expect(schemaDiag.file).toContain('qiye-dengji')
    expect(schemaDiag.message).toContain('status')
  })
})
