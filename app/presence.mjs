// Presence needs fresh camera evidence. No identity, audio or saved template.
export const wantsCamera=cfg=>!!(cfg.face||cfg.body||cfg.presenceOnly);
export const STALE_MS=500, ENTER_MS=1000, DROPOUT_MS=260;
export function faceInView(result){
 const p=result?.faceLandmarks?.[0];
 if(!p)return false;
 // A tilted face may be unsuitable for blink tracking but still in view.
 const left=p[33],right=p[263],nose=p[1];
 if(![left,right,nose].every(point=>point&&point.x>.005&&point.x<.995&&point.y>.005&&point.y<.995))return false;
 return Math.hypot(left.x-right.x,left.y-right.y)>=.047
}

// Stricter than "pose returned an array", less restrictive than a usable
// ear-to-shoulder measurement. A covered ear need not stop a recording.
export function upperBodyInView(result,ratio=4/3){
 const p=result?.landmarks?.[0];
 const inside=i=>p?.[i]?.visibility>=.72&&p[i].x>.005&&p[i].x<.995&&p[i].y>.005&&p[i].y<.995;
 if(!inside(11)||!inside(12)||!Number.isFinite(ratio))return false;
 const width=Math.hypot((p[11].x-p[12].x)*ratio,p[11].y-p[12].y);
 if(width<.15||width>1.35)return false;
 const mid=(p[11].x+p[12].x)/2,low=Math.max(p[11].y,p[12].y);
 return [0,2,5,7,8].filter(i=>inside(i)&&Math.abs(p[i].x-mid)*ratio<width*.75&&
   p[i].y<low+.08*width&&p[i].y>low-1.6*width).length>=2
}
export class Presence{
 constructor(tolerance=0){this.tolerance=tolerance;this.reset()}
 reset(){this.active=false;this.uncertain=false;this.frames=0;this.since=this.last=null}
 get expiry(){return this.last+(this.uncertain?this.tolerance:STALE_MS)}
 stale(now){return this.last===null||now<this.last||now>=this.expiry}
 sample(now,seen){
  if(!Number.isFinite(now)){this.reset();return false}
  if(!seen){
   // A miss never refreshes the last positive observation, starts the gate,
   // or buys another grace period. A frozen camera has a separate deadline.
   if(this.active&&now>=this.last&&now<this.last+this.tolerance){
    this.uncertain=true;return true
   }
   this.reset();return false
  }
  if(this.stale(now))this.reset();
  this.uncertain=false;
  if(this.last===now)return this.active;
  if(!this.frames)this.since=now;
  this.last=now;this.frames++;
  if(this.frames>=5&&now>=this.since+ENTER_MS)this.active=true;
  return this.active
 }
}
