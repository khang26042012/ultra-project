import { chromium } from 'playwright';
import assert from 'node:assert/strict';
const b=await chromium.launch({...(process.env.CHROMIUM_EXECUTABLE ? {executablePath:process.env.CHROMIUM_EXECUTABLE} : {}),headless:true,args:['--no-sandbox','--no-proxy-server']});
try{
const page=await b.newPage({viewport:{width:390,height:844}});
await page.addInitScript(()=>localStorage.setItem('agrivision_current_user',JSON.stringify({id:'qa-test-hydration',name:'QA',email:'qa@example.invalid'})));
let release; const gate=new Promise(r=>release=r); let getStarted=false, writes=[];
await page.route('**/api/db/conversations?**', async r=>{getStarted=true;await gate;await r.fulfill({json:{conversations:[]}})});
await page.route('**/api/db/conversations',async r=>{writes.push(r.request().postDataJSON());await new Promise(resolve=>setTimeout(resolve,700));await r.fulfill(writes.length===1 && process.env.BEFORE!=='1' ? {status:503,json:{error:'simulated D1 unavailable'}} : {json:{ok:true}})});
await page.route('**/api/db/messages',r=>r.fulfill({json:{ok:true}}));
await page.route('**/api/chat/title',r=>r.fulfill({json:{title:'QA regression'}}));
await page.route('**/api/chat',r=>r.fulfill({contentType:'text/event-stream',body:'data: {"type":"content","token":"QA answer"}\n\ndata: [DONE]\n\n'}));
page.on('pageerror',e=>console.log('pageerror',e.message));
await page.goto(process.env.TEST_URL||'http://127.0.0.1:3100/',{waitUntil:'domcontentloaded',timeout:60000});
const input=page.locator('textarea').first(); await input.waitFor({timeout:60000}); await input.fill('QA history race');
const send=page.locator('button[title="Gửi câu hỏi"], button[title="Đang tải lịch sử trò chuyện…"]');
await send.waitFor(); await page.waitForTimeout(100);
console.log('GET started',getStarted,'send enabled while loading',await send.isEnabled());
if(process.env.BEFORE==='1'){
assert.equal(await send.isEnabled(),true);await send.click();await page.getByText('QA answer',{exact:true}).waitFor({timeout:10000});release();await page.waitForTimeout(1000);
console.log('old after delayed history restored: answer count',await page.getByText('QA answer',{exact:true}).count(),'saved chats',await page.evaluate(()=>JSON.parse(localStorage.getItem('agrivision_chats_qa-test-hydration')||'[]').length));
}else{
assert.equal(await send.isEnabled(),false);release();await page.waitForFunction(()=>!!document.querySelector('button[title="Gửi câu hỏi"]:not([disabled])'));assert.equal(await input.inputValue(),'QA history race');
await send.click();await page.getByText('QA answer',{exact:true}).waitFor({timeout:10000});await page.waitForTimeout(2600);
const stored=await page.evaluate(()=>JSON.parse(localStorage.getItem('agrivision_chats_qa-test-hydration')||'[]'));assert.equal(stored.length,1);assert.equal(stored[0].messages.length,2);assert.equal(stored[0].messages[1].content,'QA answer');
assert(writes.some(w=>w.messages?.length===2 && w.messages.some(m=>m.role==='assistant'&&m.content==='QA answer')));assert.equal(await page.locator('[data-testid=sidebar-history]').getByText('QA regression',{exact:true}).count(),1);console.log('fixed: draft preserved, created chat, stored 2 messages, server save queued');
await page.reload({waitUntil:'domcontentloaded'});await page.getByText('QA answer',{exact:true}).waitFor({timeout:10000});console.log('reload restored chat');
}
}finally{await b.close()}
