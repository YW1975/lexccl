/**
 * 联调测试（生产实测发现的缺口）：mirror pipeline 产物必须能被 vault 读取端加载。
 * 此前 S1-2 输出布局（法律/…）与 S1-3/S1-5 读取端期望（tier-a/…）分头测试，
 * 从未联调，导致 relPath 缺 tier-a/ 前缀的 bug 溜过（生产拉真 flk 时暴露：vault check nodes=0）。
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'
import { FlkClient, type FetchLike } from '../flkClient.ts'
import { RecordedAcquirer } from '../fulltext.ts'
import { runMirrorSync } from '../pipeline.ts'
import { buildVaultIndex } from '../../citation/gate/vaultIndex.ts'
import { resolveCitation } from '../../citation/gate/resolve.ts'
import { runVaultCheck } from '../../vault-ci/index.ts'

const HERE = dirname(fileURLToPath(import.meta.url))
const RECORDED = join(HERE, '..', '..', 'fixtures', 'recorded')

function replayFetch(dir: string): FetchLike {
  return async url => {
    if (url.includes('/highSearch/highSearch')) return { status: 200, json: async () => JSON.parse(readFileSync(join(dir, 'highSearch-minfadian.json'), 'utf-8')) }
    if (url.includes('/flfgDetails')) return { status: 200, json: async () => JSON.parse(readFileSync(join(dir, 'flfgDetails-minfadian.json'), 'utf-8')) }
    throw new Error(`未录制: ${url}`)
  }
}

describe('pipeline→vault 联调：产物可被读取端加载', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'lexccl-pipeline-int-'))
  afterAll(() => rmSync(tmp, { recursive: true, force: true }))

  it('mirror sync 产物 → vault check 见节点 + cite resolve 命中', async () => {
    const fulltextPath = join(RECORDED, 'fulltext-minfadian-sample.json')
    const articleFilter = Object.keys(JSON.parse(readFileSync(fulltextPath, 'utf-8')) as Record<string, string>)
    const out = join(tmp, 'vault')
    const summary = await runMirrorSync({
      client: new FlkClient(replayFetch(RECORDED)),
      acquirer: new RecordedAcquirer(fulltextPath),
      outDir: out,
      laws: [{ searchTitle: '中华人民共和国民法典', lawSlug: 'minfadian', articleFilter }],
    })
    expect(summary.articlesWritten).toBe(articleFilter.length)

    // ① 产物落在 tier-a/ 下（读取端可扫）
    const check = runVaultCheck(out)
    expect(check.nodeCount).toBe(articleFilter.length) // 关键：此前为 0（bug）
    expect(check.ok).toBe(true)

    // ② cite resolve 命中生产产物 + 时效推理正确
    const index = buildVaultIndex(out)
    const hit = resolveCitation(index, 'minfadian-577', '2026-07-01')
    expect(hit.status).toBe('hit')
    expect(hit.status === 'hit' && hit.nodeId).toBe('minfadian-577@2021-01-01')
    // 早于生效日 → 时效不命中（民法典 2021-01-01 生效）
    const early = resolveCitation(index, 'minfadian-577', '2020-06-01')
    expect(early.status).not.toBe('hit')
  })
})
