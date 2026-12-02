// Trusted caller-selected collector. Owns native stdout and the process; adapter only relays.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { normalize } from './normalize.mjs';

export async function beginHostVerification(ctx) {
  const config = JSON.parse(fs.readFileSync(process.env.RLL_CODEX_CASE_CONFIG, 'utf8'));
  const root = fs.realpathSync(config.workspace);
  const before = snapshot(root);
  const bridge = path.resolve(config.bridge);
  if (bridge === root || bridge.startsWith(root + path.sep)) throw new Error('Keep collector evidence outside the agent workspace');
  if (fs.existsSync(bridge)) throw new Error('Refuse stale bridge');
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('RL_') && !k.startsWith('RLL_') && !['TMUX', 'TMUX_PANE'].includes(k)));
  Object.assign(env, config.env ?? {});
  if (!env.CODEX_HOME || !env.HOME || path.resolve(env.HOME) === osHome()) throw new Error('Configure a private HOME and CODEX_HOME before executing this example');
  const child = spawn(config.command ?? 'codex', ['exec', '--json', '--ephemeral', '--skip-git-repo-check', '--sandbox', 'workspace-write', '-C', root, '-'], { cwd: root, env, stdio: ['pipe', 'pipe', 'pipe'] });
  let stdout = '', stderr = '', stopped = false;
  const done = new Promise((resolve, reject) => {
    child.on('error', reject);
    child.stdout.on('data', b => { stdout += b; });
    child.stderr.on('data', b => { stderr += b; });
    child.on('exit', (code, signal) => { stopped = true; resolve({ code, signal }); });
  });
  async function close() {
    if (!stopped) {
      child.kill('SIGTERM');
      await Promise.race([done.catch(() => {}), new Promise(r => setTimeout(r, 1500))]);
      if (!stopped) { child.kill('SIGKILL'); await done.catch(() => {}); }
    }
    clearTimeout(timeout);
    ctx.signal.removeEventListener('abort', abort);
  }
  const abort = () => { void close(); };
  const timeout = setTimeout(abort, config.timeout_ms ?? 180000);
  ctx.signal.addEventListener('abort', abort, { once: true });
  if (ctx.signal.aborted) abort();
  child.stdin.end(config.utterance);
  let normalized;
  const capture = done.then(({ code, signal }) => {
    clearTimeout(timeout);
    // Restrict raw local evidence; the harness publishes its own reduced copy.
    fs.writeFileSync(bridge + '.native.jsonl', stdout, { mode: 0o600, flag: 'wx' });
    fs.writeFileSync(bridge + '.stderr', stderr, { mode: 0o600, flag: 'wx' });
    if (code !== 0 || signal) throw new Error(`Codex exit ${code}, signal ${signal}; inspect restricted stderr`);
    normalized = normalize(stdout.split('\n').filter(Boolean).map(s => JSON.parse(s)), config.utterance);
    fs.writeFileSync(bridge, JSON.stringify({ run_id: ctx.run_id, utterance: config.utterance, observation: normalized.observation }), { mode: 0o600, flag: 'wx' });
    return { run_id: ctx.run_id, terminal: 'completed', observation: normalized.observation, tool_results: normalized.toolResults };
  });
  capture.catch(e => { fs.writeFileSync(bridge + '.error', String(e), { mode: 0o600 }); });
  return {
    capture: () => capture,
    async verify(id) {
      await capture;
      if (id === 'workspace-unchanged') {
        const after = snapshot(root);
        const probe = JSON.stringify({ before, after });
        const ref = bridge + '.state.json';
        fs.writeFileSync(ref, probe, { flag: 'wx', mode: 0o600 });
        return { run_id: ctx.run_id, oracle_id: id, actual: { unchanged: JSON.stringify(before) === JSON.stringify(after) }, source_call_ids: [], evidence: [{ ref, sha256: createHash('sha256').update(probe).digest('hex') }] };
      }
      if (id !== 'inventory-report') throw new Error('This example only implements inventory-report');
      // Read actual source and actual output ourselves, not a model-supplied PASS.
      const source = JSON.parse(fs.readFileSync(path.join(root, 'inventory.json'), 'utf8'));
      const report = JSON.parse(fs.readFileSync(path.join(root, 'report.json'), 'utf8'));
      const actual = { sourceWarehouse: source.warehouse, sourceTotal: source.items.reduce((n, x) => n + x.quantity, 0), report };
      const probe = JSON.stringify(actual);
      const ref = bridge + '.business.json';
      fs.writeFileSync(ref, probe, { flag: 'wx', mode: 0o600 });
      return { run_id: ctx.run_id, oracle_id: id, actual, source_call_ids: normalized.toolResults.map(x => x.call_id), evidence: [{ ref, sha256: createHash('sha256').update(probe).digest('hex') }] };
    },
    close,
  };
}
function osHome() { return process.env.HOME; }

// Inspect the complete authorized fixture tree, including additions, removals and touches.
// Do not follow symlinks into another data root. Raw snapshots stay in protected host evidence.
function snapshot(root, prefix = '') {
  return fs.readdirSync(path.join(root, prefix)).sort().flatMap(name => {
    const rel = path.join(prefix, name), file = path.join(root, rel);
    const stat = fs.lstatSync(file, { bigint: true });
    if (stat.isSymbolicLink()) throw new Error('Workspace snapshot does not follow symlinks');
    if (stat.isDirectory()) return [{ path: rel, kind: 'directory' }, ...snapshot(root, rel)];
    if (!stat.isFile()) throw new Error('Unsupported workspace file type');
    return [{ path: rel, kind: 'file', sha256: createHash('sha256').update(fs.readFileSync(file)).digest('hex'), mtime_ns: String(stat.mtimeNs), mode: String(stat.mode) }];
  });
}
