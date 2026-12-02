/**
 * 中文数字解析（vault 共享：S1-2 拆条器条号、S1-4 引证抽取器条/款/项）。
 * 支持 一～九千九百九十九；"十三"="一十三" 简写。
 */

const CN_DIGITS: Record<string, number> = {
  零: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9,
}
const CN_UNITS: Record<string, number> = { 十: 10, 百: 100, 千: 1000 }

export const CN_NUMERAL_CHARS = '零一二三四五六七八九十百千'

export function parseChineseNumeral(s: string): number {
  let total = 0
  let current = 0
  for (const ch of s) {
    if (ch in CN_DIGITS) {
      current = CN_DIGITS[ch]!
    } else if (ch in CN_UNITS) {
      const unit = CN_UNITS[ch]!
      total += (current === 0 ? 1 : current) * unit // "十三" 的 十 前无数字 → 1
      current = 0
    } else {
      throw new Error(`无法解析中文数字字符 "${ch}"（${s}）`)
    }
  }
  return total + current
}

/** 中文或阿拉伯数字串 → 数值；两种混写不支持 */
export function parseCnOrArabic(s: string): number {
  if (/^\d+$/.test(s)) return parseInt(s, 10)
  return parseChineseNumeral(s)
}
