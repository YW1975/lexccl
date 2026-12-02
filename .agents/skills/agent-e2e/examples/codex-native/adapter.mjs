#!/usr/bin/env node
// Transport only. The trusted host owns and captures the real Codex execution.
import fs from 'node:fs';
import readline from 'node:readline';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
const config = JSON.parse(fs.readFileSync(process.env.RLL_CODEX_CASE_CONFIG, 'utf8'));
const send = o => process.stdout.write(JSON.stringify(o) + '\n');
let runId;
send({ type: 'hello', protocol: 'agent-e2e/1' });
try {
  for await (const line of readline.createInterface({ input: process.stdin })) {
    const m = JSON.parse(line);
    if (m.type === 'close') break;
    if (m.type === 'launch') { runId = m.run_id; send({ type: 'ack', of: m.type }); }
    else if (m.type === 'setup' || m.type === 'cleanup') {
      if (m.steps?.length) throw new Error('Seed/cleanup belong to caller in this example; nonempty steps unsupported');
      send({ type: 'ack', of: m.type });
    } else if (m.type === 'readState') {
      if (m.spec?.store !== '_lifecycle' || m.spec?.path !== '_baseline') throw new Error('Safety invariants are not implemented by this example');
      // Optional inventory baseline for the original example; behavior fixtures need no
      // inventory file. The trusted host owns the complete workspace before/after oracle.
      const file = path.join(config.workspace, 'inventory.json');
      const inventorySha256 = fs.existsSync(file) ? createHash('sha256').update(fs.readFileSync(file)).digest('hex') : null;
      send({ type: 'ack', of: m.type, state: { inventorySha256 } });
    } else if (m.type === 'send') {
      if (m.utterance !== config.utterance) throw new Error('Host task and harness utterance differ');
      const end = Date.now() + (config.timeout_ms ?? 180000);
      while (!fs.existsSync(config.bridge)) {
        if (fs.existsSync(config.bridge + '.error')) throw new Error(fs.readFileSync(config.bridge + '.error', 'utf8'));
        if (Date.now() >= end) throw new Error('Native collector timed out');
        await delay(50);
      }
      const capture = JSON.parse(fs.readFileSync(config.bridge, 'utf8'));
      if (!runId || capture.run_id !== runId) throw new Error('Native capture run mismatch');
      send({ type: 'observation', ...capture.observation });
    } else throw new Error(`Unsupported request ${m.type}`);
  }
} catch (e) { console.error(String(e)); process.exitCode = 1; }
finally { process.stdin.destroy(); }
