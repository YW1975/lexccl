import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { runCiteCheck } from '../gate.ts'
import { buildVaultIndex } from '../vaultIndex.ts'

const HERE = dirname(fileURLToPath(import.meta.url))
const VAULT = join(HERE, '..', '..', '..', 'fixtures', 'mini-vault')

// C10 perf：NFR-1 边界（50ms×3 余量断言 <150ms；严格 50ms 达标归 S1-6 评测）
describe('C10 perf：Tier A 命中单条校验', () => {
  it('索引构建后单条校验中位数 <150ms（零网络离线）', async () => {
    const index = buildVaultIndex(VAULT)
    const text = '《民法典》第五百七十七条："当事人一方不履行合同义务或者履行合同义务不符合约定的，应当承担继续履行、采取补救措施或者赔偿损失等违约责任。"'
    const opts = { vaultDir: VAULT, baseDate: '2026-07-01', index }

    // 预热 1 次（JIT/模块加载），再测 11 次取中位数
    await runCiteCheck(text, opts)
    const samples: number[] = []
    for (let i = 0; i < 11; i++) {
      const t0 = performance.now()
      const r = await runCiteCheck(text, opts)
      samples.push(performance.now() - t0)
      expect(r.blocked).toBe(false)
    }
    samples.sort((a, b) => a - b)
    const median = samples[5]!
    // eslint-disable-next-line no-console
    console.log(`[NFR-1] 单条校验中位数 ${median.toFixed(2)}ms（阈值 150ms；严格目标 50ms 归 S1-6）`)
    expect(median).toBeLessThan(150)
  })
})
