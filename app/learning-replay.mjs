// Off-screen pass over already-finalized local WebM parts. No permissions,
// microphone, network provider, notification, player or sensor in this path.
import {Flow,LargeMotion} from './flow.mjs';
import {getModels,scoreAudio,audioBlockSize,audioWindow} from './sensors.mjs';
import {Detector,faceValues,canTrackExpressions,shoulderValues} from './detector.mjs';
import {faceInView} from './presence.mjs';
import {decode,TrackingGaps} from './scan.mjs';
import {FaceChange,SignalLog,visualContext,voiceSignal} from './long-events.mjs';
import {shortSounds} from './calibration.mjs';
import {audioSamples} from './clip.mjs';
import {Onset,readyFor,soundEligible,matchOnset} from './onset.mjs';
const delay=ms=>new Promise(done=>setTimeout(done,ms));
let session=null;
const replayModels={};

// Split boundaries share a clock only for successive, non-overlapping parts
// of the same take. A seek to an older recording needs a fresh VIDEO tracker.
export function continuesReplay(previous,info,part){
 if(!previous||previous.id!==info.id||previous.config!==info.config||previous.audio!==info.audio)return false;
 const p=previous.part,gap=part.start-p.end;
 return p.part===part.part-1&&p.reason==='split'&&gap>=0&&gap<250
}

// Keep only complete, contiguous blocks. The block timestamp is its end,
// never the start of the decoder packet that happened to contain it.
export class ReplayAudio{
 constructor(part,handle,signals,flow){
  this.part=part;this.handle=handle;this.signals=signals;this.flow=flow;
  this.ring=new Float32Array(15600);this.block=new Float32Array(audioBlockSize);
  this.blocks=0;this.previous=this.lastStamp=null;this.reset();
  // A standalone WebM has no pre-roll for its classifier, even if the
  // preceding minute had a class score within the usual 470 ms lifetime.
  flow.audioGap(part.start)
 }
 reset(){
  this.n=this.count=this.since=0;this.scores={};
  this.ring.fill(0);this.block.fill(0)
 }
 packet(stamp,rate,channel){
  const factor=rate/16000;
  if(!(factor>=1&&Number.isInteger(factor))||channel.length%factor||!Number.isFinite(stamp))throw Error('rate');
  if(stamp<this.part.start||stamp>=this.part.end||this.lastStamp!==null&&stamp<=this.lastStamp)return;
  if(this.previous!==null){
   const gap=stamp-this.previous;
   if(gap< -18)return; // duplicated or out-of-order packet
   if(gap>18){
    this.reset();this.flow.audioGap(stamp);
    this.signals.sample('shriek',stamp,null)
   }
  }
  this.lastStamp=stamp;
  // A little packet overlap or rounding is possible. Never let a block
  // get dated before samples we already consumed in the previous packet.
  if(this.previous!==null)stamp=Math.max(stamp,this.previous);
  this.previous=stamp+channel.length*1000/rate;
  for(let i=0;i<channel.length;i+=factor){
   let sample=0;
   for(let j=0;j<factor;j++)sample+=channel[i+j];
   this.block[this.n++]=sample/factor;
   if(this.n!==audioBlockSize)continue;
   this.n=0;
   const end=Math.ceil(stamp+(i/factor+1)/16);
   if(end>this.part.end)return;
   if(end<this.part.start+64)continue;
   const sharp=voiceSignal(this.block,this.scores);
   this.signals.sample('shriek',end,sharp);this.flow.block(end,this.block,sharp);
   this.blocks++;
   const window=audioWindow(this,this.block);
   if(!window)continue;
   const {slice,rms}=window;
   this.scores=rms>=.0028?this.handle(end,slice,rms):{};
   this.flow.scores(end,this.scores)
  }
 }
}

// Decode only the audio already present. Recreate the 975 ms classifier
// window every 384 ms. A missing audio track never creates a negative.
async function analyzeSound(bytes,part,handle,rest,signals,flow){
 const packets=audioSamples(bytes);
 if(!packets.length||typeof AudioDecoder==='undefined')return false;
 let error=null;
 const audio=new ReplayAudio(part,handle,signals,flow);
 const decoder=new AudioDecoder({
  error:e=>{error=e},
  output:frame=>{
   try{
    if(error)return;
    const channel=new Float32Array(frame.numberOfFrames);
    frame.copyTo(channel,{planeIndex:0,format:'f32-planar'});
    audio.packet(part.start+frame.timestamp/1000,frame.sampleRate,channel)
   }catch(e){error=e}finally{frame.close()}
  }
 });
 try{
  decoder.configure({codec:'opus',sampleRate:48000,numberOfChannels:1});
  for(const [i,b] of packets.entries()){
   if(error)throw error;
   decoder.decode(new EncodedAudioChunk({timestamp:b.ms*1000,type:'key',data:b.payload}));
   if(i%30===29||decoder.decodeQueueSize>48)await delay(rest||1)
  }
  await decoder.flush();
  return !error&&audio.blocks>0
 }finally{if(decoder.state!=='closed')decoder.close();audio.reset()}
}

export async function processSession({info,part,buffer,rest=4},progress){
 const [sensitivity,bits]=info.config.split('-');
 const cfg={face:bits[0]==='1',body:bits[1]==='1',sound:info.audio&&bits[2]==='1',allowCough:bits[3]==='1',sensitivity};
 const contiguous=continuesReplay(session,info,part);
 if(!contiguous)for(const k of ['face','pose']){
  replayModels[k]?.close();delete replayModels[k]
 }
 const models=await getModels(cfg,replayModels);
 const bytes=new Uint8Array(buffer),tracking=new TrackingGaps();
 const detector=contiguous?session.detector:new Detector(cfg);
 const onset=contiguous?session.onset:new Onset(cfg);
 const rapid=contiguous?session.rapid:new LargeMotion(cfg),flow=new Flow(cfg,null,true),bursts=[];
 const faceChange=contiguous?session.faceChange:new FaceChange();
 const origin=contiguous?session.origin:part.start;
 let poseAt=contiguous?session.poseAt:-Infinity;
 session=null;
 const preliminary=[],candidates=[],signals=new SignalLog();
 const append=(a,list)=>{for(const item of list)if(item.stamp>=part.start&&item.at<part.end)a.push(item)};
 const record=(t,hit)=>{
  if(hit&&hit.peak>=part.start&&hit.peak<part.end)
   candidates.push({label:hit.label,stamp:Math.round(hit.peak),at:t})
 };
 const canvas=new OffscreenCanvas(1,1),ctx=canvas.getContext('2d',{alpha:false});
 const length=part.end-part.start;
 let frames=0,usable=0,last=-1,percent=-1,faceFound=0,poseOnly=0;
 const bodyAt=[];
 // The tracker sees exactly the same elapsed time as the feature stream,
 // including the tail before a split and any real gap before the next frame.
 await decode(bytes,part,new AbortController().signal,(frame,ms)=>{
  // The camera is already capped at 30 fps. A 35 ms cut discarded real
  // 31–33 ms frames, including the middle of short eye movements.
  if(ms<=last)return;
  const w=frame.displayWidth,h=frame.displayHeight,stamp=part.start+ms;
  if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
  ctx.drawImage(frame,0,0);frames++;last=ms;
  const videoClock=stamp-origin+1;
  const face=models.face.detectForVideo(canvas,videoClock);
  const f=faceInView(face)?faceValues(face,w/h):null;
  tracking.observe(stamp,canTrackExpressions(f));
  if(cfg.face&&stamp<=part.end){
   const context=visualContext(f);
   signals.sample('largeFace',stamp,faceChange.sample(stamp,context));
   if(cfg.sound)signals.sample('focus',stamp,context)
  }
  if(f)faceFound++;
  if(canTrackExpressions(f))usable++;
  for(const hit of detector.faceMany(stamp,f,true))record(stamp,hit);
  let poseUpdated=false,posture=null;
  const valid=[!!f&&(detector.faceReady||detector.expressionReady),!!f&&detector.faceReady,false];
  append(preliminary,onset.face(stamp,f).filter(e=>readyFor(e.label,valid)));
  // Same schedule as the live path. A visible torso can document presence,
  // but does not replace measurements of the eyes, nose or mouth.
  if((cfg.face||cfg.body)&&(!faceInView(face)||cfg.body&&stamp-poseAt>=80)){
   poseAt=stamp;
   const v=shoulderValues(models.pose.detectForVideo(canvas,videoClock),w/h);
   if(!f&&v){poseOnly++;bodyAt.push(stamp)}
   if(cfg.body){
    poseUpdated=true;posture=v;
    if(stamp<=part.end)flow.pose(stamp,v);
    record(stamp,detector.shoulders(stamp,v));
    valid[2]=!!v&&detector.bodyReady;
    append(preliminary,onset.pose(stamp,v).filter(e=>readyFor(e.label,valid)))
   }
  }
  if(stamp<=part.end){
   if(cfg.face||cfg.body)flow.visual(stamp,f);
   const burst=rapid.next(stamp,f,posture,poseUpdated);
   if(burst)bursts.push(burst)
  }
  const p=Math.floor(ms*90/Math.max(1,length));
  if(percent!==p){percent=p;progress(p,100)}
 },rest);
 tracking.finish();
 canvas.width=canvas.height=1;
 let sound=false;
 if(cfg.sound){
  const n=preliminary.length,m=candidates.length;
  sound=await analyzeSound(bytes,part,(t,x,rms)=>{
   const scores=scoreAudio(models.audio,x);
   record(t,detector.audio(t,scores,rms));
   append(preliminary,onset.audio(t,scores,rms).filter(e=>soundEligible(e.label,detector.soundResult)));
   return scores
  },rest,signals,flow).catch(()=>false);
  if(!sound){
   flow.rows.sound=[];flow.rows.classes=[];signals.shriek=[];preliminary.length=n;candidates.length=m;
   // A partially decoded track can already have advanced audio cooldowns.
   // Drop those too before continuing with the next minute.
   detector.audioLast=-Infinity;detector.soundResult=null;onset.audioLast={}
  }
 }
 // A baseline decision may happen later. It is only a comparator for
 // validation. Never include its time, scores or outcome in the feature vector.
 for(const row of preliminary){
  if(row.route==='squeeze'){row.base=false;continue}
  const possible=candidates.filter(c=>!c.used&&c.label===row.label&&Math.abs(c.stamp-row.stamp)<=500)
   .sort((a,b)=>Math.abs(a.stamp-row.stamp)-Math.abs(b.stamp-row.stamp));
  row.base=!!possible.length;
  if(possible.length){
   possible[0].used=true;
   if(!matchOnset(row,possible[0].at,possible[0].stamp))row.x=[]
  }
 }
 for(const c of candidates)if(!c.used)preliminary.push({...c,base:true,x:[]});
 preliminary.sort((a,b)=>a.stamp-b.stamp);
 session={id:info.id,config:info.config,audio:info.audio,part,origin,poseAt,detector,onset,faceChange,rapid};
 progress(100,100);
 const audit={faceFound,poseOnly,shoulders:tracking.gaps.map(g=>bodyAt.some(t=>t>=g.start&&t<g.end)),
  short:sound?shortSounds(signals.shriek):[]};
 return {frames,usable,sound,events:preliminary,gaps:tracking.gaps,signals,audit,flow:flow.rows,bursts}
}
