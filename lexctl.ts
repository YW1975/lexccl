#!/usr/bin/env node
/**
 * lexctl — LexCCL 法律 CLI（S1-2 建立骨架；S1-3 挂 vault check，S1-5 挂 cite check）。
 * 用法：
 *   lexctl mirror sync --replay <fixtures-dir> --out <dir>
 * --replay：录制回放模式（零真实网络）；生产模式（真实 flk 拉取）由人工/CI 显式启用，
 * 本轮不提供以防 agent 会话内误触真实源（R0 Q1/Q5 决议）。
 * 失败语义：任何错误 → stderr + exit 1（fail-closed，NFR-8）。
 */

import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { resolveDefaultPlaybook } from './cli-helpers.ts'
import { FlkClient, type FetchLike } from './mirror-pipeline/flkClient.ts'
import { RecordedAcquirer } from './mirror-pipeline/fulltext.ts'
import { runMirrorSync } from './mirror-pipeline/pipeline.ts'

function getFlag(argv: string[], name: string): string | undefined {
  const i = argv.indexOf(name)
  return i >= 0 ? argv[i + 1] : undefined
}


/** 回放 fetch：从录制目录提供 highSearch/flfgDetails 响应，绝不外呼 */
function replayFetch(recordedDir: string): FetchLike {
  return async url => {
    if (url.includes('/law-search/highSearch/highSearch')) {
      return {
        status: 200,
        json: async () =>
          JSON.parse(readFileSync(join(recordedDir, 'highSearch-minfadian.json'), 'utf-8')),
      }
    }
    if (url.includes('/law-search/search/flfgDetails')) {
      return {
        status: 200,
        json: async () =>
          JSON.parse(readFileSync(join(recordedDir, 'flfgDetails-minfadian.json'), 'utf-8')),
      }
    }
    throw new Error(`replay 模式禁止未录制的请求: ${url}`)
  }
}

async function main(argv: string[]): Promise<number> {
  const [cmd, sub, ...rest] = argv
  if (cmd === 'vault' && sub === 'check') {
    const dir = getFlag(rest, '--dir')
    if (!dir) {
      process.stderr.write('用法: lexctl vault check --dir <vault> [--json]\n')
      return 1
    }
    const { runVaultCheck } = await import('./vault-ci/index.ts')
    const result = runVaultCheck(dir)
    if (rest.includes('--json')) {
      process.stdout.write(JSON.stringify(result, null, 2) + '\n')
    } else {
      for (const d of result.diagnostics) {
        process.stdout.write(`[${d.severity}] ${d.check} ${d.file}: ${d.message}\n`)
      }
      process.stdout.write(
        `vault check: nodes=${result.nodeCount} edges=${result.edgeCount} errors=${result.errorCount} warnings=${result.warningCount} → ${result.ok ? 'OK' : 'FAIL'}\n`,
      )
    }
    return result.ok ? 0 : 1
  }
  if (cmd === 'research') {
    const flags = sub !== undefined ? [sub, ...rest] : rest
    const query = getFlag(flags, '--query')
    const sourcesFile = getFlag(flags, '--sources')
    const vaultDir = getFlag(flags, '--vault')
    if (!query || !sourcesFile || !vaultDir) {
      process.stderr.write('用法: lexctl research --query <q> --sources <json> --vault <dir> [--base-date <d>] [--json]\n')
      return 1
    }
    const { researchMemo } = await import('./skills/research/engine.ts')
    const sources = JSON.parse(readFileSync(sourcesFile, 'utf-8'))
    const r = await researchMemo(query, sources, { vaultDir, baseDate: getFlag(flags, '--base-date') ?? '2026-07-01' })
    if (flags.includes('--json')) process.stdout.write(JSON.stringify({ memo: r.memo, blocked: r.blocked }, null, 2) + '\n')
    else process.stdout.write(r.memo + `\n[核查门: ${r.blocked ? '不可放行' : '通过'}]\n`)
    return r.blocked ? 1 : 0
  }
  if (cmd === 'draft') {
    const flags = sub !== undefined ? [sub, ...rest] : rest
    const clausesFile = getFlag(flags, '--clauses')
    const title = getFlag(flags, '--title')
    const vaultDir = getFlag(flags, '--vault')
    if (!clausesFile || !title || !vaultDir) {
      process.stderr.write('用法: lexctl draft --clauses <json> --title <t> --vault <dir> [--base-date <d>] [--json]\n')
      return 1
    }
    const { draftContract } = await import('./skills/draft/engine.ts')
    const clauses = JSON.parse(readFileSync(clausesFile, 'utf-8'))
    const r = await draftContract(clauses, { vaultDir, baseDate: getFlag(flags, '--base-date') ?? '2026-07-01', title })
    if (flags.includes('--json')) process.stdout.write(JSON.stringify({ text: r.text, blocked: r.blocked }, null, 2) + '\n')
    else process.stdout.write(r.text + `\n[核查门: ${r.blocked ? '不可放行' : '通过'}]\n`)
    return r.blocked ? 1 : 0
  }
  if (cmd === 'redline' && sub !== 'docx') {
    const flags = sub !== undefined ? [sub, ...rest] : rest
    const oldF = getFlag(flags, '--old')
    const newF = getFlag(flags, '--new')
    const vaultDir = getFlag(flags, '--vault')
    if (!oldF || !newF || !vaultDir) {
      process.stderr.write('用法: lexctl redline --old <docx> --new <docx> --vault <dir> [--base-date <d>] [--json]\n')
      return 1
    }
    const { parseDocx } = await import('./doc-tools/parse/index.ts')
    const { redlineAnalysis } = await import('./skills/redline/engine.ts')
    const oldTree = (await parseDocx(readFileSync(oldF))).tree
    const newTree = (await parseDocx(readFileSync(newF))).tree
    const r = await redlineAnalysis(oldTree, newTree, { vaultDir, baseDate: getFlag(flags, '--base-date') ?? '2026-07-01' })
    if (flags.includes('--json')) process.stdout.write(JSON.stringify({ changes: r.changes, citedStatutes: r.citedStatutes, blocked: r.blocked }, null, 2) + '\n')
    else process.stdout.write(`redline: ${r.changes.length} 处变更，引用法条 ${r.citedStatutes.join(', ') || '无'}\n[核查门: ${r.blocked ? '不可放行' : '通过'}]\n`)
    return r.blocked ? 1 : 0
  }
  if (cmd === 'dd') {
    const flags = sub !== undefined ? [sub, ...rest] : rest
    const dir = getFlag(flags, '--dir')
    const matterDir = getFlag(flags, '--matter')
    const vaultDir = getFlag(flags, '--vault')
    if (!dir || !matterDir || !vaultDir) {
      process.stderr.write('用法: lexctl dd --dir <合同集> --matter <dir> --vault <dir> [--playbook <path>] [--json]\n')
      return 1
    }
    const { readdirSync } = await import('node:fs')
    const { loadMatter } = await import('./matter/discover.ts')
    const { runBatchDd } = await import('./skills/dd/batch.ts')
    const { PlaybookSchema } = await import('./skills/review-contract/playbook.ts')
    const m = loadMatter(matterDir)
    const pbPath = getFlag(flags, '--playbook') ?? resolveDefaultPlaybook()
    const playbook = PlaybookSchema.parse(JSON.parse(readFileSync(pbPath, 'utf-8')))
    const files = readdirSync(dir).filter(f => f.endsWith('.docx')).map(f => join(dir, f))
    const r = await runBatchDd(files, { playbook, matterId: m.frontmatter.matter_id, baseDate: m.frontmatter.base_date, vaultDir })
    if (flags.includes('--json')) process.stdout.write(JSON.stringify(r, null, 2) + '\n')
    else process.stdout.write(`dd: ${r.summary.total} 份（reviewed=${r.summary.reviewed} failed=${r.summary.failed} blocked=${r.summary.blocked}）\n`)
    return 0
  }
  if (cmd === 'promote') {
    // promote 是单词命令：其余 argv 全为 flag（sub 也是 flag），故从 [sub, ...rest] 解析
    const flags = sub !== undefined ? [sub, ...rest] : rest
    const slug = getFlag(flags, '--slug')
    const verifiedFile = getFlag(flags, '--verified')
    const vaultDir = getFlag(flags, '--vault')
    if (!slug || !verifiedFile || !vaultDir) {
      process.stderr.write('用法: lexctl promote --slug <s> --verified <json> --vault <dir> [--audit <dir>]\n')
      return 1
    }
    const { promoteToTierB } = await import('./graph/promote/promote.ts')
    const verified = JSON.parse(readFileSync(verifiedFile, 'utf-8'))
    const auditDir = getFlag(flags, '--audit')
    const r = promoteToTierB(verified, vaultDir, auditDir ? { auditDir } : {})
    process.stdout.write(`promote: ${r.nodeId} tier=B ${r.created ? '已建' : '已存在（去重）'} → ${r.path}\n`)
    return 0
  }
  if (cmd === 'hook' && sub === 'graph-route') {
    const chunks: Buffer[] = []
    for await (const c of process.stdin) chunks.push(c as Buffer)
    let payload: unknown = null
    try { payload = JSON.parse(Buffer.concat(chunks).toString('utf-8')) } catch { payload = null }
    const { decideGraphRoute } = await import('./hooks/graph-route/route.ts')
    const lx = (payload && typeof payload === 'object' ? (payload as Record<string, unknown>)['_lexccl'] : null) as Record<string, unknown> | null
    const vaultDir = (lx?.['vaultDir'] as string) ?? getFlag(rest, '--vault') ?? ''
    const matterDir = (lx?.['matterDir'] as string) ?? getFlag(rest, '--matter') ?? ''
    const out = decideGraphRoute(payload as never, { vaultDir, matterDir, hinted: new Set() })
    process.stdout.write(JSON.stringify(out))
    return 0
  }
  if (cmd === 'graph' && (sub === 'query' || sub === 'path' || sub === 'explain' || sub === 'impact')) {
    const graphPath = getFlag(rest, '--graph')
    if (!graphPath) {
      process.stderr.write('用法: lexctl graph <query|path|explain|impact> [args] --graph <graph.json> [--json]\n')
      return 1
    }
    const { loadGraph } = await import('./graph/query/loader.ts')
    const g = loadGraph(graphPath)
    const jsonOut = rest.includes('--json')
    if (sub === 'impact') {
      const root = rest[0]
      if (!root) { process.stderr.write('用法: lexctl graph impact <id> --graph <graph.json> [--transitive] [--base-date <d>] [--include-stale] [--json]\n'); return 1 }
      const { impact } = await import('./graph/query/impact.ts')
      const r = impact(g, root, {
        transitive: rest.includes('--transitive'),
        baseDate: getFlag(rest, '--base-date'),
        includeStale: rest.includes('--include-stale'),
      })
      if (jsonOut) process.stdout.write(JSON.stringify(r, null, 2) + '\n')
      else {
        process.stdout.write(`impact ${r.root}: ${r.affected.length} 受影响节点\n`)
        for (const a of r.affected) process.stdout.write(`  [${a.distance}] ${a.id} (${a.type})\n`)
      }
      return 0
    }
    if (sub === 'query') {
      const { queryNodes } = await import('./graph/query/query.ts')
      const nodes = queryNodes(g, { type: getFlag(rest, '--type'), tier: getFlag(rest, '--tier'), status: getFlag(rest, '--status'), slug: getFlag(rest, '--slug') })
      if (jsonOut) process.stdout.write(JSON.stringify(nodes, null, 2) + '\n')
      else process.stdout.write(`query: ${nodes.length} 节点\n${nodes.map(n => `  ${n.id} (${n.type})`).join('\n')}\n`)
      return 0
    }
    if (sub === 'path') {
      const { shortestPath } = await import('./graph/query/path.ts')
      const p2 = shortestPath(g, rest[0]!, rest[1]!)
      process.stdout.write((p2 ? p2.join(' → ') : '不可达') + '\n')
      return p2 ? 0 : 1
    }
    // explain
    const { explainNode } = await import('./graph/query/explain.ts')
    const steps = explainNode(g, rest[0]!)
    if (jsonOut) process.stdout.write(JSON.stringify(steps, null, 2) + '\n')
    else process.stdout.write(steps.map(st => `${st.edge.from} → ${st.edge.to}: ${st.edge.evidence.quote}${st.humanConfirmed ? ' [人工确认]' : ''}`).join('\n') + '\n')
    return 0
  }
  if (cmd === 'graph' && sub === 'build') {
    const vaultDir = getFlag(rest, '--vault')
    const outDir = getFlag(rest, '--out')
    if (!vaultDir || !outDir) {
      process.stderr.write('用法: lexctl graph build --vault <dir> --out <dir> [--incremental]\n')
      return 1
    }
    const { buildGraph } = await import('./graph/build/compile.ts')
    const { buildGraphIncremental, buildCache, loadCache, saveCache } = await import('./graph/build/incremental.ts')
    const { renderGraphReport } = await import('./graph/build/report.ts')
    const { writeFileSync: wf, mkdirSync: mk } = await import('node:fs')
    mk(outDir, { recursive: true })
    const cachePath = join(outDir, '.graph-cache.json')
    const incremental = rest.includes('--incremental')
    let g
    let mode = 'full'
    if (incremental) {
      // 增量契约：读 --out 目录上一轮持久化缓存作 baseline；
      // 命中→仅重解析变更文件；无缓存→全量 baseline（首次）。
      const prevCache = loadCache(cachePath)
      const cache = prevCache ?? buildCache(vaultDir)
      const stats = { reparsed: 0, reused: 0 }
      g = buildGraphIncremental(vaultDir, null, cache, stats)
      saveCache(cachePath, cache) // 更新缓存供下次
      mode = prevCache ? `incremental(reparsed=${stats.reparsed} reused=${stats.reused})` : 'incremental(baseline)'
    } else {
      g = buildGraph(vaultDir)
      saveCache(cachePath, buildCache(vaultDir)) // 全量后也落缓存，供后续增量 baseline
    }
    wf(join(outDir, 'graph.json'), JSON.stringify(g, null, 2) + '\n')
    wf(join(outDir, 'GRAPH_REPORT.md'), renderGraphReport(g))
    process.stdout.write(`graph build [${mode}]: nodes=${g.nodes.length} edges=${g.edges.length} communities=${g.communities.length} → ${outDir}\n`)
    return 0
  }
  if (cmd === 'edge' && (sub === 'confirm' || sub === 'reject')) {
    const id = rest[0]
    const by = getFlag(rest, '--by')
    const edgesFile = getFlag(rest, '--edges')
    if (!id || !by || !edgesFile) {
      process.stderr.write('用法: lexctl edge confirm|reject <id> --by <name> --edges <jsonl>\n')
      return 1
    }
    const { parseEdgeJsonl } = await import('./vault-schema/edge.ts')
    const { confirmEdge, rejectEdge } = await import('./graph/extract/confirm.ts')
    const edges = parseEdgeJsonl(readFileSync(edgesFile, 'utf-8'))
    const target = edges.find(e => e.id === id)
    if (!target) {
      process.stderr.write(`edge 不存在: ${id}\n`)
      return 1
    }
    const at = new Date().toISOString().slice(0, 10)
    const updated = sub === 'confirm' ? confirmEdge(target, { by, at }) : rejectEdge(target, { by, at })
    const { writeFileSync: wf } = await import('node:fs')
    wf(edgesFile, edges.map(e => JSON.stringify(e.id === id ? updated : e)).join('\n') + '\n')
    process.stdout.write(`edge ${sub}: ${id} → ${updated.state}\n`)
    return 0
  }
  if (cmd === 'review') {
    // review 是单词命令：其余 argv 全为 flag（sub 也是 flag），故从 [sub, ...rest] 解析
    const flags = sub !== undefined ? [sub, ...rest] : rest
    const file = getFlag(flags, '--file')
    const matterDir = getFlag(flags, '--matter')
    const vaultDir = getFlag(flags, '--vault')
    if (!file || !matterDir || !vaultDir) {
      process.stderr.write('用法: lexctl review --file <docx> --matter <dir> --vault <dir> [--playbook <path>] [--audit-dir <dir>] [--json]\n')
      return 1
    }
    const { parseDocx } = await import('./doc-tools/parse/index.ts')
    const { loadMatter } = await import('./matter/discover.ts')
    const { reviewContract, renderReport } = await import('./skills/review-contract/engine.ts')
    const { PlaybookSchema } = await import('./skills/review-contract/playbook.ts')
    const m = loadMatter(matterDir)
    const pbPath = getFlag(flags, '--playbook') ?? resolveDefaultPlaybook()
    const playbook = PlaybookSchema.parse(JSON.parse(readFileSync(pbPath, 'utf-8')))
    const tree = (await parseDocx(readFileSync(file))).tree
    const auditDir = getFlag(flags, '--audit-dir')
    const report = await reviewContract(tree, playbook, {
      matterId: m.frontmatter.matter_id,
      baseDate: m.frontmatter.base_date,
      vaultDir,
      ...(auditDir ? { auditDir } : {}),
    })
    if (flags.includes('--json')) {
      process.stdout.write(JSON.stringify(report, null, 2) + '\n')
    } else {
      process.stdout.write(renderReport(report) + '\n')
    }
    return report.blocked ? 1 : 0
  }
  if (cmd === 'approve') {
    const id = sub
    const approver = getFlag(rest, '--approver')
    const queueDir = getFlag(rest, '--queue')
    const approvers = (getFlag(rest, '--approvers') ?? '').split(',').filter(Boolean)
    if (!id || !approver || !queueDir || approvers.length === 0) {
      process.stderr.write('用法: lexctl approve <id> --approver <name> --queue <dir> --approvers <a,b>\n')
      return 1
    }
    const { approve } = await import('./hooks/outbound-gate/queue.ts')
    const a = approve({ queueDir, approvers }, id, approver, new Date().toISOString())
    process.stdout.write(`approve: ${a.id} → ${a.status}（approvals: ${a.approvals.join(', ')}）\n`)
    return 0
  }
  if (cmd === 'matter' && sub === 'check') {
    const dir = getFlag(rest, '--dir')
    if (!dir) {
      process.stderr.write('用法: lexctl matter check --dir <matter 目录>\n')
      return 1
    }
    const { loadMatter } = await import('./matter/discover.ts')
    const m = loadMatter(dir)
    const fm = m.frontmatter
    process.stdout.write(
      `matter check: ${fm.matter_id} type=${fm.matter_type} base_date=${fm.base_date} sensitivity=${fm.sensitivity} → OK\n`,
    )
    return 0
  }
  if (cmd === 'pdf' && sub === 'extract') {
    const file = getFlag(rest, '--file')
    if (!file) {
      process.stderr.write('用法: lexctl pdf extract --file <pdf> [--json] [--ocr-cmd <command>]\n')
      return 1
    }
    const { extractPdf, CommandOcrEngine } = await import('./doc-tools/pdf/index.ts')
    const ocrCmd = getFlag(rest, '--ocr-cmd')
    const result = await extractPdf(readFileSync(file), ocrCmd ? { ocr: new CommandOcrEngine({ command: ocrCmd }) } : {})
    if (rest.includes('--json')) {
      process.stdout.write(JSON.stringify(result, null, 2) + '\n')
    } else {
      process.stdout.write(result.text + '\n')
    }
    return 0
  }
  if (cmd === 'docx' && sub === 'redline') {
    const oldF = getFlag(rest, '--old')
    const newF = getFlag(rest, '--new')
    const outF = getFlag(rest, '--out')
    if (!oldF || !newF || !outF) {
      process.stderr.write('用法: lexctl docx redline --old <docx> --new <docx> --out <docx> [--author A] [--date ISO]\n')
      return 1
    }
    const { redlineDocx } = await import('./doc-tools/redline/index.ts')
    const result = await redlineDocx(readFileSync(oldF), readFileSync(newF), {
      author: getFlag(rest, '--author') ?? 'LexCCL',
      date: getFlag(rest, '--date') ?? new Date().toISOString().replace(/\.\d+Z$/, 'Z'),
    })
    const { writeFileSync: wf, mkdirSync: mk } = await import('node:fs')
    wf(outF, result.buffer)
    // 人工轨证据：样例落 visual-evidence（§151 目录）
    const evDir = join(import.meta.dirname ?? '.', '..', '.dual-agent', 'visual-evidence')
    try {
      mk(evDir, { recursive: true })
      wf(join(evDir, 'redline-sample.docx'), result.buffer)
    } catch { /* 证据目录写入失败不阻塞主流程 */ }
    process.stdout.write(`docx redline 完成: changes=${result.changes.length} → ${outF}\n`)
    return 0
  }
  if (cmd === 'docx' && sub === 'parse') {
    const file = getFlag(rest, '--file')
    if (!file) {
      process.stderr.write('用法: lexctl docx parse --file <docx> [--json]\n')
      return 1
    }
    const { parseDocx, serializeTree } = await import('./doc-tools/parse/index.ts')
    const result = await parseDocx(readFileSync(file))
    if (rest.includes('--json')) {
      process.stdout.write(JSON.stringify({ tree: JSON.parse(serializeTree(result.tree)), warnings: result.warnings }, null, 2) + '\n')
    } else {
      process.stdout.write(`docx parse: 条款 ${result.tree.children.length} 项，warnings ${result.warnings.length}\n`)
    }
    return 0
  }
  if (cmd === 'cite' && sub === 'check') {
    const file = getFlag(rest, '--file')
    const baseDate = getFlag(rest, '--base-date')
    const vaultDir = getFlag(rest, '--vault')
    if (!file || !baseDate || !vaultDir) {
      process.stderr.write(
        '用法: lexctl cite check --file <文书> --base-date <YYYY-MM-DD> --vault <dir> [--json]\n',
      )
      return 1
    }
    const { runCiteCheck } = await import('./citation/gate/gate.ts')
    const result = await runCiteCheck(readFileSync(file, 'utf-8'), { vaultDir, baseDate })
    if (rest.includes('--json')) {
      process.stdout.write(JSON.stringify(result, null, 2) + '\n')
    } else {
      for (const v of result.violations) {
        process.stdout.write(`[${v.severity}] ${v.rule} @${v.offset}: ${v.reason}\n`)
      }
      process.stdout.write(
        `cite check: citations=${result.stats.citations} hits=${result.stats.hits} violations=${result.violations.length} → ${result.blocked ? 'BLOCKED' : 'OK'}\n`,
      )
    }
    return result.blocked ? 1 : 0
  }
  if (cmd === 'cite' && sub === 'extract') {
    const file = getFlag(rest, '--file')
    if (!file) {
      process.stderr.write('用法: lexctl cite extract --file <文书> [--json]\n')
      return 1
    }
    const { extractCitations } = await import('./citation/extractor/extractor.ts')
    const citations = extractCitations(readFileSync(file, 'utf-8'))
    if (rest.includes('--json')) {
      process.stdout.write(JSON.stringify({ count: citations.length, citations }, null, 2) + '\n')
    } else {
      for (const c of citations) {
        process.stdout.write(
          `[${c.kind}] ${c.raw} → ${c.normalized_slug ?? '(未归一，待外部核验)'}\n`,
        )
      }
      process.stdout.write(`cite extract: ${citations.length} 条引证\n`)
    }
    return 0
  }
  if (cmd === 'mirror' && sub === 'sync') {
    const replayDir = getFlag(rest, '--replay')
    const outDir = getFlag(rest, '--out')
    if (!replayDir || !outDir) {
      process.stderr.write('用法: lexctl mirror sync --replay <fixtures-dir> --out <dir>\n')
      return 1
    }
    const fulltextPath = join(replayDir, 'fulltext-minfadian-sample.json')
    const articleFilter = Object.keys(
      JSON.parse(readFileSync(fulltextPath, 'utf-8')) as Record<string, string>,
    )
    const summary = await runMirrorSync({
      client: new FlkClient(replayFetch(replayDir)),
      acquirer: new RecordedAcquirer(fulltextPath),
      outDir,
      laws: [{ searchTitle: '中华人民共和国民法典', lawSlug: 'minfadian', articleFilter }],
    })
    process.stdout.write(
      `mirror sync 完成: laws=${summary.lawsSynced} articles=${summary.articlesWritten} skipped=${summary.skippedUnchanged}\n`,
    )
    return 0
  }
  process.stderr.write(`lexctl: 未知命令 "${argv.join(' ')}"（可用：vault check | cite check | cite extract | docx parse | docx redline | pdf extract | matter check | review | graph build/query/path/explain/impact | research | draft | redline | promote | dd | edge confirm/reject | approve | mirror sync）\n`)
  return 1
}

main(process.argv.slice(2)).then(
  code => process.exit(code),
  err => {
    process.stderr.write(`lexctl: ${err instanceof Error ? err.message : String(err)}\n`)
    process.exit(1)
  },
)
