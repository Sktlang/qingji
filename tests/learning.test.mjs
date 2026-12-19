import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Onset,Personal,scoreModel,decide,readyFor,soundEligible,matchOnset} from '../app/onset.mjs';
import {CueGate,wanted} from '../app/reminders.mjs';
import {TrackingGaps,ScanGroups} from '../app/scan.mjs';
import {urgeWindows} from '../app/replay.mjs';
import {filterLessons,lessonWindow,reviewSpan} from '../app/learning.mjs';

test('same label, calibrated channel and time ordering are required for personal decisions',()=>{
 assert.equal(readyFor('nod',[true,false,false]),false);
 assert.equal(readyFor('lookUp',[true,false,false]),true);
 assert.equal(readyFor('shoulder',[false,true,true]),true);
 for(const reason of ['off','cool','disabled','quiet','compete','breath','laugh'])
  assert.equal(soundEligible('sniff',{reason,label:'sniff'}),false);
 assert.equal(soundEligible('cough',{reason:'score',label:'sniff'}),false);
 assert.equal(soundEligible('throat',{reason:'score',label:'throat'}),true);
 const row={stamp:1100,at:1200};
 assert.equal(matchOnset(row,1199,1100),false);assert.equal(matchOnset(row,1200,1100),true);
 assert.equal(matchOnset(row,2401,1100),false);assert.equal(matchOnset(row,1460,600),true);
 assert.equal(matchOnset(row,1460,599),false)
});
test('uncertain, self-marked and already answered clips stay in their own filters',()=>{
 const seed={reason:['quick','tap'],rank:94,review:'',proposals:['mouth'],correct:[]};
 const queue=[seed,{...seed,review:'yes'},{...seed,review:'conflict'},
  {...seed,rank:65,reason:['gap']},{...seed,rank:52,reason:['base']}];
 assert.equal(filterLessons(queue,'doubt').length,3);
 assert.equal(filterLessons(queue,'human').length,1);
 assert.equal(filterLessons(queue,'tap').length,2);
 assert.equal(filterLessons(queue,'all','lookUp').length,0)
});
test('lesson spans can traverse automatic minute boundaries but not interruptions',()=>{
 const p=(start,end,reason='split')=>({start,end,reason,bytes:150});
 const parts=[p(1000,61000),p(61033,121000),p(121020,125000,'stop')];
 const row={part:1,stamp:62200};
 assert.deepEqual(reviewSpan(parts,row),{first:0,last:1,start:50700,end:64300});
 assert.deepEqual(reviewSpan(parts,{part:1,stamp:120000}),{first:1,last:2,start:108500,end:122100});
 for(const reason of ['away','hold','stall','error','']){
  parts[0].reason=reason;assert.equal(reviewSpan(parts,row).first,1)
 }
 parts[0]=p(1000,60783);assert.equal(reviewSpan(parts,row).first,1)
});
const rest={l:.08,r:.09,roll:0,pitch:0,yaw:1,smile:0,upper:0,nose:0,irisA:-.02,irisB:-.022,up:.005,down:.52,jaw:.08,gap:.15};
const gaze={irisA:-.108,irisB:-.09,up:.055,down:.16};
const mouth={jaw:.44,gap:.35};
const generated=(profile={},dt=50)=>{
 let t=10000;
 const o=new Onset({face:true,body:true,sound:true,...profile});
 const add=(v,n=1)=>Array.from({length:n},()=>o.face(t+=dt,v?{...rest,...v}:null)).flat();
 return {add,o}
};
test('onset features are causal over 15–30 Hz, two initial motions, constant holds do not repeat',()=>{
 for(const step of [33,40,51,66,87]){
  const {add}=generated({},step);add({},25);
  const hits=add({...gaze,...mouth},28);
  assert.deepEqual(hits.map(x=>x.label),['lookUp','mouth']);
  for(const e of hits){
   assert(e.at-e.stamp<=180);assert.equal(e.x.length,12);assert(e.x.every(Number.isFinite))
  }
  const initial=structuredClone(hits);
  assert.deepEqual(add({...gaze,...mouth},25),[]);
  add({},20);
  assert.deepEqual(add(gaze,13).map(x=>x.label),['lookUp']);
  assert.deepEqual(initial,hits)
 }
});
test('no onset without baseline, after loss, for spikes, disabled channels or unsupported angles',()=>{
 const {add}=generated();assert.deepEqual(add(gaze,30),[]);add({},9);
 assert.deepEqual(add(gaze,1),[]);assert.deepEqual(add(null,11),[]);assert.deepEqual(add(gaze,9),[]);
 add({},10);assert.deepEqual(add({...gaze,...mouth,roll:29},9),[]);
 const off=generated({face:false,body:false,sound:false});
 off.add({},50);assert.deepEqual(off.add({...gaze,...mouth},25),[]);assert.deepEqual(off.o.audio(10500,{Cough:.89},.06),[])
});
test('unseen, low-confidence and out-of-range samples fall back to ordinary recognition',()=>{
 const base=Array(12).fill(0),models={mouth:{w:base,b:4,mean:base,sd:Array(12).fill(1)}};
 const x=[1,1,1,1,1,1,1,1,1,1,1,1],e={label:'mouth',stamp:6000,at:6100,x};
 assert.equal(scoreModel(null,x),null);
 assert(decide(scoreModel(models.mouth,x),false));
 assert.equal(scoreModel({...models.mouth,sd:Array(12).fill(.01)},x),null);
 assert.equal(decide(null,true),true);assert.equal(decide(.13,true),true);assert.equal(decide(.60,false),false);
 const p=new Personal({face:true},models);
 assert.equal(p.fuse(6100,[],[e])[0].personal,true);
 assert.deepEqual(p.fuse(6300,[{label:'mouth',peak:6120}],[]),[]);
 assert.equal(p.fuse(7300,[{label:'mouth',peak:7220}],[]).length,1);
 p.reset();models.mouth.b=-4;
 assert.deepEqual(p.fuse(6100,[],[e]),[]);
 const eye={label:'eyes',peak:6160};
 assert.deepEqual(p.fuse(6200,[{label:'mouth',peak:6110},eye],[]),[eye]);
 p.reset();models.mouth.b=4;
 assert.deepEqual(p.fuse(6200,[],[e],()=>false),[])
});
test('assess sound near-threshold candidates without overriding disabled categories',()=>{
 const {o}=generated();const near=o.audio(4000,{'Throat clearing':.1},.08);
 assert.equal(near[0].label,'throat');assert.equal(near[0].x.length,12);
 assert.deepEqual(o.audio(4350,{'Throat clearing':.11},.1),[]);
 assert.deepEqual(o.audio(6100,{'Throat clearing':.1,Speech:.95},.08),[]);
 assert.deepEqual(generated({allowCough:false}).o.audio(7000,{Cough:.96},.1),[])
});
test('one reminder per group, even when an unrelated first label is filtered out and channels join later',()=>{
 const g=new CueGate(),group={},prefs={targets:'eyesMouth',gap:2,animation:true,sound:true};
 assert(!g.accept(group,'throat',prefs,10));
 assert(g.accept(group,'mouth',prefs,230));
 assert(!g.accept(group,'lookUp',prefs,350));
 assert(!g.accept({},'lookUp',prefs,1200));
 assert(g.accept({},'lookUp',prefs,2230));
 assert(wanted('sounds','throat'));assert(!wanted('actions','throat'));
 assert(!g.accept({},'mouth',{...prefs,animation:false,sound:false},7000))
});
test('paused or unavailable intervals and multiple taps never turn into positive predictions',()=>{
 const parts=[{start:1000,end:12000,reason:'hold'},{start:14000,end:22000,reason:'split'},{start:22020,end:35000}];
 const notes=[1000,13000,14500,16900,21600,31000].map((stamp,id)=>({stamp,id,status:'urge',via:'quick'}));
 notes.push({stamp:22000,id:10,status:'urge',via:'replay'});
 const cues=[{stamp:14900,kind:'weak'},{stamp:17100,kind:'dismissed'},{stamp:18500,kind:'auto',labels:['mouth']},{stamp:22500,kind:'auto',labels:['lookUp']}];
 const x=urgeWindows({parts,notes,cues});
 assert.equal(x.length,6);assert.match(x[0].text,/未记到/);assert.match(x[1].text,/没有画面/);
 assert.match(x[2].text,/不足/);assert.equal(x[3].diff,1600);assert.equal(x[4].diff,900);assert.match(x[5].text,/不足/);
 assert.deepEqual(lessonWindow(parts[1],14100,true),{start:14000,end:14680,stamp:14100})
});
test('tracking gaps are separate from movements and cannot span recording interruptions',()=>{
 const g=new TrackingGaps();for(let t=0;t<600;t+=50)g.observe(t,false);
 g.observe(600,true);assert.deepEqual(g.gaps,[{start:0,end:600}]);
 for(let t=900;t<1300;t+=50)g.observe(t,false);
 for(let t=2500;t<2900;t+=50)g.observe(t,false);
 g.finish();assert.equal(g.gaps.length,1);
 const q=[{proposals:['lookUp'],correct:[],reason:['border'],rank:70,review:''},
  {proposals:[],correct:[],reason:['gap'],rank:65,review:'skip'}];
 assert.equal(filterLessons(q,'doubt').length,1);assert.equal(filterLessons(q,'later').length,1)
});
test('one old mark consumes only one matching peak and a partial match does not resurrect dismissed labels',()=>{
 const scan=new ScanGroups('normal');
 scan.groups=[{segmentStart:1,peaksByLabel:{mouth:2000},labels:['mouth'],low:2000,lastAt:2170},
   {segmentStart:1,peaksByLabel:{mouth:2890,lookUp:2970},labels:['mouth','lookUp'],low:2890,lastAt:3110}];
 const prior=[{kind:'auto',stamp:2450,trigger:2650,labels:['mouth']}];
 const out=scan.additional(prior);
 assert.equal(out.filter(r=>r.labels.includes('mouth')).length,1);
 const reduced=scan.additional([{kind:'dismissed',stamp:2880,trigger:3020,labels:['mouth']}]);
 assert.deepEqual(reduced[1].labels,['lookUp']);assert.equal(reduced[1].stamp,2970)
});
