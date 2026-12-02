import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

// Local selection only. No upload/send, business API replacement, or clipboard access.
export async function testNativeAttachment({ app, page, root, out, write, digest, checks }) {
  const editor=page.locator('main [contenteditable="true"]');await editor.waitFor({state:'visible',timeout:20000});
  assert.equal(await editor.textContent(),'','Pre-existing draft');
  const draft='Native attachment check  preserve spaces';await editor.fill(draft);assert.equal(await editor.innerText(),draft);
  const composer=page.locator('main').last(),baseline=await composer.ariaSnapshot();
  const file=path.join(root,'attachment-check.txt'),content='RLL native fixture '+path.basename(root)+'\n';fs.writeFileSync(file,content);const fileHash=await digest(file);
  const pid=app.process().pid,target=`(first application process whose unix id is ${pid})`,win=`window 1 of ${target}`,sheet=`sheet 1 of ${win}`;
  // Do not use `tell process` or retain returned AX object references: same-name apps collide.
  const native=body=>execFileSync('/usr/bin/osascript',['-e',`tell application "System Events"\n${body}\nend tell`],{encoding:'utf8',timeout:15000}).trim();
  const guard=`if unix id of (first application process whose frontmost is true) is not ${pid} then error "Target lost foreground"`;
  const waitFor=(condition)=>native(`repeat 80 times\ntry\nif ${condition} then return "ready"\nend try\ndelay 0.1\nend repeat\nerror "Native readiness timeout"`);
  await app.evaluate(({BrowserWindow})=>{const ws=BrowserWindow.getAllWindows().filter(w=>w.isVisible());if(ws.length!==1)throw Error('Ambiguous test window');ws[0].focus()});
  waitFor(`unix id of (first application process whose frontmost is true) is ${pid}`);
  const open=async()=>{await page.locator('main button:has(img[src*="files_plus."])').click();await page.getByRole('menuitem',{name:'上传文件',exact:true}).click();waitFor(`(count of sheets of ${win}) is 1`);native(guard);};
  await open();
  fs.writeFileSync(path.join(out,'native-buttons.txt'),native(`get name of every button of splitter group 1 of ${sheet}`));
  native(`${guard}\nclick button "取消" of splitter group 1 of ${sheet}`);waitFor(`(count of sheets of ${win}) is 0`);
  assert.equal(await editor.innerText(),draft);assert.equal(await composer.ariaSnapshot(),baseline);checks.push('native Cancel preserves exact draft and composer');
  await open();native(`${guard}\nkeystroke "g" using {command down, shift down}`);
  const field=`text field 1 of sheet 1 of ${sheet}`;waitFor(`(count of text fields of sheet 1 of ${sheet}) is 1`);
  native(`${guard}\nset value of ${field} to ${JSON.stringify(file)}`);
  assert.equal(native(`get value of ${field}`),file,'Native fixture path readback');
  native(`${guard}\nkey code 36`);waitFor(`(count of sheets of ${sheet}) is 0`);
  const state=await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().filter(w=>w.isVisible()).map(w=>w.getMediaSourceId()));assert.equal(state.length,1);
  execFileSync('/usr/sbin/screencapture',['-x','-o','-l',/^window:(\d+):/.exec(state[0])[1],path.join(out,'native-fixture-selected.png')],{timeout:10000});
  native(`${guard}\nclick button "打开" of splitter group 1 of ${sheet}`);waitFor(`(count of sheets of ${win}) is 0`);
  const label=composer.getByText('attachment-check.txt',{exact:true});await label.waitFor({state:'visible'});
  assert.equal(await editor.innerText(),draft,'Selecting file changed draft');assert.equal(await digest(file),fileHash);
  await label.locator('..').getByText(`${Buffer.byteLength(content)}B`,{exact:true}).waitFor({state:'visible'});
  write('attachment.json',{file,fileHash,content,observedName:await label.innerText(),observedBytes:Buffer.byteLength(content)});
  fs.writeFileSync(path.join(out,'attached.txt'),await composer.ariaSnapshot());await page.screenshot({path:path.join(out,'attached.png')});checks.push('native selection visible in current composer; draft unchanged');
  // Current 0.8.52 file chip: the close control is a direct child of its relative wrapper.
  const chip=label.locator('xpath=ancestor::div[contains(concat(" ", normalize-space(@class), " "), " relative ")][1]');
  const remove=chip.locator(':scope > div.cursor-pointer');assert.equal(await remove.count(),1,'Attachment remove control changed');
  await remove.click();await label.waitFor({state:'detached'});
  assert.equal(await editor.innerText(),draft,'Remove changed draft');
  assert.equal(await composer.ariaSnapshot(),baseline,'Remove did not restore composer');
  assert.equal(fs.readFileSync(file,'utf8'),content,'Remove changed fixture contents');
  assert.equal(await digest(file),fileHash);
  await page.screenshot({path:path.join(out,'after-remove.png')});checks.push('remove restores composer/draft and preserves fixture bytes');
}
