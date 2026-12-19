import {test} from 'node:test';
import assert from 'node:assert/strict';
import {RATE,LIMIT,SoundTrace,describe,bursts} from '../app/acoustics.mjs';
import {Detector} from '../app/detector.mjs';
import {Session} from '../app/sensors.mjs';
const tone=(n,hz,amp=.5)=>Float32Array.from({length:n},(_,i)=>amp*Math.sin(2*Math.PI*i*hz/RATE));
const profile=(samples,windows=[])=>describe({samples,windows,sensitivity:'normal'},0,samples.length);
const ready={scores:[470,60,-1],label:'throat',reason:'pass'};
test('opt in is required and unavailable without a microphone',()=>{
 for(const cfg of [{sound:false,inspectSound:true},{sound:true,inspectSound:false},{sound:true}]){
  const s=new Session(cfg,{},{});assert.equal(s.trace,null);assert.equal(s.recentSound(),null)
 }
});
test('six second ring wraps, removes stale windows and preserves order on freeze',()=>{
 const trace=new SoundTrace();assert.equal(trace.snapshot('low'),null);
 for(let i=0;i<203;i++){trace.add(new Float32Array(1024).fill(i));if(i%6===0)trace.mark(ready)}
 const snapshot=trace.snapshot('low');trace.reset();
 assert.equal(snapshot.samples.length,LIMIT);
 for(let k=0;k<LIMIT;k++)assert.equal(snapshot.samples[k],Math.floor((203*1024-LIMIT+k)/1024));
 assert(snapshot.windows.every(w=>w.end>0&&w.end<=LIMIT));assert(snapshot.windows.length<=16);
 assert.equal(trace.length,0);assert(!trace.windows.length);assert(trace.pcm.every(v=>v===0))
});
test('duration, RMS and peak are calibrated, spectral bands and peak match reference tones',()=>{
 for(const [i,f] of [250,1000,4000].entries()){
  const r=profile(tone(6400,f));assert.equal(r.duration,400);assert.equal(r.rms,-90);
  assert.equal(r.peak,-60);assert.equal(r.hz,f);assert(r.bands[i]>=99);
  assert.equal(r.bands.reduce((a,b)=>a+b),100)
 }
 const mix=tone(16000,250,.4),part=tone(16000,3000,.2);
 for(let i=0;i<mix.length;i++)mix[i]+=part[i];
 const split=profile(mix);assert.deepEqual(split.bands,[80,0,20]);assert.equal(split.hz,250)
});
test('no invented pitch, bursts or classifier scores in quiet input',()=>{
 const silent=new Float32Array(4096);
 assert.equal(profile(silent).hz,0);assert.deepEqual(profile(silent).bands,[0,0,0]);assert.deepEqual(bursts(silent),[]);
 assert.equal(profile(silent).reason,'pending');assert.equal(profile(tone(3000,500,1e-6)).hz,0);
 assert.throws(()=>describe({samples:silent},0,500),RangeError)
});
test('two separated bursts can be compared, with a short transient ignored',()=>{
 const x=new Float32Array(LIMIT);
 x.set(tone(4000,500),7200);x.set(tone(6400,2000),36000);x.set(tone(80,1000),62000);
 const events=bursts(x);
 assert.equal(events.length,2);assert.equal(events[0].start,6880);assert.equal(events[1].end,42720);
 assert.equal(profile(x.subarray(events[0].start,events[0].end)).hz,500)
});
test('window is aligned to selected region, ignoring a stronger event outside and not fabricating the last hop',()=>{
 const x=new Float32Array(LIMIT);x.set(tone(3600,250),2000);x.set(tone(5000,500),30300);
 x.set(tone(3000,500),92000);
 const trace={samples:x,windows:[{...ready,end:15600},{...ready,end:33000},{...ready,end:38000,reason:'compete',scores:[66,8,9]}],sensitivity:'normal'};
 const out=describe(trace,30000,36000);
 assert.equal(out.reason,'compete');assert.deepEqual(out.scores,[66,8,9]);assert.equal(out.coverage,100);
 assert.equal(describe(trace,91000,95000).reason,'pending')
});
test('manual snapshot before freeze, unavailable after pause, and reset before resuming',()=>{
 const s=new Session({sound:true,inspectSound:true,sensitivity:'normal'}, {},{meter:()=>{}});
 s.detect=new Detector({});s.audio(new Float32Array(1024));s.audio(tone(1024,500));
 const snap=s.recentSound();assert.equal(snap.samples.length,2048);
 s.freeze();assert.equal(s.recentSound(),null);assert(s.trace.pcm.every(v=>!v));assert.equal(s.trace.length,0);
 assert(snap.samples.some(Boolean));s.resume(0);assert.equal(s.recentSound(),null)
});
test('reasons cover prefilter, cooldown, volume, class gate and conflicting classes',()=>{
 const d=new Detector({});
 for(const [t,scores,rms,expected] of [
  [1000,{'Throat clearing':.5},.01,'pass'],[1200,{Cough:.6},.01,'cool'],
  [3200,{Cough:.41},.003,'quiet'],[3500,{'Throat clearing':.14},.12,'score'],
  [4500,{'Throat clearing':.19,Speech:.9},.01,'compete'],[5500,{Cough:.4,Breathing:.6},.01,'breath'],
  [6000,{Cough:.72,Laughter:.18},.01,'laugh'],[6600,{'Throat clearing':.19},.07,'pass']
 ]){
  const h=d.audio(t,scores,rms);assert.equal(d.soundResult.reason,expected);assert.equal(!!h,expected==='pass')
 }
 const high=new Detector({sensitivity:'high'});assert.equal(high.audio(1000,{'Throat clearing':.15},.06)?.label,'throat');
 const s=new Session({sound:true,inspectSound:true,sensitivity:'normal'}, {},{meter:()=>{}});
 for(let i=0;i<16;i++)s.audio(new Float32Array(1024));assert.equal(s.trace.windows[0].reason,'floor')
});
