/**
 * 拆条器（spec D3.2）：flfgDetails content 树骨架 + FulltextAcquirer 正文
 * → 法/条 两级、一条一文件、条内款项保留 markdown 列表。
 */

import { computeSnapshotHash } from '../vault-schema/normalize.ts'
import type { FlkContentNode, FlkDetails } from './flkClient.ts'
import { MirrorError } from './flkClient.ts'
import { mapSxx, type SxxMap } from './sxxMap.ts'
import { parseChineseNumeral } from '../vault-schema/chineseNumeral.ts'

export interface SplitOptions {
  /** 法源 slug（节点 id 前缀），如 'minfadian' */
  lawSlug: string
  /** 生效日（版本日，= 节点 id @ 后缀） */
  effectiveFrom: string
  /** 仅拆这些条号（数字字符串）；provided 时任一条缺正文 → 抛错（fail-closed） */
  articleFilter?: readonly string[]
  /** 废止/修改法的区间终点（flk 不提供，manifest 供；repealed/amended 必需） */
  effectiveTo?: string | null
  jurisdiction?: string
  sourceUrl?: string
  sxxMap?: SxxMap
}

export interface ArticleFile {
  /** vault 相对路径，如 '法律/民法典/第577条.md' */
  relPath: string
  frontmatter: Record<string, unknown>
  body: string
}


/** 中文条号 → 阿拉伯数字字符串：'第五百七十七条' → '577'（"之一" 等分条暂不支持，遇到抛错） */
export function parseArticleNumber(title: string): string {
  const m = title.trim().match(/^第([零一二三四五六七八九十百千]+)条$/)
  if (!m) {
    throw new MirrorError('bad-article-number', `非条级标题或含分条后缀: "${title}"`)
  }
  try {
    return String(parseChineseNumeral(m[1]!))
  } catch (err) {
    throw new MirrorError('bad-article-number', (err as Error).message)
  }
}

/** 收集树中全部 条 级节点（title 严格匹配 第…条），按树序 */
export function collectArticleNodes(root: FlkContentNode): FlkContentNode[] {
  const out: FlkContentNode[] = []
  const walk = (n: FlkContentNode): void => {
    if (/^第[零一二三四五六七八九十百千]+条$/.test(n.title.trim())) {
      out.push(n)
    }
    for (const c of n.children ?? []) walk(c)
  }
  walk(root)
  return out
}

/** 法律性质 → vault 顶层目录 + 节点 type */
function classify(flxz: string): { dir: string; type: string } {
  if (flxz.includes('司法解释')) return { dir: '司法解释', type: 'judicial-interpretation' }
  if (flxz.includes('行政法规') || flxz.includes('条例')) return { dir: '行政法规', type: 'regulation' }
  return { dir: '法律', type: 'statute-article' }
}

/** 法名短化做目录名：'中华人民共和国民法典' → '民法典' */
function shortLawName(title: string): string {
  return title.replace(/^中华人民共和国/, '')
}

export function splitLaw(
  details: FlkDetails,
  fulltext: Map<string, string>,
  opts: SplitOptions,
): ArticleFile[] {
  const articles = collectArticleNodes(details.content)
  if (articles.length === 0) {
    throw new MirrorError('empty-tree', `${details.title}: 条文树为空或无条级节点（fail-closed）`)
  }
  const status = mapSxx(details.sxx, opts.sxxMap)
  // amended/repealed 必须有区间终点（schema 要求）；flk 不给废止/修改日 → manifest 供，缺则 fail-closed
  const needsEnd = status === 'repealed' || status === 'amended'
  if (needsEnd && (opts.effectiveTo === undefined || opts.effectiveTo === null)) {
    throw new MirrorError('effective-to-missing', `${details.title}: status=${status} 需 effectiveTo（flk 不提供废止/修改日，须 manifest 显式供），fail-closed`)
  }
  const effectiveTo = needsEnd ? opts.effectiveTo! : null
  const { dir, type } = classify(details.flxz)
  const lawDir = `${dir}/${shortLawName(details.title)}`

  const wanted = opts.articleFilter ? new Set(opts.articleFilter) : null
  const files: ArticleFile[] = []
  const missing: string[] = []

  for (const node of articles) {
    const num = parseArticleNumber(node.title)
    if (wanted && !wanted.has(num)) continue
    const body = fulltext.get(num)
    if (body === undefined || body.trim() === '') {
      missing.push(num)
      continue
    }
    files.push({
      // tier-a/ 前缀 + @版本 文件名：对齐 vault 读取端布局（loadVault 仅扫 tier-a/tier-b）
      // 与 mini-vault 约定一致（第577条@2021-01-01.md），防版本链文件名冲突
      relPath: `tier-a/${lawDir}/第${num}条@${opts.effectiveFrom}.md`,
      frontmatter: {
        id: `${opts.lawSlug}-${num}@${opts.effectiveFrom}`,
        type,
        title: `${details.title} ${node.title}`,
        tier: 'A',
        source: '国家法律法规数据库',
        source_url: opts.sourceUrl ?? `https://flk.npc.gov.cn/law-search/search/flfgDetails?bbbs=${details.bbbs}`,
        effective_from: opts.effectiveFrom,
        effective_to: effectiveTo,
        status,
        jurisdiction: opts.jurisdiction ?? 'CN-national',
        snapshot_hash: computeSnapshotHash(body),
      },
      body: body.trim(),
    })
  }

  if (missing.length > 0) {
    throw new MirrorError(
      'fulltext-missing',
      `${details.title}: 第 ${missing.slice(0, 10).join('、')} 条缺正文${missing.length > 10 ? ` 等 ${missing.length} 条` : ''}（fail-closed，不静默跳过）`,
    )
  }
  if (wanted) {
    const found = new Set(files.map(f => f.frontmatter['id'] as string))
    const notInTree = [...wanted].filter(
      n => !found.has(`${opts.lawSlug}-${n}@${opts.effectiveFrom}`),
    )
    if (notInTree.length > 0) {
      throw new MirrorError(
        'article-not-in-tree',
        `${details.title}: articleFilter 中第 ${notInTree.join('、')} 条不在条文树中（fail-closed）`,
      )
    }
  }
  return files
}
