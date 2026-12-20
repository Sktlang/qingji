import test from 'node:test';
import assert from 'node:assert/strict';
import {Flow,prefix,observable,outputs} from '../app/flow.mjs';
import {Session,scoreAudio} from '../app/sensors.mjs';
import {ReplayAudio,continuesReplay} from '../app/learning-replay.mjs';
import {SignalLog} from '../app/long-events.mjs';

const start=5000,part={start,end:start+4000},cfg={sound:true,continuous:true};
const samples=(ms,amplitude=.01)=>Float32Array.from({length:ms*16},(_,i)=>Math.sin(i*.2)*amplitude);
function classifier(log){
 return {classify:x=>{
  log.push(x.slice());
  return [{classifications:[{categories:[{categoryName:'Sniff',score:Math.abs(x.at(-1))*3}]}]}]
 }}
}
function live(){
 const session=new Session(cfg,null,{meter:()=>{}}),windows=[],times=[];
 session.models={audio:classifier(windows)};
 session.detect={audio:t=>{times.push(t);return null}};
 function send(t,x,lag=200){
  session.receiveAudio({t:t/1000,x},(t+64+lag)/1000,start+t+64+lag)
 }
 return {session,windows,times,send}
}
function replay(p=part){
 const flow=new Flow(cfg,null,true),windows=[],model=classifier(windows),signals=new SignalLog();
 const audio=new ReplayAudio(p,(t,x)=>scoreAudio(model,x),signals,flow);
 return {flow,windows,signals,audio}
}
const valid=rows=>rows.filter(r=>r.length>1).map(([t,...values])=>[Math.round(t),...values]);

test('delayed 64 ms worklet blocks and 60 ms decoder packets yield identical windows and features',()=>{
 const a=live(),b=replay(),pcm=samples(2304);
 for(let t=0;t<2304;t+=64)a.send(t,pcm.slice(t*16,t*16+1024),200+(t/64)%4*7);
 // Deterministic 48 kHz input: triplicate each sample before downsampling.
 const decoded=Float32Array.from({length:pcm.length*3},(_,i)=>pcm[Math.floor(i/3)]);
 for(let i=0;i<decoded.length;i+=2880)b.audio.packet(start+i/48,48000,decoded.slice(i,i+2880));
 assert.deepEqual(a.times.map(t=>Math.round(t-start)),[1024,1408,1792,2176]);
 assert.deepEqual(a.windows[0],pcm.slice(784,16384));
 assert.deepEqual(a.windows,b.windows);
 for(const key of ['sound','classes'])assert.deepEqual(valid(a.session.flow.rows[key]),valid(b.flow.rows[key]));
 assert.equal(observable(prefix(b.flow.rows,start+1023),'sniff'),false);
 assert.equal(observable(prefix(b.flow.rows,start+1024),'sniff'),true);
 assert.equal(Math.round(a.session.micSample),start+2304)
});

test('future PCM in the same decoder packet cannot change a past feature vector',()=>{
 const a=replay(),b=replay(),pcm=samples(1800),changed=pcm.slice();
 changed.fill(.95,1171*16);
 a.audio.packet(start,16000,pcm);b.audio.packet(start,16000,changed);
 for(const t of [1,63,64,970,975,1000,1024,1171])
  assert.deepEqual(prefix(a.flow.rows,start+t),prefix(b.flow.rows,start+t));
 assert.notDeepEqual(prefix(a.flow.rows,start+1450),prefix(b.flow.rows,start+1450));
 const short=replay({start,end:start+222});
 short.audio.packet(start,16000,pcm);
 assert.deepEqual(valid(short.flow.rows.sound).map(r=>r[0]-start),[64,128,192]);
 assert.equal(short.windows.length,0)
});

test('one missing 20 ms Opus packet clears class and waveform history without erasing earlier blocks',()=>{
 const {flow,audio,windows}=replay();
 audio.packet(start,16000,samples(1024));
 const before=prefix(flow.rows,start+1024);
 assert.equal(observable(before,'sniff'),true);
 audio.packet(start+1044,16000,samples(64));
 assert.equal(observable(prefix(flow.rows,start+1044),'shriek'),false);
 assert.equal(observable(prefix(flow.rows,start+1108),'shriek'),true);
 assert.equal(observable(prefix(flow.rows,start+1108),'sniff'),false);
 assert.deepEqual(prefix(flow.rows,start+1024),before);
 audio.packet(start+1108,16000,samples(959));
 assert.equal(windows.length,1);
 audio.packet(start+2067,16000,samples(1));assert.equal(windows.length,2);
 assert.equal(valid(flow.rows.classes).at(-1)[0],start+2068);
 const retained=audio.count;
 audio.packet(start+1044,16000,samples(64,.8));
 assert.equal(audio.count,retained)
});

test('an overlapping packet cannot backdate a block before samples already received',()=>{
 const {flow,audio}=replay();
 audio.packet(start,16000,samples(125));
 audio.packet(start+115,16000,samples(4));
 assert.deepEqual(valid(flow.rows.sound).map(r=>r[0]-start),[64,128]);
 const n=audio.n;
 audio.packet(start+115,16000,samples(4));
 assert.equal(audio.n,n)
});

test('old, duplicate and future callbacks cannot fill a live gap or advance the worklet clock',()=>{
 const {session:s,send}=live(),pcm=samples(64);
 for(let t=0;t<1024;t+=64)send(t,pcm);
 assert(s.soundReady);assert.equal(s.count,16384);
 send(960,pcm);send(896,pcm);send(1024,pcm,485);send(1024,pcm,-50);
 assert.equal(s.count,16384);
 send(1088,pcm);
 assert.equal(s.count,1024);assert(!s.soundReady);
 assert.equal(observable(prefix(s.flow.rows,start+1090),'shriek'),false);
 assert.equal(observable(prefix(s.flow.rows,start+1090),'sniff'),false);
 assert.equal(observable(prefix(s.flow.rows,start+1153),'sniff'),false);
 assert.equal(observable(prefix(s.flow.rows,start+1025),'sniff'),true);
 // A suspended worklet can resume with a contiguous audio clock while
 // the camera clock has advanced. The old samples still have to go.
 s.receiveAudio({t:1.152,x:pcm},1.216,start+2216);
 assert.equal(s.count,1024)
});

test('a brief loss of presence cannot concatenate the PCM before it with the audio after re-entry',()=>{
 const s=new Session({...cfg,face:true,inspectSound:true},null,{meter:()=>{}});
 s.ctx={currentTime:1};s.cameraLive=()=>true;
 const now=performance.now();
 for(let i=5;i>=0;i--)s.gate.sample(now-i*201,true);
 s.audio(samples(64),now);assert.equal(s.count,1024);
 assert(s.checkPerson(now+10,false));assert(s.gate.uncertain);
 assert.equal(s.count,0);assert.equal(s.trace.length,0);assert(!s.audioLive);
 s.ctx.currentTime=1.1;
 assert(s.checkPerson(now+40,true));
 s.receiveAudio({t:1.08,x:samples(64)},1.144,now+84);
 assert.equal(s.count,0);assert.equal(s.resumeFrom,1.1)
});

test('fractional timestamps cannot leak later observations into an earlier tick',()=>{
 const f=new Flow(cfg),b=new Flow(cfg,null,true);
 for(const flow of [f,b]){
  flow.block(42.4,samples(64));flow.scores(42.4,{Sniff:.5});
  assert(!observable(prefix(flow.rows,42.3),'sniff'));
  assert(observable(prefix(flow.rows,43),'sniff'))
 }
 assert(observable(prefix(f.rows,42.4),'sniff'));
 assert.equal(b.rows.sound.at(-1)[0],43)
});

test('an old visual observation cannot count as a second timing decision',()=>{
 const zeros=(r,c)=>Array.from({length:r},()=>Array(c).fill(0));
 const net={schema:'flow-1',enabled:['ahead'],centre:Array(31).fill(0),scale:Array(31).fill(1),
  kernel:zeros(93,1),offset:[0],projection:zeros(3,16),bias:outputs.map(k=>k==='ahead'?6:0)};
 const f=new Flow({face:true},net);
 for(let t=0;t<=2300;t+=100)f.visual(t,{});
 assert.equal(f.camera(2300).timing,null);
 f.block(2400,samples(64));
 assert.equal(f.camera(2400).timing,null);
 f.visual(2401,{});
 assert.deepEqual(f.camera(2401).timing,{kind:'ahead',t:2401})
});

test('only sequential split parts, with nonnegative short gaps, share replay tracker state',()=>{
 const info={id:'one',config:'normal-1111',audio:true};
 const prev={...info,part:{part:0,start:0,end:60_000,reason:'split'}};
 const next={part:1,start:60_000,end:120_000};
 for(const gap of [0,70,249])assert(continuesReplay(prev,info,{...next,start:60_000+gap}));
 for(const gap of [-500,-1,250,501])assert(!continuesReplay(prev,info,{...next,start:60_000+gap}));
 for(const change of [{id:'other'},{config:'normal-0100'},{audio:false}])assert(!continuesReplay(prev,{...info,...change},next));
 assert(!continuesReplay({...prev,part:{...prev.part,reason:'stall'}},info,next));
 assert(!continuesReplay(prev,info,{...next,part:2}))
});

test('silent trial routes fresh timing only and leaves the ordinary motion and sound paths intact',()=>{
 const zeros=(r,c)=>Array.from({length:r},()=>Array(c).fill(0));
 const net={schema:'flow-1',enabled:['ahead','onset','action','eyes','largeFace','shriek','sniff'],
  centre:Array(31).fill(0),scale:Array(31).fill(1),kernel:zeros(93,1),offset:[0],
  projection:zeros(3,16),bias:outputs.map(k=>k==='ahead'?6:-6)};
 const timing=[],candidates=[],long=[];
 const video={videoWidth:640,videoHeight:480,currentTime:0};
 const s=new Session({...cfg,face:true},video,{
  timing:e=>timing.push(e),hit:e=>candidates.push(e),longHit:e=>long.push(e),meter:()=>{}
 });
 const pts=Array.from({length:478},()=>({x:.5,y:.4}));
 pts[33].x=.35;pts[263].x=.65;
 const fake={faceLandmarks:[pts],faceBlendshapes:[{categories:[]}],
  facialTransformationMatrixes:[{data:[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]}]};
 s.models={face:{detectForVideo:()=>fake},audio:classifier([])};
 s.cameraLive=s.checkPerson=s.canRecord=()=>true;
 s.newFrame=t=>{s.frames=[{t,c:{toDataURL:()=>'synthetic'}}]};
 s.detect={faceMany:t=>t===2500?[{label:'eyes',peak:t}]:[],audio:t=>({label:'sniff',peak:t-400})};
 s.setPersonal({net,trialOnly:true,trialKey:'fixture',version:9});
 assert.equal(s.trialKey,'fixture');assert.equal(s.trialOnly,true);
 assert.equal(s.notifyAhead,false);assert.equal(s.avVersion,0);assert.equal(s.personal,null);
 assert.deepEqual(s.flow.net.enabled,['ahead','onset','action']);
 assert.equal(net.enabled.length,7);
 const step=t=>{video.currentTime++;s.readCamera(t)};
 for(let t=100;t<=2500;t+=100)step(t);
 assert.deepEqual(timing,[{kind:'ahead',t:2500}]);
 net.bias[outputs.indexOf('onset')]=6;step(2600);step(2700);
 net.bias[outputs.indexOf('onset')]=-6;net.bias[outputs.indexOf('action')]=6;step(2800);step(2900);
 assert.deepEqual(timing.map(e=>e.kind),['ahead','onset','action']);
 s.emitLarge({kind:'largeFace',start:2600,at:2900,burst:true,x:Array(12).fill(0)});
 assert.equal(long[0].verdict,'possible');assert.equal(long[0].version,0);
 for(let i=0;i<16;i++)s.audio(samples(64),2900+(i+1)*64);
 assert.deepEqual(candidates.map(e=>e.label),['eyes','sniff']);
 s.clearBuffers();assert.equal(s.flow.count,0);assert.deepEqual(s.flow.rows.face,[]);
 assert.equal(s.flow.signals.last,-Infinity);
 s.setPersonal({trialOnly:true,trialKey:'broken',net:{schema:'flow-1',enabled:['ahead']}});
 s.detect.faceMany=t=>[{label:'eyes',peak:t}];
 step(3000);assert.equal(s.flow.net,null);assert.equal(s.trialKey,'');
 assert.deepEqual(candidates.map(e=>e.label),['eyes','sniff','eyes']);
 s.setPersonal({net,trialOnly:false,version:9,notifyAhead:true});
 assert(s.personal);assert.equal(s.avVersion,9);assert.equal(s.notifyAhead,true);
 assert.equal(s.flow.net,net);assert.equal(s.trialOnly,false);
 s.setPersonal(null);
 assert.equal(s.trialKey,'');assert.equal(s.avVersion,0);assert.equal(s.trialOnly,false);
 assert.equal(s.notifyAhead,false);assert.equal(s.flow.net,null);assert.equal(s.personal,null)
});
