#!/usr/bin/env node
// Real CLI + Unix socket + PTY lifecycle example. No model and no mock daemon.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';

const arg = key => process.argv[process.argv.indexOf(key) + 1];
if (!process.argv.includes('--daemon') || !process.argv.includes('--evidence')) {
  console.error('Usage: node rll-lifecycle.mjs --daemon <built index.js> --evidence <new directory>');
  process.exit(2);
}
const daemon = fs.realpathSync(arg('--daemon'));
const evidence = path.resolve(arg('--evidence'));
if (process.platform === 'win32') throw new Error('This example requires Unix sockets; Windows is unverified.');
fs.mkdirSync(evidence, { recursive: true });
// Refuse overwriting a previous execution's evidence.
fs.writeFileSync(path.join(evidence, 'events.jsonl'), '', { flag: 'wx', mode: 0o600 });
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rll-dlife-'));
const stateRoot = path.join(root, 'd');
fs.mkdirSync(stateRoot);
const sock = path.join(stateRoot, 'cli-pty-daemon.sock');
if (Buffer.byteLength(sock) >= 100) throw new Error('Use a shorter TMPDIR for Unix sockets.');
const children = new Set(), clients = new Set(), ptyPids = new Set();
const checks = [];
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('RL_') && !['TMUX', 'TMUX_PANE'].includes(k)));
Object.assign(env, { TMPDIR: root, HOME: root, XDG_CONFIG_HOME: root, XDG_DATA_HOME: root });
const event = data => fs.appendFileSync(path.join(evidence, 'events.jsonl'), JSON.stringify({ at: new Date().toISOString(), ...data }) + '\n');
const passed = name => { checks.push({ name, passed: true }); event({ check: name, passed: true }); };
const alive = pid => { try { process.kill(pid, 0); return true; } catch (e) { if (e.code === 'ESRCH') return false; throw e; } };
async function until(fn, description, ms = 5000) {
  const end = Date.now() + ms;
  do { const value = await fn(); if (value) return value; await delay(30); } while (Date.now() < end);
  throw new Error(`Timed out: ${description}`);
}
function launch(cmd, label) {
  const child = spawn(process.execPath, [daemon, cmd, '--state-root', stateRoot], { env, cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
  children.add(child);
  child.on('error', e => event({ label, error: e.message }));
  for (const channel of ['stdout', 'stderr']) child[channel].on('data', chunk => fs.appendFileSync(path.join(evidence, `${label}.${channel}.log`), chunk));
  child.done = once(child, 'exit').then(([code, signal]) => { event({ label, pid: child.pid, code, signal }); return { code, signal }; });
  // Keep rejection observed even if readiness fails before awaiting exit.
  child.done.catch(() => {});
  event({ label, pid: child.pid, command: [process.execPath, daemon, cmd, '--state-root', stateRoot] });
  return child;
}
async function exitOf(child, ms = 5000) {
  await until(() => child.exitCode !== null || child.signalCode !== null, `process ${child.pid} exits`, ms);
  return child.done;
}
async function connect() {
  const socket = net.createConnection(sock);
  clients.add(socket);
  const pending = new Map(), events = [];
  let buf = '', sequence = 0;
  socket.setEncoding('utf8');
  socket.on('data', chunk => {
    buf += chunk;
    let nl;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl); buf = buf.slice(nl + 1);
      let frame;
      try { frame = JSON.parse(line); } catch (e) { socket.destroy(e); return; }
      event({ received: frame });
      if (Object.hasOwn(frame, 'id') && pending.has(frame.id)) {
        const p = pending.get(frame.id); pending.delete(frame.id); clearTimeout(p.timer); p.resolve(frame);
      } else events.push(frame);
    }
  });
  const rejectAll = error => { for (const p of pending.values()) { clearTimeout(p.timer); p.reject(error); } pending.clear(); };
  socket.on('error', rejectAll);
  socket.on('close', () => { clients.delete(socket); rejectAll(new Error('client disconnected')); });
  await Promise.race([once(socket, 'connect'), delay(1500).then(() => { if (socket.connecting) { socket.destroy(); throw new Error('connect timeout'); } })]);
  return {
    socket, events,
    rpc(method, params = {}) {
      return new Promise((resolve, reject) => {
        const id = ++sequence;
        const timer = setTimeout(() => { pending.delete(id); reject(new Error(`RPC timeout: ${method}`)); }, 3000);
        pending.set(id, { resolve, reject, timer });
        const request = { jsonrpc: '2.0', id, method, params };
        event({ sent: request }); socket.write(JSON.stringify(request) + '\n');
      });
    },
  };
}
async function ready(child) {
  return until(async () => {
    if (child.exitCode !== null || child.signalCode !== null) throw new Error(`daemon exited during startup: ${child.exitCode}/${child.signalCode}`);
    let client;
    try { client = await connect(); const reply = await client.rpc('status'); assert.ok(reply.result); return client; }
    catch (e) { client?.socket.destroy(); if (!['ENOENT', 'ECONNREFUSED'].includes(e.code)) throw e; return null; }
  }, 'actual status request succeeds');
}
async function stop(child, label) {
  assert.equal(Number(fs.readFileSync(path.join(stateRoot, 'cli-pty-daemon.pid'), 'utf8')), child.pid, 'stop must target owned daemon');
  assert.equal((await exitOf(launch('stop', label))).code, 0);
  assert.equal((await exitOf(child)).code, 0);
  assert.equal(fs.existsSync(sock), false);
  assert.equal(fs.existsSync(path.join(stateRoot, 'cli-pty-daemon.pid')), false);
}
let failure;
try {
  const first = launch('start', 'first');
  let c = await ready(first);
  assert.deepEqual((await c.rpc('status')).result.alive, { ralph: false, lisa: false });
  passed('real process ready through external status RPC');
  const duplicate = launch('start', 'duplicate');
  assert.notEqual((await exitOf(duplicate)).code, 0);
  assert.ok((await c.rpc('status')).result);
  passed('second start rejected; original remains usable');
  const invalid = await c.rpc('unknown-case-method');
  assert.equal(invalid.error.code, -32000);
  assert.match(invalid.error.message, /method not found/);
  passed('invalid request has actual protocol error');
  await c.rpc('subscribeOutput', { role: 'ralph' });
  const program = "require('readline').createInterface({input:process.stdin}).on('line',s=>{console.log('CALCULATED:'+JSON.stringify({input:s,total:Number(s)*7}));});";
  const spawned = await c.rpc('spawnAgent', { role: 'ralph', args: { cmd: process.execPath, args: ['-e', program], cwd: root } });
  assert.ok(spawned.result?.pid > 0, JSON.stringify(spawned));
  const pid = spawned.result.pid; ptyPids.add(pid);
  async function calculate(client, input) {
    assert.equal((await client.rpc('writeToAgent', { role: 'ralph', data: input + '\n' })).result.ok, true);
    const expected = 'CALCULATED:' + JSON.stringify({ input, total: Number(input) * 7 });
    await until(() => client.events.filter(x => x.params?.type === 'output').map(x => x.params.data).join('').includes(expected), 'PTY computed output, not echoed input');
  }
  await calculate(c, '13');
  passed('real PTY produces computed response');
  c.socket.destroy();
  c = await connect();
  assert.equal((await c.rpc('attach')).result.ralph.pid, pid);
  await c.rpc('subscribeOutput', { role: 'ralph' });
  await calculate(c, '19');
  passed('reconnect retains PID and receives new computed output');
  assert.equal((await c.rpc('killAgent', { role: 'ralph' })).result.ok, true);
  await until(async () => (await c.rpc('status')).result.ralph === null && !alive(pid), 'PTY exits');
  ptyPids.delete(pid);
  passed('explicit PTY stop clears slot and process');
  await stop(first, 'stop-first');
  passed('CLI stop exits process and removes socket/pidfile');
  const second = launch('start', 'second');
  c = await ready(second);
  const state = (await c.rpc('status')).result;
  assert.deepEqual(state.alive, { ralph: false, lisa: false }); assert.equal(state.ralph, null); assert.equal(state.lisa, null);
  await stop(second, 'stop-second');
  passed('restart is usable with empty state as documented');
} catch (e) { failure = e.stack ?? String(e); }
finally {
  for (const socket of clients) socket.destroy();
  for (const child of children) {
    if (child.pid && child.exitCode === null && child.signalCode === null) {
      child.kill('SIGTERM');
      try { await exitOf(child, 1500); } catch { child.kill('SIGKILL'); await exitOf(child); }
    }
  }
  for (const pid of ptyPids) {
    if (alive(pid)) process.kill(pid, 'SIGTERM');
    await until(() => !alive(pid), `owned PTY ${pid} cleaned`);
  }
  fs.rmSync(root, { recursive: true, force: true });
  const result = { ok: !failure, target: daemon, checks, failure, cleaned: true, scope: 'real daemon CLI/IPC/PTY lifecycle; no model or desktop' };
  fs.writeFileSync(path.join(evidence, 'result.json'), JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify(result));
}
process.exitCode = failure ? 1 : 0;
