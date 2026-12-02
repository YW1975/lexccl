/**
 * 确定性 Leiden 社区检测（S3-2，R0-Q3 锁定不降级——完整三阶段）。
 * moveNodes（local-moving）+ refinePartition（refinement）+ aggregateGraph（aggregation），
 * 迭代至无改进。确定性：固定 id 升序访问 + tie-break 取代表 id 小者 + 无随机。
 */

export interface GraphAdjacency {
  nodes: string[]
  edges: Array<{ a: string; b: string }>
}

export interface Community {
  id: string
  members: string[]
}

/** 加权无向图（aggregation 层用加权节点/边） */
interface WGraph {
  nodes: string[]
  adj: Map<string, Map<string, number>>
  selfLoop: Map<string, number>
  degree: Map<string, number>
  m2: number
}

function emptyW(nodes: string[]): WGraph {
  const adj = new Map<string, Map<string, number>>()
  const selfLoop = new Map<string, number>()
  const degree = new Map<string, number>()
  for (const n of nodes) {
    adj.set(n, new Map())
    selfLoop.set(n, 0)
    degree.set(n, 0)
  }
  return { nodes: [...nodes], adj, selfLoop, degree, m2: 0 }
}

function buildW(nodes: string[], edges: Array<{ a: string; b: string; w?: number }>): WGraph {
  const g = emptyW(nodes)
  for (const e of edges) {
    const w = e.w ?? 1
    if (e.a === e.b) {
      g.selfLoop.set(e.a, g.selfLoop.get(e.a)! + w)
      g.degree.set(e.a, g.degree.get(e.a)! + 2 * w)
      g.m2 += 2 * w
      continue
    }
    g.adj.get(e.a)!.set(e.b, (g.adj.get(e.a)!.get(e.b) ?? 0) + w)
    g.adj.get(e.b)!.set(e.a, (g.adj.get(e.b)!.get(e.a) ?? 0) + w)
    g.degree.set(e.a, g.degree.get(e.a)! + w)
    g.degree.set(e.b, g.degree.get(e.b)! + w)
    g.m2 += 2 * w
  }
  return g
}

/** local-moving：每节点移入模块度增益最大的邻居社区（确定性 tie-break：社区代表 id 小者） */
function moveNodes(g: WGraph, comm: Map<string, string>): boolean {
  const commTot = new Map<string, number>()
  for (const n of g.nodes) commTot.set(comm.get(n)!, (commTot.get(comm.get(n)!) ?? 0) + g.degree.get(n)!)
  let improvedAny = false
  let moved = true
  while (moved) {
    moved = false
    for (const n of [...g.nodes].sort()) {
      const curC = comm.get(n)!
      const kn = g.degree.get(n)!
      commTot.set(curC, commTot.get(curC)! - kn)
      const neiW = new Map<string, number>()
      neiW.set(curC, 0)
      for (const [nb, w] of g.adj.get(n)!) {
        const cb = comm.get(nb)!
        neiW.set(cb, (neiW.get(cb) ?? 0) + w)
      }
      let bestC = curC
      let bestGain = (neiW.get(curC) ?? 0) - (kn * (commTot.get(curC) ?? 0)) / g.m2
      for (const c of [...neiW.keys()].sort()) {
        const gain = neiW.get(c)! - (kn * (commTot.get(c) ?? 0)) / g.m2
        if (gain > bestGain + 1e-12 || (Math.abs(gain - bestGain) < 1e-12 && c < bestC)) {
          bestGain = gain
          bestC = c
        }
      }
      comm.set(n, bestC)
      commTot.set(bestC, (commTot.get(bestC) ?? 0) + kn)
      if (bestC !== curC) {
        moved = true
        improvedAny = true
      }
    }
  }
  return improvedAny
}

/**
 * refinement：每个社区内部节点重起为 singleton，仅在同父社区内做确定性局部合并
 * （Leiden 区别于 Louvain 的关键，保证社区内连通）。
 */
function refine(g: WGraph, comm: Map<string, string>): Map<string, string> {
  const refined = new Map<string, string>()
  for (const n of g.nodes) refined.set(n, n)

  const byParent = new Map<string, string[]>()
  for (const n of g.nodes) {
    const p = comm.get(n)!
    if (!byParent.has(p)) byParent.set(p, [])
    byParent.get(p)!.push(n)
  }

  const refTot = new Map<string, number>()
  for (const n of g.nodes) refTot.set(n, g.degree.get(n)!)

  for (const [, members] of [...byParent.entries()].sort()) {
    const memberSet = new Set(members)
    for (const n of [...members].sort()) {
      const kn = g.degree.get(n)!
      const curR = refined.get(n)!
      const neiW = new Map<string, number>()
      for (const [nb, w] of g.adj.get(n)!) {
        if (!memberSet.has(nb)) continue
        const rb = refined.get(nb)!
        neiW.set(rb, (neiW.get(rb) ?? 0) + w)
      }
      refTot.set(curR, refTot.get(curR)! - kn)
      let bestR = curR
      let bestGain = 0
      for (const r of [...neiW.keys()].sort()) {
        if (r === curR) continue
        const gain = neiW.get(r)! - (kn * (refTot.get(r) ?? 0)) / g.m2
        if (gain > bestGain + 1e-12 || (Math.abs(gain - bestGain) < 1e-12 && r < bestR)) {
          bestGain = gain
          bestR = r
        }
      }
      refined.set(n, bestR)
      refTot.set(bestR, (refTot.get(bestR) ?? 0) + kn)
    }
  }
  return refined
}

/** aggregation：每个 refined 社区 → 超节点；边加权聚合；父社区映射继承 */
function aggregate(
  g: WGraph,
  refined: Map<string, string>,
  comm: Map<string, string>,
): { graph: WGraph; comm: Map<string, string>; expand: Map<string, string[]> } {
  const superNodes = [...new Set(refined.values())].sort()
  const edgeAcc = new Map<string, number>()
  for (const n of g.nodes) {
    const rn = refined.get(n)!
    edgeAcc.set(`${rn}\t${rn}`, (edgeAcc.get(`${rn}\t${rn}`) ?? 0) + g.selfLoop.get(n)!)
    for (const [nb, w] of g.adj.get(n)!) {
      const rnb = refined.get(nb)!
      if (rn === rnb) {
        edgeAcc.set(`${rn}\t${rn}`, (edgeAcc.get(`${rn}\t${rn}`) ?? 0) + w / 2)
      } else if (rn < rnb) {
        edgeAcc.set(`${rn}\t${rnb}`, (edgeAcc.get(`${rn}\t${rnb}`) ?? 0) + w)
      }
    }
  }
  const superEdges: Array<{ a: string; b: string; w: number }> = []
  for (const [k, w] of edgeAcc) {
    const [a, b] = k.split('\t') as [string, string]
    if (w > 0) superEdges.push({ a, b, w })
  }
  const graph = buildW(superNodes, superEdges)
  const superComm = new Map<string, string>()
  for (const n of g.nodes) superComm.set(refined.get(n)!, comm.get(n)!)
  const expand = new Map<string, string[]>()
  for (const n of g.nodes) {
    const rn = refined.get(n)!
    if (!expand.has(rn)) expand.set(rn, [])
    expand.get(rn)!.push(n)
  }
  return { graph, comm: superComm, expand }
}

export function detectCommunities(graph: GraphAdjacency): Community[] {
  let g = buildW(graph.nodes, graph.edges.map(e => ({ a: e.a, b: e.b })))
  let toOriginal = new Map<string, string[]>()
  for (const n of g.nodes) toOriginal.set(n, [n])

  const comm = new Map<string, string>()
  for (const n of g.nodes) comm.set(n, n)

  if (g.m2 > 0) {
    for (let level = 0; level < 100; level++) {
      const improved = moveNodes(g, comm)
      const refined = refine(g, comm)
      const refinedCount = new Set(refined.values()).size
      const converged = !improved && refinedCount === g.nodes.length
      if (converged || g.nodes.length <= 1) break
      const aggregated = aggregate(g, refined, comm)
      const nextToOriginal = new Map<string, string[]>()
      for (const [superNode, originals] of aggregated.expand) {
        const all: string[] = []
        for (const o of originals) all.push(...toOriginal.get(o)!)
        nextToOriginal.set(superNode, all)
      }
      g = aggregated.graph
      toOriginal = nextToOriginal
      comm.clear()
      for (const [k, v] of aggregated.comm) comm.set(k, v)
    }
  }

  const byComm = new Map<string, string[]>()
  for (const superNode of g.nodes) {
    const c = comm.get(superNode)!
    const originals = toOriginal.get(superNode)!
    if (!byComm.has(c)) byComm.set(c, [])
    byComm.get(c)!.push(...originals)
  }
  const communities: Community[] = []
  for (const members of byComm.values()) {
    members.sort()
    communities.push({ id: members[0]!, members })
  }
  communities.sort((a, b) => a.id.localeCompare(b.id))
  return communities
}
