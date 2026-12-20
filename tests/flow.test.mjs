import {strict as assert} from 'node:assert';
import {test} from 'node:test';
import {Flow,TimingSignals,LargeMotion,observable,prefix,predict,outputs,flowSpec} from '../app/flow.mjs';
import {groups} from '../app/tide.mjs';
import {performance} from 'node:perf_hooks';
const face={pitch:2,yaw:1,roll:0,jaw:.03,gap:.05,nose:.04,upper:.04,smile:.02,squint:.05,l:.1,r:.1,irisA:0,irisB:0,up:.1};
const pose={a:.47,b:.46,w:.42};
const cfg={face:true,body:true,sound:true};
const shot=(variant,configuration=cfg)=>{
 const gate=new LargeMotion(configuration),hit=[];
 for(let t=0;t<1800;t+=50){
  const [v,b]=variant(t);
  const h=gate.next(t,v&&{...face,...v},b&&{...pose,...b},t%100===0);
  if(h)hit.push(h)
 }
 return hit
};
for(const [key,m] of Object.entries({head:{yaw:27},mouth:{gap:.52,jaw:.62},face:{nose:.61,upper:.61},shoulder:{a:.23}})){
 test('fast return with stable start and no double count · '+key,()=>{
  const event=shot(t=>t<600||t>=900?[{},{}]:key==='shoulder'?[{},m]:[m,{}]);
  assert.equal(event.length,1);assert.equal(event[0].motion,key);
  assert.equal(event[0].at,900);assert.equal(event[0].start,600);assert.equal(event[0].x.length,12)
 })
}
test('short noise, slow drift, camera loss, disabling, smile, and zoom are rejected',()=>{
 for(const variant of [
  t=>[t===600?{yaw:30}:{},{}], t=>[{yaw:t*.017},{}],
  t=>[t<600?{}:t<750?{yaw:32}:t<960?null:{},{}],
  t=>[t>=600&&t<950?{smile:.8,jaw:.82,gap:.7}:{},{}],
  t=>[{},t>=600&&t<950?{a:.23,w:.61}:{}],
  t=>[t>=600?{yaw:32}:{},{}]
 ])assert.deepEqual(shot(variant),[]);
 assert.deepEqual(shot(t=>[t>=600&&t<900?{yaw:32}:{}],{face:true,body:false}),[])
});
test('no leakage from future video or current audio dropout; bounded stream',()=>{
 const f=new Flow(cfg);
 for(let t=0;t<=20000;t+=20){
  f.visual(t,face);if(!(t%100))f.pose(t,pose)
 }
 const samples=Float32Array.from({length:1024},(_,i)=>Math.sin(.1*i)*.1);
 f.block(19950,samples,[1,2,.98]);f.scores(19820,{'Sniff':.8,'Conversation':.4});
 const saved=prefix(f.rows,20000);
 assert.equal(saved.length,744);assert.equal(outputs.length,17);
 assert.equal(outputs.at(-1),'opportunity');
 for(const k of outputs)assert.equal(observable(saved,k),true,k);
 assert.ok(f.rows.face.length<180);
 f.visual(20001,{...face,l:1});f.block(20015,samples,null);
 assert.deepEqual(prefix(f.rows,20000),saved);
 f.visual(20005,null);f.pose(20005,null);
 assert.equal(observable(prefix(f.rows,20005),'joint'),false);
 assert.equal(observable(prefix(f.rows,20005),'shriek'),true);
 assert.equal(observable(prefix(f.rows,20490),'shriek'),false);
 f.reset();assert.equal(prefix(f.rows,20500).some(Boolean),false)
});
test('same-timestamp override, invalid clocks and bounded causal rate',()=>{
 const twod=(r,c)=>Array.from({length:r},()=>Array(c).fill(.01));
 const net={schema:'flow-1',enabled:outputs,centre:Array(31).fill(0),scale:Array(31).fill(1),
  kernel:twod(93,12),offset:Array(12).fill(0),projection:twod(36,outputs.length),bias:Array(outputs.length).fill(0)};
 const f=new Flow(cfg,net);
 f.visual(50,face);f.visual(50,null);f.visual(39,face);f.visual(NaN,face);
 assert.deepEqual(f.rows.face,[[50]]);
 f.visual(55,face);const sample=f.sample(55);assert.ok(sample.eyes>.50);assert.ok(!('shriek' in sample));
 f.sample(145);assert.equal(f.count,1);f.sample(155);assert.equal(f.count,2);f.sample(155,true);assert.equal(f.count,2);
 f.sample(165,true);assert.equal(f.count,3);
 assert.equal(predict(net,new Float64Array(33)).eyes,undefined);
 const before=performance.now();
 for(let i=0;i<2000;i++){f.visual(200+i*100,face);f.sample(200+i*100)}
 console.log('CPU JS: mean feature join + inference, 2k steps, synthetic (ms)',((performance.now()-before)/2000).toFixed(4))
});
test('dense entries group stably without losing the first or last timestamps',()=>{
 const a=[1,2,3,15,99,99.9].map((x,i)=>({x,i}));
 const g=groups(a,560,20);
 assert.deepEqual(g.map(t=>t.values.length),[3,1,2]);assert.deepEqual(g.flatMap(t=>t.values),a)
});
test('an audio callback before each camera frame cannot starve or double a timing decision',()=>{
 const zero=(r,c)=>Array.from({length:r},()=>Array(c).fill(0));
 const net={schema:'flow-1',enabled:['ahead','onset','action'],centre:Array(31).fill(0),scale:Array(31).fill(1),
  kernel:zero(93,1),offset:[0],projection:zero(3,16),bias:outputs.map(k=>k==='ahead'?5:-5)};
 const f=new Flow(cfg,net),hints=[];
 const send=(t,v=face)=>{
  f.block(t-1,new Float32Array(1024),null);
  f.sample(t-1,true);
  f.visual(t,v);
  const {timing}=f.camera(t);
  if(timing)hints.push(timing);
  assert.equal(f.camera(t,true).timing,null);
 };
 for(let t=0;t<=2800;t+=50)send(t);
 assert.deepEqual(hints,[{kind:'ahead',t:2400}]);
 assert.deepEqual(f.sample(1000),{});
 assert.equal(f.sample(1000,true).ahead,undefined);
 assert.equal(f.t,2800);
 net.bias[outputs.indexOf('onset')]=5;
 send(2900);send(3000);
 assert.deepEqual(hints.at(-1),{kind:'onset',t:3000});
 net.bias[outputs.indexOf('onset')]=-5;net.bias[outputs.indexOf('action')]=5;
 send(3100);send(3200);
 assert.deepEqual(hints.at(-1),{kind:'action',t:3200});
 send(3300,null);send(3400,null);
 assert.equal(hints.length,3)
});
test('timing requires distinct steps, resets on gaps and prioritises visible movement',()=>{
 const gate=new TimingSignals();
 assert.equal(gate.next(0,{ahead:1}),null);
 assert.equal(gate.next(40,{ahead:1}),null);
 assert.equal(gate.next(450,{ahead:1}),null);
 assert.deepEqual(gate.next(550,{ahead:1}),{kind:'ahead',t:550});
 gate.reset();
 for(let t=0;t<1200;t+=100){
  const result=gate.next(t,{ahead:1,action:1,onset:1});
  assert.deepEqual(result,t===100?{kind:'onset',t}:null)
 }
 assert.equal(gate.next(1200,{}),null);
 assert.equal(gate.next(1300,{ahead:1}),null);
 assert.equal(gate.next(1400,{ahead:1}),null)
});
