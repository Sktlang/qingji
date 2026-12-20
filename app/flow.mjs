// The same four asynchronous observation streams feed live decisions and
// offline training. Every lookup is an as-of join: never take a later frame.
export const flowSpec={face:[14,165],pose:[4,260],sound:[6,135],classes:[7,470]};
export const outputs=['lookUp','mouth','eyes','nose','nod','shake','shoulder','throat','cough','sniff','largeFace','shriek','joint','ahead','onset','action','opportunity'];
const dim=31,ticks=24,step=100,gain=512;
const q=x=>Math.round(gain*Math.min(3,Math.max(-3,Number.isFinite(x)?x:0)));
const clamp=x=>Math.max(-3,Math.min(3,x));
export const freshFlow=()=>({face:[],pose:[],sound:[],classes:[]});
function face(v,cfg){
 if(!v)return [];
 const body=cfg.body||cfg.face,eyes=cfg.face;
 return [1,eyes?v.l:0,eyes?v.r:0,eyes?v.squint:0,eyes?v.nose:0,eyes?v.upper:0,eyes?v.jaw:0,
  eyes?v.gap:0,eyes?v.smile:0,body?v.pitch/30:0,body?v.yaw/35:0,body?v.roll/30:0,
  eyes?v.up*3:0,eyes?-Math.max(v.irisA,v.irisB)*5:0]
}
const posture=v=>v?[1,v.a,v.b,v.w]:[];
function sound(x,sharp){
 if(!x?.length)return [];
 let sum=0,diff=0,peak=0,cross=0;
 for(let i=0;i<x.length;i++){
  const v=x[i];sum+=v*v;peak=Math.max(peak,Math.abs(v));
  if(i){diff+=(v-x[i-1])**2;if(v*x[i-1]<0)cross++}
 }
 return [1,Math.log1p(100*Math.sqrt(sum/x.length))*.5,Math.sqrt(diff/(sum+1e-8)),cross/x.length*3,peak,sharp?.[2]||0]
}
function classes(s){
 if(!s)return [];
 const max=(...ks)=>Math.max(...ks.map(k=>s[k]||0));
 return [1,max('Throat clearing')*3,max('Cough')*2,max('Sniff')*4,
  max('Speech','Conversation','Music','Child speech, kid speaking'),max('Breathing','Laughter','Sneeze'),
  max('Screaming','Shout','Yell','Squeal','Whoop')*2]
}

export function prefix(stream,t){
 const window=new Float64Array(dim*ticks);
 if(!Number.isFinite(t))return window;
 let start=0;
 for(const [key,[n,limit]] of Object.entries(flowSpec)){
  const rows=stream[key];let j=rows.length-1;
  for(let k=ticks-1,end=t;k>=0;k--,end-=step){
   while(j>=0&&rows[j][0]>end)j--;
   if(j<0)break;
   const row=rows[j];
   if(row.length===n+1&&end-row[0]<=limit){
    for(let i=0;i<n;i++)window[k*dim+start+i]=row[i+1]/gain
   }
  }
  start+=n
 }
 return window
}
export function observable(x,label){
 const i=x.length-dim;
 const v=x[i]===1,p=x[i+14]===1,a=x[i+18]===1;
 if(label==='ahead'||label==='opportunity'){
  for(let j=0;j<x.length;j+=dim)if(!x[j]&&!x[j+14])return false;
  return v||p
 }
 if(label==='onset'||label==='action')return v||p;
 if(label==='shriek')return a;
 if(label==='joint')return a&&(v||p);
 if(['throat','cough','sniff'].includes(label))return a&&x[i+24]===1;
 return label==='shoulder'?p:label==='largeFace'?v||p:v
}
// One causal convolution across all 31 channels. The input history is
// bounded by the rolling window. Pooled activations and all output logits
// share the same weights, training split and checkpoint.
export function predict(net,x){
 if(!net||net.schema!=='flow-1'||x.length!==dim*ticks||!net.enabled?.length)return {};
 const {centre,scale,kernel,offset,projection,bias}=net,h=offset.length;
 const z=new Float64Array(x.length),pool=new Float64Array(h*3);
 let dist=0;
 for(let i=0;i<x.length;i++){
  const d=(x[i]-centre[i%dim])/scale[i%dim];dist+=d*d;z[i]=clamp(d)
 }
 if(!Number.isFinite(dist)||dist>9*x.length)return {};
 for(let k=0;k<ticks;k++){
  for(let a=0;a<h;a++){
   let value=offset[a];
   for(let r=0;r<3;r++){
    if(k<r)break;
    const pos=(k-r)*dim;
    for(let j=0;j<dim;j++)value+=z[pos+j]*kernel[r*dim+j][a]
   }
   const v=Math.tanh(value);
   if(k===ticks-1)pool[a]=v;
   if(k>=ticks-4)pool[a+h]+=v*.25;
   pool[a+2*h]+=v/ticks
  }
 }
 const result={};
 for(const label of net.enabled){
  const i=outputs.indexOf(label);
  if(i<0||!observable(x,label))continue;
  let logit=bias[i];
  for(let j=0;j<pool.length;j++)logit+=pool[j]*projection[j][i];
  if(Number.isFinite(logit))result[label]=1/(1+Math.exp(-clampLogit(logit)))
 }
 return result
}
const clampLogit=x=>Math.min(40,Math.max(-40,x));
// Keep anticipation separate from the diary and action counters. Two
// independent time steps are required; repeat camera callbacks are ignored.
export class TimingSignals{
 constructor(){this.reset()}
 reset(){this.last=-Infinity;this.count={};this.gap=-Infinity;this.visible=-Infinity}
 next(t,scores){
  if(!Number.isFinite(t)||t-this.last<95)return null;
  if(t-this.last>260)this.count={};
  this.last=t;
  for(const key of ['ahead','action','onset'])this.count[key]=scores[key]>=.82?(this.count[key]||0)+1:0;
  if(this.count.onset>=2||this.count.action>=2){
   this.visible=t;
   if(this.count.onset===2)return {kind:'onset',t};
   if(this.count.action===2)return {kind:'action',t};
   return null
  }
  if(this.count.ahead===2&&t-this.visible>=2500&&t-this.gap>=8000){
   this.gap=t;
   return {kind:'ahead',t}
  }
  return null
 }
}
export class Flow{
 constructor(cfg,net=null,archival=false){
  this.cfg=cfg;this.net=net;this.archival=archival;this.reset()
 }
 reset(){this.signals=new TimingSignals();this.rows=freshFlow();this.t=-Infinity;this.result={};this.last=-Infinity;this.count=0}
 push(key,t,values){
  if(!Number.isFinite(t))return;
  // Keep sub-ms order on the live clock. Archive timestamps are integral,
  // so a sample between ticks belongs to the next tick, never the earlier one.
  if(this.archival)t=Math.ceil(t);
  const rows=this.rows[key],prev=rows.at(-1);
  if(prev&&prev[0]>t)return;
  if(prev?.[0]===t)rows.pop();
  rows.push([t,...values.map(q)]);
  if(!this.archival)while(rows.length&&(t-rows[0][0]>3200||rows.length>220))rows.shift();
  this.last=-Infinity
 }
 visual(t,v){this.push('face',t,face(v,this.cfg))}
 pose(t,v){this.push('pose',t,posture(v))}
 block(t,x,sharp){this.push('sound',t,sound(x,sharp))}
 scores(t,s){this.push('classes',t,classes(s))}
 audioGap(t){this.push('sound',t,[]);this.push('classes',t,[])}
 sample(t,force=false){
  if(!this.net||this.archival)return {};
  // A delayed audio callback can ask about a time before the latest camera
  // decision. Never return tomorrow's scores or rewind the shared clock.
  if(!Number.isFinite(t))return {};
  if(t<this.t)return force?predict(this.net,prefix(this.rows,t)):{};
  if(t===this.last||!force&&t-this.t<step)return this.result;
  this.last=t;this.t=t;this.count++;
  this.result=predict(this.net,prefix(this.rows,t));
  return this.result
 }
 camera(t,force=false,eligible=true){
  // The microphone can run inference immediately before every camera tick.
  // Only a *fresh visual* window may advance the consecutive-frame counters.
  const fresh=row=>row?.[0]===t&&row.length>1;
  const due=eligible&&t-this.signals.last>=95&&(fresh(this.rows.face.at(-1))||fresh(this.rows.pose.at(-1)));
  const scores=this.sample(t,force||due);
  const cues=this.net?.enabled?.includes('opportunity')?{...scores,ahead:scores.opportunity}:scores;
  const timing=due&&this.last===t?this.signals.next(t,cues):null;
  return {scores,timing}
 }
}
// Short large changes complement the existing >2 s face/voice gates.
// Wait for a quick return; a long hold belongs to the sustained gate.
// These thresholds select review clips; they are not diagnostic criteria.
export class LargeMotion{
 constructor(cfg){this.cfg=cfg;this.reset()}
 reset(){this.frames=[];this.lifts=[];this.last=-Infinity;this.active=null}
 next(t,f,p,poseUpdated=true){
  t=Math.round(t);
  if(!Number.isFinite(t))return null;
  const frames=this.frames,lifts=this.lifts;
  if(!f||frames.length&&(t<=frames.at(-1).t||t-frames.at(-1).t>180))frames.length=0;
  if(poseUpdated&&(!p||lifts.length&&(t<=lifts.at(-1).t||t-lifts.at(-1).t>265)))lifts.length=0;
  while(frames.length&&t-frames[0].t>620)frames.shift();
  while(lifts.length&&t-lifts[0].t>710)lifts.shift();
  const base=frames.filter(v=>t-v.t>=170);
  const ref=key=>base.reduce((a,r)=>a+(r.f[key]||0),0)/base.length;
  const prev=lifts.filter(v=>t-v.t>=200);
  const avg=key=>prev.reduce((a,r)=>a+r.p[key],0)/prev.length;
  if(f)frames.push({t,f});
  if(poseUpdated&&p)lifts.push({t,p});
  const a=this.active;
  const good=f&&base.length>=3,tracked=p&&prev.length>=2;
  const b=a?.base;
  const head=good&&this.cfg.body?Math.max(Math.abs(f.pitch-(b?.pitch??ref('pitch')))/15,
   Math.abs(f.yaw-(b?.yaw??ref('yaw')))/22,Math.abs(f.roll-(b?.roll??ref('roll')))/17):0;
  const mouth=good&&this.cfg.face&&f.smile<.56?Math.min((f.jaw-(b?.jaw??ref('jaw')))/.41,
    (f.gap-(b?.gap??ref('gap')))/.36):0;
  const face=good&&this.cfg.face?Math.min((f.nose-(b?.nose??ref('nose')))/.31,
    (f.upper-(b?.upper??ref('upper')))/.26):0;
  const shoulder=tracked&&this.cfg.body&&Math.abs(p.w/(b?.w??avg('w'))-1)<.16?
   Math.max((b?.a??avg('a'))-p.a,(b?.b??avg('b'))-p.b)/.145:0;
  const scores={head,mouth,face,shoulder},[winner,value]=Object.entries(scores).sort((a,b)=>b[1]-a[1])[0];
  if(!a){
   if(!(value>=1)||t-this.last<1350)return null;
   this.active={motion:winner,start:t,prev:t,n:1,peak:value,base:{
    ...(good?Object.fromEntries(['pitch','yaw','roll','jaw','gap','nose','upper'].map(k=>[k,ref(k)])):{}),
    ...(tracked?{a:avg('a'),b:avg('b'),w:avg('w')}:{})}};
   return null
  }
  const body=a.motion==='shoulder';
  if(body&&!poseUpdated)return null;
  if((body?!tracked:!good)||t-a.prev>(body?265:180)||t<=a.prev||t-a.start>1250){this.active=null;return null}
  const v=scores[a.motion];
  a.prev=t;
  if(v>=.70){a.n++;a.peak=Math.max(a.peak,v);return null}
  if(v>.43)return null;
  this.active=null;
  if(a.n<2||t-a.start<65)return null;
  this.last=t;
  const scale=Math.min(3,Math.round(a.peak*1000)/1000);
  const v12=[scale,a.motion==='head'?scale:0,a.motion==='mouth'?scale:0,0,
   ['shoulder','face'].includes(a.motion)?scale:0,0];
  return {kind:'largeFace',motion:a.motion,burst:true,start:a.start,at:t,x:[...v12,...v12]}
 }
}
