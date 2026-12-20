import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {installSupportLive} from '../app/support-live.mjs';

// Use the actual local API wrapper without starting the app, its device
// listeners or the server. Even an aborted fetch becomes an ordinary Error
// here, whereas reading a truncated reply still throws a native exception.
const main=readFileSync(new URL('../app/main.mjs',import.meta.url),'utf8');
const apiSource=main.match(/^async function api\(method,[\s\S]*?^}/m)[0];
const success=()=>Response.json({saved:true});
const outage=()=>{throw new TypeError('Failed to fetch')};
const settle=()=>new Promise(done=>setImmediate(done));

function fixture(t,respond){
 let now=100000,epoch=7,allowed=true;
 const clock=()=>now;
 const writes=[],changes=[],notices=[],waits=[],callbacks=[];
 const events=new EventTarget();
 for(const [key,value] of Object.entries({
  document:{getElementById:()=>({})},addEventListener:events.addEventListener.bind(events)
 })){
  const before=Object.getOwnPropertyDescriptor(globalThis,key);
  Object.defineProperty(globalThis,key,{configurable:true,value});
  t.after(()=>{if(before)Object.defineProperty(globalThis,key,before);else delete globalThis[key]})
 }
 t.mock.method(Date,'now',clock);
 t.mock.method(performance,'now',clock);
 t.mock.method(globalThis,'setTimeout',(run,ms)=>{
  const timer={run,ms};waits.push(timer);return timer
 });
 t.mock.method(globalThis,'clearTimeout',timer=>{
  const i=waits.indexOf(timer);if(i>=0)waits.splice(i,1)
 });
 const masks=[];
 const movie={id:'first',current:true,maskInput(kind){masks.push([this.id,kind,now])}};
 const api=runInNewContext('('+apiSource+')',{
  token:'synthetic',movie,stripNow:{record(){}},AbortSignal:{timeout:ms=>({ms})},
  fetch:(url,options)=>{
   const method=url.slice('/api/'.length);
   const write={method,body:JSON.parse(options.body),keepalive:options.keepalive};
   writes.push(write);
   return respond(write,writes.length)
  }
 });
 const session={held:false,trialKey:'original',notifyAhead:true,
  flow:{net:{enabled:['opportunity']},result:{opportunity:.3},t:now}};
 const live=installSupportLive({api,movie:()=>movie,session:()=>session,
  reminders:{canPrompt:()=>allowed,timing:(kind,callback)=>callbacks.push(callback)},
  learning:{epoch:()=>epoch,feedbackChanged:value=>changes.push(value)},
  toast:message=>notices.push(message)});
 function tick(ms,ok=true){
  now+=ms;allowed=ok;session.flow.t=now;
  live.tick({uncertain:false,cooldown:0})
 }
 function notify(){
  live.timing({kind:'ahead',t:now-25});
  return callbacks.at(-1)({at:now,channel:'mini'})
 }
 async function retry(){
  await settle();
  const batch=waits.splice(0);
  assert.ok(batch.length,'expected a pending retry');
  assert.ok(batch.every(item=>item.ms>0&&item.ms<=2000));
  now+=Math.max(...batch.map(item=>item.ms));
  for(const task of batch)task.run();
  await settle()
 }
 return {live,movie,session,writes,notices,changes,waits,callbacks,masks,notify,tick,retry,
  clear:()=>epoch++,hide:()=>events.dispatchEvent(new Event('pagehide'))}
}

test('lost acknowledgments retain one delivery and one answer from both windows',async t=>{
 const committed=new Map();
 const h=fixture(t,({method,body},attempt)=>{
  if(method==='supportDelivery'){
   committed.set(body.key,body);
   if(attempt===1)return outage();
   if(attempt===2)return new Response('{"saved":')
  }
  return success()
 });
 const answer=h.notify();
 assert.equal(h.callbacks[0]({at:100007,channel:'main'}),undefined);
 const pending=answer('helped');
 await answer('noUrge');
 assert.deepEqual(h.masks,[['first','replies',100000]],'protect the physical click before the receipt returns');
 assert.equal(h.writes.length,1);
 await h.retry();
 assert.equal(h.writes.length,2);
 assert.deepEqual(h.changes,[]);
 await h.retry();
 await pending;
 const [first,second,third,review]=h.writes;
 assert.equal(h.writes.length,4);
 assert.deepEqual(second,first);
 assert.deepEqual(third,first);
 assert.equal(committed.size,1);
 const key=first.body.key;
 assert.match(key,/^[a-f0-9]{32}$/);
 assert.deepEqual(first,{method:'supportDelivery',keepalive:true,
  body:{key,id:'first',model:'original',epoch:7,decision:99975,at:100000,channel:'mini'}});
 assert.deepEqual(review,{method:'supportReview',keepalive:true,
  body:{id:'first',key,revision:0,respondedAt:100000,answer:'helped',adjusted:null,outcome:null}});
 assert.deepEqual(h.changes,[false,true]);
 assert.equal(h.notices.length,1);
 assert.match(h.notices[0],/已记下/);
 assert.equal(h.waits.length,0)
});

test('single confirmation reports adjustment without guessing a prior urge or later movement',async t=>{
 const h=fixture(t,()=>success());
 const answer=h.notify();
 await answer('useful');
 await answer('helped');
 assert.equal(h.writes.length,2);
 const {answer:reply,adjusted,outcome}=h.writes[1].body;
 assert.deepEqual({reply,adjusted,outcome},{reply:'useful',adjusted:'yes',outcome:null});
 assert.match(h.notices[0],/事前感受与后续结果留空/);
 assert.deepEqual(h.changes,[false,true])
});

test('a retry keeps the old spans while a new take starts, flushes and stops',async t=>{
 const h=fixture(t,(_,n)=>n===1?{ok:true,json:()=>{throw new TypeError('Failed to fetch')}}:success());
 h.tick(0);h.tick(200);h.tick(200,false);h.tick(200);h.tick(200);
 h.movie.id='second';h.session.trialKey='new';
 h.tick(100);h.tick(200);
 assert.equal(h.live.stop(),undefined);
 h.live.stop();
 assert.equal(h.writes.length,2);
 const [old,next]=h.writes;
 assert.deepEqual(old,{method:'supportExposure',keepalive:true,body:{id:'first',model:'original',
  epoch:7,spans:[[100000,100200],[100600,100800]]}});
 assert.deepEqual(next.body,{id:'second',model:'new',epoch:7,spans:[[100900,101100]]});
 await h.retry();
 assert.deepEqual(h.writes,[old,next,old]);
 assert.deepEqual(h.notices,[])
});

test('a heartbeat and the final pagehide flush touch but never double-count',async t=>{
 const h=fixture(t,(_,n)=>n===1?{ok:true,json:()=>{throw new DOMException('aborted','AbortError')}}:success());
 h.tick(0);
 for(let i=0;i<75;i++)h.tick(200);
 assert.equal(h.writes.length,1);
 h.tick(200);h.tick(200);
 h.hide();h.live.stop();h.hide();
 assert.equal(h.writes.length,2);
 assert.deepEqual(h.writes[0].body.spans,[[100000,115000]]);
 assert.deepEqual(h.writes[1].body.spans,[[115000,115400]]);
 assert.ok(h.writes.every(x=>x.keepalive));
 await settle();
 assert.deepEqual(h.writes[2],h.writes[0]);
 assert.deepEqual(h.notices,[])
});

test('pagehide wakes a delayed retry just once, without racing another pending fetch',async t=>{
 const gate=Promise.withResolvers();
 const h=fixture(t,(_,n)=>n===1?outage():n===2?gate.promise:success());
 const pending=h.notify()('timely');
 await settle();
 assert.equal(h.waits.length,1);
 h.hide();h.hide();
 await settle();
 assert.equal(h.waits.length,0);
 assert.equal(h.writes.length,2);
 assert.deepEqual(h.writes[0],h.writes[1]);
 h.hide();
 await settle();
 assert.equal(h.writes.length,2);
 gate.resolve(success());
 await pending;
 assert.equal(h.writes.length,3);
 assert.equal(h.writes[2].method,'supportReview')
});

test('an answer submitted before stop stays on the original delivery after a switch',async t=>{
 const h=fixture(t,(_,n)=>n===1?outage():success());
 const pending=h.notify()('helped');
 h.live.stop();
 h.movie.id='another';h.session.trialKey='replacement';
 await h.notify()('unsure');
 await h.retry();
 await pending;
 const [first,second,newReview,retry,oldReview]=h.writes;
 assert.notEqual(first.body.key,second.body.key);
 assert.deepEqual(retry,first);
 assert.deepEqual([newReview.body.key,newReview.body.id,newReview.body.answer],[second.body.key,'another','unsure']);
 assert.deepEqual([oldReview.body.key,oldReview.body.id,oldReview.body.answer],[first.body.key,'first','helped']);
 assert.deepEqual(h.masks,[['first','replies',100000],['another','replies',100000]]);
 assert.equal(oldReview.body.respondedAt,100000);
 assert.deepEqual(h.changes,[false,true,false,true])
});

test('an explicit local HTTP rejection never replays a delivery or interval',async t=>{
 const statuses=[400,403,413,500];
 const h=fixture(t,(_,n)=>Response.json({error:'本次操作未完成，请重试。'},{status:statuses[n-1]}));
 for(let i=0;i<2;i++){
  const answer=h.notify();
  h.tick(0);h.tick(200);h.live.stop();
  await answer('timely');
  h.tick(7000)
 }
 assert.deepEqual(h.writes.map(w=>w.method),['supportDelivery','supportExposure','supportDelivery','supportExposure']);
 assert.equal(h.waits.length,0);
 assert.equal(h.notices.length,2);
 assert.ok(h.notices.every(x=>x.includes('未确认保存')));
 assert.deepEqual(h.changes,[])
});

test('persistent outage is bounded, warns, and cannot turn into feedback',async t=>{
 const h=fixture(t,outage);
 const answer=h.notify(),pending=answer('helped');
 h.tick(0);h.tick(200);h.live.stop();
 await h.retry();await h.retry();
 await pending;
 assert.equal(h.waits.length,0);
 assert.equal(h.writes.length,6);
 assert.deepEqual(h.writes.slice(2),[...h.writes.slice(0,2),...h.writes.slice(0,2)]);
 assert.deepEqual(h.changes,[]);
 assert.equal(h.notices.length,1);
 assert.match(h.notices[0],/未确认保存/)
});

test('feedback may have committed before its reply was lost and must never be resent',async t=>{
 const h=fixture(t,w=>w.method==='supportReview'?outage():success());
 const answer=h.notify();
 await answer('helped');
 await answer('late');
 assert.deepEqual(h.writes.map(w=>w.method),['supportDelivery','supportReview']);
 assert.equal(h.waits.length,0);
 assert.deepEqual(h.changes,[false]);
 assert.equal(h.notices.length,1);
 assert.match(h.notices[0],/核对/)
});

test('clear during backoff discards old receipts without suppressing new deliveries',async t=>{
 const h=fixture(t,w=>w.body.epoch===7?outage():success());
 const pending=h.notify()('helped');
 h.tick(0);h.tick(200);h.live.stop();
 await settle();
 h.clear();
 h.movie.id='replacement';h.session.trialKey='other';
 await h.retry();
 await pending;
 assert.equal(h.writes.length,2);
 assert.deepEqual(h.changes,[]);
 assert.equal(h.waits.length,0);
 await h.notify()('timely');
 assert.equal(h.writes[2].body.epoch,8);
 assert.equal(h.writes[3].body.id,'replacement');
 assert.deepEqual(h.changes,[false,true])
});

test('an in-flight success after clear cannot submit an old revision-zero answer',async t=>{
 const gate=Promise.withResolvers();
 const h=fixture(t,()=>gate.promise);
 const pending=h.notify()('timely');
 h.clear();
 gate.resolve(success());
 await pending;
 assert.equal(h.writes.length,1);
 assert.deepEqual(h.changes,[]);
 assert.ok(!h.notices.some(text=>text.includes('已记下')))
});

test('a late device callback after clear cannot re-create the old delivery or show an answer bar',async t=>{
 const h=fixture(t,success);
 h.live.timing({kind:'ahead',t:100000});
 h.clear();
 assert.equal(h.callbacks[0]({at:100002,channel:'main'}),undefined);
 await settle();
 assert.deepEqual(h.writes,[]);
 assert.deepEqual(h.changes,[]);
 assert.equal(h.waits.length,0)
});

test('a negative save acknowledgment is final, with no review or success message',async t=>{
 const h=fixture(t,()=>Response.json({saved:false}));
 await h.notify()('noUrge');
 assert.equal(h.writes.length,1);
 assert.deepEqual(h.changes,[]);
 assert.equal(h.waits.length,0);
 assert.equal(h.notices.length,1);
 assert.match(h.notices[0],/未确认保存/)
});

function calmWindow(h){
 const nodes=new Map([['miniFeedback',{textContent:'已记 1 秒',hidden:false}]]);
 const doc={
  getElementById:id=>nodes.get(id),
  createElement:()=>({style:{},setAttribute(k,v){this[k]=v},
   remove(){if(nodes.get(this.id)===this)nodes.delete(this.id)}})
 };
 const button={textContent:'此刻平稳',disabled:false,ownerDocument:doc,
  parentElement:{before:node=>nodes.set(node.id,node)}};
 h.movie.current={rec:{state:'recording'}};
 h.session.canRecord=()=>true;
 h.session.gate={uncertain:false};
 return {button,note:()=>nodes.get('miniCalmStatus'),timer:()=>nodes.get('miniFeedback')}
}

test('PiP explains a stalled camera locally, keeps the timer and accepts a fresh click immediately after recovery',async t=>{
 const h=fixture(t,success),p=calmWindow(h);
 // A stale frame can close the recorder from inside Session.canRecord().
 h.session.canRecord=()=>{h.movie.current=null;h.movie.state='stall';return false};
 await h.live.markCalm(p.button);
 assert.equal(h.writes.length,0);
 assert.deepEqual(h.masks,[]);
 assert.deepEqual(h.changes,[]);
 assert.equal(p.note().role,'status');
 assert.match(p.note().textContent,/画面中断.*未记录/);
 assert.deepEqual(p.timer(),{textContent:'已记 1 秒',hidden:false});
 assert.equal(p.button.disabled,false);
 assert.equal(p.button.textContent,'此刻平稳');
 h.movie.state='live';h.movie.current={rec:{state:'recording'}};
 h.session.canRecord=()=>true;
 await h.live.markCalm(p.button);
 await h.live.markCalm();
 assert.equal(p.note(),undefined);
 assert.equal(p.button.textContent,'已记平稳');
 assert.equal(h.writes.length,1);
 assert.equal(h.writes[0].method,'supportCalm');
 assert.deepEqual(h.masks,[['first','replies',100000]]);
 assert.deepEqual(h.changes,[true]);
 for(const timer of h.waits.splice(0))timer.run();
 assert.equal(p.button.disabled,false);
 assert.equal(p.button.textContent,'此刻平稳');
 assert.deepEqual(p.timer(),{textContent:'已记 1 秒',hidden:false})
});

test('away, uncertain, paused and stopped recording refuse calm labels without locking either window',async t=>{
 const h=fixture(t,success),p=calmWindow(h);
 h.movie.current=null;h.movie.state='away';
 await h.live.markCalm(p.button);
 assert.match(p.note().textContent,/离开画面.*未记录/);
 h.movie.current={rec:{state:'recording'}};h.movie.state='live';
 h.session.gate.uncertain=true;
 await h.live.markCalm(p.button);
 assert.match(p.note().textContent,/画面.*未记录/);
 h.waits.shift().run();
 assert.ok(p.note(),'an old timeout must not remove a newer explanation');
 h.session.gate.uncertain=false;h.session.held=true;
 await h.live.markCalm(p.button);
 assert.match(p.note().textContent,/暂停.*未记录/);
 h.session.held=false;h.movie.current.rec.state='inactive';
 await h.live.markCalm(p.button);
 assert.match(p.note().textContent,/录像.*未记录/);
 assert.equal(h.writes.length,0);
 assert.equal(p.button.disabled,false);
 h.movie.current.rec.state='recording';
 await h.live.markCalm();
 assert.equal(h.writes.length,1);
 assert.deepEqual(h.changes,[true])
});

test('a refused or ambiguous calm write never displays success or automatically replays',async t=>{
 const h=fixture(t,(_,n)=>n===1?Response.json({saved:false}):n===2?Response.json({}):outage());
 const p=calmWindow(h);
 for(let i=1;i<=3;i++){
  await h.live.markCalm(p.button);
  assert.notEqual(p.button.textContent,'已记平稳');
  assert.match(p.note().textContent,/未确认保存/);
  for(const timer of h.waits.splice(0))timer.run();
  await settle();
  assert.equal(h.writes.length,i);
  assert.equal(p.button.disabled,false);
  assert.equal(p.note(),undefined)
 }
 assert.deepEqual(h.changes,[]);
 assert.ok(h.notices.every(text=>!text.includes('已记下')))
});

test('a delayed calm receipt cannot announce a cleared mark or accept a second click while pending',async t=>{
 const pending=Promise.withResolvers();
 const h=fixture(t,()=>pending.promise),p=calmWindow(h);
 const saving=h.live.markCalm(p.button);
 await h.live.markCalm();
 assert.equal(h.writes.length,1);
 assert.equal(p.button.disabled,true);
 h.clear();
 pending.resolve(success());
 await saving;
 assert.deepEqual(h.notices,[]);
 assert.deepEqual(h.changes,[]);
 assert.equal(p.button.textContent,'此刻平稳');
 for(const timer of h.waits.splice(0))timer.run();
 assert.equal(p.button.disabled,false)
});
