#!/usr/bin/env node
// WorkBuddy 5.9.3/macOS, existing authorized instance. UI only; never quit the app.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {pathToFileURL} from 'node:url';

const args=process.argv.slice(2);
const option=k=>{const i=args.indexOf(k);assert.ok(i>=0&&args[i+1],`Required: ${k}`);return args[i+1]};
if(args.includes('--help')){console.log('node workbuddy-message.mjs --app /absolute/WorkBuddy.app --version 5.9.3 --pid <main-pid> --endpoint http://127.0.0.1:<port> --target <page-id> --playwright /absolute/playwright-core/index.mjs --out /absolute/new-evidence-dir');process.exit(0)}
assert.equal(process.platform,'darwin','This example is verified on macOS only');
const app=fs.realpathSync(option('--app')),version=option('--version'),pid=option('--pid'),endpoint=new URL(option('--endpoint')),target=option('--target');
assert.match(pid,/^[1-9][0-9]*$/);assert.match(target,/^[a-zA-Z0-9-]+$/);
assert.equal(endpoint.protocol,'http:');assert.equal(endpoint.hostname,'127.0.0.1','Use the locally verified loopback endpoint');
assert.ok(endpoint.port&&!endpoint.username&&!endpoint.password&&!endpoint.search&&!endpoint.hash&&endpoint.pathname==='/','Unexpected endpoint URL');
const plist=JSON.parse(execFileSync('/usr/bin/plutil',['-convert','json','-o','-',path.join(app,'Contents/Info.plist')],{encoding:'utf8',timeout:5000}));
assert.equal(plist.CFBundleIdentifier,'com.tencent.workbuddy.mac');assert.equal(plist.CFBundleShortVersionString,version);assert.equal(version,'5.9.3','Selectors are verified only for 5.9.3');
const executable=execFileSync('/bin/ps',['-p',pid,'-o','comm='],{encoding:'utf8',timeout:5000}).trim();
assert.equal(fs.realpathSync(executable),fs.realpathSync(path.join(app,'Contents/MacOS',plist.CFBundleExecutable)),'PID does not belong to the specified app');
const owners=execFileSync('/usr/sbin/lsof',['-nP','-t',`-iTCP:${endpoint.port}`,'-sTCP:LISTEN'],{encoding:'utf8',timeout:5000}).trim().split(/\s+/);
assert.deepEqual([...new Set(owners)],[pid],'Endpoint listener is not the specified PID');
const playwright=fs.realpathSync(option('--playwright')),out=path.resolve(option('--out'));
assert.ok(!fs.existsSync(out),'Use a new evidence directory; never overwrite a prior attempt');fs.mkdirSync(out,{recursive:true});
const write=(name,value)=>fs.writeFileSync(path.join(out,name),JSON.stringify(value,null,2));
let browser,page,failure,disconnectError,stage='connect',clickAttempted=false,userMessageId,agentMessageId;
const checks=[],startedAt=new Date().toISOString(),prompt=`桌面验收 RLL-${randomBytes(8).toString('hex')}：请计算 17 + 25，只回答数字结果，不调用工具、不读写文件。`;

// Read only the actual Slate text; its placeholder and zero-width sentinel are not drafts.
async function requireEmptyEditor(editor){
 assert.equal(await editor.count(),1,'Expected one current Slate editor');
 const state=await editor.evaluate(e=>{const c=e.cloneNode(true);c.querySelectorAll('[data-slate-placeholder],[data-slate-zero-width]').forEach(n=>n.remove());return {textLength:c.textContent.length,inlineObjects:c.querySelectorAll('[contenteditable=false]').length}});
 assert.equal(state.textLength,0,'Existing draft: preserved; no navigation or typing');
 assert.equal(state.inlineObjects,0,'Existing inline object: preserved');
}
try{
 const {chromium}=await import(pathToFileURL(playwright).href);
 browser=await chromium.connectOverCDP(endpoint.href,{timeout:10000});
 for(const context of browser.contexts())for(const candidate of context.pages()){
  const session=await context.newCDPSession(candidate);let info;
  try{info=(await session.send('Target.getTargetInfo')).targetInfo}finally{await session.detach()}
  if(info.targetId===target){assert.ok(!page,'Ambiguous target');page=candidate}
 }
 assert.ok(page,'Specified target missing; no fallback window');page.setDefaultTimeout(10000);
 const url=new URL(page.url());assert.equal(url.protocol,'file:');
 assert.equal(decodeURIComponent(url.pathname),path.join(app,'Contents/Resources/app.asar/renderer/index.html'),'Wrong product window');
 write('target.json',{app,version,pid:Number(pid),endpoint:endpoint.origin,target,path:url.pathname,scope:'Only this new test task; query string and account state omitted'});
 stage='preflight';
 const create=page.getByRole('tab',{name:'新建任务',exact:true});assert.equal(await create.count(),1,'Missing unique New Task tab');
 const editors=page.locator('[contenteditable=true]:visible,textarea:visible');
 if(await editors.count()){
  assert.equal(await editors.count(),1,'Ambiguous current editors');
  assert.equal(await editors.getAttribute('data-slate-editor'),'true','Unsupported current editor');
  await requireEmptyEditor(editors);
 }
 assert.equal(await page.locator('.cr-frame:visible:not([data-status="complete"])').count(),0,'Current view has unfinished or unknown message status; no navigation');
 const unfinished=await page.locator('.cr-agent:visible').evaluateAll(agents=>{
  const visible=e=>!!e&&e.getClientRects().length>0&&getComputedStyle(e).visibility!=='hidden';
  return agents.some(e=>{const label=e.querySelector('.cr-process-row.cr-collapse--completed .cr-collapse__title, .cr-agent__completion-status');return e.closest('[data-cr-frame-id]')?.getAttribute('data-status')!=='complete'||!visible(e.querySelector('[data-testid="conversation-finished-footer"]'))||!visible(label)||!/^已完成(?:\s|$)/.test(label.innerText)});
 });
 assert.equal(unfinished,false,'Current view has unfinished response; no navigation');
 assert.equal(await page.getByRole('dialog').count(),0,'Existing dialog; no navigation');
 const currentSend=page.getByRole('button',{name:'发送',exact:true});
 if(await currentSend.count())assert.equal(await currentSend.isDisabled(),true,'Current composer is not empty');
 stage='new-task';await create.click();
 const home=page.locator('main.wb-home-route');await home.waitFor({state:'visible'});
 const editor=home.locator('[contenteditable=true][data-slate-editor=true]');await requireEmptyEditor(editor);
 const send=home.getByRole('button',{name:'发送',exact:true});assert.equal(await send.isDisabled(),true,'New-task composer has unexpected content');
 assert.equal(await page.locator('.cr-self-message:visible').count(),0,'New task contains old messages');
 checks.push('specified product/PID/window; empty new task reached without replacing a draft');
 stage='input';write('request.json',{prompt,clickAttempted:false});await editor.fill(prompt);assert.equal(await editor.innerText(),prompt,'Input changed');
 await editor.screenshot({path:path.join(out,'input.png')});
 stage='submit';assert.equal(await send.isEnabled(),true);
 clickAttempted=true;write('request.json',{prompt,clickAttempted:true,meaning:'One click attempted; acceptance must be confirmed by the user-message node'});
 await send.click(); // Never retry this action, including after a timeout.
 const content=page.locator('.cr-self-message__content').filter({hasText:prompt});await content.waitFor({state:'visible',timeout:20000});
 assert.equal(await content.count(),1,'Ambiguous submitted user message');assert.equal(await content.innerText(),prompt,'Wrong submitted content');
 const userNode=content.locator('xpath=ancestor::*[contains(concat(" ",normalize-space(@class)," ")," cr-self-message ")][1]');
 userMessageId=await userNode.getAttribute('data-user-message-id');assert.match(userMessageId,/^[a-zA-Z0-9-]+$/);
 checks.push('one normal send; exact new user message confirmed');
 stage='response';
 const observations=[];const deadline=Date.now()+90000;
 do{
  // Optimistic user IDs and the synthetic assistant are replaced by server IDs.
  // Read the exact user text and its linked response together, on every observation.
  const observation=await page.evaluate(prompt=>{
   const visible=e=>!!e&&e.getClientRects().length>0&&getComputedStyle(e).visibility!=='hidden';
   const users=[...document.querySelectorAll('.cr-self-message')].filter(e=>e.querySelector('.cr-self-message__content')?.innerText===prompt);
   const result={at:new Date().toISOString(),matchingUsers:users.length};if(users.length!==1)return result;
   result.userMessageId=users[0].getAttribute('data-user-message-id');
   const agents=[...document.querySelectorAll('.cr-agent')].filter(e=>e.getAttribute('data-user-message-id')===result.userMessageId);
   result.matchingResponses=agents.length;if(agents.length!==1)return result;
   const agent=agents[0];result.agentMessageId=agent.getAttribute('data-message-id');
   result.status=agent.closest('[data-cr-frame-id]')?.getAttribute('data-status');
   result.finishedFooter=visible(agent.querySelector('[data-testid="conversation-finished-footer"]'));
   const label=agent.querySelector('.cr-process-row.cr-collapse--completed .cr-collapse__title, .cr-agent__completion-status');
   result.completedLabel=visible(label)&&/^已完成(?:\s|$)/.test(label.innerText);
   return result;
  },prompt);
  observations.push(observation);write('wait.json',observations);
  // During replacement, synthetic and real rows can briefly coexist. Keep observing;
  // never choose one arbitrarily. Persistent ambiguity cannot satisfy completion.
  if(observation.status==='complete'&&observation.finishedFooter&&observation.completedLabel)break;
  await new Promise(resolve=>setTimeout(resolve,250));
 }while(Date.now()<deadline);
 const last=observations.at(-1);assert.ok(last.matchingUsers===1&&last.matchingResponses===1&&last.status==='complete'&&last.finishedFooter&&last.completedLabel,'Observation deadline reached without a unique completed response; no resend or stop');
 userMessageId=last.userMessageId;agentMessageId=last.agentMessageId;
 assert.match(userMessageId,/^[a-zA-Z0-9-]+$/);assert.match(agentMessageId,/^[a-zA-Z0-9-]+$/);
 const agent=page.locator(`.cr-agent[data-message-id="${agentMessageId}"]`);assert.equal(await agent.count(),1);
 assert.equal(await agent.getAttribute('data-user-message-id'),userMessageId,'Response ownership changed');
 const answer=agent.locator('.cr-text-block > .cr-markdown:visible, .cr-agent__content > .cr-markdown:visible');assert.equal(await answer.count(),1,'Expected one final answer block');
 const answerText=await answer.innerText();write('response.json',{userMessageId,agentMessageId,answer:answerText,completion:last,label:await agent.locator('.cr-process-row.cr-collapse--completed .cr-collapse__title, .cr-agent__completion-status').innerText()});
 assert.equal(answerText.trim(),'42','Wrong arithmetic result');
 await userNode.screenshot({path:path.join(out,'submitted.png')});await agent.screenshot({path:path.join(out,'response.png')});
 checks.push('response belongs to this user-message ID; complete frame, completed process and finished footer; answer 42');stage='done';
}catch(error){
 failure=String(error);
 // Observe only this attempted message after an error; never collect another task's history.
 if(page&&clickAttempted)try{
  const mine=page.locator('.cr-self-message').filter({hasText:prompt});
  const count=await mine.count();const observation={matchingUserMessages:count};
  if(count===1){
   observation.userMessageId=await mine.getAttribute('data-user-message-id');
   await mine.screenshot({path:path.join(out,'failure-submitted.png'),timeout:5000});
   if(/^[a-zA-Z0-9-]+$/.test(observation.userMessageId)){
    const ownAgent=page.locator(`.cr-agent[data-user-message-id="${observation.userMessageId}"]`);
    observation.matchingResponses=await ownAgent.count();
    if(observation.matchingResponses===1){observation.responseVisible=await ownAgent.isVisible();await ownAgent.screenshot({path:path.join(out,'failure-response.png'),timeout:5000})}
   }
  }
  write('failure-observation.json',observation);
 }catch(captureError){write('capture-error.json',{error:String(captureError)})}
}finally{
 try{if(browser)await browser.close()}catch(error){disconnectError=String(error)} // Attached browser: disconnect only.
 write('result.json',{ok:!failure&&!disconnectError,startedAt,finishedAt:new Date().toISOString(),stage,checks,clickAttempted,userMessageId,agentMessageId,failure,disconnectError,scope:'Existing WorkBuddy retained; only this new arithmetic test task. No file/upload/other-product verification. Unknown submission is never retried.'});
 console.log(JSON.stringify({ok:!failure&&!disconnectError,stage,clickAttempted,failure,disconnectError,out}));process.exitCode=failure||disconnectError?1:0;
}
