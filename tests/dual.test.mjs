import test from 'node:test';
import assert from 'node:assert/strict';
import {filterLessons} from '../app/learning.mjs';
import {CueGate} from '../app/reminders.mjs';
import {FaceChange,visualContext,LongGate,LongGroup,SignalLog,voiceSignal,faceSignal,rule,assess,pairedVector} from '../app/long-events.mjs';
import {filterAV,corpus} from '../app/dual.mjs';

const neutral={pitch:0,roll:0,yaw:0,jaw:0,gap:0,l:0,r:0,nose:0,upper:0,smile:0};
const vector=faceSignal({...neutral,jaw:.8,gap:.58});
const tone=(hz,level=.09)=>Float32Array.from({length:1024},(_,i)=>level*Math.sin(2*Math.PI*hz*i/16000));


test('a static smile present throughout the clip does not count as an observed action',()=>{
 const staticFace=[1.686,.060,.18,.268,1.686,.945], out=[];
 const change=new FaceChange(),gate=new LongGate('largeFace',e=>out.push(e));
 for(let i=0;i<=6600;i+=50){
  const x=[...staticFace];
  x[4]+=.012*Math.sin(i*.02);
  if(i>=700&&i<=850)x[3]=1.1; // short blink, smile remains
  gate.push(i,change.sample(i,x))
 }
 assert.equal(out.length,0)
});
test('observed rising motion still uses the first strict 2 s crossing and no later features',()=>{
 const out=[],change=new FaceChange(),g=new LongGate('largeFace',e=>out.push(e));
 for(let i=0;i<=3800;i+=50)g.push(i,change.sample(i,i>=600?vector:visualContext(neutral)));
 assert.equal(out.length,1);assert.equal(out[0].start,600);assert.equal(out[0].at,2650);
 assert.deepEqual(out[0].x,[...vector,...vector]);
});
test('never infer an onset across tracking loss, backwards time or an unobserved gap',()=>{
 const c=new FaceChange(),low=visualContext(neutral);
 c.sample(0,low);c.sample(45,low);assert.equal(c.sample(90,vector),vector);
 assert.equal(c.sample(125,null),null);assert.equal(c.sample(135,vector),null);
 c.sample(160,low);c.sample(220,low);assert.equal(c.sample(430,vector),null);
 c.sample(490,low);c.sample(540,low);assert.equal(c.sample(480,vector),null);
 c.sample(500,low);c.sample(540,low);assert.equal(c.sample(580,vector),vector);
 c.reset();assert.equal(c.sample(600,vector),null)
});

test('face threshold is strictly greater than 2 s, repeated samples produce a single gate',()=>{
 const out=[],g=new LongGate('largeFace',x=>out.push(x));
 assert.equal(faceSignal(neutral),null);
 assert.equal(faceSignal(null),null);
 assert.equal(faceSignal({...neutral,pitch:NaN}),null);
 for(let i=0;i<=2000;i+=50)g.push(i,vector);
 assert.equal(out.length,0);
 for(let i=2050;i<=6800;i+=50)g.push(i,vector);
 assert.equal(out.length,1);assert.equal(out[0].at,2050);
 assert.equal(out[0].x.length,12);
 assert.equal(rule('largeFace',out[0].x),'possible');
 g.push(6850,null);
 for(let i=6900;i<=9000;i+=50)g.push(i,vector);
 assert.equal(out.length,2);
});
test('a missing face and a frame gap break the run, as does a reset',()=>{
 const out=[],g=new LongGate('largeFace',x=>out.push(x));
 for(let i=0;i<=1900;i+=50)g.push(i,vector);
 g.push(1950,null);
 for(let i=2000;i<=3500;i+=50)g.push(i,vector);
 for(let i=3800;i<=5000;i+=50)g.push(i,vector);
 g.reset();
 for(let i=5050;i<=6400;i+=50)g.push(i,vector);
 assert.deepEqual(out,[]);
});
test('voice screening rejects zeros, lower tone, faint tone, noise, incomplete blocks',()=>{
 assert.equal(voiceSignal(new Float32Array(1024)),null);
 assert.equal(voiceSignal(new Float32Array(1023)),null);
 assert.equal(voiceSignal(tone(200)),null);assert.equal(voiceSignal(tone(800,.002)),null);
 let seed=11;
 const noise=Float32Array.from({length:1024},()=>((seed=seed*16807%2147483647)/2147483647-.5)*.3);
 assert.equal(voiceSignal(noise),null);
 const x=voiceSignal(tone(820),{Screaming:.5});
 assert.ok(x);assert.equal(rule('shriek',x),'possible');
 assert.equal(rule('shriek',voiceSignal(tone(820),{Music:.62})),'ordinary');
 assert.equal(rule('shriek',voiceSignal(tone(820))),'unsure');
});
test('32 non-overlapping 64 ms blocks qualify, with no inferred time from context',()=>{
 const out=[],g=new LongGate('shriek',x=>out.push(x)),x=voiceSignal(tone(730));
 for(let i=1;i<=31;i++)g.push(i*64,x,64);
 assert.equal(out.length,0);g.push(2048,x,64);
 assert.equal(out[0].start,0);assert.equal(out[0].at,2048);
 for(let i=33;i<95;i++)g.push(i*64,x,64);
 assert.equal(out.length,1);
 g.reset();
 for(let i=0;i<31;i++)g.push(i*74,x,64);
 assert.equal(out.length,1);
 g.push(31*74,null,64);
 for(let i=32;i<53;i++)g.push(i*64,x,64);
 assert.equal(out.length,1);
});
test('signal rows mark transitions without filling gaps, initial and personalized decisions differ',()=>{
 const log=new SignalLog();
 for(let i=0;i<10;i++)log.sample('largeFace',i, i===5?vector:null);
 assert.deepEqual(log.largeFace.map(x=>x[0]),[0,5,6]);
 const x=vector.concat(vector);
 const models={largeFace:{w:Array(12).fill(0),b:-4,sd:Array(12).fill(1),mean:x}};
 assert.equal(assess('largeFace',x,{}),'possible');
 assert.equal(assess('largeFace',x,models),'ordinary');
});
test('no look-ahead in audio-plus-video vector and safe covered/absent face fallback',()=>{
 const x=[.4,1,.8,.3,.5,.1,.6,1,.8,.4,.6,.2];
 const rows=Array.from({length:43},(_,i)=>[i*50,1.1,.15,1.1,.1,.11,.1]);
 rows.at(-1)[2]=2.5;
 const joint=pairedVector(x,rows,0,2048);
 assert.deepEqual(joint,[...x.slice(0,6),.15,1.1,.1,.11,.1,1]);
 const models={joint:{mean:joint,w:Array(12).fill(0),sd:Array(12).fill(1),b:-4}};
 assert.equal(assess('shriek',x,models,joint),'ordinary');
 assert.equal(assess('shriek',x,models,[]),'possible');
 assert.deepEqual(pairedVector(x,rows.slice(11),0,2048),[]);
 rows[16]=[800];
 assert.deepEqual(pairedVector(x,rows,0,2048),[]);
});
test('existing short vocal cues can be located with or without a visible action',()=>{
 const queue=[['sniff'],['throat','eyes'],['mouth'],['mouth','cough']].map(proposals=>({proposals,correct:[]}));
 assert.equal(filterLessons(queue,'audio').length,3);
 assert.equal(filterLessons(queue,'av').length,2);
});
test('AI timing and disagreement views show pending visual evidence without overriding human review',()=>{
 const row=(key,motion,options={})=>({key,proposals:['eyes'],correct:[],decision:['eyes'],reason:[],
  cloud:{status:'done',verdict:'possible',anchor:800,motion},...options});
 const q=[row('same','eyes'),row('diff','nose'),row('human','nose',{review:'yes'}),
  row('untimed','eyes',{cloud:{status:'done',verdict:'ordinary'}}),
  row('mic','nose',{proposals:['throat'],decision:[],cloud:{status:'done',verdict:'unsure'}}),
  row('conflict','eyes',{review:'conflict',normal:['eyes']})];
 const keys=(filter,label)=>filterLessons(q,filter,label).map(r=>r.key);
 assert.deepEqual(keys('timed'),['same','diff','conflict']);
 assert.deepEqual(keys('cloudDiff'),['diff','untimed','conflict']);
 assert.deepEqual(keys('cloudDiff','nose'),['diff']);
 assert.deepEqual(keys('audio'),['mic']);
 assert.deepEqual(keys('human'),['human'])
});
test('close thresholds share one chime without suppressing channel preferences',()=>{
 const g=new LongGroup(),h=new CueGate(),p={gap:0,targets:'all',animation:true,sound:true};
 assert.equal(h.accept(g.next('largeFace',3500),'largeFace',p,3500),true);
 assert.equal(h.accept(g.next('shriek',3550),'shriek',p,3550),false);
 p.targets='sounds';
 assert.equal(h.accept(g.next('largeFace',6400),'largeFace',p,6400),false);
 assert.equal(h.accept(g.next('shriek',6600),'shriek',p,6600),true);
 g.reset();
 assert.equal(h.accept(g.next('shriek',9900),'shriek',p,9900),true)
});
test('filter mixed modalities, hold out active take, JSONL does not identify a recording or invent labels',()=>{
 const r={id:'private-id',session:1700000012345,start:1700000014345,lo:1700000013345,hi:1700000017345,
  other:[],both:false,pending:true,overlap:0,items:[{start:1700000014345,at:1700000016393,end:1700000016445,
   kind:'shriek',x:Array(12).fill(0),human:'unsure',local:'ordinary',together:'yes'}]};
 assert.equal(filterAV([r],'mix').length,1);
 assert.equal(filterAV([r],'face').length,0);
 const data=corpus([r,{...r,active:true}]);
 assert.equal(data.length,1);assert.equal(data[0].eligible,false);
 assert.equal(data[0].paired_by_user,'yes');assert.equal(data[0].visual_review,null);
 assert.ok(!JSON.stringify(data).includes(r.id)&&!JSON.stringify(data).includes('17000000'))
});
