import {Detector,faceValues,shoulderValues,canTrackExpressions} from './detector.mjs';
import {SoundTrace} from './acoustics.mjs';
import {Flow,LargeMotion} from './flow.mjs';
import {Personal,readyFor,soundEligible} from './onset.mjs';
import {Gather,dropMedia} from './pairing.mjs';
import {Presence,faceInView,upperBodyInView,wantsCamera,STALE_MS,DROPOUT_MS} from './presence.mjs';

const liveModels={};
let chain=Promise.resolve();
export async function newFaceModel(){
 const api=await import('./vendor/vision/vision_bundle.mjs');
 const fs=await api.FilesetResolver.forVisionTasks('/vendor/vision/wasm');
 return api.FaceLandmarker.createFromOptions(fs,{
   baseOptions:{modelAssetPath:'/models/face_landmarker.task',delegate:'CPU'},
   runningMode:'VIDEO',numFaces:1,minFaceDetectionConfidence:.54,minFacePresenceConfidence:.55,
   outputFaceBlendshapes:true,outputFacialTransformationMatrixes:true
 })
}
export function getModels(cfg,cached=liveModels){
 const load=async()=>{
  if(wantsCamera(cfg)){
   if(!cached.face)cached.face=await newFaceModel();
   if((cfg.body||cfg.face)&&!cached.pose){
    const api=await import('./vendor/vision/vision_bundle.mjs');
    const fs=await api.FilesetResolver.forVisionTasks('/vendor/vision/wasm');
    cached.pose=await api.PoseLandmarker.createFromOptions(fs,{
     baseOptions:{modelAssetPath:'/models/pose_landmarker_lite.task',delegate:'CPU'},
     runningMode:'VIDEO',numPoses:1,minPoseDetectionConfidence:.53,minPosePresenceConfidence:.5,
     outputSegmentationMasks:false
    })
   }
  }
  if(cfg.sound&&!cached.audio){
   const mod=await import('./vendor/audio/audio_bundle.mjs');
   const fs=await mod.FilesetResolver.forAudioTasks('/vendor/audio/wasm');
   cached.audio=await mod.AudioClassifier.createFromOptions(fs,{
     baseOptions:{modelAssetPath:'/models/yamnet.tflite'},maxResults:40,scoreThreshold:0.002
   });
  }
  return {face:wantsCamera(cfg)?cached.face:null,pose:cfg.body||cfg.face?cached.pose:null,audio:cfg.sound?cached.audio:null};
 };
 const pending=chain.then(load);
 chain=pending.catch(()=>{});
 return pending;
}

export function wavData(data){
 const raw=new ArrayBuffer(44+2*data.length),v=new DataView(raw);
 function put(i,s){for(const c of s)v.setUint8(i++,c.charCodeAt(0))}
 put(0,'RIFF');v.setUint32(4,36+2*data.length,true);put(8,'WAVEfmt ');
 v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,16000,true);
 v.setUint32(28,32000,true);v.setUint16(32,2,true);v.setUint16(34,16,true);
 put(36,'data');v.setUint32(40,2*data.length,true);
 for(let i=0;i<data.length;i++)v.setInt16(44+2*i,Math.max(-32768,Math.min(32767,Math.round(data[i]*32768))),true);
 const bytes=new Uint8Array(raw);let str='';
 for(let i=0;i<bytes.length;i+=4096)str+=String.fromCharCode(...bytes.subarray(i,i+4096));
 return 'data:audio/wav;base64,'+btoa(str);
}

export function scoreAudio(model,x){
 const scores={};
 const out=model.classify(x,16000);
 for(const packet of out)for(const result of packet.classifications)
  for(const c of result.categories)scores[c.categoryName]=Math.max(scores[c.categoryName]||0,c.score);
 return scores;
}

// The worklet delivers complete 64 ms blocks. Run a 975 ms classifier on
// the first complete block that covers it (1024 ms), then every 384 ms.
// Replay uses this same function, so neither path sees a partial block.
export const audioBlockSize=1024;
export function audioWindow(state,x){
 const n=x.length;
 state.ring.copyWithin(0,n);state.ring.set(x,state.ring.length-n);
 state.count=Math.min(state.ring.length,state.count+n);state.since+=n;
 if(state.count<15600||state.since<6144)return null;
 state.since=0;
 const slice=state.ring.slice(-15600);
 let power=0;for(const a of slice)power+=a*a;
 return {slice,rms:Math.sqrt(power/slice.length)}
}

export function pickFrames(frames,peak){
 if(!frames.length)return [];
 function closest(t){return frames.reduce((a,b)=>Math.abs(a.t-t)<=Math.abs(b.t-t)?a:b)}
 const end=frames.at(-1);
 const first=closest(peak-320), middle=closest(peak);
 const chosen=[...new Set([first,middle,end])];
 if(chosen.length<3&&frames.length>=3){
   const i=frames.indexOf(middle);
   if(i>0&&i<frames.length-1)return [frames[Math.max(i-5,0)],middle,end];
   return [frames[0],frames[Math.floor(frames.length/2)],end];
 }
 return chosen;
}
function friendlyDeviceError(e,which){
 const why={NotAllowedError:'权限未获允许',NotFoundError:'没有找到设备',NotReadableError:'设备正被占用或不可用',OverconstrainedError:'当前设备不支持采集要求',AbortError:'设备启动被中断'};
 return which+(why[e.name]||'启动失败');
}

import {FaceChange,LongGate,visualContext,pairedVector,voiceSignal,rule} from './long-events.mjs';
export class Session{
 constructor(cfg,video,hooks){
   this.cfg={...cfg};this.video=video;this.hooks=hooks;
   this.longScores={};this.avHistory=[];
   this.flow=new Flow(cfg);this.rapid=new LargeMotion(cfg);
   const hit=this.emitLarge=e=>{
    if(this.off||this.held||!this.canRecord()||this.gate?.uncertain)return;
    const at=e.kind==='shriek'?this.lastCapture:this.prev;
    const delay=Math.max(0,Math.min(500,Math.round(performance.now()-at)));
    const joint=e.kind==='shriek'?pairedVector(e.x,this.avHistory,at-(e.at-e.start),at):[];
    const p=this.trialOnly?undefined:this.flow.sample(at,true)[e.kind];
    const verdict=p>=.82?'possible':Number.isFinite(p)&&p<=.12?'ordinary':e.burst?'possible':rule(e.kind,e.x);
    this.hooks.longHit?.({...e,joint,verdict,version:Number.isFinite(p)?this.avVersion:0,delay})
   };
   this.faceChange=new FaceChange();this.faceGate=new LongGate('largeFace',hit);this.voiceGate=new LongGate('shriek',hit);
   this.gate=wantsCamera(cfg)?new Presence(cfg.presenceOnly?0:DROPOUT_MS):null;
   this.tracks=[];this.off=false;this.held=false;this.frames=[];this.pool=[];
   this.ring=new Float32Array(24576);this.count=0;this.since=0;this.tick=0;this.lastPose=-1e4;
   this.trace=cfg.sound&&(cfg.inspectSound||cfg.examples)?new SoundTrace():null;
   if(!cfg.continuous)this.gather=new Gather(event=>{
    if(!this.canRecord()){dropMedia(event);return}
    this.freeze();this.hooks.hit(event)
   });
   this.lastTime=-1;this.lastState=0;this.okAfter=0;this.audioLive=false;
 }
 async open(){
  let errors=[];
  const get=async (kind,opts)=>{
    let s;
    try{s=await navigator.mediaDevices.getUserMedia(opts)}
    catch(e){errors.push(friendlyDeviceError(e,kind));return null}
    if(this.off){for(const t of s.getTracks())t.stop();return null}
    for(const t of s.getTracks()){
     if(this.gate&&t.kind==='audio')t.enabled=false;
     if(t.kind==='video')t.onmute=()=>this.lost(undefined,'stall');
     this.tracks.push(t);
     t.onended=()=>{if(!this.off)this.hooks.error(kind+'已断开，请重新开始。')};
    }
    return s;
  };
  try{
   if(!navigator.mediaDevices?.getUserMedia)throw new Error('无法访问采集设备。请检查 Windows 的摄像头和麦克风权限，并用完整版启动轻记。');
   if(this.gate){
    this.cam=await get('摄像头',{video:{width:{ideal:640},height:{ideal:480},frameRate:{ideal:24,max:30},facingMode:'user'},audio:false});
    if(!this.cam&&!this.off)throw new Error(errors.join('，')+'。无法判断是否在场，未开始记录。请检查摄像头权限。');
   }
   if(this.off)return;
   if(this.cfg.sound){
    this.mic=await get('麦克风',{audio:{channelCount:1,noiseSuppression:false,autoGainControl:true,echoCancellation:false},video:false});
    if(!this.mic)this.cfg.sound=false;
   }
   if(this.off)return;
   if(!this.cfg.face&&!this.cfg.body&&!this.mic)throw new Error(errors.join('，')+'。请检查浏览器和 Windows 的设备权限，或换一种识别方式。');
   this.hooks.stage('正在加载本机模型…');
   this.models=await getModels(this.cfg);
   if(this.off)return;
   this.detect=new Detector(this.cfg);
   this.setPersonal(this.hooks.profile?.());
   if(this.cam){
    this.video.srcObject=this.cam;
    await this.video.play();
   }
   if(this.off)return;
   this.startAt=performance.now();
   if(this.mic){
    try{await this.openMic()}catch(e){
     if(this.off)return;
     if(!this.cfg.face&&!this.cfg.body)throw new Error('麦克风处理未能启动，试试重新打开应用。');
     for(const track of this.mic.getTracks())track.stop();
     this.ctx?.close().catch(()=>{});this.mic=null;this.cfg.sound=false;
     errors.push('声音模块没有启动');
    }
   }
   if(this.off)return;
   this.hooks.on(this.cfg,errors);
   this.loop();
  }catch(e){
    if(!this.off){
      const message=/[\u4e00-\u9fa5]/.test(e.message)?e.message:'本机模型未能启动。请重新打开应用，或只开启其中一种识别。';
      console.error('本地识别启动失败',e.name,String(e.message).slice(0,150));
      this.hooks.error(message);
    }
  }
 }
 setPersonal(profile){
  this.trialKey=profile?.trialKey||'';
  this.trial=Boolean(profile?.trial);
  this.trialOnly=Boolean(profile?.trialOnly);
  this.notifyAhead=profile?.notifyAhead===true;
  this.avVersion=this.trialOnly?0:profile?.version||0;
  let net=profile?.net;
  // A trial may produce timing observations only. Even a checkpoint that
  // lists extra labels cannot veto a candidate or add a new one.
  if(this.trialOnly&&net){
   const enabled=['ahead','opportunity','onset','action'].filter(k=>Array.isArray(net.enabled)&&net.enabled.includes(k));
   net=enabled.length?{...net,enabled}:null
  }
  this.flow=new Flow(this.cfg,net);
  this.personal=net&&!this.trialOnly?new Personal(this.cfg,{}):null
 }
 async openMic(){
   const ctx=this.ctx=new AudioContext({sampleRate:16000,latencyHint:'interactive'});
   if(ctx.sampleRate!==16000)throw Error('sample rate');
   await ctx.audioWorklet.addModule('/tap.js');
   if(this.off)return;
   this.source=ctx.createMediaStreamSource(this.mic);
   const tap=this.tap=new AudioWorkletNode(ctx,'local-tap',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[1],
     processorOptions:{guarded:!!this.gate}});
   tap.port.onmessage=({data})=>{
    try{this.receiveAudio(data,ctx.currentTime,performance.now())}
    catch(e){this.hooks.error('声音识别出现问题，请关闭声音后重试。')}
   };
   // Worklet outputs silence, no live microphone playback.
   const mute=ctx.createGain();mute.gain.value=0;
   this.source.connect(tap);tap.connect(mute);mute.connect(ctx.destination);
   await ctx.resume();
 }
 resetAudio(){
   this.voiceGate.reset();this.longScores={};
   this.trace?.reset();this.lastAudioT=this.lastCapture=null;
   this.ring.fill(0);this.count=this.since=0;this.audioLive=this.soundReady=false;
   if(this.detect)this.detect.soundResult=null
 }
 receiveAudio({t,x},audioNow,arrival){
   if(!this.cfg.sound||!this.canRecord(arrival)||this.gate?.uncertain)return;
   // t is block START on the worklet clock. Convert the END once, before
   // inference. The audio render clock can trail the last 8 ms quantum.
   const age=(audioNow-t)*1000;
   if(!Number.isFinite(age)||!Number.isFinite(arrival)||age<55||age>=500||
      x?.length!==audioBlockSize||t<(this.resumeFrom||0)||this.lastAudioT!=null&&t<=this.lastAudioT)return;
   const capture=arrival-Math.max(0,age-64);
   if(this.lastCapture!=null&&capture<=this.lastCapture)return;
   if(this.lastAudioT!=null&&(Math.abs((t-this.lastAudioT)*1000-64)>18||
      Math.abs(capture-this.lastCapture-64)>24)){
    // The first sample of this complete block follows the break. Avoid
    // erasing an older valid observation on a backward clock adjustment.
    const gapAt=capture-64>this.lastCapture?capture-64:capture;
    this.resetAudio();this.flow.audioGap(gapAt)
   }
   this.lastAudioT=t;this.lastCapture=capture;
   const sharp=voiceSignal(x,this.longScores);
   this.flow.block(capture,x,sharp);
   if(!this.trialOnly)this.flow.sample(capture);
   this.voiceGate.push(Math.round((t+.064)*1000),sharp,64);
   this.audio(x,capture)
 }
 audio(x,t=performance.now()){
   if(!this.cfg.sound||!this.canRecord()||this.gate?.uncertain)return;
   this.audioLive=true;this.micSample=t;
   this.trace?.add(x);
   const n=x.length;
   const window=audioWindow(this,x);
   let amp=0;for(const v of x)amp+=v*v;
   this.hooks.meter(Math.sqrt(amp/n));
   if(!window)return;
   this.soundReady=true;
   const {slice,rms}=window;
   if(rms<.0028){this.longScores={};this.flow.scores(t,{});this.trace?.mark({reason:'floor',scores:[-1,-1,-1],label:'none'});return}
   const scores=scoreAudio(this.models.audio,slice);
   this.longScores=scores;this.flow.scores(t,scores);
   let candidate=this.detect.audio(t,scores,rms);
   if(this.personal){
    const raw=this.detect.soundResult;
    const pre=this.personal.onset.audio(t,scores,rms);
    const allowed=key=>soundEligible(key,raw);
    candidate=this.personal.fuse(t,candidate?[candidate]:[],pre,allowed,this.flow.sample(t,!!pre.length))[0];
    if(candidate?.personal)this.detect.audioLast=t
   }
   if(this.cfg.record&&!candidate)this.hooks.lowSound?.(this.detect.soundResult,Date.now()-Math.max(0,Math.round(performance.now()-t)));
   if(this.trace){
    const d=this.detect.soundResult;
    this.trace.mark(candidate&&t<this.okAfter?{...d,reason:'delay'}:d)
   }
   if(candidate&&t>=this.okAfter){
     const audio=wavData(this.ring.slice(-this.count));
     const teaching=this.cfg.examples?this.trace?.snapshot(this.cfg.sensitivity,this.count):null;
     this.capture({...candidate,mode:'audio',media:[audio],duration:this.count/16000,
       ...(this.cfg.record?{soundScores:[...this.detect.soundResult.scores]}:{}),...(teaching?{teaching}:{})});
   }
 }
 recentSound(){
   if(!this.cfg.sound||!this.canRecord()||!this.audioLive||performance.now()-this.micSample>=550)return null;
   return this.trace?.snapshot(this.cfg.sensitivity)??null
 }
 newFrame(t){
   if(this.cfg.presenceOnly||!this.canRecord())return;
   const video=this.video;
   const c=this.pool.pop()||document.createElement('canvas');
   const scale=Math.min(1,448/Math.max(video.videoWidth,video.videoHeight));
   const w=Math.round(video.videoWidth*scale),h=Math.round(video.videoHeight*scale);
   if(c.width!==w||c.height!==h){c.width=w;c.height=h}
   c.getContext('2d',{alpha:false}).drawImage(video,0,0,w,h);
   this.frames.push({t,c});
   while(this.frames.length>32||t-this.frames[0].t>1550)this.pool.push(this.frames.shift().c);
 }
 ready(now=performance.now()){
  if(!this.canRecord(now)||this.gate?.uncertain)return [false,false,false,false];
  const visible=this.faceVisible&&now-this.prev<520;
  const face=!!(visible&&this.detect?.faceReady);
  const detail=!!(visible&&this.detect?.expressionReady);
  const pose=!!(this.poseVisible&&this.detect?.bodyReady&&now-this.lastPose<620);
  const sound=!!(this.soundReady&&now-this.micSample<550);
  return [!!this.cfg.face&&(face||detail),!!this.cfg.body&&face,!!this.cfg.body&&pose,!!this.cfg.sound&&sound];
 }
 cameraLive(){
  const track=this.cam?.getVideoTracks()[0];
  return !!(track?.enabled&&!track.muted&&track.readyState==='live'&&
    !this.video.paused&&!this.video.ended&&this.video.readyState>=2)
 }
 canRecord(now=performance.now()){
  if(this.off||this.held)return false;
  if(!this.gate)return true;
  if(this.gate.active&&(!this.cameraLive()||this.gate.stale(now)))this.lost();
  return this.gate.active
 }
 lost(wasActive=this.gate?.active,reason=this.gate?.uncertain?'away':'stall'){
  if(!this.gate||this.off||this.held)return;
  this.gate.reset();
  if(!wasActive)return;
  for(const track of this.mic?.getAudioTracks()||[])track.enabled=false;
  this.clearBuffers();this.detect?.reset();this.hooks.meter(0);
  this.lastState=-Infinity;
  this.pauseReason=reason;
  this.hooks.presence?.(false,reason)
 }
 checkPerson(now,seen){
  if(this.gate.stale(now)||performance.now()-now>=STALE_MS){
   this.lost();
   if(performance.now()-now>=STALE_MS)return false
  }
   const recording=this.gate.active,wasUncertain=this.gate.uncertain;
  if(!this.gate.sample(now,seen)){
   if(recording)this.lost(true,'away');
   return false
  }
  if(!recording){
   this.pauseReason='';
   this.clearBuffers();this.detect.reset();
   this.resumeFrom=this.ctx?.currentTime||0;
   for(const track of this.mic?.getAudioTracks()||[])if(track.readyState==='live')track.enabled=true;
   this.lastState=-Infinity;
   this.hooks.presence?.(true)
  }
   // A brief loss of tracking can keep recording open. Discard the PCM
   // window and any queued block that straddles the unobserved interval.
   if(this.ctx&&(wasUncertain||this.gate.uncertain)){
    if(!wasUncertain)this.resetAudio();
    this.resumeFrom=this.ctx.currentTime
   }
  // The audio thread must also stop if the UI thread stalls.
  if(this.tap)this.tap.port.postMessage({until:this.ctx.currentTime+Math.max(0,this.gate.expiry-performance.now())/1000});
  return true
 }
 frameId(){
  const q=this.video.getVideoPlaybackQuality?.();
  // Hidden previews drop display frames even when capture and inference run.
  // Count decoded frames, not paints or a playback clock that can drift.
  return q?.totalVideoFrames||this.video.webkitDecodedFrameCount||this.video.currentTime
 }
 readCamera(now){
  if(!this.cameraLive()){this.lost();return}
  if(this.gate.stale(now))this.lost();
  const frame=this.frameId();
  if(frame===this.lastTime||(this.prev&&now-this.prev<(this.gate.active?24:90)))return;
  this.lastTime=frame;this.prev=now;
  const source=this.models.face.detectForVideo(this.video,now);
  const visible=faceInView(source);
  // Never hold a previous pose over a missing face. Both signals must come
  // from the current frame when the shoulders are the only evidence.
  const ratio=this.video.videoWidth/this.video.videoHeight;
  const poseUpdate=this.models.pose&&(!visible||(this.cfg.body&&now-this.lastPose>=80));
  let p=null,torso=false;
  if(poseUpdate){
   this.lastPose=now;
   const pose=this.models.pose.detectForVideo(this.video,now);
   p=shoulderValues(pose,ratio);
   torso=!!p||upperBodyInView(pose,ratio)
  }
  if(!this.checkPerson(now,visible||torso)||this.cfg.presenceOnly)return;
  if(!this.gate.uncertain)this.newFrame(now);
  const f=visible?faceValues(source,ratio):null;
  if(this.gate.uncertain){this.flow.reset();this.rapid.reset();this.personal?.reset()}
  else{
   this.flow.visual(now,f);
   if(poseUpdate&&this.cfg.body)this.flow.pose(now,p);
   const burst=this.rapid.next(now,f,this.cfg.body?p:null,!!(poseUpdate&&this.cfg.body));
   if(burst)this.emitLarge(burst)
  }
  if(this.cfg.face){
   const t=Math.round(now),context=this.gate.uncertain?null:visualContext(f);
   if(this.cfg.sound){
    while(this.avHistory.length&&t-this.avHistory[0][0]>3900)this.avHistory.shift();
    this.avHistory.push(context?[now,...context]:[now])
   }
   this.faceGate.push(t,this.faceChange.sample(t,context))
  }
  this.oblique=!!f&&!canTrackExpressions(f);
  this.faceVisible=!!f;
  let hits=this.detect.faceMany(now,f,true);
  const early=this.personal?.onset.face(now,f);
  if(poseUpdate&&this.cfg.body){
   this.poseVisible=!!p;
   const lift=this.detect.shoulders(now,p);
   if(lift)hits.push(lift)
   if(early)early.push(...this.personal.onset.pose(now,p))
  }
  const eligible=!this.gate.uncertain&&now>=this.okAfter;
  if(this.personal){
   const valid=this.ready(now);
   const {scores,timing}=this.flow.camera(now,!!early.length,eligible);
   hits=this.personal.fuse(now,hits,early,label=>readyFor(label,valid),scores);
   if(timing)this.hooks.timing?.(timing)
  }else if(this.trialOnly&&this.flow.net){
   // A failed trial cannot stop recording or drop already observed hits.
   try{
    const {timing}=this.flow.camera(now,false,eligible);
    if(timing)this.hooks.timing?.(timing)
   }catch{
    this.setPersonal(null);
    console.warn('试验模型已暂停，本场继续基础识别。')
   }
  }
  if(hits.length&&now>=this.okAfter){
   const stamp=Date.now(),images=new Map();
   for(const cand of hits){
    const chosen=pickFrames(this.frames,cand.peak);
    if(!chosen.length)continue;
    const media=chosen.map(x=>{
     if(!images.has(x))images.set(x,x.c.toDataURL('image/jpeg',.77));
     return images.get(x)
    });
    this.capture({...cand,media,mode:'image',frameTimes:chosen.map(x=>x.t),
      offsets:chosen.map(x=>Math.round(x.t-chosen[0].t))},stamp)
   }
  }
 }
 loop(){
  if(this.off)return;
  this.tick=this.cfg.continuous?setTimeout(()=>this.loop(),this.held?130:19):requestAnimationFrame(()=>this.loop());
  if(this.held)return;
  try{
   if(this.cam)this.readCamera(performance.now());
   if(this.held||this.off)return;
   const now=performance.now(),d=this.detect;
   if(now-this.lastState>190){
    this.lastState=now;
    this.hooks.state({uncertain:!!this.gate?.uncertain,oblique:this.oblique,face:!this.faceVisible||now-this.prev>=520?'missing':d.faceReady?'ok':'wait',
        pose:!this.poseVisible||now-this.lastPose>=620?'missing':d.bodyReady?'ok':'wait',
        mic:this.audioLive&&now-this.micSample<550?'ok':'wait',valid:this.ready(now),checking:!!this.gate?.frames,
        cooldown:Math.ceil(Math.max(0,this.okAfter-now)/1000),elapsed:now-this.startAt});
   }
  }catch(e){console.error('本地处理异常',e.name,e.message?.slice(0,140));this.hooks.error('识别暂时中断，请重新开始。')}
 }
 clearBuffers(){
   this.flow.reset();this.rapid.reset();this.faceChange.reset();this.faceGate.reset();this.resetAudio();this.avHistory=[];
   this.personal?.reset();
   this.gather?.cancel();
   for(const {c} of this.frames)c.width=0;
   for(const c of this.pool)c.width=0;
   this.frames=[];this.pool=[];
   this.faceVisible=this.poseVisible=false;
   this.tap?.port.postMessage('clear');
 }
 freeze(){
   this.held=true;
   this.hooks.pause?.();
   for(const track of this.tracks)track.enabled=false;
   this.clearBuffers();this.hooks.meter(0);
 }
 capture(event,stamp=Date.now()){
   if(!this.canRecord()||this.gate?.uncertain||(this.cfg.presenceOnly&&event.mode==='image')){dropMedia(event);return}
   const item={...event,stamp,peak:event.peak??performance.now()};
   if(!this.cfg.continuous){
    if(this.hooks.muted?.(item.label)){dropMedia(item);return}
    this.gather.hit(item)
    if(this.gather.pending?.labels.includes(item.label))this.hooks.remind?.(this.gather.pending,item)
   }else this.hooks.hit(item)
 }
 resume(cooldownSeconds){
   if(this.off)return;
   this.resumeFrom=this.ctx?.currentTime||0;
   this.detect.reset();this.held=false;this.clearBuffers();
   if(this.gate){
    this.gate.reset();this.lastTime=this.frameId();this.lastState=-Infinity;this.pauseReason='';
    this.hooks.presence?.(false)
   }
   this.okAfter=performance.now()+cooldownSeconds*1000;
   for(const track of this.tracks)if(track.readyState==='live')track.enabled=track.kind==='video'||!this.gate;
 }
 close(){
  if(this.off)return;
  this.off=true;
  if(this.cfg.continuous)clearTimeout(this.tick);else cancelAnimationFrame(this.tick);
  this.clearBuffers();
  for(const t of this.tracks){t.onended=t.onmute=null;t.stop()}
  if(this.video.srcObject===this.cam){this.video.pause();this.video.srcObject=null}
  if(this.tap){this.tap.port.onmessage=null;this.tap.disconnect();this.tap.port.close()}
  this.source?.disconnect();this.ctx?.close().catch(()=>{});
 }
}
