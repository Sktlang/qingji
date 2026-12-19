/* Local movement candidates. Measurements are heuristics, never clinical scores. */
export const names={eyes:"眨眼 / 挤眼",nose:"皱鼻",lookUp:"上看",mouth:"张口",nod:"点头",shake:"左右转头",shoulder:"耸肩",sniff:"吸鼻声",throat:"清嗓声",cough:"咳嗽声",other:"其他"};
const median=a=>{const b=a.slice().sort((x,y)=>x-y);return b[Math.floor(b.length/2)]||0};
const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const sensitivity={low:1.28,normal:1,high:.76};

// One evaluation for both the live detector and the optional local explanation.
// Only the decision is reported. No waveform or general sound labels are logged.
export function soundDecision(cfg,scale,elapsed,scores,rms){
 const labels=['throat','cough','sniff'];
 const values=[scores['Throat clearing'],scores.Cough,scores.Sniff];
 // Keep the original detector's tie order.
 const winner=[2,1,0].reduce((a,b)=>(values[b]||0)>(values[a]||0)?b:a);
 const label=labels[winner],best=values[winner]||0;
 const voice=Math.max(scores.Speech||0,scores.Conversation||0,scores.Music||0,scores['Child speech, kid speaking']||0);
 const competing=Math.max(voice,scores.Sneeze||0,scores.Laughter||0,scores['Crying, sobbing']||0,
   scores.Gasp||0,scores.Sigh||0,scores.Snoring||0,scores.Groan||0,scores['Chuckle, chortle']||0);
 const minimum={cough:.33,throat:.19,sniff:.10}[label]*scale;
 const reason=!cfg.sound?'off':rms<.004*scale?'quiet':elapsed<1200?'cool':
   cfg.allowCough===false&&label==='cough'?'disabled':best<minimum?'score':
   best<=competing*1.07?'compete':best<=(scores.Breathing||0)*(label==='sniff'?.52:1.1)?'breath':
   (scores.Laughter||0)>.13&&best<.75?'laugh':'pass';
 return {label:best?label:'none',reason,scores:values.map(v=>Number.isFinite(v)?Math.round(v*1000):-1)}
}

export function faceValues(result,ratio=4/3){
 const pts=result?.faceLandmarks?.[0], b=result?.faceBlendshapes?.[0]?.categories;
 if(!pts||!b)return null;
 const m=Object.fromEntries(b.map(x=>[x.categoryName,x.score]));
 const mat=result.facialTransformationMatrixes?.[0]?.data;
 if(!mat || mat.length!==16)return null;
 const yaw=Math.atan2(mat[8],Math.hypot(mat[9],mat[10]))*180/Math.PI;
 const pitch=Math.atan2(-mat[9],mat[10])*180/Math.PI;
 if(!Number.isFinite(pitch)||!Number.isFinite(yaw)||Math.abs(yaw)>55||Math.abs(pitch)>52||
    !pts[33]||!pts[263]||!(dist(pts[33],pts[263])>=.047)||!(ratio>0&&Number.isFinite(ratio)))return null;
 const span=(i,j)=>pts[i]&&pts[j]?Math.hypot((pts[i].x-pts[j].x)*ratio,pts[i].y-pts[j].y):NaN;
 const iris=(i,a,b)=>span(a,b)>.012?(pts[i]?.y-(pts[a].y+pts[b].y)/2)/span(a,b):NaN;
 const roll=Math.atan2(pts[263].y-pts[33].y,(pts[263].x-pts[33].x)*ratio)*180/Math.PI;
 return {l:m.eyeBlinkLeft||0,r:m.eyeBlinkRight||0,
   nose:Math.max(m.noseSneerLeft||0,m.noseSneerRight||0),
   upper:Math.max(m.mouthUpperUpLeft||0,m.mouthUpperUpRight||0),
   squint:Math.max(m.eyeSquintLeft||0,m.eyeSquintRight||0),brow:m.browInnerUp||0,
   jaw:m.jawOpen||0,smile:Math.max(m.mouthSmileLeft||0,m.mouthSmileRight||0),
   roll,yaw,pitch,gap:span(61,291)>.025?span(13,14)/span(61,291):NaN,
   irisA:iris(468,33,133),irisB:iris(473,263,362),
   up:Math.min(m.eyeLookUpLeft,m.eyeLookUpRight),down:Math.max(m.eyeLookDownLeft,m.eyeLookDownRight)};
}

export function shoulderValues(result,ratio=4/3){
 const p=result?.landmarks?.[0];
 if(!p||!Number.isFinite(ratio)||[7,8,11,12].some(i=>!p[i]||![p[i].x,p[i].y,p[i].visibility].every(Number.isFinite)||
    p[i].visibility<.52||p[i].x<.01||p[i].x>.99||p[i].y<.015||p[i].y>.998))return null;
 const width=Math.abs(p[11].x-p[12].x)*ratio;
 if(width<.15||width>1.25)return null;
 return {a:(p[11].y-p[7].y)/width,b:(p[12].y-p[8].y)/width,
         ya:p[11].y/width,yb:p[12].y/width,ear:(p[7].y+p[8].y)*.5/width,w:width};
}

/* A deviation must rise quickly and return. Slow turns or leaning become a new resting position. */
class Pulse {
 constructor(){this.start=null;this.recent=[];this.sleep=0}
 next(t,x,threshold,min,max,positiveOnly=false){
  if(!Number.isFinite(x))return null;
  if(this.last&&t-this.last>360){this.start=null;this.recent=[]}
  this.last=t;
  const mag=positiveOnly?Math.max(0,x):Math.abs(x);
  this.recent=this.recent.filter(p=>t-p.t<390);this.recent.push({t,mag});
  if(!this.start){
   if(t>=this.sleep&&mag>threshold&&this.recent.some(p=>p.mag<threshold*.50&&t-p.t<=320))
    this.start={t,peak:t,mag,frames:1,threshold};
   return null;
  }
  const s=this.start;
  if(mag>s.mag){s.peak=t;s.mag=mag}
  if(mag>s.threshold*.68)s.frames++;
  if(t-s.t>max){this.start=null;this.sleep=t+360;return null}
  if(mag<s.threshold*.48){
   this.start=null;this.sleep=t+190;
   if(t-s.t>=min&&s.frames>=2)return s;
  }
  return null;
 }
}

// Each signal must persist across sampled frames. Mark while visible, before
// a rapid turn can hide the return. Latch until a genuine relaxation, so a
// held expression or blink does not produce a stream of duplicate marks.
class Sustained {
 constructor(){this.last=this.neutral=-Infinity;this.fired=false;this.release=null}
 next(t,score,relaxed,minimum,distinct=true){
  if(t<=this.last)return null;
  if(t-this.last>160)this.missing()
  // Missing observations cannot prove that a held action ended. Only
  // unlock on a visible return, or when the whole face tracker resets.
  this.last=t;
  if(relaxed)this.neutral=t;
  if(this.fired){
   if(!relaxed)this.release=null;
   else if(t-(this.release??=t)>=110){
    if(this.live&&this.live.valid)this.live.finish?.(Math.max(1,Math.round(this.release-this.live.start)));
    this.live=null;this.fired=false;this.release=null
   }
   return null
  }
  // A fixed resting gaze can sit just above the threshold. For borderline
  // signals we need a recent, observed transition. Clear expressions can
  // still start mid-action after re-entry or when the face is reacquired.
  if(!(score>=1)||(!this.rise&&!distinct&&t-this.neutral>1100)){
   this.rise=null;return null
  }
  const s=this.rise??={start:t,peak:t,power:score,frames:0};
  if(score>s.power){s.peak=t;s.power=score}
  if(++s.frames<3||t-s.start<minimum)return null;
  this.rise=null;this.fired=true;
  this.live={start:s.start,valid:s.start-this.neutral<=1100};
  return s.peak
 }
 missing(){this.rise=this.release=this.live=null;this.neutral=-Infinity}
}
export const canTrackExpressions=v=>!!v&&Math.abs(v.roll)<25&&Math.abs(v.pitch)<29&&Math.abs(v.yaw)<32;
export class Expressions{
 constructor(){this.eyes=new Sustained();this.mouth=new Sustained()}
 next(t,v,scale=1){
  const hits=[];
  if(!canTrackExpressions(v)){
   this.eyes.missing();this.mouth.missing();return hits
  }
  // Combine the weaker of the two upward scores with the less elevated
  // iris. An eye closure or an extreme landmark jump supplies no evidence.
  const q=1+(scale-1)*.65;
  const lift=-Math.max(v.irisA,v.irisB);
  if(Math.max(v.l,v.r)<.42&&Math.abs(v.irisA-v.irisB)<.079&&
      Math.min(v.irisA,v.irisB)>-.26&&Number.isFinite(v.up+v.down)){
   const power=Math.min(lift/(.072*q),v.up/(.028*q),(.50-v.down)/(.215*q));
   const peak=this.eyes.next(t,power,lift<.055||v.down>.39||v.up<.015,110*q,
     lift>=.086&&v.up>=.045&&v.down<=.24);
   if(peak!==null)hits.push({label:'lookUp',reason:'双眼视线同时上移并短暂停留',peak,spanWatch:this.eyes.live})
  }else if(Math.min(v.l,v.r)>.48&&v.down>.42&&v.up<.015){
   // Closing the eyes while the gaze returns can hide the neutral frames
   // between two distinct movements. It can release but never start one.
   this.eyes.next(t,0,true,0)
  }else this.eyes.missing();
  // Jaw opening alone also occurs while speaking. Require a corresponding
  // physical lip gap, and sustain weaker openings for longer.
  if(Number.isFinite(v.gap)&&v.gap>=0&&v.gap<1.25&&v.smile<.54){
   const strong=Math.min(v.jaw/(.29*q),v.gap/(.25*q));
   const soft=Math.min(v.jaw/(.20*q),v.gap/(.27*q));
   const peak=this.mouth.next(t,Math.max(strong,soft),v.jaw<.145||v.gap<.16,strong>=1?120*q:340*q,
     v.jaw>=.36&&v.gap>=.29);
   if(peak!==null)hits.push({label:'mouth',reason:'下颌打开，双唇间距连续多帧增大',peak,spanWatch:this.mouth.live})
  }else this.mouth.missing();
  return hits
 }
}
export class Detector{
 constructor(settings){
  this.cfg={face:true,body:true,sound:true,sensitivity:'normal',...settings};
  this.scale=sensitivity[this.cfg.sensitivity]||1;
  this.reset();
 }
 reset(){
  this.resetFace();this.resetBody();this.audioLast=-Infinity;
 }
 resetFace(){
  this.faceReady=false;this.fs=[];this.base=null;this.blinks=[];this.closed=null;this.ft=0;
  this.expressions=new Expressions();this.expressionReady=false;this.detailFrames=0;
  this.shortBlink=null;this.nosePeak=-Infinity;
  this.ax={nose:new Pulse(),nod:new Pulse(),shake:new Pulse()};
 }
 resetBody(){this.bodyReady=false;this.bs=[];this.neutral=null;this.bt=0;this.lift=new Pulse()}
 warm(samples,t,v,min){
  samples.push({t,...v});
  if(t-samples[0].t<2700||samples.length<min)return null;
  return Object.fromEntries(Object.keys(v).map(k=>[k,median(samples.map(s=>s[k]))]))
 }
 face(t,v){
  return this.faceMany(t,v)[0]||null
 }
 faceMany(t,v,inView=false){
  const gap=this.ft?t-this.ft:0;
  if(gap>(inView&&this.faceReady?4000:490))this.resetFace();
  const hits=this.cfg.face?this.expressions.next(t,v,this.scale):[];
  if(gap>490||!v){
   // A recent neutral baseline may survive a tracked torso. Never infer a
   // blink, head return or nose recovery across the missed observation.
   if(this.ft){
    this.shortBlink=this.closed=null;this.nosePeak=-Infinity;this.blinks=[];
    this.ax={nose:new Pulse(),nod:new Pulse(),shake:new Pulse()}
   }
   if(!v){
    this.detailFrames=0;this.expressionReady=false;
    return hits
   }
  }
  if(!canTrackExpressions(v))this.detailFrames=0;
  this.expressionReady=this.cfg.face&&canTrackExpressions(v)&&++this.detailFrames>=3&&Number.isFinite(v.gap);
  const dt=this.ft?t-this.ft:50;this.ft=t;
  if(!this.base){
   const {pitch,yaw,nose,upper,l,r}=v;
   this.base=this.warm(this.fs,t,{pitch,yaw,nose,upper,l,r},12);
   if(!this.base)return hits;
   // Feed the last actual calibration frame to the pulse detectors. Otherwise
   // a move starting on the very next frame has no observed lead-in.
   this.faceReady=true;this.fs=[];
  }
  const b=this.base, f=this.scale;
  const dx=v.yaw-b.yaw,dy=v.pitch-b.pitch;
  const horizontal=this.ax.shake.next(t,dx,13*f,70,760);
  const vertical=this.ax.nod.next(t,dy,10*f,70,760);
  const u=clamp(dt/1450,.008,.22);
  for(const k of ['pitch','yaw','nose','upper','l','r']){
    const delta=v[k]-b[k];
    const limit=(k==='pitch'||k==='yaw')?4:.11;
    b[k]+=u*clamp(delta,-limit,limit)
  }
  if(this.cfg.body&&horizontal)hits.push({label:'shake',reason:'头部快速转动后回到原位',peak:horizontal.peak,spanMs:Math.round(t-horizontal.t)});
  if(this.cfg.body&&vertical)hits.push({label:'nod',reason:'头部短时上下移动后回到原位',peak:vertical.peak,spanMs:Math.round(t-vertical.t)});
  if(!this.cfg.face)return hits;
  if(Math.abs(dx)>18||Math.abs(dy)>16){
   this.closed=this.shortBlink=null;this.nosePeak=-Infinity;this.blinks=[];this.ax.nose=new Pulse();return hits
  }
  const noseStrength=Math.max(0,v.nose-b.nose,.59*(v.upper-b.upper));
  const nose=this.ax.nose.next(t,v.jaw<.20&&v.smile<.42?noseStrength:0,.135*f,64,1000,true);
  if(nose){
   this.nosePeak=nose.peak;
   hits.push({label:'nose',reason:'鼻翼或上唇附近出现短时变化',peak:nose.peak,spanMs:Math.round(t-nose.t)})
  }
  const blink=this.checkEyes(t,v,b,f);
  if(blink){hits.push(blink);this.shortBlink=null}
  // A short blink needs its own observed closure and a nearby nose movement.
  // Never add a blink merely because a sound or a nose candidate was detected.
  if(this.shortBlink&&t-this.shortBlink.peak>1050)this.shortBlink=null;
  if(this.shortBlink&&Math.abs(this.shortBlink.peak-this.nosePeak)<=350){
   hits.push({label:'eyes',reason:'皱鼻附近还观察到一次短暂双眼闭合',peak:this.shortBlink.peak,spanMs:this.shortBlink.spanMs});
   this.shortBlink=null;this.blinks=[]
  }
  return hits
 }
 checkEyes(t,v,b,f){
  const both=Math.min(v.l,v.r),top=Math.max(v.l,v.r);
  const level=clamp(.67+(f-1)*.35+.20*Math.max(b.l,b.r),.55,.92);
  if(!this.closed&&top>level){
   this.closed={t,peak:t,score:top,both:both>.49,frames:1};
  }else if(this.closed){
   const z=this.closed;
   if(top>z.score){z.peak=t;z.score=top}
   if(both>.49)z.both=true;
   if(top>.55)z.frames++;
   if(top<level*.55){
    this.closed=null;
    const duration=t-z.t;
    if(duration<32||duration>1100)return null;
    this.blinks=this.blinks.filter(x=>t-x.t<1750/f);
    if(!this.blinks.length||t-this.blinks.at(-1).t>105)this.blinks.push({t,peak:z.peak,start:z.t});
    z.spanMs=Math.round(duration);
    const long=duration>=220*f&&z.frames>=2;
    const one=!z.both&&duration>=105*f&&z.frames>=2&&z.score>.79;
    const clustered=this.blinks.length>=(this.cfg.sensitivity==='high'?2:3);
    if(long||one||clustered){
     const spanMs=long||one?z.spanMs:Math.round(t-this.blinks[0].start);
     this.blinks=[];
     return {label:'eyes',reason:long?'一次较长的闭眼动作':one?'一侧眼睛短暂闭合':'短时间内出现连续眨眼',peak:z.peak,spanMs}
    }
    if(z.both&&z.score>=.79&&z.frames>=2&&duration>=64*f)this.shortBlink=z;
   }
  }
  return null;
 }
 shoulders(t,v){
  if(!this.cfg.body)return null;
  if((this.bt&&t-this.bt>620)||!v){
   if(this.bt&&t-this.bt>620)this.resetBody();
   if(!v){if(this.bt)this.lift=new Pulse();return null}
  }
  const dt=this.bt?t-this.bt:90;this.bt=t;
  if(!this.neutral){
   this.neutral=this.warm(this.bs,t,v,8);
   if(!this.neutral)return null;
   this.bodyReady=true;this.bs=[];
  }
  const b=this.neutral;
  // Ear-to-shoulder distance plus actual upward travel helps reject simple nodding.
  const moveA=Math.min(b.a-v.a,(b.ya*b.w-v.ya*v.w)/b.w*1.5);
  const moveB=Math.min(b.b-v.b,(b.yb*b.w-v.yb*v.w)/b.w*1.5);
  const value=Math.abs(v.w/b.w-1)<.19?Math.max(moveA,moveB):0;
  const s=this.lift.next(t,value,.075*this.scale,88,980,true);
  for(const k of Object.keys(v))b[k]+=clamp(dt/1650,.01,.2)*clamp(v[k]-b[k],-.09,.09);
  return s?{label:'shoulder',reason:'肩膀短时抬高又放下',peak:s.peak,spanMs:Math.round(t-s.t)}:null;
 }
 audio(t,scores,rms){
  this.soundResult=soundDecision(this.cfg,this.scale,t-this.audioLast,scores,rms);
  if(this.soundResult.reason!=='pass')return null;
  this.audioLast=t;
  return {label:this.soundResult.label,reason:'本机声音模型听到相似的声音',peak:t-400}
 }
}
