/**
 * 中文法律引证抽取器（spec D5.1）：规则/正则为主，确定性、可测试。
 * 识别四类：法条 / 司法解释条文（嵌套书名号）/ 裁判文书案号 / 指导案例。
 * 输出带 offset 供 S1-5 核查门定位违规。
 */

import { CN_NUMERAL_CHARS, parseCnOrArabic } from '../../vault-schema/chineseNumeral.ts'
import {
  looksLikeJudicialInterpretation,
  resolveLawSlug,
  type LawSlugMap,
} from './lawNames.ts'

export type CitationKind = 'statute' | 'judicial-interpretation' | 'case' | 'guiding-case'

export interface ArticleRef {
  /** 条号（数字字符串，如 '577'；'577之一' 保留后缀 → '577之一'） */
  num: string
  /** 款号（数字） */
  kuan?: number
  /** 项号（数字） */
  xiang?: number
}

export interface Citation {
  /** 原文片段 */
  raw: string
  kind: CitationKind
  /** 法名（去书名号；case 类为 null） */
  lawName: string | null
  /** vault 条文 slug（<law>-<条号>），法名未知或非法条类 → null */
  normalized_slug: string | null
  article?: ArticleRef
  /** 案号（case 类），如 （2023）最高法民终123号 */
  caseNumber?: string
  /** 指导案例编号（guiding-case 类） */
  guidingCaseNo?: number
  /** 在输入文本中的起始偏移 */
  offset: number
}

const NUM = `[0-9${CN_NUMERAL_CHARS}]+`
// 法名：《…》支持一层嵌套〈…〉
const LAW_NAME = `《((?:[^《》〈〉]|〈[^〈〉]*〉)+)》`
// 条款项：第X条(之N)?(第Y款)?(第Z项)?
const ARTICLE = `第(${NUM})条(之(${NUM}))?(?:第(${NUM})款)?(?:第(${NUM})项)?`

const STATUTE_RE = new RegExp(`${LAW_NAME}\\s*(${ARTICLE})?`, 'g')
// 同法多条连引的续接：紧跟连接词的 第X条…（如 "第585条与第584条"、"第496条、第497条"）
const FOLLOWON_RE = new RegExp(`^\\s*(?:与|、|和|及|以及|或者|或|至)\\s*(${ARTICLE})`)
// 案号：（2023）最高法民终123号 / (2024)京04民初1001号
const CASE_RE = /[（(](\d{4})[)）]([一-龥]{1,8}\d{0,4})(民初|民终|民再|民申|刑初|刑终|行初|行终|执|民特|商初|商终)(\d+)号/g
// 指导案例：指导案例15号 / 指导性案例第15号
const GUIDING_RE = new RegExp(`指导(?:性)?案例第?(${NUM})号`, 'g')

/** 法源类文书名单：书名号内容须含这些词尾之一才视为法源（排除《XX合同》《XX协议》等） */
const LAW_TITLE_HINT = /(法|条例|解释|规定|批复|纪要|细则|办法|决定|宪法|法典)$|(解释|规定|批复|纪要)（?/

function toArticleRef(m: RegExpExecArray): ArticleRef | undefined {
  const numRaw = m[3]
  if (!numRaw) return undefined
  const zhiSuffix = m[5]
  const ref: ArticleRef = {
    num: String(parseCnOrArabic(numRaw)) + (zhiSuffix ? `之${parseCnOrArabic(zhiSuffix)}` : ''),
  }
  if (m[6]) ref.kuan = parseCnOrArabic(m[6])
  if (m[7]) ref.xiang = parseCnOrArabic(m[7])
  return ref
}

export interface ExtractOptions {
  lawSlugs?: LawSlugMap
}

export function extractCitations(text: string, opts: ExtractOptions = {}): Citation[] {
  const out: Citation[] = []

  // ── 法条/司法解释：《法名》第X条… ──────────────────────────────
  STATUTE_RE.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = STATUTE_RE.exec(text)) !== null) {
    // 法名去除内部空白：文书排版会把长法名折行（与 normalize 全删空白语义一致）
    const lawName = m[1]!.replace(/\s+/g, '')
    // 法源过滤：非法源书名号（《XX合同》《人民日报》…）→ 不抽取（C4 负例）
    if (!LAW_TITLE_HINT.test(lawName)) continue
    const article = toArticleRef(m)
    const kind: CitationKind = looksLikeJudicialInterpretation(lawName)
      ? 'judicial-interpretation'
      : 'statute'
    const slugBase = resolveLawSlug(lawName, opts.lawSlugs)
    const emit = (art: ArticleRef | undefined, raw: string, offset: number): void => {
      out.push({
        raw: raw.trim(),
        kind,
        lawName,
        normalized_slug:
          slugBase && art ? `${slugBase}-${art.num.split('之')[0]}` : null,
        ...(art ? { article: art } : {}),
        offset,
      })
    }
    emit(article, m[0]!, m.index)

    // 同法多条连引：从主匹配末尾续扫 "（连接词）第X条…"，法名上下文延续
    if (article) {
      let cursor = STATUTE_RE.lastIndex
      let fm: RegExpMatchArray | null
      while ((fm = text.slice(cursor).match(FOLLOWON_RE)) !== null) {
        // 复用 toArticleRef 的分组序（构造同构 exec 数组：整体/法名占位/article 起始组对齐）
        const fake = [fm[0], '', fm[1], fm[2], fm[3], fm[4], fm[5], fm[6]] as unknown as RegExpExecArray
        const followArt = toArticleRef(fake)
        if (!followArt) break
        const artStart = cursor + fm[0]!.indexOf('第')
        emit(followArt, fm[1]!, artStart)
        cursor += fm[0]!.length
      }
      STATUTE_RE.lastIndex = cursor
    }
  }

  // ── 案号 ────────────────────────────────────────────────────────
  CASE_RE.lastIndex = 0
  while ((m = CASE_RE.exec(text)) !== null) {
    out.push({
      raw: m[0]!,
      kind: 'case',
      lawName: null,
      normalized_slug: null, // 案号 → vault slug 的解析归 S1-5（外部核验入账本）
      caseNumber: m[0]!,
      offset: m.index,
    })
  }

  // ── 指导案例 ────────────────────────────────────────────────────
  GUIDING_RE.lastIndex = 0
  while ((m = GUIDING_RE.exec(text)) !== null) {
    const no = parseCnOrArabic(m[1]!)
    out.push({
      raw: m[0]!,
      kind: 'guiding-case',
      lawName: null,
      normalized_slug: `zhidao-anli-${no}`, // 编号确定性映射
      guidingCaseNo: no,
      offset: m.index,
    })
  }

  return out.sort((a, b) => a.offset - b.offset)
}
