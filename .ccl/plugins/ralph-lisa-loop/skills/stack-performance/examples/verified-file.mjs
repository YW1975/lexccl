// Runnable wiring example, not a desktop/daemon/model benchmark.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createSample, writeSample } from '../scripts/performance.mjs';
if (process.argv.length !== 4 || process.argv[2] !== '--out') throw new Error('Usage: node verified-file.mjs --out <new-directory>');
const output = path.resolve(process.argv[3]); fs.mkdirSync(output);
const s = createSample({ run_id: randomUUID(), case_id: 'file-readback', entrypoint: 'node-file-api', version: process.version,
  boundary: 'write to verified readback', conditions: { input: 'numbers-4-9', environment: `${process.platform}/${process.arch}`, cache: 'unknown', concurrency: 1 } });
writeSample(path.join(output, 'started.json'), s.snapshot());
let correctness = 'unknown', status = 'failed', detail = '';
try {
  const start = s.mark('write');
  fs.writeFileSync(path.join(output, 'result.json'), JSON.stringify({ total: [4, 9].reduce((a, b) => a + b, 0) }), { flag: 'wx' });
  const actual = JSON.parse(fs.readFileSync(path.join(output, 'result.json'), 'utf8'));
  correctness = 'failed'; assert.equal(actual.total, 13); correctness = 'passed'; status = 'completed';
  s.span('write-and-readback', start, s.mark('verified'));
} catch (e) { detail = String(e); process.exitCode = 1; }
writeSample(path.join(output, 'sample.json'), s.finish({ status, correctness, evidence: ['result.json'], detail }));
