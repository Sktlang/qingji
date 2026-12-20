import test from 'node:test';
import assert from 'node:assert/strict';
import {watchFrames,frameIndex} from '../app/frame-anchor.mjs';

class Player extends EventTarget{
 constructor(){
  super();this.videoWidth=200;this.videoHeight=100;this.readyState=2;
  this.currentTime=.173;this.paused=true;this.jobs=new Map();this.id=0
 }
 requestVideoFrameCallback(f){this.jobs.set(++this.id,f);return this.id}
 cancelVideoFrameCallback(i){this.jobs.delete(i)}
 show(ms){
  for(const [i,callback] of [...this.jobs]){
   this.jobs.delete(i);callback(0,{mediaTime:ms/1000})
  }
 }
}
const start=1700000000000,end=start+2400;
const watch=v=>watchFrames(v,[0,50,100,150,185,270,500,600,1000,1150,1190],start,
 [{start,end:start+300},{start:start+460,end}]);

test('only confirmed timestamps can anchor an irregularly sampled clip or move by one presented frame',()=>{
 const v=new Player(),frames=watch(v);
 const read=(d=0)=>frames.read(start,end,d);
 assert.equal(frames.first(start+122,end),start+150);
 assert.equal(frames.first(start+600,end),start+600);
 assert.equal(frames.first(start+601,end),start+601);
 assert.equal(frames.seekPoint(start+150,end),start+158);
 assert.equal(frames.seekPoint(start+150,start+156),start+153);
 assert.equal(frames.seekPoint(start+151,end),start+151);
 assert.equal(read().stamp,null);
 v.show(150);assert.deepEqual(read(),{stamp:start+150,gap:50,reason:''});
 assert.equal(read(1).stamp,start+185);assert.equal(read(-1).stamp,start+100);
 assert.equal(frames.read(start+151,end).stamp,null);
 v.show(151);assert.match(read().reason,/不一致/);
 v.readyState=1;assert.match(read().reason,/载入/);
 v.readyState=2;v.videoWidth=0;assert.match(read().reason,/可见画面/);
 frames.release();assert.equal(v.jobs.size,0)
});

test('rejects seeks in progress, stale notifications, split gaps, frozen frames and large missing prefixes',()=>{
 const v=new Player(),frames=watch(v),read=()=>frames.read(start,end);
 const stale=[...v.jobs.values()][0];
 v.seeking=true;v.dispatchEvent(new Event('seeking'));
 assert.match(read().reason,/正在定位/);
 v.seeking=false;stale(0,{mediaTime:.15});assert.equal(read().stamp,null);
 v.currentTime=.4;v.show(270);assert.match(read().reason,/空隙/);
 v.currentTime=.46;assert.match(read().reason,/不同步/);
 v.currentTime=.55;v.show(500);assert.equal(read().stamp,start+500);
 v.currentTime=.9;assert.match(read().reason,/不同步/);
 v.currentTime=1;v.show(1000);assert.match(read().reason,/相隔过久/);
 v.currentTime=1.15;v.show(1150);assert.equal(read().stamp,start+1150);
 frames.release();assert.equal(read().stamp,null);assert.equal(v.jobs.size,0)
});

test('paused video can expose its displayed frame without any callback and always closes the frame',async t=>{
 const prior=globalThis.VideoFrame;
 t.after(()=>{if(prior===undefined)delete globalThis.VideoFrame;else globalThis.VideoFrame=prior});
 let closed=0;
 globalThis.VideoFrame=class{constructor(){this.timestamp=150000}close(){closed++}};
 const v=new Player();v.requestVideoFrameCallback=null;
 const frames=watch(v);
 assert.equal(frames.read(start,end).stamp,start+150);assert.equal(closed,1);
 v.seeking=true;assert.equal(frames.read(start,end).stamp,null);assert.equal(closed,1);
 frames.release();
 assert.deepEqual(await frameIndex(new Blob([new Uint8Array(64)])),[])
});
