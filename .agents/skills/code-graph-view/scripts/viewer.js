/* Shared graph algorithms: used unchanged by the browser and Node assertions. */
(function (root) {
  'use strict';
  const KINDS = { file: '文件', function: '函数', test: '测试记录', type: '类型 / 类', data: '数据符号', instruction: 'skill / 指令', other: '其他符号' };
  const NODE_LIMIT = 100, EDGE_LIMIT = 250;
  const str = x => x == null ? '' : String(x);
  function kind(n) {
    if (n.decl_kind === 'test') return 'test';
    if (/\(skill\)|\(policy\)|\(rule\)|\(seat\)/i.test(str(n.label)) || /^rll_(skill|policy|rule|doc|seat)_/.test(str(n.id))) return 'instruction';
    if (n.decl_kind === 'function' || /\(\)$/.test(str(n.label))) return 'function';
    if (['type', 'class'].includes(n.decl_kind)) return 'type';
    if (n.decl_kind === 'data') return 'data';
    const file = str(n.source_file).replace(/\\/g, '/');
    if (file && [file, file.split('/').pop()].includes(n.label)) return 'file';
    return 'other';
  }
  class Graph {
    constructor(raw) {
      this.nodes = new Map(); this.edges = []; this.out = new Map(); this.inc = new Map(); this.dangling = 0;
      for (const n of raw.nodes) {
        const id = str(n.id), label = str(n.label || id), file = str(n.source_file);
        this.nodes.set(id, { id, label, file, line: str(n.source_location), observation: str(n.observation), kind: kind(n), search: `${label}\n${file}\n${id}`.toLowerCase() });
        this.out.set(id, []); this.inc.set(id, []);
      }
      for (const [i, e] of (raw.links || raw.edges || []).entries()) {
        const source = str(e.source), target = str(e.target);
        if (!this.nodes.has(source) || !this.nodes.has(target)) { this.dangling++; continue; }
        const edge = { id: i, source, target, relation: str(e.relation || e.type || 'unknown'), confidence: str(e.confidence), file: str(e.source_file), line: str(e.source_location), observation: str(e.observation) };
        this.edges.push(edge); this.out.get(source).push(edge); this.inc.get(target).push(edge);
      }
    }
    search(query, nodeKind = 'all', limit = 60) {
      const q = str(query).trim().toLowerCase(), matches = [];
      let total = 0;
      for (const n of this.nodes.values()) if ((nodeKind === 'all' || n.kind === nodeKind) && n.search.includes(q)) {
        total++; if (matches.length < limit) matches.push(n);
      }
      return { matches, total };
    }
    accepts(e, opts) {
      return opts.mode === 'calls' ? e.relation === 'calls' || (opts.indirect && e.relation === 'indirect_call') : opts.relation === 'all' || !opts.relation || e.relation === opts.relation;
    }
    acceptsNode(id, start, opts) { return id === start || !opts.kind || opts.kind === 'all' || this.nodes.get(id).kind === opts.kind; }
    path(start, target, opts = {}) {
      if (!this.nodes.has(start) || !this.nodes.has(target)) return null;
      const queue = [start], prior = new Map([[start, null]]);
      for (let i = 0; i < queue.length; i++) {
        const at = queue[i];
        if (at === target) {
          const nodes = [at], edges = []; let cur = at;
          while (prior.get(cur)) { const e = prior.get(cur); edges.push(e); nodes.push(e.source); cur = e.source; }
          return { nodes: nodes.reverse(), edges: edges.reverse() };
        }
        for (const e of this.out.get(at)) if (this.accepts(e, { ...opts, mode: 'calls' }) && this.acceptsNode(e.target, start, opts) && !prior.has(e.target)) {
          prior.set(e.target, e); queue.push(e.target);
        }
      }
      return null;
    }
    view(start, opts = {}) {
      const empty = { nodes: [], edges: [], candidateNodes: 0, candidateEdges: 0, truncated: false, levels: new Map(), path: false, noPath: false };
      if (!this.nodes.has(start)) return empty;
      const levels = new Map([[start, 0]]);
      let ids, candidates;
      if (opts.mode === 'calls' && opts.target) {
        const found = this.path(start, opts.target, opts);
        if (!found) return { ...empty, nodes: [this.nodes.get(start)], candidateNodes: 1, levels, path: true, noPath: true };
        ids = found.nodes; candidates = found.edges; ids.forEach((id, i) => levels.set(id, i));
      } else {
        const hops = Math.max(1, Math.min(3, Number(opts.hops) || 1));
        const direction = opts.mode === 'calls' ? 'out' : (opts.direction || 'out');
        ids = [start];
        for (let i = 0; i < ids.length; i++) {
          const id = ids[i], depth = levels.get(id);
          if (depth >= hops) continue;
          const next = direction === 'out' ? this.out.get(id) : direction === 'in' ? this.inc.get(id) : [...this.out.get(id), ...this.inc.get(id)];
          for (const e of next) {
            const other = e.source === id ? e.target : e.source;
            if (this.accepts(e, opts) && this.acceptsNode(other, start, opts) && !levels.has(other)) { levels.set(other, depth + 1); ids.push(other); }
          }
        }
        candidates = this.edges.filter(e => levels.has(e.source) && levels.has(e.target) && this.accepts(e, opts));
      }
      const shown = new Set(ids.slice(0, NODE_LIMIT));
      const edges = candidates.filter(e => shown.has(e.source) && shown.has(e.target)).slice(0, EDGE_LIMIT);
      return { nodes: [...shown].map(id => this.nodes.get(id)), edges, levels,
        candidateNodes: ids.length, candidateEdges: candidates.length,
        truncated: ids.length > shown.size || candidates.length > edges.length,
        path: opts.mode === 'calls' && !!opts.target, noPath: false };
    }
  }
  // Tarjan runs only on the bounded displayed graph (at most 100 vertices).
  // An edge belongs to a directed cycle iff both ends share a nontrivial SCC,
  // or it is a self-loop. A diamond has no nontrivial SCC.
  function cycles(nodes, edges) {
    const adjacency = new Map(nodes.map(n => [n.id, []]));
    edges.forEach(e => adjacency.get(e.source).push(e.target));
    const index = new Map(), low = new Map(), onStack = new Set(), stack = [], groups = new Map();
    let counter = 0, group = 0;
    function visit(id) {
      index.set(id, counter); low.set(id, counter++); stack.push(id); onStack.add(id);
      for (const next of adjacency.get(id)) {
        if (!index.has(next)) { visit(next); low.set(id, Math.min(low.get(id), low.get(next))); }
        else if (onStack.has(next)) low.set(id, Math.min(low.get(id), index.get(next)));
      }
      if (low.get(id) === index.get(id)) { let next; do { next = stack.pop(); onStack.delete(next); groups.set(next, group); } while (next !== id); group++; }
    }
    nodes.forEach(n => { if (!index.has(n.id)) visit(n.id); });
    const cycleEdges = new Set(edges.filter(e => groups.get(e.source) === groups.get(e.target)).map(e => e.id));
    const cycleNodes = new Set(); edges.forEach(e => { if (cycleEdges.has(e.id)) { cycleNodes.add(e.source); cycleNodes.add(e.target); } });
    return { edges: cycleEdges, nodes: cycleNodes };
  }
  const api = { Graph, cycles, kind, KINDS, NODE_LIMIT, EDGE_LIMIT };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof document === 'undefined') return;
  root.CodeGraph = api;
  const raw = JSON.parse(document.getElementById('graph-data').textContent), staticGraph = new Graph(raw), meta = raw.meta;
  const evidence = raw.runtime || { state: 'missing', message: '未加载覆盖证据', source: '未知', nodes: [], links: [] };
  let graph = staticGraph, coverageGraph = null;
  const $ = id => document.getElementById(id);
  const el = (tag, text, className) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (className) e.className = className; return e; };
  let selected = null, target = null;
  const isCoverage = () => $('dataset').value === 'coverage';
  function option(select, value, label) { const e = el('option', label); e.value = value; select.append(e); }
  Object.entries(KINDS).forEach(([k, v]) => option($('kind'), k, v));
  [...new Set(graph.edges.map(e => e.relation))].sort().forEach(r => option($('relation'), r, r));
  $('freshness').textContent = `${meta.project} · ${meta.freshness === 'fresh-at-render' ? '生成时已核对工作树；打开后不会自动刷新' : '快照：未核对当前工作树'} · 生成 ${meta.generatedAt} · 提交 ${meta.builtAtCommit || '未知'} · 来源 ${meta.source}`;
  $('coverage-status').textContent = `${evidence.message} · 来源 ${evidence.source}${evidence.state === 'available' && evidence.version === 2 ? ` · 装配 ${evidence.assembledAt || '未知'}（不是统一采集日期）；单条记录的版本与时间见节点/关系详情。` : evidence.state === 'available' ? ` · 采集 ${evidence.createdAt || '未知'} · 覆盖提交 ${evidence.builtAtCommit || '未知'} · 工作树标签 ${evidence.tree || '未知'} · 与静态提交标签${evidence.comparison}。标签相同也不证明符合当前工作树。` : ''} 仅本次授权并开启覆盖的测试会刷新对应记录；其它记录保留旧日期；仅反映配置采集范围内的执行，未记录不等于未执行。`;
  function opts() { return { mode: $('mode').value, direction: $('direction').value, hops: Number($('hops').value), relation: $('relation').value, kind: $('kind').value, indirect: $('indirect').checked, target }; }
  function select(id) { selected = id; draw(); }
  function resultButton(n, callback) {
    const b = el('button', n.label); b.dataset.id = n.id;
    b.append(el('small', `${KINDS[n.kind]} · ${n.file || '无源码路径'} ${n.line} · ${n.id}`)); b.onclick = () => callback(n.id); return b;
  }
  function search() {
    const found = graph.search($('search').value, $('kind').value);
    $('search-count').textContent = `匹配 ${found.total} 个节点，显示前 ${found.matches.length} 个；输入更多文字可缩小范围。`;
    $('results').replaceChildren(...found.matches.map(n => resultButton(n, select)));
    if (!found.total) $('results').append(el('p', '没有匹配节点；试试其他名称或清除种类筛选。'));
  }
  function searchTarget() {
    const q = $('target-search').value;
    $('targets').replaceChildren();
    if (!q.trim()) return;
    const found = graph.search(q, $('kind').value, 30);
    $('targets').append(el('small', `匹配 ${found.total}，显示前 ${found.matches.length}`), ...found.matches.map(n => resultButton(n, id => { target = id; draw(); })));
  }
  function summary() {
    const box = $('overview'); box.replaceChildren(el('h2', `${graph.nodes.size.toLocaleString()} 个节点 · ${graph.edges.length.toLocaleString()} 条可解析关系`));
    const kinds = new Map(), files = new Map();
    for (const n of graph.nodes.values()) { kinds.set(n.kind, (kinds.get(n.kind) || 0) + 1); if (n.file) files.set(n.file, (files.get(n.file) || 0) + 1); }
    const group = el('div', null, 'summary');
    for (const [k, count] of kinds) { const b = el('button', `${KINDS[k]} ${count}`); b.onclick = () => { $('kind').value = k; search(); draw(); }; group.append(b); }
    box.append(group, el('p', `从左侧搜索并选择节点，或选择文件。${graph.dangling ? `另有 ${graph.dangling} 条关系端点缺失，未绘制。` : ''}`, 'muted'));
    const fileGroup = el('div', null, 'summary');
    for (const [f, count] of [...files].sort((a, b) => b[1] - a[1]).slice(0, 12)) { const b = el('button', `${f} · ${count}`); b.onclick = () => { $('search').value = f; $('kind').value = 'all'; search(); }; fileGroup.append(b); }
    box.append(fileGroup);
  }
  const NS = 'http://www.w3.org/2000/svg';
  function svgEl(tag, attributes, text) { const e = document.createElementNS(NS, tag); Object.entries(attributes).forEach(([k, v]) => e.setAttribute(k, str(v))); if (text != null) e.textContent = text; return e; }
  function drawGraph(view, rings) {
    const svg = $('graph'); svg.replaceChildren();
    const defs = svgEl('defs', {});
    for (const [id, color] of [['arrow', '#7895af'], ['cycle-arrow', '#ff998f']]) {
      const marker = svgEl('marker', { id, viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 7, markerHeight: 7, orient: 'auto-start-reverse' });
      marker.append(svgEl('path', { d: 'M 0 0 L 10 5 L 0 10 z', fill: color })); defs.append(marker);
    }
    svg.append(defs);
    const rows = new Map(), positions = new Map(); let maxRows = 1, maxLevel = 0;
    for (const n of view.nodes) {
      const level = view.levels.get(n.id) || 0, row = rows.get(level) || 0; rows.set(level, row + 1);
      positions.set(n.id, { x: 35 + level * 300, y: 45 + row * 100 }); maxRows = Math.max(maxRows, row + 1); maxLevel = Math.max(maxLevel, level);
    }
    svg.setAttribute('width', Math.max(650, (maxLevel + 1) * 300 + 80)); svg.setAttribute('height', Math.max(180, maxRows * 100 + 50));
    for (const e of view.edges) {
      const a = positions.get(e.source), b = positions.get(e.target), ring = rings.edges.has(e.id);
      const x1 = a.x + 210, y1 = a.y + 25, x2 = b.x, y2 = b.y + 25;
      const curve = e.source === e.target ? `M ${a.x + 120} ${a.y} C ${a.x + 90} ${a.y - 40}, ${a.x + 200} ${a.y - 40}, ${a.x + 180} ${a.y}` : `M ${x1} ${y1} C ${x1 + 50} ${y1 - (b.x <= a.x ? 65 : 0)}, ${x2 - 50} ${y2 - (b.x <= a.x ? 65 : 0)}, ${x2} ${y2}`;
      const line = svgEl('path', { d: curve, class: `edge${ring ? ' cyclic' : ''}`, 'marker-end': `url(#${ring ? 'cycle-arrow' : 'arrow'})`, 'data-edge': e.id });
      line.append(svgEl('title', {}, `${graph.nodes.get(e.source).label} → ${graph.nodes.get(e.target).label} · ${e.relation}`)); svg.append(line);
    }
    for (const n of view.nodes) {
      const p = positions.get(n.id), g = svgEl('g', { transform: `translate(${p.x},${p.y})`, class: `node${selected === n.id ? ' selected' : ''}${rings.nodes.has(n.id) ? ' cyclic' : ''}`, 'data-id': n.id, tabindex: 0, role: 'button', 'aria-label': n.label });
      g.append(svgEl('rect', { width: 210, height: 54, rx: 7 }), svgEl('text', { x: 10, y: 22 }, n.label.length > 26 ? n.label.slice(0, 25) + '…' : n.label), svgEl('text', { x: 10, y: 42 }, KINDS[n.kind]), svgEl('title', {}, `${n.label}\n${n.file} ${n.line}\n${n.id}`));
      g.onclick = () => select(n.id); g.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(n.id); } }; svg.append(g);
    }
  }
  function draw() {
    const o = opts(), calls = o.mode === 'calls';
    $('call-controls').hidden = !calls; $('direction').disabled = calls; $('relation').disabled = calls; $('hops').disabled = calls && !!target;
    $('target-label').textContent = target ? `终点：${graph.nodes.get(target).label} · ${target}` : '未指定终点：按跳数展开调用关系';
    $('details').replaceChildren(); $('edges').replaceChildren(); $('cycles').textContent = ''; $('scope-detail').textContent = '';
    if (!selected) { $('scope').textContent = graph.nodes.size ? '选择一个节点开始。' : isCoverage() ? evidence.message : '图谱为空，没有可显示节点。'; $('graph').replaceChildren(); return; }
    const n = graph.nodes.get(selected);
    $('details').append(el('h2', n.label), el('p', `${KINDS[n.kind]} · ${n.file || '无源码路径'} ${n.line}`), el('small', `ID: ${n.id}`), el('p', n.observation));
    const view = graph.view(selected, o), rings = isCoverage() ? { nodes: new Set(), edges: new Set() } : cycles(view.nodes, view.edges);
    const direction = calls ? '出边（它调用谁）' : { out: '出边（它指向谁）', in: '入边（谁指向它）', both: '双向' }[o.direction];
    const relations = calls ? (o.indirect ? 'calls + indirect_call' : 'calls') : (o.relation === 'all' ? '全部关系' : o.relation);
    $('scope-detail').textContent = `当前范围：${direction} · ${o.kind === 'all' ? '全部节点种类' : KINDS[o.kind]} · ${relations} · ${view.path ? '完整调用图内查最短路径' : `${o.hops} 跳`}。此节点在${isCoverage() ? '历史覆盖记录' : '可解析静态图'}中有 ${graph.out.get(selected).length} 条出边、${graph.inc.get(selected).length} 条入边（筛选前）。${!view.edges.length ? '当前没有显示连接线，不等于没人使用；可切换“入边”或“双向”并清除筛选。' : ''}未采集到的动态关系不计入。`;
    $('scope').textContent = view.noPath ? '当前种类筛选和调用关系内未找到有向路径；不代表运行时不可达。' : `${view.path ? '最短有向调用路径' : '局部关系'}：显示 ${view.nodes.length} / ${view.candidateNodes} 个节点，${view.edges.length} / ${view.candidateEdges} 条关系。${view.truncated ? '已截断：达到显示预算，请缩小筛选范围。' : ''}${!view.edges.length ? ' 当前范围没有匹配关系。' : ''}`;
    $('cycles').textContent = `${rings.edges.size ? `当前显示子图发现环：${rings.nodes.size} 个节点、${rings.edges.size} 条边，已标红。` : '当前显示子图未发现环。'}${view.truncated ? '结果已截断，不能推断被省略部分。' : ''}不据此判定全仓无环或运行时死循环。${calls && o.indirect ? ' 已包含间接调用，属于静态推断。' : ''}`;
    if (isCoverage()) $('cycles').textContent = '测试 → 函数：仅表示该测试期间执行过，不表示直接调用、调用顺序或次数，也不证明测试通过。不与当前同名符号自动合并，不判断调用环。';
    drawGraph(view, rings);
    for (const e of view.edges) {
      const row = el('div', null, `edge-row${rings.edges.has(e.id) ? ' cyclic' : ''}`); row.dataset.relation = e.relation;
      const a = el('button', graph.nodes.get(e.source).label), b = el('button', graph.nodes.get(e.target).label);
      a.onclick = () => select(e.source); b.onclick = () => select(e.target);
      row.append(a, document.createTextNode(` → [${e.relation}] → `), b, el('small', ` ${e.confidence} · ${e.file || '未记录边源码位置'} ${e.line} ${e.observation}`)); $('edges').append(row);
    }
  }
  $('search').oninput = search; $('target-search').oninput = searchTarget;
  for (const id of ['kind', 'mode', 'direction', 'hops', 'relation', 'indirect']) $(id).onchange = () => { search(); searchTarget(); draw(); };
  $('clear-target').onclick = () => { target = null; $('target-search').value = ''; searchTarget(); draw(); };
  $('reset').onclick = () => { selected = null; target = null; $('search').value = ''; $('target-search').value = ''; $('kind').value = 'all'; $('mode').value = 'neighbors'; $('direction').value = 'out'; $('hops').value = '1'; $('relation').value = 'all'; $('indirect').checked = false; search(); searchTarget(); draw(); };
  const staticHelp = $('relation-help').textContent;
  $('dataset').onchange = () => {
    if (isCoverage() && !coverageGraph) coverageGraph = new Graph(evidence);
    graph = isCoverage() ? coverageGraph : staticGraph;
    $('relation').replaceChildren(); option($('relation'), 'all', '全部关系');
    [...new Set(graph.edges.map(e => e.relation))].sort().forEach(r => option($('relation'), r, r));
    $('mode').disabled = isCoverage();
    $('relation-help').textContent = isCoverage() ? '箭头表示测试期间执行过该函数。按原记录标识查询；历史函数可能已删除或改名，同一文件内的同名定义也可能在采集时合并。选择函数后用入边或双向查看覆盖它的测试。' : staticHelp;
    $('reset').click(); summary();
  };
  summary(); $('search').value = meta.focus || ''; search(); draw();
})(typeof globalThis !== 'undefined' ? globalThis : this);
