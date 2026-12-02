import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { extractCitations, type Citation } from '../extractor.ts'

const HERE = dirname(fileURLToPath(import.meta.url))

interface ExpectEntry {
  kind: string
  lawName?: string
  slug?: string | null
  num?: string
  kuan?: number
  xiang?: number
  caseNumber?: string
  no?: number
}
interface CitationSet {
  positive: Array<{ text: string; expect: ExpectEntry[] }>
  negative: Array<{ text: string }>
}

const SET: CitationSet = JSON.parse(
  readFileSync(join(HERE, 'fixtures', 'citation-set.json'), 'utf-8'),
)

/** 期望条目是否被某个抽取结果满足（字段级匹配） */
function matches(c: Citation, e: ExpectEntry): boolean {
  if (c.kind !== e.kind) return false
  if (e.lawName !== undefined && c.lawName !== e.lawName) return false
  if (e.slug !== undefined && c.normalized_slug !== e.slug) return false
  if (e.num !== undefined && c.article?.num !== e.num) return false
  if (e.kuan !== undefined && c.article?.kuan !== e.kuan) return false
  if (e.xiang !== undefined && c.article?.xiang !== e.xiang) return false
  if (e.caseNumber !== undefined && c.caseNumber !== e.caseNumber) return false
  if (e.no !== undefined && c.guidingCaseNo !== e.no) return false
  return true
}

// ── C1: 法条正例（全称/简称/中文/阿拉伯数字变体）────────────────
describe('C1 法条引证', () => {
  it('全称+中文数字', () => {
    const [c] = extractCitations('依据《中华人民共和国民法典》第五百七十七条。')
    expect(c!.kind).toBe('statute')
    expect(c!.normalized_slug).toBe('minfadian-577')
    expect(c!.article!.num).toBe('577')
    expect(c!.offset).toBe(2)
  })
  it('简称+阿拉伯数字', () => {
    const [c] = extractCitations('《民法典》第577条规定。')
    expect(c!.normalized_slug).toBe('minfadian-577')
  })
})

// ── C2: 司法解释（嵌套书名号）+ 案号 + 指导案例 ──────────────────
describe('C2 司法解释/案号/指导案例', () => {
  it('嵌套书名号解释', () => {
    const [c] = extractCitations(
      '《最高人民法院关于适用〈民法典〉合同编通则若干问题的解释》第六十五条。',
    )
    expect(c!.kind).toBe('judicial-interpretation')
    expect(c!.normalized_slug).toBe('sifajieshi-hetong-65')
  })
  it('案号（全角/半角括号）', () => {
    expect(extractCitations('（2023）最高法民终123号')[0]!.kind).toBe('case')
    expect(extractCitations('(2024)京04民初1001号')[0]!.caseNumber).toBe('(2024)京04民初1001号')
  })
  it('指导案例（含 指导性案例第N号 变体）→ 确定性 slug', () => {
    expect(extractCitations('指导案例15号')[0]!.normalized_slug).toBe('zhidao-anli-15')
    expect(extractCitations('指导性案例第167号')[0]!.guidingCaseNo).toBe(167)
  })
})

// ── C3: 条款项层级 + 中文数字 ────────────────────────────────────
describe('C3 条款项层级', () => {
  it('条+款+项（中文与阿拉伯混合场景各一）', () => {
    const [a] = extractCitations('《民法典》第四百九十七条第一款第二项。')
    expect(a!.article).toEqual({ num: '497', kuan: 1, xiang: 2 })
    const [b] = extractCitations('《个人信息保护法》第13条第1款第1项。')
    expect(b!.article).toEqual({ num: '13', kuan: 1, xiang: 1 })
  })
  it('之一 分条保留后缀且 slug 用主条号', () => {
    const [c] = extractCitations('《刑法》第二百六十六条之一。')
    expect(c!.article!.num).toBe('266之1')
  })
})

// ── C4: 负例零误报 ───────────────────────────────────────────────
describe('C4 负例不误报', () => {
  it.each(SET.negative.map(n => n.text))('零抽取: %s', text => {
    expect(extractCitations(text)).toEqual([])
  })
})

// ── C5: 测试集指标（spec 验收：召回 ≥98%，误报 <2%）──────────────
describe('C5 测试集指标', () => {
  it(`集合规模 ≥50（实际 ${SET.positive.length + SET.negative.length}）`, () => {
    expect(SET.positive.length + SET.negative.length).toBeGreaterThanOrEqual(50)
  })

  it('召回 ≥98% 且误报 <2%（机械计算）', () => {
    let expected = 0
    let found = 0
    let extractedTotal = 0
    let falsePositives = 0

    for (const { text, expect: exp } of SET.positive) {
      const cites = extractCitations(text)
      extractedTotal += cites.length
      expected += exp.length
      const used = new Set<number>()
      for (const e of exp) {
        const idx = cites.findIndex((c, i) => !used.has(i) && matches(c, e))
        if (idx >= 0) {
          used.add(idx)
          found++
        }
      }
      falsePositives += cites.length - used.size
    }
    for (const { text } of SET.negative) {
      const cites = extractCitations(text)
      extractedTotal += cites.length
      falsePositives += cites.length
    }

    const recall = found / expected
    const fpRate = extractedTotal === 0 ? 0 : falsePositives / extractedTotal
    expect(recall, `召回 ${found}/${expected}`).toBeGreaterThanOrEqual(0.98)
    expect(fpRate, `误报 ${falsePositives}/${extractedTotal}`).toBeLessThan(0.02)
  })
})

// ── C6: 未知法名 → slug=null 不抛错 ─────────────────────────────
describe('C6 未知法名', () => {
  it('抽取成功、slug=null、字段完整', () => {
    const [c] = extractCitations('《数据安全法》第二十一条。')
    expect(c!.kind).toBe('statute')
    expect(c!.lawName).toBe('数据安全法')
    expect(c!.normalized_slug).toBeNull()
    expect(c!.article!.num).toBe('21')
  })
  it('无条号的法名引用：抽取但 slug=null（无法定位条文）', () => {
    const [c] = extractCitations('本案应适用《民法典》的相关规定。')
    expect(c!.lawName).toBe('民法典')
    expect(c!.normalized_slug).toBeNull()
    expect(c!.article).toBeUndefined()
  })
})
