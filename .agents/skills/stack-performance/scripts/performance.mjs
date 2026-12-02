#!/usr/bin/env node
// Observation only: never launches workloads, grades performance or changes functional outcomes.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { performance } from 'node:perf_hooks';
import { randomUUID } from 'node:crypto';

const states = ['completed', 'failed', 'timeout', 'cancelled', 'incomplete'];
const verdicts = ['passed', 'failed', 'unknown'];
const fail = message => { throw new Error(message); };
const text = (v, field) => typeof v === 'string' && v.trim() ? v : fail(`${field}: nonempty string required`);
const time = v => typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : fail('time must be finite and nonnegative');
const copy = v => JSON.parse(JSON.stringify(v));
function stable(v) {
  if (v === null || ['string', 'boolean'].includes(typeof v)) return JSON.stringify(v);
  if (typeof v === 'number' && Number.isFinite(v)) return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
  if (v && Object.getPrototypeOf(v) === Object.prototype) return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}';
  fail('conditions must contain only finite JSON values');
}
function metadata(m) {
  for (const k of ['run_id', 'case_id', 'entrypoint', 'version', 'boundary']) text(m[k], k);
  if (!m.conditions || Array.isArray(m.conditions) || typeof m.conditions !== 'object') fail('conditions object required');
  for (const k of ['input', 'environment', 'cache', 'concurrency']) {
    if (!Object.hasOwn(m.conditions, k)) fail(`conditions.${k} required (use explicit unknown when unavailable)`);
  }
  stable(m.conditions);
}

/** Begin immediately before the real user action/request. now is injectable for calculation tests only. */
export function createSample(meta, { now = () => performance.now() } = {}) {
  metadata(meta);
  const origin = time(now()), clock = 'observer:' + randomUUID();
  const sample = { schema: 1, ...copy(meta), clock, started_at: new Date().toISOString(), events: [], spans: [], terminal: { status: 'incomplete', correctness: 'unknown', evidence: [] } };
  let closed = false;
  function mark(name, observation = {}) {
    if (closed) fail('sample already finished');
    const e = { id: String(sample.events.length), name: text(name, 'event.name'), clock: observation.clock ?? clock,
      at_ms: observation.at_ms ?? time(now() - origin), source: observation.source ?? 'observer receipt' };
    text(e.clock, 'clock'); text(e.source, 'source'); time(e.at_ms);
    const prior = sample.events.filter(x => x.clock === e.clock).at(-1);
    if (prior && e.at_ms < prior.at_ms) fail('time moved backwards in the same clock');
    sample.events.push(e);
    return e.id;
  }
  mark('start', { at_ms: 0 });
  return {
    mark,
    span(name, start, end, { parent_id = null } = {}) {
      if (closed) fail('sample already finished');
      const id = String(sample.spans.length);
      sample.spans.push({ id, name: text(name, 'span.name'), start, end, parent_id });
      return id;
    },
    snapshot() { const result = copy(sample); validateSample(result); return result; },
    finish({ status, correctness = 'unknown', evidence = [], detail = '' }) {
      if (closed) fail('sample already finished');
      if (!states.includes(status) || status === 'incomplete' || !verdicts.includes(correctness)) fail('invalid terminal');
      if (!Array.isArray(evidence) || evidence.some(x => typeof x !== 'string' || !x.trim())) fail('evidence must be reference strings');
      if (correctness === 'passed' && evidence.length === 0) fail('passed correctness needs a functional evidence reference');
      const end = mark('terminal');
      sample.terminal = { status, correctness, evidence: [...evidence], detail, end };
      validateSample(sample); closed = true;
      return copy(sample);
    },
  };
}

export function validateSample(s) {
  if (s?.schema !== 1) fail('unsupported sample schema');
  metadata(s); text(s.clock, 'clock'); text(s.started_at, 'started_at');
  if (!Array.isArray(s.events) || !Array.isArray(s.spans)) fail('events/spans arrays required');
  const events = new Map(), last = new Map();
  for (const e of s.events) {
    text(e.id, 'event.id'); text(e.name, 'event.name'); text(e.clock, 'event.clock'); text(e.source, 'event.source'); time(e.at_ms);
    if (events.has(e.id)) fail('duplicate event identity');
    if (last.has(e.clock) && e.at_ms < last.get(e.clock)) fail('time moved backwards in the same clock');
    events.set(e.id, e); last.set(e.clock, e.at_ms);
  }
  const first = s.events[0];
  if (!first || first.name !== 'start' || first.clock !== s.clock || first.at_ms !== 0) fail('missing observer start');
  const spans = new Set();
  for (const p of s.spans) {
    text(p.id, 'span.id'); text(p.name, 'span.name');
    if (spans.has(p.id)) fail('duplicate span identity');
    if (!events.has(p.start) || !events.has(p.end)) fail('span references missing event');
    if (p.parent_id !== null && !spans.has(p.parent_id)) fail('parent must reference an earlier span');
    spans.add(p.id);
    const a = events.get(p.start), b = events.get(p.end);
    if (a.clock === b.clock && b.at_ms < a.at_ms) fail('negative span duration');
  }
  const t = s.terminal;
  if (!t || !states.includes(t.status) || !verdicts.includes(t.correctness)) fail('invalid terminal');
  if (!Array.isArray(t.evidence) || t.evidence.some(x => typeof x !== 'string' || !x.trim())) fail('invalid evidence references');
  if (t.correctness === 'passed' && !t.evidence.length) fail('passed correctness needs evidence');
  if (t.status === 'incomplete') {
    if (t.end !== undefined || t.correctness !== 'unknown') fail('incomplete sample cannot claim a terminal or verified correctness');
  } else if (!events.has(t.end) || events.get(t.end).clock !== s.clock || events.get(t.end).name !== 'terminal' || s.events.at(-1).id !== t.end) {
    fail('missing final observer terminal event');
  }
  return s;
}

export function writeSample(file, sample) {
  validateSample(sample);
  fs.writeFileSync(file, JSON.stringify(sample, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
}
function distribution(values) {
  const sorted = [...values].sort((a, b) => a - b), n = sorted.length;
  return { n, values_ms: values, median_ms: n ? (sorted[Math.floor((n - 1) / 2)] + sorted[Math.floor(n / 2)]) / 2 : null,
    min_ms: n ? sorted[0] : null, max_ms: n ? sorted[n - 1] : null };
}
function key(s, withVersion = true) {
  return stable({ case_id: s.case_id, entrypoint: s.entrypoint, boundary: s.boundary, conditions: s.conditions, ...(withVersion ? { version: s.version } : {}) });
}
function unknownCondition(v) {
  if (v === null || v === '' || v === 'unknown') return true;
  if (Array.isArray(v)) return v.some(unknownCondition);
  return v && typeof v === 'object' ? Object.values(v).some(unknownCondition) : false;
}
export function summarize(samples) {
  if (!Array.isArray(samples)) fail('samples array required');
  const ids = new Set(), groups = new Map();
  for (const s of samples) {
    validateSample(s);
    const id = stable([s.run_id, s.case_id]);
    if (ids.has(id)) fail('duplicate run/case identity'); ids.add(id);
    const k = key(s);
    if (!groups.has(k)) groups.set(k, { key: JSON.parse(k), samples: [], status_counts: {}, correctness_counts: {} });
    const g = groups.get(k), t = s.terminal;
    g.status_counts[t.status] = (g.status_counts[t.status] ?? 0) + 1;
    g.correctness_counts[t.correctness] = (g.correctness_counts[t.correctness] ?? 0) + 1;
    const events = new Map(s.events.map(e => [e.id, e]));
    const duration = t.status === 'incomplete' ? null : events.get(t.end).at_ms;
    g.samples.push({ run_id: s.run_id, status: t.status, correctness: t.correctness, duration_ms: duration, evidence: t.evidence,
      detail: t.detail ?? '', events: copy(s.events),
      stages: s.spans.map(p => {
        const a = events.get(p.start), b = events.get(p.end), comparable = a.clock === b.clock;
        return { ...p, duration_ms: comparable ? b.at_ms - a.at_ms : null, observation: comparable ? 'same clock; stages may overlap, do not sum' : 'unknown: different clocks', start_source: a.source, end_source: b.source };
      }) });
  }
  return { schema: 1, interpretation: 'Descriptive observations only; no performance PASS, SLO or statistical improvement claim. Evidence references are not independently verified by this reporter.',
    total_samples: samples.length, empty: samples.length === 0,
    groups: [...groups.values()].map(g => ({ ...g, total: g.samples.length,
      successful_completion: distribution(g.samples.filter(s => s.status === 'completed' && s.correctness === 'passed').map(s => s.duration_ms)),
      note: 'Successful distribution excludes all other outcomes, which remain listed above. Inspect sample count and raw values; tail reliability is not established.' })) };
}
export function compare(current, baseline) {
  const a = summarize(current), b = summarize(baseline);
  return { current: a, baseline: b, comparisons: a.groups.map(g => {
    const matches = b.groups.filter(x => key(x.key, false) === key(g.key, false));
    const uncertain = unknownCondition(g.key.conditions);
    if (matches.length !== 1 || uncertain) return { current: g.key, comparable: false, reason: uncertain ? 'conditions include unknown' : 'need exactly one baseline with identical case, entrypoint, boundary and conditions' };
    const old = matches[0];
    return { current: g.key, baseline: old.key, comparable: true,
      median_delta_ms: g.successful_completion.n && old.successful_completion.n ? g.successful_completion.median_ms - old.successful_completion.median_ms : null,
      current_n: g.successful_completion.n, baseline_n: old.successful_completion.n,
      note: 'Descriptive difference only; inspect outcomes and environment. No causal or significance claim.' };
  }) };
}
export function markdown(report) {
  // JSON code fences retain all metadata/outcomes without interpreting untrusted labels as markup.
  return '# Performance observations\n\nNo automatic performance verdict. All outcomes and raw observations are retained.\n\n```json\n' + JSON.stringify(report, null, 2).replaceAll('`', '\\u0060') + '\n```\n';
}
function readSamples(file) {
  const v = JSON.parse(fs.readFileSync(file, 'utf8'));
  return Array.isArray(v) ? v : v.samples ?? [v];
}
export function main(args) {
  if (args.length === 1 && args[0] === '--help') {
    console.log('node performance.mjs report --input <sample-or-array.json> --out <new-directory> [--baseline <sample-or-array.json>]'); return;
  }
  if (args[0] !== 'report') fail('Use --help; this tool only reports supplied observations, it does not execute workloads.');
  const opts = {};
  for (let i = 1; i < args.length; i += 2) {
    const k = args[i];
    if (!['--input', '--out', '--baseline'].includes(k) || opts[k] || !args[i + 1] || args[i + 1].startsWith('--')) fail('invalid or repeated arguments');
    opts[k] = args[i + 1];
  }
  if (!opts['--input'] || !opts['--out']) fail('--input and --out required');
  const samples = readSamples(opts['--input']);
  const report = opts['--baseline'] ? compare(samples, readSamples(opts['--baseline'])) : summarize(samples);
  const output = path.resolve(opts['--out']); fs.mkdirSync(output); // refuse overwriting evidence
  fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  fs.writeFileSync(path.join(output, 'report.md'), markdown(report), { flag: 'wx', mode: 0o600 });
  console.log(JSON.stringify({ output, samples: samples.length, meaning: 'report written; not a performance PASS' }));
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try { main(process.argv.slice(2)); } catch (e) { console.error(e.message); process.exitCode = 2; }
}
