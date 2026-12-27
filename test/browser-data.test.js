'use strict';
// No contract data stays in the browser after a session, unsent audit events
// are sent before logout, and a queued event is never sent as another user.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {JSDOM,VirtualConsole}=require('jsdom');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const PENDING='gk_tfrs16_audit_pending_sync_v1',REJECTED='gk_tfrs16_audit_rejected_sync_v1',NAME='Ahmet Yılmaz';
const tick=(ms=20)=>new Promise(r=>setTimeout(r,ms));
const ev=(id,queuedBy)=>({id,action:'UPDATE',entityType:'CONTRACT',contractId:'K1',oldValue:{supplier:NAME},newValue:{supplier:NAME},...(queuedBy?{queuedBy}:{})});
function page({status=()=>201,url='https://leaseqant.com/index.html'}={}){
 const dom=new JSDOM('<!doctype html><html><body></body></html>',{url,runScripts:'outside-only',virtualConsole:new VirtualConsole()}),w=dom.window,calls=[];
 w.fetch=async(u,init={})=>{calls.push({url:String(u),init,body:init.body?JSON.parse(init.body):null});const s=status(String(u),init);if(s===0)throw new Error('offline');return{ok:s<400,status:s,json:async()=>({})};};
 w.localStorage.setItem('current_user',JSON.stringify({id:'U1',role:'ACCOUNTANT'}));w.sessionStorage.setItem('gk_session_token','tok');
 w.eval(read('js/lq-browser-data.js'));
 return {dom,w,calls,get:k=>JSON.parse(w.localStorage.getItem(k)||'[]'),set:(k,v)=>w.localStorage.setItem(k,JSON.stringify(v))};
}
const posts=c=>c.filter(x=>x.url.endsWith('/api/audit'));

test('cleanup removes old contract copies, keeps the unsent queue and strips names from refused events',()=>{
 const {dom,w,get,set}=page();
 for(const k of ['gk_tfrs16_contracts_v7','gk_tfrs16_contracts_v7_encrypted','gk_tfrs16_audit_trail_v1','gk_tfrs16_integration_v1'])set(k,[{supplier:NAME}]);
 set('other_app',[1]);set(PENDING,[ev('A1','U1')]);set(REJECTED,[{event:ev('R1'),status:403,reason:'yok'}]);
 w.LeaseQantBrowserData.clearLeftovers();
 const left=Object.keys(w.localStorage).sort();
 assert.deepEqual(left,['current_user',PENDING,REJECTED,'other_app'].sort());
 assert.deepEqual(get(PENDING),[ev('A1','U1')]);
 assert.ok(!w.localStorage.getItem(REJECTED).includes(NAME));
 assert.equal(get(REJECTED)[0].event.id,'R1');assert.equal(get(REJECTED)[0].status,403);
 dom.window.close();
});
test('logout sends this user\'s queue with the session token before the session is closed',async()=>{
 const {dom,w,calls,get,set}=page();set(PENDING,[ev('A1','U1'),ev('OLD')]);
 w.eval(read('js/shell.js'));w.logout();
 assert.equal(w.sessionStorage.getItem('gk_session_token'),null,'credentials leave the browser at once');
 await tick();
 assert.deepEqual(posts(calls).map(c=>c.body.id).sort(),['A1','OLD']);
 for(const c of posts(calls)){assert.equal(new w.Headers(c.init.headers).get('Authorization'),'Bearer tok');assert.equal(c.body.queuedBy,undefined);assert.equal(c.body.oldValue.supplier,NAME);}
 assert.ok(calls.findIndex(c=>c.url.endsWith('/api/auth/logout'))>calls.indexOf(posts(calls).at(-1)),'logout after the events');
 assert.deepEqual(get(PENDING),[]);dom.window.close();
});
test('another user\'s events are not sent as this user and stay for their owner',async()=>{
 const {dom,w,calls,get,set}=page();set(PENDING,[ev('A1','U1'),ev('B1','U2')]);
 await w.LeaseQantBrowserData.sendPending('tok');
 assert.deepEqual(posts(calls).map(c=>c.body.id),['A1']);assert.deepEqual(get(PENDING).map(e=>e.id),['B1']);dom.window.close();
});
test('unreachable server: the queue is kept and logout still finishes',async()=>{
 const {dom,w,calls,get,set}=page({status:()=>0});set(PENDING,[ev('A1','U1')]);
 w.eval(read('js/shell.js'));w.logout();await tick();
 assert.equal(get(PENDING).length,1);assert.ok(calls.some(c=>c.url.endsWith('/api/auth/logout')));dom.window.close();
});
test('an event the server refuses for good leaves the queue; its names are not kept',async()=>{
 const {dom,w,get,set}=page({status:()=>403});set(PENDING,[ev('A1','U1')]);
 await w.LeaseQantBrowserData.sendPending('tok');
 assert.deepEqual(get(PENDING),[]);assert.equal(get(REJECTED)[0].event.id,'A1');
 assert.ok(!w.localStorage.getItem(REJECTED).includes(NAME));dom.window.close();
});
test('events queued while sending are not lost',async()=>{
 const p=page({status:()=>{p.set(PENDING,[...p.get(PENDING),ev('NEW','U1')].filter((e,i,a)=>a.findIndex(x=>x.id===e.id)===i));return 201;}});
 p.set(PENDING,[ev('A1','U1')]);await p.w.LeaseQantBrowserData.sendPending('tok');
 assert.deepEqual(p.get(PENDING).map(e=>e.id),['NEW']);p.dom.window.close();
});
test('both login pages clean up on load; the app page loads the module before the shell',()=>{
 assert.match(read('login.html'),/src="js\/lq-browser-data\.js[^>]*><\/script>[\s\S]*LeaseQantBrowserData\.clearLeftovers\(\)/);
 assert.match(read('frontend/login.html'),/src="\.\.\/js\/lq-browser-data\.js[^>]*><\/script>[\s\S]*LeaseQantBrowserData\.clearLeftovers\(\)/);
 const app=read('tfrs16.html');assert.ok(app.indexOf('js/lq-browser-data.js')>0&&app.indexOf('js/lq-browser-data.js')<app.indexOf('js/shell.js'));
});
// The app's own queue functions, run as they are in js/tfrs16-ui.js.
function appQueue(w,api){
 const src=read('js/tfrs16-ui.js'),from=src.indexOf('  function loadPendingAuditSync()'),to=src.indexOf('  function recordAuditEvent(');
 assert.ok(from>0&&to>from);w.__api=api;
 w.eval(`(()=>{const AUDIT_PENDING_SYNC_KEY="${PENDING}",AUDIT_REJECTED_SYNC_KEY="${REJECTED}";const tfrs16ApiFetch=(...a)=>window.__api(...a),tfrs16GetToken=()=>"tok";${src.slice(from,to)};window.__q={queueAuditBackendSync,flushAuditBackendSync};})()`);
 return w.__q;
}
test('app queue: events carry their owner, only the owner sends them, and none is lost while sending',async()=>{
 const {dom,w,get,set}=page(),sent=[];let q;
 set(PENDING,[ev('B1','U2')]);
 q=appQueue(w,async(_u,init)=>{const body=JSON.parse(init.body);sent.push(body);if(body.id==='A1')set(PENDING,[...get(PENDING),ev('NEW','U1')]);});
 q.queueAuditBackendSync(ev('A1'));
 assert.equal(get(PENDING).find(e=>e.id==='A1').queuedBy,'U1');
 await tick();
 assert.deepEqual(sent.map(e=>e.id),['A1']);assert.equal(sent[0].queuedBy,undefined);
 assert.deepEqual(get(PENDING).map(e=>e.id).sort(),['B1','NEW']);dom.window.close();
});
