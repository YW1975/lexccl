import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'
import { parseEdgeJsonl } from '../../vault-schema/edge.ts'
import { parseNodeMarkdown } from '../../vault-schema/frontmatter.ts'
import { NodeFrontmatterSchema } from '../../vault-schema/node.ts'
import { FlkClient, type FetchLike } from '../flkClient.ts'
import { RecordedAcquirer } from '../fulltext.ts'
import { runMirrorSync } from '../pipeline.ts'

const HERE = dirname(fileURLToPath(import.meta.url))
const RECORDED = join(HERE, '..', '..', 'fixtures', 'recorded')

// C8: 端到端回放 —— 完整管线跑通 + 输出全过 S1-1 schema + 零真实网络
describe('C8 集成：录制回放端到端', () => {
  const outDir = mkdtempSync(join(tmpdir(), 'lexccl-int-'))
  afterAll(() => {
    rmSync(outDir, { recursive: true, force: true })
  })

  it('管线全程零真实网络 + 输出目录全节点过 schema', async () => {
    const highSearchFixture = JSON.parse(readFileSync(join(RECORDED, 'highSearch-minfadian.json'), 'utf-8'))
    const detailsFixture = JSON.parse(readFileSync(join(RECORDED, 'flfgDetails-minfadian.json'), 'utf-8'))
    const networkCalls: string[] = []
    const replay: FetchLike = async url => {
      networkCalls.push(url)
      if (url.startsWith('http') && !url.includes('flk.npc.gov.cn')) {
        throw new Error(`非法外呼: ${url}`)
      }
      if (url.includes('highSearch')) return { status: 200, json: async () => highSearchFixture }
      if (url.includes('flfgDetails')) return { status: 200, json: async () => detailsFixture }
      throw new Error(`未录制 URL: ${url}`)
    }

    const fulltextPath = join(RECORDED, 'fulltext-minfadian-sample.json')
    const articleFilter = Object.keys(
      JSON.parse(readFileSync(fulltextPath, 'utf-8')) as Record<string, string>,
    )

    const summary = await runMirrorSync({
      client: new FlkClient(replay),
      acquirer: new RecordedAcquirer(fulltextPath),
      outDir,
      laws: [{ searchTitle: '中华人民共和国民法典', lawSlug: 'minfadian', articleFilter }],
    })

    expect(summary.lawsSynced).toBe(1)
    expect(summary.articlesWritten).toBe(articleFilter.length)

    // 输出的每个 markdown 节点过 S1-1 schema
    const mdFiles = readdirSync(outDir, { recursive: true, encoding: 'utf-8' }).filter(f =>
      f.endsWith('.md'),
    )
    expect(mdFiles.length).toBe(articleFilter.length)
    for (const f of mdFiles) {
      const { frontmatter, body } = parseNodeMarkdown(readFileSync(join(outDir, f), 'utf-8'))
      expect(NodeFrontmatterSchema.safeParse(frontmatter).success, f).toBe(true)
      expect(body.length).toBeGreaterThan(0)
    }

    // 若产生 edges JSONL（本回放为首拉无修订，可为 0 条），逐行合法
    const edgeFiles = readdirSync(outDir, { recursive: true, encoding: 'utf-8' }).filter(f =>
      f.endsWith('.jsonl'),
    )
    for (const f of edgeFiles) {
      expect(() => parseEdgeJsonl(readFileSync(join(outDir, f), 'utf-8'))).not.toThrow()
    }

    // 零"真实"网络：全部调用都命中回放域（flk.npc.gov.cn 前缀被 mock 捕获）
    expect(networkCalls.length).toBeGreaterThan(0)
    for (const u of networkCalls) {
      expect(u).toContain('flk.npc.gov.cn')
    }
  })
})
