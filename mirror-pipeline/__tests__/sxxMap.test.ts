/** sxxMap：废止/修改码映射（前端 L4e 逆向核实）+ 未知码 fail-closed */
import { describe, expect, it } from 'vitest'
import { mapSxx } from '../sxxMap.ts'
import { MirrorError } from '../flkClient.ts'

describe('sxxMap 状态码映射', () => {
  it('前端 L4e 核实：1=已废止/2=已修改/3=有效', () => {
    expect(mapSxx(1)).toBe('repealed')
    expect(mapSxx(2)).toBe('amended')
    expect(mapSxx(3)).toBe('effective')
  })
  it('未核实码（如 4 尚未生效 / 未知）仍 fail-closed', () => {
    expect(() => mapSxx(4)).toThrow(MirrorError)
    expect(() => mapSxx(99)).toThrow(/未知时效性代码/)
  })
})
