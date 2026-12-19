// Additional paths for local review. None of these observations alone is a diagnosis.
// A brief bilateral squeeze has separate weights. It can add a candidate only
// after held-out validation and can never suppress a standard eye event.
const finite=Number.isFinite;
const mid=xs=>xs.slice().sort((a,b)=>a-b)[Math.floor(xs.length/2)];
const feature=xs=>xs.map(v=>Math.round(Math.max(-3,Math.min(3,v))*1000)/1000);

export class EyeBurst{
 constructor(){this.history=[];this.lock=-Infinity;this.last=-Infinity;this.pulse=null}
 next(t,f,primary=false){
  if(!finite(t)||t<=this.last||t-this.last>130){this.history=[];this.pulse=null}
  this.last=t;
  if(!f||![f.l,f.r,f.squint,f.yaw,f.pitch,f.roll,f.smile,f.jaw].every(finite)||
     Math.abs(f.pitch)>=24||Math.abs(f.yaw)>=28||Math.abs(f.roll)>=22){
   this.history=[];this.pulse=null;return null
  }
  const lo=Math.min(f.l,f.r),hi=Math.max(f.l,f.r);
  this.history=this.history.filter(r=>t-r.t<=590);
  const reference=this.history.filter(r=>t-r.t>=145);
  this.history.push({t,lo,hi,q:f.squint,y:f.yaw,p:f.pitch});
  if(primary)this.lock=t+900;
  if(t<this.lock||hi<.51||lo<.40||f.squint<.36||f.smile>.48){
   this.pulse=null;return null
  }
  if(!this.pulse){
   if(reference.length<3||reference.at(-1).t-reference[0].t<85)return null;
   const center=k=>mid(reference.map(r=>r[k]));
   const base={lo:center('lo'),hi:center('hi'),q:center('q'),y:center('y'),p:center('p')};
   if(base.hi>.43||lo-base.lo<.15||hi-base.hi<.16||f.squint-base.q<.105)return null;
   this.pulse={start:t,base,n:0,top:0,low:0,squint:0}
  }
  const s=this.pulse,b=s.base;
  if(t-s.start>180||Math.abs(f.yaw-b.y)>8||Math.abs(f.pitch-b.p)>9){
   this.pulse=null;return null
  }
  s.n++;s.top=Math.max(s.top,hi);s.low=Math.max(s.low,lo);s.squint=Math.max(s.squint,f.squint);
  if(s.n<2||t-s.start<40||s.low<.49||s.top<.58||s.squint<.43)return null;
  this.pulse=null;this.lock=t+900;
  return {label:'eyes',route:'squeeze',stamp:s.start,at:t,x:feature([
    s.low,s.top,s.top-s.low,s.squint,(s.low-b.lo)*2,(s.top-b.hi)*2,(s.squint-b.q)*2,
    (t-s.start)/100,f.jaw,f.smile,(f.yaw-b.y)/8,(f.pitch-b.p)/9
  ])}
 }
}

// A local search index for brief, bright sounds, independent of the two-second
// stream. Low-level hits are neither inferred vocal tics nor training labels.
// Keep the original voice and video together in their existing sealed part.
export function shortSounds(rows){
 const clips=[];let block=[];
 function end(){
  if(block.length>=2&&block.length<=30){
   const start=block[0][0]-64,stop=block.at(-1)[0];
   const voice=Math.max(...block.map(r=>r[5])),other=Math.max(...block.map(r=>r[6]));
   const hz=block.map(r=>r[2]);
   const varied=Math.max(...hz)-Math.min(...hz)>.06;
   if((voice>=.10&&voice>other||varied&&other<.27&&block.length>=3)&&
     stop-start<2000&&(!clips.length||start-clips.at(-1).end>480))clips.push({start,end:stop})
  }
  block=[]
 }
 // Edge-truncated runs might be part of a long call. Require a visible end
 // and a preceding negative measurement in this same recording segment.
 let armed=false,last=null;
 for(const row of rows){
  const dt=row[0]-last;
  if(last!==null&&(dt<=0||row.length>1&&block.length&&(dt<46||dt>82))){
   block=[];armed=false
  }
  if(row.length===1){
   if(armed&&block.length&&dt>=46&&dt<=82)end();
   block=[];armed=true
  }else if(armed)block.push(row);
  last=row[0]
 }
 return clips
}
