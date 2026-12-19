import test from 'node:test';
import assert from 'node:assert/strict';
import {EyeBurst,shortSounds} from '../app/calibration.mjs';
import {Personal,Onset} from '../app/onset.mjs';
import {windows,targets,auditScore,joinTimes,coverageText} from '../app/checkup.mjs';
import {filterLessons} from '../app/learning.mjs';
import {allowCue,wanted} from '../app/reminders.mjs';
const rest={l:.12,r:.09,squint:.15,pitch:1,roll:1,yaw:2,jaw:.12,smile:.11,upper:.01,nose:.01,
 irisA:0,irisB:0,up:0,down:.04,gap:.16};
const tense={...rest,l:.58,r:.63,squint:.49};
const cfg={face:true,sound:true,body:true};
function ready(rate=40){
 const e=new EyeBurst();for(let t=0;t<600;t+=rate)assert.equal(e.next(t,rest),null);return e
}
test('brief bilateral squeeze needs a visible baseline and two frames, never a solitary sample',()=>{
 const e=ready();
 assert.equal(e.next(600,tense),null);
 const row=e.next(660,tense);
 assert.deepEqual([row.route,row.label,row.stamp,row.at,row.x.length],['squeeze','eyes',600,660,12]);
 assert.ok(row.x.every(x=>Number.isFinite(x)&&Math.abs(x)<=3));
 const prior=structuredClone(row);
 for(let i=700;i<2500;i+=40)assert.equal(e.next(i,tense),null);
 assert.deepEqual(row,prior)
});
test('no indication from absent, asymmetric, static, smiling or oblique faces, or dropped frames',()=>{
 for(const patch of [{l:.07},{squint:.17},{smile:.67},{pitch:25},{roll:27},{yaw:33},{squint:NaN},{l:.41,r:.54}]){
  const e=ready();for(let t=600;t<1000;t+=40)assert.equal(e.next(t,{...tense,...patch}),null)
 }
 const e=ready();assert.equal(e.next(600,tense),null);assert.equal(e.next(640,null),null);
 assert.equal(e.next(680,tense),null);assert.equal(e.next(925,tense),null);
 const s=new EyeBurst();for(let i=0;i<20;i++)assert.equal(s.next(i*40,tense),null)
});
test('ordinary eye scores cannot activate a separate burst model, and the burst never vetoes blinks',()=>{
 const model=b=>({b,w:Array(12).fill(0),mean:Array(12).fill(0),sd:Array(12).fill(1)});
 const row={label:'eyes',route:'squeeze',x:Array(12).fill(.25),stamp:1000,at:1080};
 const normal={label:'eyes',peak:1060};
 const no=new Personal(cfg,{eyes:model(5)}),yes=new Personal(cfg,{squeeze:model(5)}),neg=new Personal(cfg,{squeeze:model(-6)});
 assert.deepEqual(no.fuse(1080,[],[row]),[]);
 assert.deepEqual(neg.fuse(1080,[],[row]),[]);
 assert.deepEqual(neg.fuse(1230,[normal],[]),[normal]);
 assert.deepEqual(yes.fuse(1080,[],[row],()=>false),[]);
 assert.equal(yes.fuse(1080,[],[row]).length,1);
 assert.deepEqual(yes.fuse(1230,[normal],[]),[]);
 yes.reset();
 assert.deepEqual(yes.fuse(1080,[normal],[row]),[normal])
});
test('short mixed expression appears only in enabled input and no standard score is substituted',()=>{
 for(const face of [false,true]){
  const o=new Onset({...cfg,face}),rows=[];
  for(let i=0;i<24;i++)rows.push(...o.face(1000+i*40,i===15||i===16?tense:rest));
  assert.equal(rows.filter(x=>x.route==='squeeze').length,Number(face))
 }
});
test('local short voice index rejects cut ends, very short noise, stable electronic tones and long calls',()=>{
 const make=(n,q=0,other=0)=>[[0],...Array.from({length:n},(_,i)=>[(i+1)*64,.35,.8,.78,.34,q,other]),[(n+1)*64]];
 for(const a of [make(1,.6),make(15),make(14,.13,.55),make(32,.45),make(4,.5).slice(1),make(4,.5).slice(0,-1)])assert.deepEqual(shortSounds(a),[]);
 assert.deepEqual(shortSounds(make(4,.5)),[{start:0,end:256}]);
 const a=make(5);a[3][2]=1.2;
 assert.equal(shortSounds(a).length,1);
 const interrupted=make(3,.5);interrupted[2][0]+=43;
 assert.deepEqual(shortSounds(interrupted),[])
});
test('uncertain long-signal animations require opt-in and eye-only preference is exact',()=>{
 assert.equal(allowCue({uncertain:true},{}),false);assert.equal(allowCue({uncertain:true},{uncertain:true}),true);
 assert.ok(allowCue({label:'eyes'},{}));assert.ok(wanted('eyesOnly','eyes'));
 for(const k of ['lookUp','mouth','throat','shriek','largeFace','nod'])assert.equal(wanted('eyesOnly',k),false)
});
test('supplemental short sound is distinct from a confirmed vocal event and can appear next to an action',()=>{
 const q=[{proposals:[],correct:[],reason:['shortVoice']},{proposals:['mouth'],correct:[],reason:['shortVoice']},
          {proposals:[],correct:['otherSound'],reason:['tap']},{proposals:['eyes'],reason:['squeeze'],correct:[]}];
 assert.equal(filterLessons(q,'audio').length,3);
 assert.equal(filterLessons(q,'shortVoice').length,2);
 assert.equal(filterLessons(q,'av').length,1);
 assert.equal(filterLessons(q,'squeeze').length,1)
});
test('time windows cover sealed footage independently of proposals, preserve user privacy pauses',()=>{
 const part=(part,start,end,reason='stop')=>({part,start,end,reason,bytes:33});
 const w=windows([part(0,0,21000),part(1,22600,29000),part(2,30000,40000,'error'),part(3,41000,71000,'')]);
 assert.deepEqual(w.map(i=>[i.part,i.start,i.end]),[[0,0,10500],[0,10500,21000],[1,22600,29000]]);
 assert.deepEqual(targets({config:'normal-0010',audio:true}),['throat','sniff']);
 assert.deepEqual(targets({config:'normal-0111',audio:false}),['nod','shake','shoulder'])
});
test('a single candidate cannot explain two events; equality on the time boundary is accepted',()=>{
 assert.equal(joinTimes([200,380],[270],120).pairs.length,1);
 assert.equal(joinTimes([1000],[1800],800).pairs.length,1);
 assert.equal(joinTimes([1000],[1801],800).pairs.length,0);
 assert.equal(joinTimes([1200,1400],[850,1250],400).pairs.length,2)
});
test('blind counts exclude skipped intervals and weak hints, and never match across a break',()=>{
 const label='eyes',a=(start,status,marks,part=0)=>({start,end:start+1000,status,marks,part});
 const windows=[a(0,'done',[975]),a(1000,'done',[]),a(2000,'skip',[2200]),a(3000,'done',[3900]),a(4000,'done',[],1)];
 const c=(stamp,kind='auto',labels=[label])=>({stamp,labels,kind});
 const s=auditScore(windows,[c(1020),c(2200),c(1120,'weak'),c(3850,'auto',['mouth']),c(4020,'dismissed')],label,500,[[1003,label],[3860,label]]);
 assert.deepEqual([s.total,s.hit,s.miss,s.extra,s.ms,s.located],[2,1,1,1,4000,2]);
 assert.deepEqual(s.missedAt,[3900]);assert.deepEqual(s.extraAt,[4020]);
 const empty=auditScore([],[],label);
 assert.equal(empty.located,null);assert.equal(empty.ms,0);
 assert.match(coverageText({frames:5,usable:1,poseOnly:2,issues:[],legacy:0}),/20%/)
});
