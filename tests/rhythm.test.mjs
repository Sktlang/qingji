import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Rhythm,bucket,minute,comparison,withChecks} from '../app/rhythm.mjs';
import {period} from '../app/trends.mjs';

const start=new Date('2026-12-17T10:00:00').getTime();
const all=[true,true,true,true],voice=[false,false,false,true],none=all.map(()=>false);
function simulated(config={},overrides={}){
 let t=start;
 const out=[],questions=[];
 const tracker=new Rhythm({time:start,cfg:{sensitivity:'normal',face:true,body:true,sound:true,allowCough:true,...config},
  save:async arr=>out.push(...arr),signal:(why,diff)=>questions.push({why,diff}),...overrides});
 const sample=(ms,active=all)=>{
  tracker.observe(t,active);
  for(const until=t+ms;t<until;){t=Math.min(t+250,until);tracker.observe(t,active)}
 };
 const hit=(label='nose',ready=all)=>tracker.hit({label,stamp:t},ready);
 return {tracker,out,questions,sample,hit,now:()=>t,advance:dt=>{t+=dt}};
}
test('different denominators, no counted pause or lost device',async()=>{
 const {sample,advance,hit,tracker,now}=simulated();
 sample(30000);hit();sample(30000);sample(60000,voice);hit('cough',voice);
 tracker.pause(now());advance(120000);sample(60000);sample(90000,none);
 const a=bucket(tracker.rows,0),b=bucket(tracker.rows,3);
 assert.deepEqual([a.ms,b.ms,a.rate,b.rate],[120000,180000,.5,1/3]);
 assert.equal(tracker.duration,180000);assert.equal(tracker.rows.length,3)
});
test('per-label merge and skip do not erase other detections',async()=>{
 const {tracker,sample,hit}=simulated();
 sample(5000);const ref=hit();sample(500);assert.equal(hit(),null);hit('shoulder');sample(500);hit();
 assert.equal(tracker.count,3);
 await tracker.remove(ref);await tracker.remove(ref);
 assert.equal(tracker.count,2);assert.equal(bucket(tracker.rows,0).count,1);assert.equal(bucket(tracker.rows,2).count,1)
});
test('retrospective answer and no labels for unanswered periods',()=>{
 const {tracker,sample,now}=simulated();
 tracker.setActivity('学习',now());sample(260000);
 tracker.setActivity('游戏',now(),1);sample(10000);tracker.setActivity('',now());sample(40000);
 const by=name=>bucket(tracker.rows.filter(r=>r.activity===name),0).ms;
 assert.deepEqual([by('学习'),by('游戏'),by('')],[180000,90000,40000]);
 assert.equal(tracker.duration,310000)
});
test('comparison asks on a sustained rise with matched valid time',()=>{
 const {sample,hit,questions,tracker,now}=simulated();
 sample(180000);for(let i=0;i<9;i++){sample(20000);hit()}
 assert.equal(questions.length,1);assert.equal(questions[0].why,'change');
 assert.equal(questions[0].diff.group,0);assert(questions[0].diff.after>questions[0].diff.before);
 assert.equal(comparison(tracker.rows.slice(-3),now()),null);
 tracker.rows[0].config='low-1011';assert.equal(comparison(tracker.rows,now()),null)
});
test('a sustained decrease is also eligible, missing visual data is not an improvement',()=>{
 for(const flag of [all,voice]){
  const {sample,hit,questions}=simulated();
  for(let i=0;i<8;i++){sample(20000);hit()}
  sample(20000);sample(180000,flag);
  if(flag===all){assert.equal(questions[0].why,'change');assert(questions[0].diff.before>questions[0].diff.after)}
  else assert.equal(questions.length,0)
 }
});
test('manual-only mode, periodic follow-up and cooldown',()=>{
 const a=simulated({interval:0});a.sample(650000);assert(!a.questions.length);
 const b=simulated({interval:5});b.sample(299750);assert(!b.questions.length);b.sample(250);assert.equal(b.questions[0].why,'timer');
 b.tracker.setActivity('写代码',b.now());b.sample(120000);assert.equal(b.questions.length,1)
});
test('drop time lost to suspension, distinguish observed zeros and gaps',()=>{
 const {sample,tracker,advance}=simulated();sample(5000);advance(3600000);sample(5000,voice);
 assert.equal(tracker.duration,10000);assert.equal(bucket([],0).rate,null);assert.equal(bucket(tracker.rows,0).rate,0)
});
test('date and minute splitting crosses midnight',()=>{
 const t=new Date('2026-12-18T00:01:00').getTime();
 const x=period('recent','2026-12-18',t);
 assert.equal(x.from,'2026-12-17');assert.equal(x.to,'2026-12-18');
 const {tracker,advance,sample}=simulated();advance(t-start-60750);sample(1000);
 assert.deepEqual(tracker.rows.map(r=>r.active[0]),[750,250]);assert.equal(minute(tracker.rows[1].start),t-60000)
});
test('only verified links contribute to confirmed counts',async()=>{
 const {tracker,hit,sample,out,now}=simulated();
 sample(15000);const ref=hit('eyes');sample(10000);await tracker.stop(now());
 const rows=withChecks(tracker.rows,[{block:ref.id,original:'eyes'},{block:ref.id,original:'eyes'},{block:'other',original:'eyes'}]);
 assert.equal(bucket(rows,0).confirmed,1);assert.equal(bucket(rows,0,1).confirmed,0);assert(!tracker.dirty.size);
 assert(out.every(r=>!('media' in r)&&!('note' in r)&&r.end-r.start<=60000))
});
test('write failure leaves blocks eligible for retry',async()=>{
 let fail=true;const {tracker,sample}=simulated({},{save:async()=>{if(fail)throw Error('simulated disk fault')}});
 sample(7000);assert.equal(await tracker.flush(),false);assert(tracker.dirty.size>0);
 fail=false;assert(await tracker.flush());assert.equal(tracker.dirty.size,0)
});
test('context changes stay under the same activity, including a retrospective response',()=>{
 const {sample,tracker,now,hit}=simulated();
 tracker.setActivity('游戏',now());sample(60000);hit('eyes');
 tracker.setActivity('学习',now());sample(65000);hit('nose');
 tracker.setActivity('学习',now(),3,'有点累',true);sample(35000);hit('eyes');
 tracker.setActivity('学习',now(),0,'',true);sample(45000);
 const game=tracker.rows.filter(r=>r.activity==='游戏');
 const study=tracker.rows.filter(r=>r.activity==='学习');
 assert.equal(bucket(game,0).ms,60000);assert.equal(game[0].situation,'');
 assert.equal(bucket(study.filter(r=>r.situation==='有点累'),0).ms,100000);
 assert.equal(bucket(study.filter(r=>!r.situation),0).ms,45000);
 assert.equal(bucket(study,0).count,2);
 tracker.setActivity('',now(),0,'有点累');sample(6000);
 assert.equal(tracker.rows.at(-1).situation,'');
});
test('change-only mode never sends a timer prompt',()=>{
 const {sample,questions,hit}=simulated({interval:-1});
 sample(1500000);assert.equal(questions.length,0);
 for(let i=0;i<9;i++){sample(20000);hit('sniff')}
 assert.equal(questions.length,1);assert.equal(questions[0].why,'change');
 assert.equal(questions[0].diff.group,3)
});
test('revisions preserve changes during a delayed disk write',async()=>{
 const writes=[];let release;
 const {sample,hit,tracker}=simulated({},{save:async batch=>{
  writes.push(batch);
  if(writes.length===1)await new Promise(done=>{release=done})
 }});
 sample(10000);hit('sniff');const pending=tracker.flush();sample(2000);hit('sniff');
 release();await pending;assert(tracker.dirty.size);await tracker.flush();
 assert.equal(writes[0][0].counts[5],1);assert.equal(writes[1][0].counts[5],2);
 assert.equal(tracker.dirty.size,0)
});
