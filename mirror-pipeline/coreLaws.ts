/**
 * 核心法 import manifest（prod-import-core-laws）：生产批量入库的法律清单。
 * 每部法：搜索标题 + vault slug + 生效日。slug 必须与抽取器 lawNames 映射同步
 * （否则引证到该法无法 resolve → 推理失效，见 coreLaws.test.ts 同步不变量）。
 * 仅含实测 sxx=3 现行法；废止法（sxx=1）需独立 effective_to 处理，不在此清单。
 */

export interface CoreLawEntry {
  searchTitle: string
  lawSlug: string
  effectiveFrom: string
  /** 废止/修改法区间终点（flk 不提供，manifest 供；sxx=1/2 必需） */
  effectiveTo?: string
}

export const CORE_LAWS: readonly CoreLawEntry[] = [
  { searchTitle: '中华人民共和国民法典', lawSlug: 'minfadian', effectiveFrom: '2021-01-01' },
  { searchTitle: '中华人民共和国公司法', lawSlug: 'gongsifa', effectiveFrom: '2024-07-01' },
  { searchTitle: '中华人民共和国劳动合同法', lawSlug: 'laodonghetongfa', effectiveFrom: '2013-07-01' },
  { searchTitle: '中华人民共和国劳动法', lawSlug: 'laodongfa', effectiveFrom: '2018-12-29' },
  { searchTitle: '中华人民共和国个人信息保护法', lawSlug: 'gerenxinxi-baohufa', effectiveFrom: '2021-11-01' },
  { searchTitle: '中华人民共和国民事诉讼法', lawSlug: 'minshisusongfa', effectiveFrom: '2024-01-01' },
  // 废止法：2021-01-01 被民法典取代（flk sxx=1；effectiveTo 领域知识供）
  { searchTitle: '中华人民共和国合同法', lawSlug: 'hetongfa', effectiveFrom: '1999-10-01', effectiveTo: '2021-01-01' },
]
