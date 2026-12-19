// Off-screen pass over already-finalized local WebM parts. No permissions,
// microphone, network provider, notification, player or sensor in this path.
import {Flow,LargeMotion} from './flow.mjs';
import {getModels,scoreAudio} from './sensors.mjs';
import {Detector,faceValues,canTrackExpressions,shoulderValues} from './detector.mjs';
import {faceInView} from './presence.mjs';
import {decode,TrackingGaps} from './scan.mjs';
import {FaceChange,SignalLog,visualContext,voiceSignal} from './long-events.mjs';
import {shortSounds} from './calibration.mjs';
import {audioSamples} from './clip.mjs';
import {Onset,readyFor,soundEligible,matchOnset} from './onset.mjs';
const delay=ms=>new Promise(done=>setTimeout(done,ms));
let videoClock=0,session=null;

// Decode only the audio already present. Recreate the 975 ms classifier
// window every 384 ms. A missing audio track never creates a negative.
async function analyzeSound(bytes,part,handle,rest,signals,flow){
 const packets=audioSamples(bytes);
 if(!packets.length||typeof AudioDecoder==='undefined')return false;
 let error=null,previous=null,windows=0,n=0,next=15600;
 const data=new Float32Array(15600),block=new Float32Array(1024);
 let scores={};
 const decoder=new AudioDecoder({
  error:e=>{error=e},
  output:frame=>{
   try{
    if(error)return;
    const factor=frame.sampleRate/16000;
    if(!Number.isInteger(factor)||frame.numberOfFrames%factor)throw Error('rate');
    const channel=new Float32Array(frame.numberOfFrames);
    frame.copyTo(channel,{planeIndex:0,format:'f32-planar'});
    const stamp=part.start+frame.timestamp/1000;
    if(previous!==null&&Math.abs(stamp-previous)>70){n=0;next=15600;data.fill(0);scores={};
     if(stamp>=part.start&&stamp<part.end)signals.sample('shriek',stamp,null)}
    previous=stamp+frame.numberOfFrames*1000/frame.sampleRate;
    for(let i=0;i<channel.length;i+=factor){
     let sample=0;
     for(let j=0;j<factor;j++)sample+=channel[i+j];
     block[n%1024]=sample/factor;
     data[n++%15600]=sample/factor;
     if(n%1024===0){
      const end=Math.round(stamp+(i/factor+1)/16);
      if(end>=part.start+64&&end<=part.end){
       const sharp=voiceSignal(block,scores);
       signals.sample('shriek',end,sharp);flow.block(end,block,sharp)
      }
     }
     if(n<next)continue;
     const t=Math.round(stamp+(i/factor+1)/16);
     next+=6144;
     if(t>=part.end)continue;
     const x=new Float32Array(data.length),offset=n%data.length;
     x.set(data.subarray(offset));x.set(data.subarray(0,offset),data.length-offset);
     let power=0;for(const v of x)power+=v*v;
     const rms=Math.sqrt(power/x.length);
     scores=rms>=.0028?handle(t,x,rms):{};
     if(t>=part.start)flow.scores(t,scores);
     windows++
    }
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
  return !error&&windows>0
 }finally{if(decoder.state!=='closed')decoder.close();data.fill(0)}
}

export async function processSession({info,part,buffer,rest=4},progress){
 const [sensitivity,bits]=info.config.split('-');
 const cfg={face:bits[0]==='1',body:bits[1]==='1',sound:info.audio&&bits[2]==='1',allowCough:bits[3]==='1',sensitivity};
 const models=await getModels(cfg);
 const bytes=new Uint8Array(buffer),tracking=new TrackingGaps();
 const contiguous=session?.id===info.id&&session.part.part===part.part-1&&
   session.part.reason==='split'&&part.start-session.part.end<250;
 const detector=contiguous?session.detector:new Detector(cfg);
 const onset=contiguous?session.onset:new Onset(cfg);
 const rapid=contiguous?session.rapid:new LargeMotion(cfg),flow=new Flow(cfg,null,true),bursts=[];
 const faceChange=contiguous?session.faceChange:new FaceChange();
 session=null;
 const preliminary=[],candidates=[],signals=new SignalLog();
 const append=(a,list)=>{for(const item of list)if(item.stamp>=part.start&&item.at<part.end)a.push(item)};
 const record=(t,hit)=>{
  if(hit&&hit.peak>=part.start&&hit.peak<part.end)
   candidates.push({label:hit.label,stamp:Math.round(hit.peak),at:t})
 };
 const canvas=new OffscreenCanvas(1,1),ctx=canvas.getContext('2d',{alpha:false});
 const length=part.end-part.start;
 let frames=0,usable=0,poseAt=0,last=-1,percent=-1,faceFound=0,poseOnly=0;
 const bodyAt=[];
 // MediaPipe VIDEO needs a monotone clock independent of the order of
 // archived recordings. Leave a gap when jumping to unrelated frames.
 const origin=videoClock+(contiguous?1:3000);
 await decode(bytes,part,new AbortController().signal,(frame,ms)=>{
  // The camera is already capped at 30 fps. A 35 ms cut discarded real
  // 31–33 ms frames, including the middle of short eye movements.
  if(ms<=last)return;
  const w=frame.displayWidth,h=frame.displayHeight,stamp=part.start+ms;
  if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
  ctx.drawImage(frame,0,0);frames++;last=ms;videoClock=origin+ms;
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
  if(!sound){flow.rows.sound=[];flow.rows.classes=[];signals.shriek=[];preliminary.length=n;candidates.length=m}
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
 session={id:info.id,part,detector,onset,faceChange,rapid};
 progress(100,100);
 const audit={faceFound,poseOnly,shoulders:tracking.gaps.map(g=>bodyAt.some(t=>t>=g.start&&t<g.end)),
  short:sound?shortSounds(signals.shriek):[]};
 return {frames,usable,sound,events:preliminary,gaps:tracking.gaps,signals,audit,flow:flow.rows,bursts}
}
