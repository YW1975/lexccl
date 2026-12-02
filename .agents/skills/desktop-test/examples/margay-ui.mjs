#!/usr/bin/env node
// Real installed Margay renderer, with pre-main isolation. No login or model call.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { testNativeAttachment } from './margay-native-attachment.mjs';

const args = process.argv.slice(2);
const option = key => { const i = args.indexOf(key); if (i < 0 || !args[i + 1]) throw Error(`Required: ${key}`); return args[i + 1]; };
if (args.includes('--help')) {
  console.log('node margay-ui.mjs --app /absolute/Margay.app --version <expected> --playwright /absolute/playwright-core/index.mjs --out /absolute/new-evidence-dir [--case ui|attachment]');
  process.exit(0);
}
if (process.platform !== 'darwin') throw Error('This isolated Margay example currently supports macOS only');
const testCase = args.includes('--case') ? option('--case') : 'ui';
assert.ok(['ui', 'attachment'].includes(testCase), 'Unknown --case; use ui or attachment');
const appBundle = fs.realpathSync(option('--app'));
const expectedVersion = option('--version');
const playwrightPath = fs.realpathSync(option('--playwright'));
const out = path.resolve(option('--out'));
if (fs.existsSync(out)) throw Error('Use a new evidence directory; do not overwrite an earlier run');
const plist = JSON.parse(execFileSync('/usr/bin/plutil', ['-convert', 'json', '-o', '-', path.join(appBundle, 'Contents/Info.plist')], { encoding: 'utf8', timeout: 5000 }));
assert.equal(plist.CFBundleIdentifier, 'com.margay.app', 'Wrong product bundle');
assert.equal(plist.CFBundleShortVersionString, expectedVersion, 'Target version changed');
const { _electron } = await import(pathToFileURL(playwrightPath).href);
fs.mkdirSync(out, { recursive: true });
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rll-margay-ui-'));
const home = path.join(root, 'home'), profile = path.join(root, 'profile'), data = path.join(root, 'data');
for (const dir of [home, profile, data]) fs.mkdirSync(dir);
const write = (name, value) => fs.writeFileSync(path.join(out, name), JSON.stringify(value, null, 2));
const digest = async file => { const h = createHash('sha256'); for await (const chunk of fs.createReadStream(file)) h.update(chunk); return h.digest('hex'); };
let app, page, failure, cleanupError;
const checks = [];
try {
  const clone = path.join(root, 'Margay-Test.app');
  execFileSync('/bin/cp', ['-cR', appBundle, clone], { timeout: 60000 });
  const resources = path.join(clone, 'Contents/Resources');
  fs.renameSync(path.join(resources, 'app.asar'), path.join(resources, 'product.asar'));
  const unpacked = path.join(resources, 'app.asar.unpacked');
  if (fs.existsSync(unpacked)) fs.renameSync(unpacked, path.join(resources, 'product.asar.unpacked'));
  const originalHash = await digest(path.join(appBundle, 'Contents/Resources/app.asar'));
  assert.equal(await digest(path.join(resources, 'product.asar')), originalHash);
  fs.mkdirSync(path.join(resources, 'app'));
  fs.writeFileSync(path.join(resources, 'app/package.json'), JSON.stringify({ name: 'Margay', version: expectedVersion, main: 'index.cjs' }));
  const paths = { temp: root, home, userData: profile, appData: home, logs: path.join(root, 'logs') };
  fs.writeFileSync(path.join(resources, 'app/index.cjs'), `const {app}=require('electron'),fs=require('fs');
for(const [key,value] of Object.entries(${JSON.stringify(paths)})){fs.mkdirSync(value,{recursive:true});app.setPath(key,value);}
fs.writeFileSync(${JSON.stringify(path.join(out, 'pre-main-paths.json'))},JSON.stringify({pid:process.pid,ready:app.isReady(),paths:${JSON.stringify(paths)}}));
// Electron has selected this bootstrap. Restore product resource names before loading it.
fs.renameSync(${JSON.stringify(path.join(resources, 'product.asar'))},${JSON.stringify(path.join(resources, 'app.asar'))});
if(fs.existsSync(${JSON.stringify(path.join(resources, 'product.asar.unpacked'))}))fs.renameSync(${JSON.stringify(path.join(resources, 'product.asar.unpacked'))},${JSON.stringify(path.join(resources, 'app.asar.unpacked'))});
app.setAppPath(${JSON.stringify(path.join(resources, 'app.asar'))});require(${JSON.stringify(path.join(resources, 'app.asar'))});`);
  app = await _electron.launch({ executablePath: path.join(clone, 'Contents/MacOS', plist.CFBundleExecutable),
    args: ['--user-data-dir=' + profile], timeout: 30000,
    env: { PATH: process.env.PATH, LANG: 'en_US.UTF-8', HOME: home, CFFIXED_USER_HOME: home,
      MARGAY_HOME_DIR: data, TMPDIR: root, XDG_CONFIG_HOME: home, XDG_DATA_HOME: home } });
  app.process().stderr.on('data', b => fs.appendFileSync(path.join(out, 'stderr.log'), b));
  const actual = await app.evaluate(({ app }) => ({ version: app.getVersion(), pid: process.pid,
    appPath: app.getAppPath(), userData: app.getPath('userData'), home: app.getPath('home'), temp: app.getPath('temp') }));
  assert.equal(fs.realpathSync(actual.appPath), fs.realpathSync(path.join(resources, 'app.asar')), 'Product archive path changed');
  assert.equal(await digest(actual.appPath), originalHash, 'Product archive bytes changed');
  write('target.json', { ...actual, originalHash, sourceBundle: appBundle, launcher: 'cloned bundle with pre-main path isolation' });
  for (const key of ['userData', 'home', 'temp']) {
    const rel = path.relative(fs.realpathSync(root), fs.realpathSync(actual[key]));
    assert.ok(!rel.startsWith('..') && !path.isAbsolute(rel), `${key} escaped isolated root`);
  }
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    const candidates = [];
    for (const p of app.windows()) if (await p.getByRole('button', { name: 'Margay', exact: true }).count() === 1) candidates.push(p);
    assert.ok(candidates.length <= 1, 'Ambiguous target windows');
    if (candidates.length === 1) { page = candidates[0]; break; }
    await new Promise(r => setTimeout(r, 100)); // Bounded readiness polling, not a success condition.
  }
  assert.ok(page, 'Margay navigation window missing'); page.setDefaultTimeout(10000);
  if (testCase === 'attachment') {
    await testNativeAttachment({ app, page, root, out, write, digest, checks });
  } else {
  const search = page.getByRole('textbox', { name: '搜索对话...', exact: true });
  await search.waitFor({ state: 'visible' });
  await page.screenshot({ path: path.join(out, 'before.png') });
  const brand = page.getByRole('button', { name: 'Margay', exact: true });
  await brand.click(); await search.waitFor({ state: 'hidden' });
  await page.getByRole('button', { name: '搜索对话...', exact: true }).waitFor({ state: 'visible' });
  await brand.click(); await search.waitFor({ state: 'visible' }); checks.push('sidebar collapse and expand through UI');
  await page.getByRole('navigation').getByRole('button', { name: '员工', exact: true }).click();
  const dialog = page.getByRole('dialog'); await dialog.waitFor({ state: 'visible' });
  const posts = []; const onRequest = req => { if (req.method() === 'POST') posts.push(req.url()); }; page.on('request', onRequest);
  await dialog.getByRole('button', { name: '登录', exact: true }).click();
  for (const text of ['请输入手机号', '请输入短信验证码']) {
    await dialog.getByRole('alert').filter({ hasText: text }).waitFor({ state: 'visible' });
    assert.equal(await dialog.getByRole('textbox', { name: text, exact: true }).inputValue(), '');
  }
  assert.deepEqual(posts, [], 'Empty login unexpectedly submitted a renderer POST'); page.off('request', onRequest);
  checks.push('empty login displays both validation errors; no observed renderer POST');
  await page.screenshot({ path: path.join(out, 'validation.png') });
  fs.writeFileSync(path.join(out, 'validation.txt'), await dialog.ariaSnapshot());
  await dialog.getByRole('button', { name: 'close', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' }); await search.waitFor({ state: 'visible' });
  checks.push('cancel returns to usable original window');
  await page.screenshot({ path: path.join(out, 'after-cancel.png') });
  }
} catch (e) {
  failure = String(e);
  if (page) {
    try { await page.screenshot({ path: path.join(out, 'failure.png'), timeout: 5000 }); fs.writeFileSync(path.join(out, 'failure.txt'), await page.locator('body').ariaSnapshot()); }
    catch (captureError) { write('capture-error.json', { error: String(captureError) }); }
  }
} finally {
  try { if (app) await app.close(); fs.rmSync(root, { recursive: true, force: true }); }
  catch (e) { cleanupError = String(e); }
  const result = { ok: !failure && !cleanupError, version: expectedVersion, testCase, checks, failure, cleanupError,
    cleaned: !cleanupError, ...(cleanupError ? { remainingRoot: root, pid: app?.process()?.pid } : {}),
    scope: testCase === 'attachment'
      ? 'Real native Cancel/selection and renderer remove; local file name/size plus fixture bytes. No sending, remote upload or model call. Isolated startup; OS native panel preferences are shared.'
      : 'Real renderer: sidebar, unauthenticated validation/cancel. Pre-main isolation differs from default packaged startup. No authenticated messages, attachment, native dialog or model verification.' };
  write('result.json', result); console.log(JSON.stringify(result)); process.exitCode = result.ok ? 0 : 1;
}
