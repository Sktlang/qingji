// Two independent, strictly longer-than-2-second candidate gates.
// Measurements are descriptive. No image or audio is sent by this module.
import {scoreModel} from './onset.mjs';
export const longNames={largeFace:'面部与头肩大动作',shriek:'持续尖锐声'};
const max=Math.max,abs=Math.abs,min=Math.min,finite=Number.isFinite;
const q=x=>Math.round(min(3,max(0,x))*1000)/1000;
export function visualContext(v){
 if(!v||![v.pitch,v.yaw,v.roll,v.l,v.r,v.jaw,v.gap,v.nose,v.upper,v.smile].every(finite))return null;
 const head=max(abs(v.pitch)/25,abs(v.yaw)/30,abs(v.roll)/26);
 const mouth=min(v.jaw/.55,v.gap/.42);
 const eye=min(v.l,v.r)/.83;
 const grimace=max(v.nose/.37,v.upper/.47,(v.squint||0)/.78,(v.brow||0)/.78);
 const signal=max(head,mouth,eye,grimace);
 return [signal,head,mouth,eye,grimace,v.smile].map(q)
}
export function faceSignal(v){
 const x=visualContext(v);
 return x&&x[0]>=1?x:null
}
// An already held expression on entering the frame is not an observed change.
// Detect a rise on the *same* component that sustains the signal. A short
// blink over a static smile must not start a two-second smile candidate.
// All numbers here are engineering thresholds on normalized features.
export class FaceChange {
 constructor(){this.reset()}
 reset(){this.recent=[];this.active=0}
 sample(t,x){
  if(!finite(t)||!x){this.reset();return null}
  const last=this.recent.at(-1)?.t;
  if(last!==undefined&&(t<=last||t-last>165))this.reset();
  while(this.recent.length&&t-this.recent[0].t>950)this.recent.shift();
  let next=0;
  for(let k=1;k<=4;k++){
   if(x[k]<1)continue;
   const bit=1<<k;
   if(this.active&bit){next|=bit;continue}
   let low=0;
   for(const p of this.recent){
    if(x[k]-p.x[k]>=.20&&++low>=2){next|=bit;break}
   }
  }
  this.recent.push({t,x});
  this.active=next;
  return next?x:null
 }
}
// Only frames inside the actual sound prefix. Unknown visibility does
// not mean an absence of visible movement. Missing coverage falls back.
export function pairedVector(x,frames,start,at){
 const rows=frames.filter(r=>r[0]>=start&&r[0]<=at);
 if(rows.length<12||rows[0][0]-start>200||at-rows.at(-1)[0]>200||
    rows.some((r,i)=>r.length!==7||i&&r[0]-rows[i-1][0]>220))return [];
 const peaks=Array.from({length:5},(_,i)=>max(...rows.map(r=>r[i+2])));
 return [...x.slice(0,6),...peaks,q(rows.filter(r=>r[1]>=1).length/rows.length)]
}
// One block is 64 ms at 16 kHz. Use actual non-overlapping blocks, never
// count a 975 ms YAMNet context as 975 ms of uninterrupted high sound.
export function voiceSignal(x,scores={}){
 if(x.length!==1024)return null;
 let mean=0;for(const n of x)mean+=n;
 mean/=x.length;
 let sq=0,diff=0,z=0;
 for(let i=0;i<x.length;i++){
  const n=x[i]-mean;sq+=n*n;
  if(i){const d=n-(x[i-1]-mean);diff+=d*d;if(n*(x[i-1]-mean)<0)z++}
 }
 const rms=Math.sqrt(sq/x.length),bright=Math.sqrt(diff/(sq+1e-8));
 if(!finite(rms)||rms<.014||bright<.115||z<32)return null;
 // Normalised autocorrelation, with a broad 300–1600 Hz search. A
 // voice-like spectral shape and model evidence affect the triage verdict.
 let best=0,lag=0;
 const ratios=[];
 for(let k=9;k<=55;k++){
  let xy=0,aa=0,bb=0;
  for(let j=k;j<x.length;j+=2){
   const a=x[j]-mean,b=x[j-k]-mean;xy+=a*b;aa+=a*a;bb+=b*b
  }
  const r=xy/Math.sqrt(aa*bb+1e-12);ratios[k]=r;
  if(r>best){best=r;lag=k}
 }
 const voice=max(...['Screaming','Shout','Yell','Squeal','Whoop','Wail, moan'].map(k=>scores[k]||0));
 const other=max(...['Speech','Conversation','Music','Whistling','Siren','Alarm','Beep, bleep'].map(k=>scores[k]||0));
 for(let k=10;k<lag;k++)if(ratios[k]>=best*.92&&ratios[k]>.65&&ratios[k]>=ratios[k-1]&&ratios[k]>=ratios[k+1]){lag=k;break}
 const hz=16000/max(lag,1);
 if(!((best>.50&&hz>=390&&hz<=1600&&z>=43)||(voice>=.16&&best>.22&&z>=48&&bright>.19)))return null;
 return [rms*10,hz/800,best,bright,voice,other].map(q)
}
export function vector(rows){
 const m=Array(6).fill(0),peak=Array(6).fill(0);
 for(const r of rows)for(let i=0;i<6;i++){m[i]+=r[i+1];peak[i]=max(peak[i],r[i+1])}
 return [...m.map(v=>q(v/rows.length)),...peak]
}
export function rule(kind,x){
 const [a,b,c,d,e,f]=x;
 if(kind==='shriek'){
  if(f>=.32&&f>e*1.8)return 'ordinary';
  if(e>=.13&&e>f*1.3&&a>=.20)return 'possible';
  return 'unsure'
 }
 if(f>.65&&e<.65&&d<.6)return 'ordinary';
 if(b>=1&&max(c,d,e)<.56)return 'unsure';
 if((e>=.91&&max(c,d)>=.55)||(max(c,d,e)>=1.04&&a>=1.15&&f<.42))return 'possible';
 return 'unsure'
}
export function assess(kind,x,models={},joint=[]){
 const p=kind==='shriek'&&joint.length===12?scoreModel(models.joint,joint):null;
 const s=p??scoreModel(models[kind],x);
 return s!==null&&s>=.82?'possible':s!==null&&s<=.12?'ordinary':rule(kind,x)
}
// One animation and at most one chime for nearby voice/face thresholds.
// CueGate decides whether this group has already matched the user's
 // selected channel, so a filtered first event does not mute the other.
export class LongGroup{
 constructor(){this.reset()}
 reset(){this.last=null;this.group=null}
 next(kind,time){
  if(!this.last||this.last.kind===kind||time<this.last.time||time-this.last.time>1200){
   this.group={};this.last={kind,time}
  }else this.last=null;
  return this.group
 }
}
export class LongGate{
 constructor(kind,emit){this.kind=kind;this.emit=emit;this.reset()}
 reset(){this.rows=[];this.fired=false;this.last=null}
 push(t,x,span=0){
  if(!finite(t)||!x){this.reset();return}
  if(this.last!==null&&(t<=this.last||t-this.last>(this.kind==='shriek'?82:165)||(this.kind==='shriek'&&t-this.last<46)))this.reset();
  this.last=t;
  if(this.fired)return;
  if(!this.rows.length)this.start=t-span;
  this.rows.push([t,...x]);
  if(t-this.start<=2000||(this.kind==='shriek'&&this.rows.length*64<=2000))return;
  this.fired=true;
  this.emit({kind:this.kind,start:this.start,at:t,x:vector(this.rows)});
  this.rows=[]
 }
}
// Cache only active rows and explicit breaks, never pixels/PCM. The
// archive re-joins observations across uninterrupted minute boundaries.
export class SignalLog{
 constructor(){this.largeFace=[];this.shriek=[];this.focus=[]}
 sample(kind,t,v){
  const rows=this[kind];t=Math.round(t);
  if(rows.length&&t<=rows.at(-1)[0])return;
  if(v)rows.push([t,...v]);
  else if(!rows.length||rows.at(-1).length>1)rows.push([t])
 }
}
