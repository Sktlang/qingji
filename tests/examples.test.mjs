import {test} from 'node:test';
import assert from 'node:assert/strict';
import {RATE,LIMIT,SoundTrace,describe,bursts,quarterEnergy} from '../app/acoustics.mjs';
import {overlaps,prepare} from '../app/examples.mjs';
import {asGroup,mergeInto,dropMedia} from '../app/pairing.mjs';
import {Session} from '../app/sensors.mjs';

const tone=(n,hz=250)=>Float32Array.from({length:n},(_,i)=>.24*Math.sin(2*Math.PI*i*hz/RATE));
const clip=()=>({auto:false,stamp:Date.now(),deadline:Date.now()+120000,saved:[]});
function cut(trace,start,end){
 return {trace,start,end,regions:bursts(trace.samples),stats:describe(trace,start,end)}
}
test('opt-in creates one rolling buffer for either function only while microphone is enabled',()=>{
 for(const sound of [false,true])for(const inspectSound of [false,true])for(const examples of [false,true]){
  const s=new Session({sound,inspectSound,examples},{},{});
  assert.equal(!!s.trace,sound&&(inspectSound||examples));
  assert.equal(s.recentSound(),null)
 }
});
test('four energy bins track onset, preserve percentage sum, and ignore samples outside the selection',()=>{
 const v=Float32Array.from([99,1,1,2,2,3,3,4,4,99]);
 assert.deepEqual(quarterEnergy(v,1,9),[3,13,30,54]);
 assert.equal(quarterEnergy(new Float32Array(1000),0,1000),null);
 for(let length=640;length<2000;length+=7){
  const bins=quarterEnergy(tone(length),0,length);
  assert.equal(bins.reduce((a,b)=>a+b),100);
  assert.ok(bins.every(b=>Number.isInteger(b)&&b>=0&&b<=100))
 }
});
test('short automatic clip and full six-second memory cover the exact same 16 kHz sample times',()=>{
 const stream=new SoundTrace();
 for(let i=0;i<121;i++)stream.add(tone(1024,250+i));
 stream.mark({scores:[221,111,-1],label:'throat',reason:'pass'});
 const auto=stream.snapshot('high',24576),full=stream.snapshot('high');
 assert.deepEqual(auto.samples,full.samples.slice(-24576));
 assert.equal(auto.windows.at(-1).end,24576);
 assert.equal(auto.source,full.source);
 const meta=clip();
 const last=prepare(cut(auto,24576-5740,24576-1800),{...meta,auto:true},'yes').data;
 const same=prepare(cut(full,LIMIT-5740,LIMIT-1800),meta,'miss').data;
 assert.equal(last.stamp,same.stamp);assert.equal(last.stamp,meta.stamp-359);
 assert.equal(last.start,same.start);assert.equal(last.end,same.end);
 assert.deepEqual(last.stats,same.stats);assert.deepEqual(last.shape,same.shape);
 assert.equal(last.via,'auto');assert.equal(same.via,'recent');assert.ok(overlaps(last,same));
 assert.ok(!JSON.stringify(last).includes('samples'));
 stream.reset();stream.add(tone(1600));assert.notEqual(stream.snapshot('normal').source,auto.source)
});
test('two short sounds inside one scoring window keep separate features and labels',()=>{
 const stream=new SoundTrace(),pcm=new Float32Array(RATE);
 pcm.set(tone(3100,500),1600);pcm.set(tone(3200,2000),8600);
 stream.add(pcm);stream.mark({scores:[422,321,-1],label:'throat',reason:'pass'});
 const sample=stream.snapshot('normal'),regions=bursts(sample.samples),meta=clip();
 assert.equal(regions.length,2);
 const first=cut(sample,regions[0].start,regions[0].end),second=cut(sample,regions[1].start,regions[1].end);
 const a=prepare(first,meta,'yes').data,b=prepare(second,meta,'miss').data;
 assert.ok(a&&b);assert.equal(a.stats.hz,500);assert.equal(b.stats.hz,2000);
 assert.deepEqual(a.stats.scores,b.stats.scores);assert.ok(!overlaps(a,b));
 assert.equal(prepare(cut(sample,0,RATE),meta,'yes').data,undefined);
 meta.saved=[a];
 assert.equal(prepare(first,meta,'other').known,a);assert.ok(prepare(second,meta,'other').data);
 assert.equal(prepare(second,{...meta,deadline:Date.now()-1},'yes').data,undefined);
 assert.equal(prepare(null,meta,'other').data,undefined)
});
test('half-overlap blocks re-use even with small boundary edits but only in the same segment',()=>{
 const a={start:0,end:1600,source:'one'};
 assert.ok(overlaps(a,{...a,start:800,end:2400}));
 assert.ok(!overlaps(a,{...a,start:801,end:2401}));
 assert.ok(!overlaps(a,{...a,source:'two'}));
 assert.ok(overlaps(a,{...a,start:150,end:850}))
});
test('discarding an audio-only or combined event zeros the waveform, scores and preview references',()=>{
 for(const first of [true,false]){
  const stream=new SoundTrace();stream.add(tone(2400));stream.mark({scores:[422,321,-1]});
  const snap=stream.snapshot('high');
  const audio={mode:'audio',stamp:7000,label:'throat',media:['audio'],teaching:snap};
  const picture={mode:'image',stamp:7000,label:'eyes',media:['image']};
  const pair=asGroup(first?audio:picture);
  assert.ok(mergeInto(pair,first?picture:audio));
  dropMedia(pair);
  assert.equal(pair.alternate,null);assert.ok(!pair.teaching);assert.equal(snap.windows.length,0);
  assert.ok(snap.samples.every(x=>!x));assert.deepEqual(audio.media,[]);assert.deepEqual(picture.media,[])
 }
});
