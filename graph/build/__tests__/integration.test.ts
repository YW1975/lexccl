import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'
import { buildGraph } from '../compile.ts'
import { buildCache, buildGraphIncremental } from '../incremental.ts'
import { computeSnapshotHash } from '../../../vault-schema/normalize.ts'

const HERE = dirname(fileURLToPath(import.meta.url))
const MINI_VAULT = join(HERE, '..', '..', '..', 'fixtures', 'mini-vault')

// C6：全量/增量一致性（关键）+ confirmed 跨编译保留
describe('C6 集成：全量/增量一致', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'lexccl-graph-int-'))
  afterAll(() => rmSync(tmp, { recursive: true, force: true }))

  it('改一节点后：增量编译 === 全量编译（逐字段）', () => {
    const vault = join(tmp, 'vault')
    cpSync(MINI_VAULT, vault, { recursive: true })

    const base = buildGraph(vault)
    const cache = buildCache(vault) // 增量缓存（含未变文件解析）
    // 改一个节点正文（更新其 snapshot_hash 保持 vault-ci 干净）
    const f = join(vault, 'tier-a', '法律', '民法典', '第509条@2021-01-01.md')
    const md = readFileSync(f, 'utf-8')
    const newBody = md.split('---')[2]!.trim() + '（修订补充说明）'
    const rebuilt = md.replace(/snapshot_hash: sha256:[0-9a-f]+/, `snapshot_hash: ${computeSnapshotHash(newBody)}`)
      .replace(/(\n---\n)[\s\S]*$/, `$1${newBody}\n`)
    writeFileSync(f, rebuilt)

    const full = buildGraph(vault)
    const incremental = buildGraphIncremental(vault, base, cache) // 复用缓存，仅重解析变更文件
    // 增量结果与全量逐字段相等（真增量：未变文件复用缓存，结果仍一致）
    expect(JSON.stringify(incremental)).toBe(JSON.stringify(full))
  })

  it('confirmed 边跨编译人工字段保留', () => {
    const vault = join(tmp, 'vault2')
    cpSync(MINI_VAULT, vault, { recursive: true })
    const g1 = buildGraph(vault)
    const g2 = buildGraph(vault)
    const c1 = g1.edges.filter(e => e.state === 'confirmed')
    const c2 = g2.edges.filter(e => e.state === 'confirmed')
    expect(JSON.stringify(c1)).toBe(JSON.stringify(c2)) // 两次编译 confirmed 边一致
    expect(c1.every(e => e.confirmed_by)).toBe(true)
  })
})
