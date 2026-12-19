import {names} from './detector.mjs';
import {groupIndex,kinds} from './rhythm.mjs';

// Upper bound on trigger span AND estimated peak span. Anchored to first
// trigger, so a chain of unrelated nearby events cannot keep a group open.
export const JOIN_MS=1200;
export const SUGGEST_MS=3000;
export const preferred=['eyes','nose','throat'];
export const displayOrder=[...preferred,'lookUp','mouth','shoulder','nod','shake','sniff','cough','other'];
export const isAudio=k=>['throat','cough','sniff','shriek'].includes(k);
export const labelsOf=e=>e.labels?.length?e.labels:[e.label];
export const moodsOf=e=>e.moods?.length?e.moods:e.mood?[e.mood]:[];
export const caption=labels=>displayOrder.filter(k=>labels.includes(k)).map(k=>names[k]).join(' ＋ ');
export const visibleLabel=k=>({eyes:'眨眼 / 挤眼',shake:'转头'}[k]||names[k]);
const onset=e=>Number.isFinite(e.peak)?e.peak:e.stamp;

export function asGroup(e){
 return {...e,spans:e.spanMs?{[e.label]:e.spanMs}:{},labels:[e.label],low:onset(e),high:onset(e),lastAt:e.stamp,peaksByLabel:{[e.label]:onset(e)},alternate:null}
}
// Keep the explicit review available. Don't extend a group across a reported
// interruption to a sensor that supplied one of its labels.
export function checkSignals(g,ready){
 if(g&&!g.sealed&&g.labels.some(label=>!ready[groupIndex[kinds.indexOf(label)]]))g.sealed=true
}
// A manual mark always stops acquisition immediately. Copy only nearby labels,
// never the stills / sound, and retain the same tally reference if one exists.
export function nearbySuggestion(g,stamp){
 if(!g||g.sealed||g.ref?.removed||!Number.isFinite(g.lastAt)||stamp<g.lastAt||stamp-g.lastAt>SUGGEST_MS)return null;
 if(new Date(g.stamp).toDateString()!==new Date(stamp).toDateString())return null;
 return {label:g.label,labels:[...g.labels],stamp,suggested:true,ref:g.ref,tracker:g.tracker}
}
export function fits(g,e){
 if(!g||g.sealed||e.stamp<g.lastAt||e.stamp-g.stamp>JOIN_MS||g.labels.includes(e.label))return false;
 if(isAudio(e.label)&&g.labels.some(isAudio))return false;
 // An isolated mouth opening can be followed by a different paired
 // movement. Match the two facial peaks more tightly than sound windows.
 const partner=e.label==='mouth'?'lookUp':e.label==='lookUp'?'mouth':null;
 if(partner&&g.labels.includes(partner)&&Math.abs(onset(e)-g.peaksByLabel[partner])>680)return false;
 return Math.max(g.high,onset(e))-Math.min(g.low,onset(e))<=JOIN_MS
}
// Pick from the actual frames of both detections. Keep only three JPEGs in
// chronological order even when the motion peaks were reported in reverse.
function combineImages(a,b){
 if(![a,b].every(x=>x?.mode==='image'&&x.media?.length&&x.frameTimes?.length===x.media.length&&
   x.frameTimes.every(Number.isFinite)&&Number.isFinite(x.peak)))return;
 const frames=new Map();
 for(const x of [a,b])x.frameTimes.forEach((t,i)=>frames.set(t,x.media[i]));
 const times=[...frames.keys()].sort((x,y)=>x-y);
 const peaks=[...(a.peaks||[a.peak]),b.peak].sort((x,y)=>x-y);
 const closest=t=>times.reduce((x,y)=>Math.abs(x-t)<=Math.abs(y-t)?x:y);
 const keyframes=[...new Set(peaks.map(closest))];
 const selected=new Set([keyframes[0],keyframes.at(-1)]);
 if(keyframes.length>2){
  const mid=(keyframes[0]+keyframes.at(-1))/2;
  selected.add(keyframes.slice(1,-1).reduce((x,y)=>Math.abs(x-mid)<=Math.abs(y-mid)?x:y))
 }
 // Two separate peaks get a neutral lead-in. For a single common peak retain
 // the original before/peak/after sequence.
 for(const t of [times[0],times.at(-1),...times])if(selected.size<3)selected.add(t);
 a.peaks=peaks;a.frameTimes=[...selected].sort((x,y)=>x-y);
 a.offsets=a.frameTimes.map(t=>Math.round(t-a.frameTimes[0]));
 a.media.splice(0,a.media.length,...a.frameTimes.map(t=>frames.get(t)));
}
export function mergeInto(g,e){
 if(!fits(g,e))return false;
 g.low=Math.min(g.low,onset(e));g.high=Math.max(g.high,onset(e));
 g.lastAt=e.stamp;g.labels.push(e.label);
 if(e.spanMs)(g.spans??={})[e.label]=e.spanMs;
 delete g.spanMs;
 g.peaksByLabel[e.label]=onset(e);
 if(e.mode!==g.mode&&!g.alternate)g.alternate=e;
 else{
  const image=g.mode==='image'?g:g.alternate;
  if(e.mode==='image')combineImages(image,e);
  if(g.media!==e.media&&g.alternate?.media!==e.media)e.media?.splice(0)
 }
 g.reason='金点标出约 1.2 秒内的自动提示。可补选或取消。';
 return true
}
export function dropMedia(e){
 for(const item of [e,e?.alternate])if(item?.teaching){
  item.teaching.samples.fill(0);item.teaching.windows.splice(0);delete item.teaching
 }
 e?.media?.splice(0);e?.alternate?.media?.splice(0);
 if(e)e.alternate=null
}

// Single-confirm mode waits one small bounded interval for the other sensor.
// No persistence, no extension of the deadline when another label arrives.
export class Gather{
 constructor(emit){this.emit=emit;this.pending=null}
 hit(event){
  if(this.pending){
   if(!mergeInto(this.pending,event))dropMedia(event);
   return
  }
  this.pending=asGroup(event);
  this.timer=setTimeout(()=>this.finish(),JOIN_MS)
 }
 finish(){
  clearTimeout(this.timer);
  const group=this.pending;this.pending=null;
  if(group)this.emit(group)
 }
 cancel(){
  clearTimeout(this.timer);dropMedia(this.pending);this.pending=null
 }
}
