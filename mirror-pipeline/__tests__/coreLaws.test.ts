/** 核心法 manifest 完整性 + 抽取器映射同步（防导入语料与 lawNames 漂移） */
import { describe, expect, it } from 'vitest'
import { CORE_LAWS } from '../coreLaws.ts'
import { resolveLawSlug } from '../../citation/extractor/lawNames.ts'

describe('CORE_LAWS manifest', () => {
  it('6 部；searchTitle/slug 唯一；生效日格式合法', () => {
    expect(CORE_LAWS.length).toBe(7)
    expect(new Set(CORE_LAWS.map(l => l.lawSlug)).size).toBe(7)
    expect(new Set(CORE_LAWS.map(l => l.searchTitle)).size).toBe(7)
    for (const l of CORE_LAWS) {
      expect(l.effectiveFrom, l.lawSlug).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(l.searchTitle.startsWith('中华人民共和国'), l.lawSlug).toBe(true)
    }
  })

  it('**同步不变量**：每部法的短名可被抽取器 resolveLawSlug 反解到 import slug', () => {
    // 这是引证可推理的前提：导入 slug 与 lawNames 映射必须一致（否则引证 slug=null 无法命中）
    for (const l of CORE_LAWS) {
      const shortName = l.searchTitle.replace(/^中华人民共和国/, '')
      const full = resolveLawSlug(l.searchTitle)
      const short = resolveLawSlug(shortName)
      expect(full, `全称 ${l.searchTitle} 未映射`).toBe(l.lawSlug)
      expect(short, `简称 ${shortName} 未映射`).toBe(l.lawSlug)
    }
  })

  it('劳动法/劳动合同法 slug 不混淆（子串不误配）', () => {
    expect(resolveLawSlug('劳动法')).toBe('laodongfa')
    expect(resolveLawSlug('劳动合同法')).toBe('laodonghetongfa')
  })
})
