'use strict';
// ADMIN sees masked supplier names; the contract menu reveals one name for a
// written reason. The name is shown only in the dialog and is never stored.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {JSDOM}=require('jsdom');
const src=fs.readFileSync(path.join(__dirname,'../js/lq-contract-view.js'),'utf8');
const REAL='Ahmet Yılmaz <b>',MASK='A**** Y**** (K7F2)';
const tick=(ms=5)=>new Promise(r=>setTimeout(r,ms));
async function page(role,respond){
 const dom=new JSDOM('<!doctype html><html data-lq-ui="2"><body><div id="detailModal" class="modal-overlay"><div id="detailContent"></div></div></body></html>',{url:'https://leaseqant.com/tfrs16.html',runScripts:'outside-only'});
 const w=dom.window,d=w.document,calls=[];
 w.localStorage.setItem('current_user',JSON.stringify({id:'U1',role}));
 w.fetch=async(url,init)=>{calls.push({url,init});return respond();};
 w.GK_TFRS16={getSelectedContractId:()=>'34 NND/1',getPortfolioContracts:()=>[{id:'34 NND/1',company:'Örnek',supplier:MASK,startDate:'2024-01-01',endDate:'2030-12-31',currency:'TRY',status:'active'}]};
 w.LeaseQantReportingAuthorityUi={defaultPeriod:()=>null};
 w.eval(src);if(d.readyState==='loading')await new Promise(r=>d.addEventListener('DOMContentLoaded',r,{once:true}));
 d.getElementById('detailContent').innerHTML='<div class="gk-detail-tabs"><button class="gk-detail-tab-btn" data-detail-tab-target="summary">s</button></div><div class="gk-detail-tab" data-detail-tab="summary">s</div>';
 await tick();
 const open=()=>{d.querySelector('[data-lq-cv-act="reveal"]').click();return d.querySelector('.lq-reveal');};
 const submit=async reason=>{const box=d.querySelector('.lq-reveal');box.querySelector('textarea').value=reason;box.querySelector('form').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await tick();};
 return {dom,w,d,calls,open,submit};
}
const ok=()=>({ok:true,status:200,json:async()=>({contractId:'34 NND/1',revealedName:REAL,auditId:'A1'})});
test('only ADMIN gets the menu item',async()=>{
 for(const [role,count] of [['ADMIN',1],['VIEWER',0],['ACCOUNTANT',0]]){
  const {dom,d}=await page(role,ok);assert.equal(d.querySelectorAll('[data-lq-cv-act="reveal"]').length,count,role);dom.window.close();
 }
});
test('a reason is sent, the name is shown as text and leaves with the dialog',async()=>{
 const {dom,w,d,calls,open,submit}=await page('ADMIN',ok);
 assert.ok(open());await submit('  Mutabakat için gerekli  ');
 assert.equal(calls.length,1);assert.equal(calls[0].url,'https://api.leaseqant.com/api/contracts/34%20NND%2F1/reveal-supplier');
 assert.equal(calls[0].init.method,'POST');assert.deepEqual(JSON.parse(calls[0].init.body),{reason:'Mutabakat için gerekli'});
 assert.equal(d.querySelector('.lq-reveal-name').textContent,REAL);assert.equal(d.querySelector('.lq-reveal-name b'),null);
 d.querySelector('.lq-reveal [data-lq-reveal-close]').click();
 assert.equal(d.querySelector('.lq-reveal'),null);assert.ok(!d.body.textContent.includes('Ahmet'));
 for(const s of [w.localStorage,w.sessionStorage])for(let i=0;i<s.length;i++)assert.ok(!s.getItem(s.key(i)).includes('Ahmet'));
 dom.window.close();
});
test('a short reason is not sent',async()=>{
 const {dom,d,calls,open,submit}=await page('ADMIN',ok);open();await submit('kısa');
 assert.equal(calls.length,0);assert.match(d.querySelector('.lq-reveal [role="alert"]').textContent,/en az 10/);dom.window.close();
});
test('a refused reveal shows an error, no name, and can be retried',async()=>{
 const {dom,d,open,submit}=await page('ADMIN',()=>({ok:false,status:500,json:async()=>({error:'x'})}));open();await submit('Mutabakat için gerekli');
 assert.match(d.querySelector('.lq-reveal [role="alert"]').textContent,/açılamadı/);assert.equal(d.querySelector('.lq-reveal-name'),null);
 assert.equal(d.querySelector('.lq-reveal button[type="submit"]').disabled,false);dom.window.close();
});
