// Read-only, on-demand analysis of existing recordings. Never open a
// sensor or send frames to a provider. The caller owns cancellation.
import {videoSamples} from './clip.mjs';
import {Detector,faceValues,canTrackExpressions} from './detector.mjs';
import {faceInView} from './presence.mjs';
import {newFaceModel} from './sensors.mjs';
import {asGroup,fits,mergeInto} from './pairing.mjs';
import {repeatDelay} from './rhythm.mjs';

const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
export class TrackingGaps{
 constructor(){this.gaps=[];this.last=null;this.since=null}
 observe(t,ok){
  if(this.last!==null&&(t-this.last>250||t<=this.last))this.finish();
  if(ok)this.finish(t);
  else this.since??=t;
  this.last=t
 }
 finish(end=this.last){
  if(this.since!==null&&end-this.since>=500)this.gaps.push({start:this.since,end});
  this.since=this.last=null
 }
}
export class ScanGroups{
 constructor(sensitivity){
  this.detector=new Detector({face:true,body:false,sound:false,sensitivity});
  this.tracking=new TrackingGaps();this.groups=[];this.frames=0;this.faces=0;this.break()
 }
 break(){this.tracking.finish();this.detector.reset();this.last={};this.recent=null;this.minTime=null;this.prev=null}
 observe(t,v){
  if(this.prev&&t-this.prev>250)this.break();
  this.minTime??=t;this.prev=t;
  const ok=canTrackExpressions(v);
  this.tracking.observe(t,ok);
  this.frames++;if(ok)this.faces++;else this.recent=null;
  for(const hit of this.detector.faceMany(t,v,true)){
   if(!['lookUp','mouth'].includes(hit.label)||t-this.last[hit.label]<repeatDelay(hit.label))continue;
   this.last[hit.label]=t;
   const e={...hit,stamp:t};
   if(fits(this.recent,e))mergeInto(this.recent,e);
   else{this.recent=asGroup(e);this.recent.segmentStart=this.minTime;this.groups.push(this.recent)}
  }
 }
 additional(cues){
  const prior=cues.filter(c=>['auto','dismissed'].includes(c.kind)).sort((a,b)=>a.stamp-b.stamp);
  const matches=[],seen=new Set(),taken=new Set();
  let j=0;
  for(const [i,g] of this.groups.entries()){
   while(j<prior.length&&prior[j].stamp<g.low-5300)j++;
   for(let k=j;k<prior.length&&prior[k].stamp<=g.lastAt+700;k++){
    const c=prior[k];
    if((c.trigger??c.stamp)<g.segmentStart-100)continue;
    const next=this.groups[i+1];
    if(next?.segmentStart>g.lastAt&&c.stamp>=next.segmentStart)continue;
    for(const label of c.labels){
     const peak=g.peaksByLabel[label];
     if(peak>=c.stamp-680&&peak<=(c.trigger??c.stamp)+680)
      matches.push({distance:Math.abs(peak-c.stamp),a:i+label,b:k+label})
    }
   }
  }
  for(const {a,b} of matches.sort((x,y)=>x.distance-y.distance)){
   if(seen.has(a)||taken.has(b))continue;
   seen.add(a);taken.add(b)
  }
  return this.groups.flatMap((g,i)=>{
   const labels=g.labels.filter(label=>!seen.has(i+label));
   if(!labels.length)return [];
   return [{type:'scan',key:'scan-'+i,stamp:Math.min(...labels.map(k=>g.peaksByLabel[k])),trigger:g.lastAt,labels}]
  })
 }
}

export async function decode(bytes,part,signal,visit,rest=0){
 const blocks=videoSamples(bytes);
 if(!blocks[0]?.key)throw Error('no video');
 let error=null,frames=0;
 const decoder=new VideoDecoder({
  error:e=>{error=e},
  output:frame=>{
   try{
    if(error||signal.aborted)return;
    const ms=Math.round(frame.timestamp/1000);
    if(ms>=0&&ms<part.end-part.start){visit(frame,ms);frames++}
   }catch(e){error=e}finally{frame.close()}
  }
 });
 try{
  decoder.configure({codec:'vp8',hardwareAcceleration:'prefer-software'});
  for(let i=0;i<blocks.length;i++){
   signal.throwIfAborted();
   if(error)throw error;
   const b=blocks[i];
   decoder.decode(new EncodedVideoChunk({timestamp:b.ms*1000,type:b.key?'key':'delta',data:b.payload}));
   // Keep a bounded set of frames queued and let the UI handle cancel,
   // closing the dialog or switching recordings while inference runs.
   if(i%3===2||decoder.decodeQueueSize>=4){
    do{await tick();signal.throwIfAborted()}while(!error&&decoder.decodeQueueSize>=4)
    if(rest)await new Promise(resolve=>setTimeout(resolve,rest))
   }
  }
  await decoder.flush();
  signal.throwIfAborted();
  if(error||!frames)throw error||Error('empty')
 }finally{if(decoder.state!=='closed')decoder.close()}
}

export async function scanRecording({parts,info,cues},read,signal,progress){
 if(typeof VideoDecoder==='undefined'||typeof EncodedVideoChunk==='undefined')
  throw Error('本机浏览器暂不支持逐帧分析。仍可正常回看。');
 signal.throwIfAborted();
 const model=await newFaceModel().catch(()=>{throw Error('面部模型启动失败。请关闭回看后重试。')});
 const scan=new ScanGroups(info.config?.split('-')[0]);
 const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{alpha:false});
 let previous=null,last=-1,done=0,skipped=0,lastChange=-1;
 function update(ms){
  const n=Math.min(100,Math.floor(100*ms/Math.max(1,info.duration)));
  if(n!==lastChange){progress(n);lastChange=n}
 }
 try{
  for(const [i,p] of parts.entries()){
   signal.throwIfAborted();
   if(previous?.reason!=='split'||p.start-previous.end>=250)scan.break();
   const count=scan.groups.length,frames=scan.frames,faces=scan.faces;
   const tail=count&&structuredClone(scan.groups.at(-1));
   const gaps=scan.tracking.gaps.length,{since,last:prev}=scan.tracking;
   try{
    const blob=await read(i);
    signal.throwIfAborted();
    await decode(new Uint8Array(await blob.arrayBuffer()),p,signal,(frame,ms)=>{
     const stamp=p.start+ms,t=stamp-info.stamp;
     if(t<=last)return;
     last=t;
     const w=frame.displayWidth,h=frame.displayHeight;
     if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
     ctx.drawImage(frame,0,0);
     const face=model.detectForVideo(canvas,t);
     scan.observe(stamp,faceInView(face)?faceValues(face,w/h):null);
     update(done+ms)
    });
    previous=p
   }catch(e){
    signal.throwIfAborted();
    // An unreadable tail is not a negative observation. Report exclusions.
    skipped++;previous=null;scan.groups.length=count;scan.frames=frames;scan.faces=faces;
    if(count)scan.groups[count-1]=tail;
    scan.tracking.gaps.length=gaps;scan.tracking.since=since;scan.tracking.last=prev;scan.break()
   }
   done+=p.end-p.start;update(done)
  }
  if(!scan.frames)throw Error('没有可分析的画面。请确认本场录像能够播放。');
  scan.break();
  return {marks:scan.additional(cues),frames:scan.frames,faces:scan.faces,skipped,gaps:scan.tracking.gaps}
 }finally{canvas.width=canvas.height=0;model.close()}
}
