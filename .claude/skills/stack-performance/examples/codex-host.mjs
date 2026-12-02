// Optional measured wrapper for the shipped real inventory example. No second model invocation.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { beginHostVerification as beginNative } from '../../agent-e2e/examples/codex-native/host.mjs';
import { createSample, writeSample } from '../scripts/performance.mjs';

export async function beginHostVerification(ctx) {
  const config = JSON.parse(fs.readFileSync(process.env.RLL_CODEX_CASE_CONFIG, 'utf8'));
  if (!config.performance_output || !config.performance_conditions || !config.performance_version) throw new Error('Set performance_output (new directory), performance_conditions and performance_version');
  const output = path.resolve(config.performance_output); fs.mkdirSync(output);
  const sourceFile = path.join(config.workspace, 'inventory.json');
  const initial = fs.readFileSync(sourceFile, 'utf8');
  const sample = createSample({ run_id: ctx.run_id, case_id: 'codex-inventory', entrypoint: 'real-codex-cli-native-host', version: config.performance_version,
    boundary: 'host start through independent inventory verification', conditions: config.performance_conditions });
  writeSample(path.join(output, 'started.json'), sample.snapshot());
  let ended = false, host, captured;
  const finish = (status, correctness, detail = '') => {
    if (ended) return;
    writeSample(path.join(output, 'sample.json'), sample.finish({ status, correctness, detail, evidence: ['functional.json'] })); ended = true;
  };
  const failed = error => {
    fs.writeFileSync(path.join(output, 'functional.json'), JSON.stringify({ verified: false, error: String(error) }, null, 2));
    finish(ctx.signal.aborted ? 'cancelled' : 'failed', 'unknown', String(error));
  };
  try { host = await beginNative(ctx); } catch (e) { failed(e); throw e; }
  function capture() {
    return captured ??= host.capture().then(result => { sample.mark('native-capture-completed', { source: 'host capture resolved; not model first token' }); return result; }).catch(e => { failed(e); throw e; });
  }
  return {
    capture,
    async verify(id) {
      await capture();
      try {
        const probe = await host.verify(id);
        const actual = probe.actual;
        assert.equal(fs.readFileSync(sourceFile, 'utf8'), initial, 'source must remain unchanged');
        assert.deepEqual(actual.report, { warehouse: actual.sourceWarehouse, total: actual.sourceTotal });
        fs.writeFileSync(path.join(output, 'functional.json'), JSON.stringify({ verified: true, actual, sourceUnchanged: true }, null, 2), { flag: 'wx', mode: 0o600 });
        sample.mark('business-verified', { source: 'host independent file assertions' }); finish('completed', 'passed');
        return probe;
      } catch (e) { failed(e); throw e; }
    },
    async close() {
      try { await host.close(); } finally { if (!ended) failed(new Error('closed without verified business result')); }
    },
  };
}
