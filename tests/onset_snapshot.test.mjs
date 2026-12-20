import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Personal,decide} from '../app/onset.mjs';
import {Flow,outputs,prefix,predict} from '../app/flow.mjs';

test('the later baseline callback cannot rewrite the onset vote',()=>{
 const row={label:'lookUp',stamp:4000,at:4097.2};
 const base={label:'lookUp',peak:4000};
 for(const [onset,later] of [[.1887,.0054],[.12,.99],[.82,.01]]){
  const p=new Personal({face:true},{});
  const first=p.fuse(row.at,[],[row],()=>true,{lookUp:onset});
  const second=p.fuse(4156,[base],[],()=>true,{lookUp:later});
  assert.equal(first.length+second.length,Number(decide(onset,true)));
  assert.equal(first.length,Number(onset>=.82));
  assert.deepEqual(second,onset===.1887?[base]:[]);
  assert.deepEqual(p.fuse(4200,[base],[],()=>true,{lookUp:.01}),[base]);
 }
});

test('forced short-motion snapshots refresh the vote without advancing the opportunity clock',()=>{
 const zeros=n=>Array(n).fill(0);
 const net={schema:'flow-1',enabled:['lookUp','opportunity'],centre:zeros(31),scale:Array(31).fill(1),
  kernel:Array.from({length:93},()=>[0]),offset:[0],projection:Array.from({length:3},()=>zeros(outputs.length)),
  bias:outputs.map(k=>k==='opportunity'?6:-4)};
 net.kernel[12][0]=4;
 net.projection[0][outputs.indexOf('lookUp')]=10;
 const f=new Flow({face:true},net);
 for(let t=0;t<=2300;t+=50)f.visual(t,{up:0});
 const start=f.camera(2300);
 assert(start.scores.lookUp<=.12);
 assert.equal(start.timing,null);
 f.visual(2388,{up:.135});
 const onset=f.camera(2388,true);
 assert.deepEqual(onset.scores,predict(net,prefix(f.rows,2388)));
 assert(onset.scores.lookUp>=.82);
 assert.equal(onset.timing,null);
 assert.equal(f.signals.last,2300);
 f.visual(2400,{up:0});
 const next=f.camera(2400);
 assert(next.scores.lookUp<=.12);
 assert.deepEqual(next.timing,{kind:'ahead',t:2400});
 assert.equal(f.camera(2400,true).timing,null);
 assert.deepEqual(f.sample(2388,true),onset.scores);
 assert.equal(f.signals.last,2400);
});
