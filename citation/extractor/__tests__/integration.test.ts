import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { extractCitations } from '../extractor.ts'

const HERE = dirname(fileURLToPath(import.meta.url))

// C7: 混合文书端到端 golden（8 引证 + 干扰项混排）
describe('C7 集成：混合文书抽取 golden', () => {
  it('全字段 golden 比对（顺序按 offset）', () => {
    const doc = readFileSync(join(HERE, 'fixtures', 'mixed-doc.md'), 'utf-8')
    const cites = extractCitations(doc)
    const brief = cites.map(c => ({
      kind: c.kind,
      slug: c.normalized_slug,
      raw: c.raw.length > 30 ? c.raw.slice(0, 30) + '…' : c.raw,
    }))
    expect(brief).toEqual([
      { kind: 'statute', slug: 'minfadian-577', raw: '《中华人民共和国民法典》第五百七十七条' },
      { kind: 'statute', slug: 'minfadian-584', raw: '《民法典》第584条第一款' },
      { kind: 'judicial-interpretation', slug: 'sifajieshi-hetong-65', raw: '《最高人民法院关于适用\n〈民法典〉合同编通则若干问题的解释》…' },
      { kind: 'statute', slug: 'gongsifa-16', raw: '《公司法》第十六条第一款' },
      { kind: 'case', slug: null, raw: '（2023）最高法民终123号' },
      { kind: 'guiding-case', slug: 'zhidao-anli-15', raw: '指导案例15号' },
      { kind: 'case', slug: null, raw: '(2024)京04民初1001号' },
      { kind: 'statute', slug: null, raw: '《数据安全法》第二十一条' },
    ])
  })
})
