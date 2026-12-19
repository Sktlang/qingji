import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Detector} from '../app/detector.mjs';
import {asGroup,fits,mergeInto,dropMedia,Gather,caption,nearbySuggestion} from '../app/pairing.mjs';
import {Rhythm,bucket,withChecks,pairedCounts,maskOf,sharedTime,pairedSummary} from '../app/rhythm.mjs';

const still={l:.06,r:.04,nose:.01,upper:.02,smile:.02,jaw:0,pitch:0,yaw:0};
const both={l:.92,r:.95},nose={nose:.48};
const visual=(kind,t,peak=t)=>({mode:'image',media:['frame'],stamp:t,peak,label:kind});
const sound=(t,kind='throat')=>({mode:'audio',media:['voice'],label:kind,stamp:t,peak:t-400});
function series(settings={}){
 const d=new Detector(settings);let t=0;
 function feed(v,n=1){
  let result=[];
  for(let i=0;i<n;i++)result.push(...d.faceMany(t+=50,v===null?null:{...still,...v}));
  return result.map(h=>h.label)
 }
 feed({},65);
 return feed
}
test('two eyes and nose are independently recognized in the same frame as a nod',()=>{
 const feed=series();feed({...nose,...both,pitch:15},6);
 assert.deepEqual(feed({}).sort(),['eyes','nod','nose']);
 assert.deepEqual(feed({},14),[]);
});
test('first neutral sample at calibration seeds a pulse, lost tracking cannot supply recovery',()=>{
 const d=new Detector({});
 for(let t=50;t<=2750;t+=50)assert.deepEqual(d.faceMany(t,still),[]);
 assert.equal(d.faceReady,true);
 for(const t of [2800,2850])d.faceMany(t,{...still,...both,...nose});
 assert.deepEqual(d.faceMany(2900,still).map(h=>h.label).sort(),['eyes','nose']);
 const f=series();f({...both,...nose,pitch:15},5);f(null);
 assert.deepEqual(f({}),[]);
 const b=series();b(both,2);b({},3);b(both,2);b({},3);b(null);
 b(both,2);assert.deepEqual(b({}),[])
});
test('manual picks never copy media or stale, paused, removed or previous-day suggestions',()=>{
 const t=new Date(2026,11,17,12).getTime();
 const g=asGroup(sound(t));mergeInto(g,visual('nose',t+100));mergeInto(g,visual('eyes',t+110));
 g.ref={removed:false};
 const pick=nearbySuggestion(g,t+3110);
 assert.deepEqual(pick.labels,['throat','nose','eyes']);
 assert.equal(pick.ref,g.ref);assert.equal(pick.stamp,t+3110);
 assert(!('media' in pick)&&!('alternate' in pick));
 assert.equal(nearbySuggestion(g,t+3111),null);
 assert.equal(nearbySuggestion(g,t+55),null);
 assert.equal(nearbySuggestion({...g,sealed:true},t+400),null);
 g.ref.removed=true;assert.equal(nearbySuggestion(g,t+500),null);
 const midnight=new Date(2026,11,18).getTime();
 assert.equal(nearbySuggestion(asGroup(sound(midnight-100)),midnight+100),null)
});
test('a short ordinary blink alone is ignored, a paired blink has its own evidence',()=>{
 for(const delay of [0,1,3]){
  const feed=series();feed(both,2);assert.deepEqual(feed({},1+delay),[]);
  feed(nose,3);assert.deepEqual(feed({}).sort(),['eyes','nose'])
 }
 const feed=series();feed(nose,3);assert.deepEqual(feed({}),['nose']);feed(both,2);
 assert.deepEqual(feed({}),['eyes']);
 const unseen=series();unseen(both,2);unseen({});unseen(null);unseen({});unseen(nose,2);
 assert.deepEqual(unseen({}),['nose']);
 const noLead=series();noLead(null);noLead(nose,2);assert.deepEqual(noLead({}),[]);
 const alone=series();alone(both,2);alone({},10);alone(nose,3);assert.deepEqual(alone({}),['nose']);
 const disabled=series({face:false});disabled({...nose,...both},6);assert.deepEqual(disabled({}),[])
});
test('same-frame head and nose can coexist, with no synthetic eyes or throat',()=>{
 const d=series();d({...nose,yaw:15},4);assert.deepEqual(d({}).sort(),['nose','shake'])
});
test('trigger span and estimated peak span are both bounded, sensor order independent',()=>{
 for(const events of [[visual('eyes',2500,2100),visual('nose',2700,2250),sound(3090)],
                      [sound(2500),visual('eyes',2650,2200),visual('nose',2870,2550)]]){
  const g=asGroup(events[0]);
  assert(mergeInto(g,events[1]));assert(mergeInto(g,events[2]));
  assert.equal(caption(g.labels),'眨眼 / 挤眼 ＋ 皱鼻 ＋ 清嗓声');
  assert.equal(g.media.length,1);assert.equal(g.alternate.media.length,1);
  assert(!fits(g,sound(3150,'cough')));assert(!fits(g,visual('eyes',3150)));
  const alt=g.alternate;dropMedia(g);assert(!g.media.length&&!alt.media.length)
 }
 const g=asGroup(visual('eyes',1000,600));
 assert(mergeInto(g,visual('nose',2000,1600)));
 assert(!fits(g,sound(2300)));assert(!fits(g,visual('nod',2100,1990)));
 g.sealed=true;assert(!fits(g,sound(2100)))
});
test('single-confirm coalesces once, and pending media can be cancelled',()=>{
 const upcoming=[];const gather=new Gather(e=>upcoming.push(e));
 gather.hit(sound(2000));gather.hit(visual('eyes',2160));gather.hit(visual('nose',2350));
 gather.finish();gather.finish();
 assert.equal(upcoming.length,1);assert.equal(upcoming[0].labels.length,3);
 const a=sound(5600),b=visual('eyes',5780);
 gather.hit(a);gather.hit(b);gather.cancel();gather.finish();
 assert(!a.media.length&&!b.media.length);assert.equal(upcoming.length,1)
});
test('different visual peaks survive the three-frame cap in either order and with audio first',()=>{
 const picture=(label,t,p)=>({...visual(label,t,p),frameTimes:[p-300,p,t],
  media:['frame'+(p-300),'frame'+p,'frame'+t]});
 for(const first of [false,true]){
  const eye=picture('eyes',2800,2600),nose=picture('nose',3000,2300);
  const group=asGroup(first?sound(2500):eye);
  if(first)assert(mergeInto(group,eye));
  assert(mergeInto(group,nose));
  const img=first?group.alternate:group;
  assert.deepEqual(img.media,['frame2000','frame2300','frame2600']);
  assert.deepEqual(img.offsets,[0,300,600]);assert.equal(nose.media.length,0);
  if(first)assert.deepEqual(group.media,['voice']);
  assert(mergeInto(group,picture('nod',3200,3100)));
  assert.deepEqual(img.media,['frame2300','frame2600','frame3100']);
  assert.deepEqual(img.offsets,[0,300,800]);
  dropMedia(group);assert.equal(img.media.length,0)
 }
 const g=asGroup(picture('eyes',2500,2300));
 assert(mergeInto(g,picture('nose',2500,2300)));
 assert.deepEqual(g.media,['frame2000','frame2300','frame2500'])
});
test('one group drives individual counts, collapses per body area, supports partial confirmation and false hit',async()=>{
 const t=Date.now()-4000,all=[true,true,true,true],writes=[];
 const r=new Rhythm({cfg:{sensitivity:'normal',face:true,body:true,sound:true},time:t,save:async rows=>writes.push(...rows)});
 r.observe(t,all);r.observe(t+700,all);
 const ref=r.hit(visual('eyes',t+800),all);
 assert.equal(r.hit(visual('nose',t+800),all,ref),ref);
 await r.flush();
 assert.equal(r.hit(sound(t+1170),all,ref),ref);
 await r.flush();
 assert.equal(r.count,1);
 assert.deepEqual(writes.find(b=>b.sets)?.sets,{'3':1});
 assert.deepEqual(pairedCounts(r.rows),[{labels:['eyes','nose','throat'],count:1}]);
 assert.equal(bucket(r.rows,0).count,1);assert.equal(bucket(r.rows,0,0).count,1);
 assert.equal(bucket(r.rows,0,1).count,1);assert.equal(bucket(r.rows,3).count,1);
 const checked=withChecks(r.rows,[{block:ref.id,originals:['eyes','nose','throat']}]);
 assert.equal(bucket(checked,0).confirmed,1);assert.equal(bucket(checked,3).confirmed,1);
 const partial=withChecks(r.rows,[{block:ref.id,originals:['eyes','throat']}]);
 assert.equal(bucket(partial,0,1).confirmed,0);assert.equal(bucket(partial,0,0).confirmed,1);
 await r.remove(ref);await r.remove(ref);
 assert.equal(r.count,0);assert.equal(pairedCounts(r.rows).length,0);
 assert.equal(bucket(r.rows,3).count,0);assert.equal(bucket(r.rows,0).count,0)
});
test('no reconstruction from legacy minute rows and overlap does not double count',()=>{
 const old={active:[60000,0,0,60000],counts:[2,3,0,0,0,0,3,0]};
 assert.deepEqual(pairedCounts([old]),[]);assert.equal(bucket([old],0).count,5);
 const newer={...old,sets:{[maskOf(['eyes','nose','throat'])]:2}};
 assert.equal(bucket([newer],0).count,3);assert.equal(bucket([newer],0,0).count,2);
 assert.equal(pairedCounts([newer])[0].count,2)
});
test('observed and saved group composition are independent, order insensitive, and linked',()=>{
 const a={id:'a',sets:{'67':2},counts:[2,2,0,0,0,0,2,0]};
 const paired=withChecks([a],[],[{block:'a',labels:['throat','eyes','nose']},
  {block:'a',labels:['shoulder','eyes']},{block:'b',labels:['eyes','nose']}]);
 assert.deepEqual(pairedSummary(paired),[
  {labels:['eyes','nose','throat'],observed:2,saved:1},
  {labels:['shoulder','eyes'],observed:0,saved:1}]);
});
test('shared time requires both signals in the same interval, never imputed from old totals',()=>{
 const t=new Date('2026-12-17T14:58:59.000').getTime();
 const r=new Rhythm({cfg:{face:true,sound:true,sensitivity:'normal',interval:0},time:t,save:async()=>{}});
 const f=[true,false,false,false],s=[false,false,false,true],both=[true,false,false,true];
 r.observe(t,f);r.observe(t+300,f);r.observe(t+400,s);r.observe(t+750,s);
 assert.deepEqual(sharedTime(r.rows),{ms:0,available:true,legacy:false});
 r.observe(t+800,both);r.observe(t+1300,both);r.pause(t+1500);
 assert.deepEqual(r.rows.map(x=>x.overlap),[200,300]);
 assert.deepEqual(sharedTime(r.rows),{ms:500,available:true,legacy:false});
 const old={config:'normal-1011',active:[30000,0,0,30000]};
 assert.deepEqual(sharedTime([old]),{ms:0,available:false,legacy:true});
 assert.deepEqual(sharedTime([...r.rows,old]),{ms:500,available:true,legacy:true});
});
test('cross-minute groups stay at first trigger without changing exposure duration',()=>{
 const t=new Date('2026-12-17T23:59:59.000').getTime(),all=[true,true,true,true];
 const r=new Rhythm({cfg:{interval:0},save:async()=>{},time:t});
 r.observe(t,all);const ref=r.hit(visual('eyes',t+900),all);
 r.hit(visual('nose',t+940),all,ref);r.hit(sound(t+1300),all,ref);
 assert.deepEqual(r.rows.map(r=>r.active[0]),[1000,300]);
 assert.equal(r.rows[0].end,t+1000);assert.equal(r.rows[0].sets[67],1);
 assert.equal(r.rows[1].counts[6],0)
});
