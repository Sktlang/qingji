import test from 'node:test';
import assert from 'node:assert/strict';
import {Presence,faceInView,wantsCamera,upperBodyInView,DROPOUT_MS} from '../app/presence.mjs';
import {Session} from '../app/sensors.mjs';
import {shoulderValues} from '../app/detector.mjs';
import {Rhythm} from '../app/rhythm.mjs';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

test('camera is only requested for chosen camera features',()=>{
 assert.equal(wantsCamera({sound:true}),false);
 for(const key of ['face','body','presenceOnly'])assert.equal(wantsCamera({[key]:true}),true)
});
test('require one second and five new frames. Duplicate timestamps, brief passersby and pauses cannot open the gate',()=>{
 const g=new Presence();
 for(const t of [0,300,600,900,900])assert.equal(g.sample(t,true),false);
 assert.equal(g.sample(1000,true),true);
 assert.equal(g.sample(1010,false),false);
 assert.equal(g.sample(1020,true),false);
 assert.equal(g.sample(1021,true),false);
 assert.equal(g.sample(1710,true),false);
 assert.equal(g.frames,1);
 for(const t of [1910,2110,2310,2510])assert.equal(g.sample(t,true),false);
 assert.equal(g.sample(2710,true),true);
 assert.equal(g.stale(3209),false);
 assert.equal(g.stale(3210),true);
 assert.equal(g.sample(3210,true),false);
 assert.equal(g.sample(740,true),false);
 assert.equal(g.sample(NaN,true),false);
 assert.equal(g.frames,0)
});
test('missing, tiny and out-of-view detections fail. Head angle need not be suitable for motion tracking',()=>{
 const pts=Array.from({length:478},()=>({x:.5,y:.4}));
 const obj={faceLandmarks:[pts]};
 assert.equal(faceInView(null),false);
 assert.equal(faceInView({faceLandmarks:[[]]}),false);
 assert.equal(faceInView(obj),false);
 pts[33].x=.35;pts[263].x=.62;
 assert.equal(faceInView(obj),true);
 pts[1].x=-.04;assert.equal(faceInView(obj),false);
 pts[1].x=NaN;assert.equal(faceInView(obj),false)
});
test('a fresh head-and-shoulders observation can cover a lowered face; cached shoulders never cover the following empty frame',()=>{
 const points=Array.from({length:33},()=>({x:.5,y:.3,visibility:.88}));
 points[11].x=.25;points[12].x=.75;points[11].y=points[12].y=.74;
 const person={landmarks:[points]};
 assert.ok(shoulderValues(person));
 const track={readyState:'live',enabled:true};
 const vid={paused:false,ended:false,readyState:3,videoWidth:640,videoHeight:480,currentTime:1};
 let here=true,updates=0;
 const s=new Session({body:true,continuous:true},vid,{presence:()=>{},meter:()=>{}});
 s.cam={getVideoTracks:()=>[track]};
 s.models={face:{detectForVideo:()=>({})},pose:{detectForVideo:()=>{updates++;return here?person:{}}}};
 s.detect={faceMany:()=>[],shoulders:()=>null,reset:()=>{}};
 s.newFrame=()=>{};
 const now=performance.now();
 for(let i=5;i>0;i--)s.gate.sample(now-i*210,true);
 s.readCamera(now);assert.equal(s.gate.active,true);assert.equal(s.poseVisible,true);
 here=false;vid.currentTime=2;s.readCamera(now+45);
 assert.equal(updates,2);assert.equal(s.gate.uncertain,true);assert.equal(s.poseVisible,false);
 assert.equal(s.gate.last,now);assert.deepEqual(s.ready(now+45),[false,false,false,false]);
 vid.currentTime=3;s.readCamera(now+190);
 assert.equal(s.gate.last,now);assert.equal(s.gate.active,true);
 assert.equal(s.canRecord(now+DROPOUT_MS),false);assert.equal(s.gate.active,false);
 points[11].visibility=.22;assert.equal(shoulderValues(person),null);
 delete points[11].visibility;assert.equal(shoulderValues(person),null);
 assert.equal(shoulderValues({landmarks:[[]]}),null)
});
test('only an already-open visual session bridges a blink-length absence. No grace for entry, re-entry or audio-only privacy guard',()=>{
 const g=new Presence(DROPOUT_MS);
 for(let i=0;i<5;i++)g.sample(i*200,true);
 assert.equal(g.sample(850,false),false);assert.equal(g.frames,0);
 for(let i=0;i<=5;i++)g.sample(1000+i*200,true);
 assert(g.active);assert(g.sample(2050,false));assert(g.sample(2150,false));
 assert.equal(g.last,2000);assert.equal(g.expiry,2000+DROPOUT_MS);
 assert(g.sample(2200,true));assert(!g.uncertain);assert.equal(g.last,2200);
 assert(g.sample(2250,false));assert.equal(g.sample(2200+DROPOUT_MS,false),false);
 assert(!g.sample(2470,true));assert.equal(g.frames,1);
 const strict=new Session({presenceOnly:true,sound:true},null,{}).gate;
 for(let i=0;i<=5;i++)strict.sample(i*200,true);
 assert(strict.active);assert.equal(strict.sample(1040,false),false)
});
test('face-only mode can use fresh shoulders for presence when an ear is occluded. No body observations leak into counts',()=>{
 const p=Array.from({length:33},()=>({x:.5,y:.35,visibility:.93}));
 p[11].x=.29;p[12].x=.68;p[11].y=p[12].y=.69;p[8].visibility=.08;
 const model={landmarks:[p]};
 assert(upperBodyInView(model));assert.equal(shoulderValues(model),null);
 const vid={paused:false,ended:false,readyState:3,videoWidth:640,videoHeight:480,currentTime:1};
 const s=new Session({face:true,body:false,continuous:true},vid,{presence:()=>{},meter:()=>{}});
 s.cam={getVideoTracks:()=>[{readyState:'live',enabled:true}]};
 s.models={face:{detectForVideo:()=>({})},pose:{detectForVideo:()=>model}};
 s.newFrame=()=>{};s.detect={reset:()=>{},faceMany:()=>[],shoulders:()=>assert.fail('body disabled')};
 const now=performance.now();
 for(let i=5;i>0;i--)s.gate.sample(now-i*210,true);
 s.readCamera(now);assert(s.gate.active);assert(!s.gate.uncertain);assert.deepEqual(s.ready(now),[false,false,false,false]);
 p[11].visibility=.45;assert(!upperBodyInView(model));
 p[11].visibility=.95;p[12].x=.3;assert(!upperBodyInView(model));
 assert(!upperBodyInView({}));assert(!upperBodyInView(null));
});
test('a stalled camera, disabled track or frozen session vetoes audio and captures',()=>{
 const track={readyState:'live',enabled:true},mic={enabled:true};
 let lost=0,hits=0;
 const s=new Session({sound:true,face:true,inspectSound:true,continuous:true},
  {paused:false,ended:false,readyState:3},{presence:()=>lost++,meter:()=>{},hit:()=>hits++});
 s.cam={getVideoTracks:()=>[track]};s.mic={getAudioTracks:()=>[mic]};
 s.tracks=[track,mic];s.detect={reset:()=>{},faceReady:true};
 const accept=()=>{let now=performance.now();for(let i=5;i>=0;i--)s.gate.sample(now-i*201,true)};
 accept();s.audio(new Float32Array(1024).fill(.1));assert.equal(s.count,1024);
 assert.deepEqual(s.ready(s.gate.last+500),[false,false,false,false]);
 for(const k of ['muted','enabled']){
  accept();track[k]=k==='muted';mic.enabled=true;
  s.audio(new Float32Array(1024).fill(.1));
  s.capture({mode:'audio',media:['unused']});
  assert.equal(mic.enabled,false);assert.equal(s.gate.active,false);
  assert.equal(s.count,0);assert.equal(s.trace.length,0);
  assert.equal(s.recentSound(),null);assert.equal(s.ring.every(x=>x===0),true);
  assert.equal(hits,0);track[k]=k==='enabled'
 }
 assert.equal(lost,3);
 accept();s.freeze();s.capture({mode:'image',media:['unused']});assert.equal(hits,0)
});
test('audio thread forgets partial input on standby and refuses late blocks even without a main-thread callback',()=>{
 let Tap,packets=[];
 const ctx={currentTime:0,sampleRate:16000,
  AudioWorkletProcessor:class{constructor(){this.port={postMessage:p=>packets.push(p)}}},
  registerProcessor:(_,f)=>Tap=f};
 vm.runInNewContext(readFileSync(new URL('../app/tap.js',import.meta.url),'utf8'),ctx);
 const tap=new Tap({processorOptions:{guarded:true}});
 const tick=(n,amp)=>{for(let i=0;i<n;i++){tap.process([[new Float32Array(128).fill(amp)]]);ctx.currentTime+=.008}};
 tick(10,.2);assert.equal(tap.i,0);
 tap.port.onmessage({data:{until:.58}});tick(74,.3);
 assert.equal(packets.length,7);assert.equal(tap.i,0);assert.ok(tap.buf.every(v=>v===0));
 tap.port.onmessage({data:{until:2}});tick(5,.5);
 tap.port.onmessage({data:'clear'});tick(16,.9);assert.equal(packets.length,7);
 tap.port.onmessage({data:{until:2}});tick(8,1);
 assert.equal(packets.length,8);assert.ok(packets.at(-1).x.every(v=>v===1))
});
test('absence bridging a minute never counts as exposure or a zero-rate observation',()=>{
 const t=1200000,valid=[true,true,true,true],cfg={interval:10,body:true,face:true,sound:true,sensitivity:'normal'};
 const r=new Rhythm({cfg,time:t,save:async()=>{}});
 r.observe(t,valid);r.observe(t+900,valid);
 r.pause(t+1000);r.observe(t+136000,valid);r.observe(t+136300,valid);
 assert.equal(r.duration,1200);
 assert.equal(r.rows.length,2);
 assert.equal(r.rows.reduce((n,b)=>n+b.overlap,0),1200);
 for(let i=0;i<4;i++)assert.equal(r.rows.reduce((n,b)=>n+b.active[i],0),1200)
});
