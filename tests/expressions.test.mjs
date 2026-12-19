import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Detector,faceValues} from '../app/detector.mjs';
import {ScanGroups} from '../app/scan.mjs';
import {Rhythm,maskOf,fromMask,withChecks,bucket,pairedCounts} from '../app/rhythm.mjs';
import {asGroup,fits,mergeInto,caption} from '../app/pairing.mjs';

const calm={l:.07,r:.09,roll:0,pitch:0,yaw:1,smile:0,upper:0,nose:0,irisA:-.02,irisB:-.022,up:.005,down:.52,jaw:.08,gap:.15};
const up={irisA:-.108,irisB:-.09,up:.055,down:.16},open={jaw:.44,gap:.35};
function stream(settings={},dt=50){
 const d=new Detector(settings);
 let t=0;
 function feed(patch,n=1){
  const out=[];
  while(n--)for(const h of d.faceMany(t+=dt,patch&&{...calm,...patch},true))out.push(h.label);
  return out
 }
 return {feed,d}
}
test('extracts both eyes and a lip gap in camera pixel proportions without using raw screen y alone',()=>{
 const pts=Array.from({length:478},()=>({x:.5,y:.4}));
 pts[33].x=.3;pts[133].x=.4;pts[263].x=.7;pts[362].x=.6;
 pts[468].y=.38;pts[473].y=.384;
 pts[61].x=.45;pts[291].x=.55;pts[14].y=.46;
 const m={eyeLookUpLeft:.09,eyeLookUpRight:.15,eyeLookDownLeft:.02,eyeLookDownRight:.05,jawOpen:.37};
 const out={faceLandmarks:[pts],faceBlendshapes:[{categories:Object.entries(m).map(([categoryName,score])=>({categoryName,score}))}],
  facialTransformationMatrixes:[{data:[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]}]};
 const v=faceValues(out,2);
 assert.equal(v.up,.09);assert.equal(v.down,.05);
 assert(Math.abs(v.irisA+.10)<1e-6&&Math.abs(v.irisB+.08)<1e-6&&Math.abs(v.gap-.30)<1e-6);
 pts.splice(468);assert(!Number.isFinite(faceValues(out).irisB));
 assert.equal(faceValues(out,NaN),null)
});
for(const dt of [42,55,80,110,125])test('independent, joint and held gestures, frame interval '+dt+' ms',()=>{
 const {d,feed}=stream({},dt);
 assert.deepEqual(feed(up,6),['lookUp']);assert.equal(d.faceReady,false);
 assert.deepEqual(feed(up,70),[]);assert(d.faceReady);
 feed({},8);assert.deepEqual(feed(open,9),['mouth']);
 assert.deepEqual(feed(open,80),[]);feed({},9);
 assert.deepEqual(feed({...up,...open},11).sort(),['lookUp','mouth']);
 assert.deepEqual(stream({face:false},dt).feed({...up,...open},70),[])
});
test('single spikes, jaw without lip separation, reverse gaze, closed and inconsistent eyes, and rolled faces are not accepted',()=>{
 for(const p of [{...up,l:.87},{...up,irisA:-.24},{...up,down:.67},{...up,irisA:.02,irisB:.03},
  {...up,up:NaN},{jaw:.48},{gap:.44},{...up,...open,roll:43},{...up,...open,yaw:40},{...up,...open,pitch:30}]){
  const {feed}=stream();assert.deepEqual(feed(p,23),[])
 }
 const {feed}=stream();feed({},65);
 assert.deepEqual(feed(open,2),[]);assert.deepEqual(feed(null),[]);assert.deepEqual(feed(open,2),[]);
 assert.deepEqual(feed({},8),[]);assert.deepEqual(feed(up,2),[]);assert.deepEqual(feed({},8),[])
});
test('brief tracking loss keeps the neutral baseline and never completes a partial motion. Long gaps still allow immediate independent evidence',()=>{
 const {d,feed}=stream();feed({},60);assert(d.faceReady);
 feed({nose:.6},5);feed(null,19);assert(d.faceReady);assert(!d.expressionReady);
 assert.deepEqual(feed({},3),[]);assert(d.expressionReady);
 feed(null,85);assert(!d.faceReady);assert(!d.expressionReady);
 assert.deepEqual(feed({...up,...open},6),['lookUp','mouth']);assert(!d.faceReady);assert(d.expressionReady);
 d.reset();assert.deepEqual(feed(up,2),[])
});
test('a return through closed eyes releases an earlier upward look, without a phantom rise',()=>{
 const {feed}=stream();assert.deepEqual(feed(up,20),['lookUp']);
 assert.deepEqual(feed({l:.74,r:.75},5),[]);
 assert.deepEqual(feed(up,9),['lookUp'])
});
test('a borderline resting expression is not movement, but the same gaze and jaw after a neutral interval are detectable',()=>{
 const still={irisA:-.073,irisB:-.0725,up:.112,down:.177,l:.234,r:.243,jaw:.24,gap:.29};
 for(const sensitivity of ['normal','high']){
  const {feed}=stream({sensitivity});
  assert.deepEqual(feed(still,90),[]);
  assert.deepEqual(feed({},14),[]);
  assert.deepEqual(feed(still,20),['lookUp','mouth']);
  assert.deepEqual(feed(still,25),[])
 }
});
test('a torso-tracked gap cannot retrigger the same held gesture',()=>{
 const {feed}=stream();
 feed({},70);
 assert.deepEqual(feed({...up,...open},14),['lookUp','mouth']);
 assert.deepEqual(feed(null,22),[]);
 assert.deepEqual(feed({...up,...open},22),[]);
 feed({},6);
 assert.deepEqual(feed({...up,...open},14),['lookUp','mouth'])
});
test('tight eye and mouth pairing still permits sound, and does not attach to a preceding separate mouth movement',()=>{
 const e=(label,stamp,peak=stamp)=>({label,stamp,peak});
 const g=asGroup(e('mouth',1000));
 assert(!fits(g,e('lookUp',1980)));assert(mergeInto(g,e('lookUp',1400)));
 assert(mergeInto(g,e('throat',2090)));assert.equal(caption(g.labels),'清嗓声 ＋ 上看 ＋ 张口')
});
test('scan is read-only, drops already known groups, and cannot pair across pauses',()=>{
 let t=1e6;const scan=new ScanGroups('normal');
 const feed=(p,n)=>{while(n--)scan.observe(t+=50,p&&{...calm,...p})};
 feed(up,4);scan.break();feed(open,6);feed({},30);feed({...up,...open},15);feed(null,5);
 const raw=scan.additional([]);assert.equal(raw.length,3);assert.equal(scan.frames-scan.faces,5);
 assert.deepEqual(raw.map(x=>x.labels),[['lookUp'],['mouth'],['lookUp','mouth']]);
 const original=[{...raw[0],kind:'dismissed'},{...raw[1],kind:'auto'}];
 const copy=structuredClone(original);
 assert.deepEqual(scan.additional(original),[raw[2]]);assert.deepEqual(original,copy)
});
test('legacy data, new masks, confirmed group, undo and per-label exposure',async()=>{
 const start=1800000,r=new Rhythm({cfg:{face:true,sensitivity:'normal'},time:start,save:async()=>{}});
 const active=[true,false,false,false];r.observe(start,active);r.observe(start+800,active);
 const first=r.hit({label:'lookUp',stamp:start+800},active);
 r.hit({label:'mouth',stamp:start+920},active,first);
 const row=r.rows[0],old={...row,id:'old',counts:Array(8).fill(0),active:[60000,0,0,0],sets:{}};
 const data=withChecks([old,row],[{block:row.id,originals:['lookUp','mouth']}]);
 assert.equal(maskOf(['lookUp','mouth']),768);assert.deepEqual(fromMask(768),['lookUp','mouth']);
 assert.equal(bucket(data,0).count,1);assert.equal(bucket(data,0).confirmed,1);
 for(const i of [8,9]){assert.equal(bucket(data,0,i).ms,920);assert.equal(bucket(data,0,i).count,1);assert.equal(bucket([old],0,i).rate,null)}
 assert.equal(bucket(data,0,0).ms,60920);assert.equal(pairedCounts(data)[0].count,1);
 await r.remove(first);assert.equal(bucket(r.rows,0).count,0);assert.equal(r.count,0)
});
