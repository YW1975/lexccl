/**
 * 法名 → vault slug 可配置映射（S1-4）。
 * 未知法名 → slug=null：抽取器不做存在性判断，未命中 vault 的引用
 * 走 S1-5 外部核验（FR-1.3）。映射表随 vault 建设持续扩充。
 */

export type LawSlugMap = Readonly<Record<string, string>>

/** key 为规范全称或通行简称（去书名号后精确匹配；先试全称再试去"中华人民共和国"前缀） */
export const DEFAULT_LAW_SLUGS: LawSlugMap = {
  中华人民共和国民法典: 'minfadian',
  民法典: 'minfadian',
  中华人民共和国公司法: 'gongsifa',
  公司法: 'gongsifa',
  中华人民共和国合同法: 'hetongfa',
  合同法: 'hetongfa',
  // prod-import-core-laws 批量入库同步（slug 对齐 legal/vault 导入产物）
  中华人民共和国劳动合同法: 'laodonghetongfa',
  劳动合同法: 'laodonghetongfa',
  中华人民共和国劳动法: 'laodongfa',
  劳动法: 'laodongfa',
  中华人民共和国个人信息保护法: 'gerenxinxi-baohufa',
  个人信息保护法: 'gerenxinxi-baohufa',
  中华人民共和国民事诉讼法: 'minshisusongfa',
  民事诉讼法: 'minshisusongfa',
  '最高人民法院关于适用〈中华人民共和国民法典〉合同编通则若干问题的解释': 'sifajieshi-hetong',
  '最高人民法院关于适用〈民法典〉合同编通则若干问题的解释': 'sifajieshi-hetong',
  最高人民法院关于审理买卖合同纠纷案件适用法律问题的解释: 'sifajieshi-maimai',
}

/** 司法解释类标题特征（kind 判定用，与 slug 映射解耦） */
export function looksLikeJudicialInterpretation(lawName: string): boolean {
  return /最高人民法院|最高人民检察院/.test(lawName) && /解释|规定|批复|纪要/.test(lawName)
}

export function resolveLawSlug(lawName: string, map: LawSlugMap = DEFAULT_LAW_SLUGS): string | null {
  if (map[lawName]) return map[lawName]!
  const stripped = lawName.replace(/^中华人民共和国/, '')
  if (map[stripped]) return map[stripped]!
  return null
}
