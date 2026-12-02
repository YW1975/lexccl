import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseEdgeJsonl } from '../../vault-schema/edge.ts'
import { parseNodeId } from '../../vault-schema/nodeId.ts'
import type { EdgeRecord } from '../../vault-schema/edge.ts'

export function loadEdges(vaultDir: string): EdgeRecord[] {
  const dir = join(vaultDir, 'edges')
  if (!existsSync(dir)) return []
  return readdirSync(dir).filter(f => f.endsWith('.jsonl')).flatMap(f =>
    parseEdgeJsonl(readFileSync(join(dir, f), 'utf-8')),
  ).sort((a, b) => a.id.localeCompare(b.id))
}

/** 分片键：from 节点法源前缀（与 mini-vault 现有 edges/<prefix>.jsonl 布局一致） */
function shardKey(fromId: string): string {
  const slug = parseNodeId(fromId).slug
  // sifajieshi-hetong-65 → sifajieshi-hetong；minfadian-577 → minfadian；gaofa-... → anli（案例统一）
  const m = slug.match(/^(sifajieshi-[a-z]+|[a-z]+)/)
  const base = m ? m[1]! : slug
  if (/^(zhidao|gaofa|jing)/.test(slug)) return 'anli'
  if (/^(clause|template|ai)/.test(slug)) return 'tiaokuan'
  return base
}

export function saveEdges(vaultDir: string, edges: EdgeRecord[]): void {
  const dir = join(vaultDir, 'edges')
  mkdirSync(dir, { recursive: true })
  // 幂等：先清空全部现有分片（避免残留导致 loadEdges 重复），再按确定性分片全量重写
  for (const f of readdirSync(dir).filter(f => f.endsWith('.jsonl'))) {
    rmSync(join(dir, f))
  }
  const byShard = new Map<string, EdgeRecord[]>()
  for (const e of edges) {
    const shard = shardKey(e.from)
    const list = byShard.get(shard) ?? []
    list.push(e)
    byShard.set(shard, list)
  }
  for (const [shard, list] of byShard) {
    list.sort((a, b) => a.id.localeCompare(b.id))
    writeFileSync(join(dir, `${shard}.jsonl`), list.map(e => JSON.stringify(e)).join('\n') + '\n')
  }
}
