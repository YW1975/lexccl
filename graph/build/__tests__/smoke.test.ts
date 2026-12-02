import { execFile } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { describe, expect, it } from 'vitest'
import { computeSnapshotHash } from '../../../vault-schema/normalize.ts'

const execFileP = promisify(execFile)
const HERE = dirname(fileURLToPath(import.meta.url))
const LEGAL = join(HERE, '..', '..', '..')
const VAULT = join(LEGAL, 'fixtures', 'mini-vault')

const buildCmd = (vault: string, out: string, extra: string[] = []) =>
  execFileP(process.execPath, [join(LEGAL, 'lexctl.ts'), 'graph', 'build', '--vault', vault, '--out', out, ...extra], { timeout: 30_000 })

// C7 smoke（§127：timeout 30s + mkdtemp/rmSync）
describe('C7 smoke：lexctl graph build 真实进程', () => {
  it('全量 → exit 0 + graph.json/GRAPH_REPORT.md 落盘可解析', async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'lexccl-graph-smoke-'))
    try {
      const { stdout } = await buildCmd(VAULT, tmp)
      expect(stdout).toMatch(/nodes=\d+/)
      const g = JSON.parse(readFileSync(join(tmp, 'graph.json'), 'utf-8')) as { nodes: unknown[] }
      expect(g.nodes.length).toBeGreaterThan(0)
      expect(existsSync(join(tmp, 'GRAPH_REPORT.md'))).toBe(true)
      expect(existsSync(join(tmp, '.graph-cache.json'))).toBe(true) // 缓存已持久化
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })

  it('--incremental：先全量→改一节点→增量，走增量路径且结果与全量一致', async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'lexccl-graph-inc-'))
    try {
      const vault = join(tmp, 'vault')
      cpSync(VAULT, vault, { recursive: true })
      const outInc = join(tmp, 'out-inc')

      // 首轮全量（建缓存 baseline）
      await buildCmd(vault, outInc)

      // 改一节点正文（保持 vault-ci 干净）
      const f = join(vault, 'tier-a', '法律', '民法典', '第509条@2021-01-01.md')
      const md = readFileSync(f, 'utf-8')
      const newBody = md.split('---')[2]!.trim() + '（增量测试补充）'
      writeFileSync(f, md.replace(/snapshot_hash: sha256:[0-9a-f]+/, `snapshot_hash: ${computeSnapshotHash(newBody)}`)
        .replace(/(\n---\n)[\s\S]*$/, `$1${newBody}\n`))

      // 增量构建：应命中缓存，仅重解析 1 个变更文件
      const { stdout: incOut } = await buildCmd(vault, outInc, ['--incremental'])
      expect(incOut).toMatch(/incremental\(reparsed=1 reused=\d+\)/) // 证据：真走增量、只重解析 1 文件

      // 与全量重算逐字节一致
      const outFull = join(tmp, 'out-full')
      await buildCmd(vault, outFull)
      expect(readFileSync(join(outInc, 'graph.json'), 'utf-8')).toBe(readFileSync(join(outFull, 'graph.json'), 'utf-8'))
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  }, 45_000)
})
