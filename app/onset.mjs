// Only measurements at or before the decision clock are observable here.
// A return motion, later peak, activity, self-report and queue reason never
// enter the 12-dimensional feature vector used in training or inference.
import {canTrackExpressions} from './detector.mjs';
import {EyeBurst} from './calibration.mjs';
const finite=Number.isFinite;
const clamp=x=>Math.max(-3,Math.min(3,x));
const feature=x=>x.map(v=>Math.round(clamp(v)*1000)/1000);
const avg=xs=>xs.reduce((a,b)=>a+b,0)/xs.length;
const abs=Math.abs;
const value=(v,k)=>v[k]||0;
const cooldown=label=>['lookUp','mouth'].includes(label)?550:900;
export function scoreModel(model,x){
 if(!model?.w||model.w.length!==x.length||!x.every(finite))return null;
 let z=model.b,dist=0;
 for(let i=0;i<x.length;i++){
  const d=(x[i]-model.mean[i])/model.sd[i];
  dist+=d*d;z+=model.w[i]*clamp(d)
 }
 if(!finite(z+dist)||dist>x.length*9)return null;
 return 1/(1+Math.exp(-z))
}
export function decide(score,ordinary){
 if(score===null)return ordinary;
 return score>=.82||ordinary&&score>.12
}
// Keep replay and live inference on the same warm-up, cooldown and label
// gates. Never learn to suppress a baseline event which already fired.
export const readyFor=(label,ready)=>!!ready[label==='shoulder'?2:['nod','shake'].includes(label)?1:0];
export const soundEligible=(label,raw)=>!!raw&&['pass','score'].includes(raw.reason)&&label===raw.label;
export const matchOnset=(row,at,peak)=>at>=row.at&&at-row.at<=1200&&Math.abs(row.stamp-peak)<=500;

class Rise{
 constructor(){this.last=-Infinity;this.emitted=-Infinity;this.open=true}
 // An observed release is necessary before another slice of this label.
 feed(t,label,signal,context,threshold=.62,span=90){
  if(!finite(signal)||!context.every(finite)||t<=this.last||t-this.last>205){
   this.rise=null;this.rest=null;this.low=null;
   if(t-this.last>1400)this.open=true
  }
  this.last=t;
  if(!finite(signal)||!context.every(finite))return null;
  if(signal<threshold*.70){
   this.rest={t,signal};this.rise=null;
   this.low??=t;
   if(t-this.low>=90)this.open=true;
   return null
  }
  this.low=null;
  if(!this.open||signal<threshold||!this.rest||t-this.rest.t>600){this.rise=null;return null}
  const r=this.rise??={start:t,first:signal,high:signal,sum:0,n:0,pre:this.rest.signal};
  r.high=Math.max(r.high,signal);r.sum+=signal;r.n++;
  if(t-r.start>260){this.rise=null;return null}
  if(r.n<2||t-r.start<span)return null;
  this.open=false;this.rise=null;
  if(t-this.emitted<cooldown(label))return null;
  this.emitted=t;
  return {stamp:r.start,at:t,label,x:feature([r.first,r.high,signal,r.sum/r.n,signal-r.pre,signal-r.first,...context])}
 }
}
export class Onset{
 constructor(cfg){this.cfg=cfg;this.reset()}
 reset(){this.rises={};this.faces=[];this.bodies=[];this.audioLast={};this.squeeze=new EyeBurst()}
 face(t,v){
  if(!this.cfg.face&&!this.cfg.body)return [];
  const out=[];
  const push=(k,s,x,p,d)=>{
   const e=(this.rises[k]??=new Rise()).feed(t,k,s,x,p,d);if(e)out.push(e)
  };
  if(!v||this.faces.length&&t-this.faces.at(-1).t>205){
   this.faces=[];
   for(const k of ['lookUp','mouth','eyes','nose','nod','shake'])push(k,NaN,[]);
   if(!v){this.squeeze.next(t,null);return []}
  }
  this.faces=this.faces.filter(r=>t-r.t<=650);
  const pre=this.faces.filter(r=>t-r.t>=170);
  const ref=k=>pre.length?avg(pre.map(r=>r.v[k])):v[k];
  this.faces.push({t,v});
  const l=Math.min(v.l,v.r),h=Math.max(v.l,v.r);
  const pitch=(v.pitch-ref('pitch'))/10,yaw=(v.yaw-ref('yaw'))/13;
  if(this.cfg.face){
   const valid=canTrackExpressions(v),lift=-Math.max(v.irisA,v.irisB),diff=abs(v.irisA-v.irisB);
   const gaze=valid&&h<.42&&diff<.079&&Math.min(v.irisA,v.irisB)>-.26&&v.down<.40?
     Math.min(lift/.072,v.up/.028,(.50-v.down)/.215):0;
   push('lookUp',gaze,[lift/.072,v.up/.075,v.down*3,diff*14,h*2,abs(pitch)],.74,76);
   const opened=valid&&v.smile<.54&&v.gap<1.25?Math.min(v.jaw/.26,v.gap/.25):0;
   push('mouth',opened,[v.gap*3,v.jaw*3,v.smile*3,v.upper*2,abs(pitch),abs(yaw)],.70,84);
   push('eyes',valid?h/.72:0,[l,h,abs(l-h)*2,v.nose*3,v.jaw*2,abs(yaw)],.83,104);
   const extra=this.squeeze.next(t,valid?v:null,out.some(r=>r.label==='eyes'));
   if(extra)out.push(extra);
   const nose=Math.max(0,v.nose-ref('nose'),.59*(v.upper-ref('upper')))/.135;
   push('nose',valid&&v.jaw<.22&&v.smile<.48?nose:0,[v.nose*4,v.upper*3,v.jaw*3,v.smile*2,h,abs(pitch)],.67,56)
  }
  if(this.cfg.body){
   push('nod',abs(pitch),[pitch,yaw,abs(v.roll)/15,v.jaw,h,abs(v.pitch)/20],.68,70);
   push('shake',abs(yaw),[yaw,pitch,abs(v.roll)/15,v.jaw,h,abs(v.yaw)/25],.65,70)
  }
  return out
 }
 pose(t,v){
  if(!this.cfg.body)return [];
  const signal=this.rises.shoulder??=new Rise();
  if(!v||this.bodies.length&&t-this.bodies.at(-1).t>250){
   this.bodies=[];signal.feed(t,'shoulder',NaN,[]);
   if(!v)return []
  }
  this.bodies=this.bodies.filter(s=>t-s.t<=720);
  const pre=this.bodies.filter(s=>t-s.t>=200);
  this.bodies.push({t,v});
  if(pre.length<2){signal.feed(t,'shoulder',0,[0]);return []}
  const ref=k=>avg(pre.map(s=>s.v[k])),w=ref('w');
  const a=(ref('a')-v.a)/.075,b=(ref('b')-v.b)/.075;
  const ya=(ref('ya')-v.ya*v.w/w)/.05,yb=(ref('yb')-v.yb*v.w/w)/.05;
  const scale=abs(v.w/w-1);
  const e=signal.feed(t,'shoulder',scale<.19?Math.max(Math.min(a,ya),Math.min(b,yb)):0,
    [a,b,ya,yb,scale*10,(v.ear-ref('ear'))*8],.72,74);
  return e?[e]:[]
 }
 audio(t,scores,rms){
  if(!this.cfg.sound||rms<.003)return [];
  const s=k=>value(scores,k),voice=Math.max(s('Speech'),s('Conversation'),s('Music'),s('Child speech, kid speaking'));
  const other=Math.max(s('Sneeze'),s('Laughter'),s('Crying, sobbing'),s('Gasp'),s('Sigh'),s('Snoring'));
  const a=s('Throat clearing'),b=s('Cough'),c=s('Sniff'),breath=s('Breathing');
  const [label,p,floor]=[['throat',a,.19],['cough',b,.33],['sniff',c,.10]].sort((l,r)=>r[1]-l[1])[0];
  if(label==='cough'&&this.cfg.allowCough===false||p<floor*.4||p<=Math.max(other,voice)*.60||
     t-(this.audioLast[label]??-Infinity)<1200)return [];
  this.audioLast[label]=t;
  return [{stamp:t-400,at:t,label,x:feature([p/floor,a*3,b*2,c*5,voice*2,other*3,breath*3,
    Math.log10(rms*1000),s('Chuckle, chortle')*3,s('Sneeze')*3,(p-voice)*3,(p-breath)*3])}]
 }
}

// The ordinary path is unmodified unless a held-out recording qualified a
// model for this label. A low-latency extra hit can replace only its own
// later detector callback. Existing events of all other types pass through.
export class Personal{
 constructor(cfg,models){
  this.models=models;this.onset=new Onset(cfg);this.reset()
 }
 reset(){this.onset.reset();this.recent={};this.last={};this.extra=null}
 fuse(t,observed,proposed,allow=()=>true,shared=null){
  const results=[];
  for(const row of proposed){
   if(row.route==='squeeze'){
    // A negative judgment on the supplemental path must not veto a blink.
    if(row.label!=='eyes'||!allow('eyes')||observed.some(e=>e.label==='eyes')||
       t-(this.last.eyes??-Infinity)<cooldown('eyes'))continue;
    const score=shared?(shared.eyes??null):scoreModel(this.models.squeeze,row.x);
    if(score!==null&&score>=.82){
     this.extra=row;this.last.eyes=t;
     results.push({label:'eyes',peak:row.stamp,reason:'个人模型识别到相似的双眼收紧变化',personal:true})
    }
    continue
   }
   const model=this.models[row.label];
   if((!shared&&!model)||!allow(row.label))continue;
   const score=shared?(shared[row.label]??null):scoreModel(model,row.x);
   if(score===null)continue;
   const previous=this.last[row.label]??-Infinity;
   const added=decide(score,false)&&t-previous>=cooldown(row.label);
   this.recent[row.label]={...row,score,added};
   if(added){
    this.last[row.label]=t;
    results.push({label:row.label,peak:row.stamp,reason:'个人模型在起始片段发现相似变化',personal:true})
   }
  }
  for(const event of observed){
   const key=event.label,match=this.recent[key];
   if(key==='eyes'&&this.extra&&matchOnset(this.extra,t,event.peak)){this.extra=null;continue}
   if(match&&matchOnset(match,t,event.peak)){
    delete this.recent[key];
    if(match.added||!decide(match.score,true))continue
   }
   this.last[key]=t;results.push(event)
  }
  return results
 }
}
