import test from 'node:test';
import assert from 'node:assert/strict';
import {findPosition,clipRange,timeline,playable} from '../app/replay.mjs';
import {nearMiss,cameraTime,Recorder,lengthText} from '../app/recorder.mjs';
import {makeClip} from '../app/clip.mjs';

const parts=[
 {start:100000,end:160000,reason:'split'},
 {start:160000,end:170000,reason:'away'},
 {start:172000,end:174000,reason:'hold'},
 {start:174120,end:174850,reason:'split'},
 {start:174851,end:178501,reason:'split'},
 {start:179000,end:199000,reason:'stop'}
];
test('mark windows begin ten seconds before click, not the beginning of the current file',()=>{
 assert.deepEqual(clipRange(parts,{stamp:164000}),{start:154000,end:164000,first:0,last:1});
 assert.deepEqual(clipRange(parts,{stamp:160000}),{start:150000,end:160000,first:0,last:0});
 assert.deepEqual(clipRange(parts,{stamp:170000}),{start:160000,end:170000,first:1,last:1});
 assert.deepEqual(clipRange(parts,{stamp:103500}),{start:100000,end:103500,first:0,last:0});
 assert.equal(lengthText(7234000),'02:00:34')
});
test('clip windows stop at presence loss, manual holds and large discontinuities',()=>{
 for(const t of [0,99999,170500,174060,178700,199001])assert.equal(clipRange(parts,{stamp:t}),null);
 assert.deepEqual(clipRange(parts,{stamp:173001}),{start:172000,end:173001,first:2,last:2});
 assert.deepEqual(clipRange(parts,{stamp:177000}),{start:174120,end:177000,first:3,last:4});
 assert.deepEqual(clipRange(parts,{stamp:181000}),{start:179000,end:181000,first:5,last:5});
 assert.equal(findPosition([],123),null);
 assert.equal(clipRange(parts,{stamp:100000}).start,100000)
});
test('automatic playback includes later evidence until the detection time',()=>{
 const mark={stamp:159500,trigger:160800,clip:{start:150800,end:160800}};
 assert.deepEqual(clipRange(parts,mark),{start:150800,end:160800,first:0,last:1});
 assert.equal(clipRange(parts,{stamp:159500,trigger:160800}).end,160800);
 assert.equal(clipRange(parts,{...mark,clip:{start:0,end:160800}}).start,150800);
 assert.equal(cameraTime({stamp:12000,peak:performance.now()-9000}),9500);
 assert.equal(cameraTime({stamp:12000}),12000)
});
test('concurrent action and sound detections use one cue without changing the first signal time',()=>{
 const received=[],mock={tracker:{activity:'读书'},continuousFrom:100000,current:{},
  cue:c=>received.push(structuredClone(c)),flushMark:()=>{}};
 const group={ref:{indices:[0]}};
 Recorder.prototype.observed.call(mock,group,{stamp:101001});
 group.ref.indices.push(1,6);
 Recorder.prototype.observed.call(mock,group,{stamp:101750,soundScores:[212,104,-1]});
 assert.equal(received[1].key,received[0].key);
 assert.deepEqual(received[1].labels,['eyes','nose','throat']);
 assert.equal(received[1].stamp,101001);assert.equal(received[1].trigger,101750);
 assert.deepEqual(received[1].scores,[212,104,-1])
});
test('lower-scoring sound hints are separate from accepted candidates',()=>{
 const weak=scores=>({reason:'score',scores});
 assert.equal(nearMiss(weak([109,148,-1]),true),'throat');
 assert.equal(nearMiss(weak([30,172,-1]),true),'cough');
 assert.equal(nearMiss(weak([30,172,-1]),false),null);
 assert.equal(nearMiss(weak([-1,-1,64]),false),'sniff');
 assert.equal(nearMiss(weak([-1,-1,-1]),true),null);
 assert.equal(nearMiss({reason:'pass',scores:[900,0,0]},true),null);
 assert.equal(nearMiss({reason:'breath',scores:[120,0,0]},true),null);
 assert.equal(nearMiss(null,true),null)
});
test('weak sound duplicates are hidden only near sound candidates',()=>{
 const cues=[{kind:'weak',stamp:5000},{kind:'auto',stamp:6000,labels:['throat']},
  {kind:'weak',stamp:7150},{kind:'weak',stamp:9000},{kind:'auto',stamp:9100,labels:['eyes']}];
 assert.deepEqual(timeline({notes:[{id:'xx',stamp:5500}],cues}).map(r=>r.stamp),[5500,6000,7150,9000,9100])
});
test('Chromium WebM duration is added in memory exactly once, preserving other formats',async()=>{
 const b=Buffer.from('1a45dfa39f4286810142f7810142f2810442f381084282847765626d42878104428581021853806701ffffffffffffff1549a966992ad7b1830f42404d80864368726f6d655741864368726f6d651654ae6b','hex');
 const blob=new Blob([b]);
 const out=await playable(blob,13516);
 const patched=Buffer.from(await out.arrayBuffer());
 assert.equal(patched.length,b.length+11);
 assert.equal(patched.readDoubleBE(patched.indexOf(Buffer.from([68,137,136]))+3),13516);
 assert.equal(await playable(out,4444),out);
 assert.deepEqual(Buffer.from(await blob.arrayBuffer()),b);
 const other=new Blob([b.subarray(0,35)]);assert.equal(await playable(other,100),other)
});
test('export rejects invalid data, out-of-bounds intervals and missing keyframes',async()=>{
 const bad=async()=>new Blob([Uint8Array.of(0,0,3)]);
 await assert.rejects(makeClip(parts,clipRange(parts,{stamp:150000}),bad));
 await assert.rejects(makeClip(parts,{first:0,last:1,start:100000,end:165000},bad));
 await assert.rejects(makeClip(parts,null,bad))
});
