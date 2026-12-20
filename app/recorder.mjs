import {kinds} from './rhythm.mjs';
// A session is made of independent, seekable-on-replay WebM parts. The
// 2-second dataavailable blobs are ordered fragments, NOT individual movies.
export const uid=()=>crypto.randomUUID().replaceAll('-','');
export function lengthText(ms){
 const s=Math.floor(Math.max(ms,0)/1000);
 return [Math.floor(s/3600),Math.floor(s/60)%60,s%60].slice(s>=3600?0:1).map(n=>String(n).padStart(2,'0')).join(':')
}
export function spaceText(bytes){
 return bytes>=1024**3?(bytes/1024**3).toFixed(1)+' GB':(bytes/1024**2).toFixed(1)+' MB'
}
export function nearMiss(result,allowCough){
 if(!result||result.reason!=='score')return null;
 const [throat,cough,sniff]=result.scores;
 if(throat>=80&&throat>=Math.max(cough*.6,sniff))return 'throat';
 if(allowCough&&cough>=160&&cough>sniff)return 'cough';
 if(sniff>=60&&sniff>=Math.max(throat,cough))return 'sniff';
 return null
}
export function cameraTime(item){
 const lag=Number.isFinite(item.peak)?Math.min(2500,Math.max(0,performance.now()-item.peak)):0;
 return item.stamp-Math.round(lag)
}
export function recordTransport(token){
 async function post(method,body,headers){
  // The recording server verifies the original encrypted fragment before
  // acknowledging a duplicate (same session/part/sequence and bytes).
  // Retry only a missing reply from loopback, within the original time limit.
  const write=method==='recordChunk',signal=AbortSignal.timeout(20000);
  const options={method:'POST',headers:{'X-Session':token,...headers},body,cache:'no-store',signal,redirect:'error'};
  for(let attempt=0;;attempt++){
   let response;
   try{
    response=await fetch('/api/'+method,options);
    if(response.ok)return write?await response.json():await response.blob()
   }catch{
    if(!write||signal.aborted||attempt>=2)throw Error('本机录像连接中断。已写入的内容可在「录像回看」检查。');
    await new Promise(resolve=>setTimeout(resolve,attempt?320:80));
    continue
   }
   const message=await response.json().catch(()=>({}));
   throw Error(message.error||'本机录像操作未完成，请检查磁盘空间。')
  }
 }
 return {
  async write(id,index,seq,start,end,blob){
   return post('recordChunk',blob,{'Content-Type':'application/octet-stream','X-Recording':id,
    'X-Part':index,'X-Seq':seq,'X-Start':start,'X-End':end})
  },
  async read(id,part){
   return post('recordRead',JSON.stringify({id,part}),{'Content-Type':'application/json'})
  }
 }
}

export class Recorder {
 constructor({api,transport,session,tracker,changed,fatal,split=60000}){
  this.api=api;this.transport=transport;this.changed=changed;this.fatal=fatal;
  this.session=session;this.tracker=tracker;this.id=tracker.run;
  this.split=split;this.stamp=Date.now();this.audio=!!session.mic;
  this.next=0;this.bytes=0;this.written=0;this.pending=0;this.duration=0;
  this.state='wait';this.failure='';this.closed=false;this.emptyStalls=0;this.missedParts=0;
  this.ready=this.open().catch(e=>this.fail(e));
  this.serial=this.cues=this.ready
 }
 async open(){
  if(!this.session.cam||!window.MediaRecorder)throw Error('这台设备暂时无法录像，请改用持续记录。');
  const mimeType=this.audio?'video/webm;codecs=vp8,opus':'video/webm;codecs=vp8';
  if(!MediaRecorder.isTypeSupported(mimeType))throw Error('当前窗口不支持 WebM 录像。请用完整版启动轻记，或改用持续记录。');
  this.options={mimeType,videoBitsPerSecond:960000,videoKeyFrameIntervalDuration:900,
    ...(this.audio?{audioBitsPerSecond:48000}:{})};
  const info=await this.api('recordStart',{id:this.id,stamp:this.stamp,approved:true,audio:this.audio,config:this.tracker.config});
  this.free=info.free;this.opened=true;
  if(!this.closed)this.changed()
 }
 fail(e){
  if(this.failure)return;
  this.failure=e?.message||'本机录像中断。';
  if(!this.closed)this.fatal(this.failure)
 }
 flushLong(event){
  // Keep the camera and microphone running together. Seal a short time
  // after the cue so the paired onsets and context get scanned promptly.
  const part=this.current;
  if(!part||this.closed||this.failure)return;
  const now=Date.now(),duration=event.at-event.start;
  // Convert clocks once. A fresh stream can lag the first eligible camera
  // sample by a few milliseconds, but an unrecorded onset must never be invented.
  const at=Math.max(this.continuousFrom+duration,now-(event.delay||0));
  if(at<=now+100&&(event.burst?duration>=65&&duration<=1250:duration>2000&&duration<=3500)){
   const body={id:this.id,key:uid(),kind:event.kind,start:at-duration,at,x:event.x,
     verdict:event.verdict,version:event.version||0,joint:event.joint||[]};
   if(event.burst)Object.assign(body,{burst:true,motion:event.motion});
   this.cues=this.cues.then(async()=>{
    if(this.opened&&!this.failure)await this.api('recordLong',body)
   }).catch(()=>{this.avCueMiss=true;this.changed()})
  }
  if(part.longFlush)return;
  part.longFlush=true;
  this.flushMark();
  setTimeout(()=>{
   if(this.current!==part||this.closed||this.failure)return;
   this.pause('split');if(this.session.canRecord())this.begin()
  },1900)
 }
 maskInput(kind,t=Date.now()){
  const part=this.current;
  if(!part||this.closed||!['notices','alerts','replies'].includes(kind))return;
  part.guards??={};
  const times=part.guards[kind]??=[];
  if(t>=part.start&&t>(times.at(-1)??-Infinity))times.push(t)
 }
 flushMark(){
  // Ask for already encoded frames without stopping the stream. This also
  // shortens the uncommitted tail when the user marks and immediately exits.
  const part=this.current;
  if(!part||part.rec.state!=='recording'||Date.now()-(part.flushed||part.start)<300)return;
  try{part.rec.requestData();part.flushed=Date.now()}catch{/* periodic flush remains active */}
 }
 cue(data){
  if(this.closed||this.failure)return;
  const body={id:this.id,...data,labels:[...data.labels],stamp:Math.max(this.stamp,data.stamp)};
  this.cues=this.cues.then(async()=>{
   if(this.opened&&!this.failure)await this.api('recordCue',body)
  }).catch(e=>this.fail(e))
 }
 observed(group,item){
  if(!this.current||!group?.ref)return;
  const ref=group.ref;
  ref.movieCue??={key:uid(),kind:'auto',activity:this.tracker.activity,stamp:item.stamp,scores:[]};
  const cue=ref.movieCue;
  // A grouped mark ends at the last detection. Preserve the earlier peak
  // independently so a later sound in the group is also available on replay.
  cue.stamp=Math.max(this.continuousFrom,Math.min(cue.stamp,cameraTime(item)));
  cue.trigger=Math.max(item.stamp,cue.stamp);
  cue.labels=ref.indices.map(i=>kinds[i]);
  if(item.soundScores)cue.scores=item.soundScores;
  if(item.spanMs)cue.spans={...cue.spans,[item.label]:item.spanMs};
  this.cue(cue);this.flushMark()
 }
 span(ref,label,ms){
  const cue=ref?.movieCue;
  if(!cue||ref.removed||!cue.labels.includes(label)||!this.current)return;
  cue.spans={...cue.spans,[label]:ms};this.cue(cue)
 }
 dismissed(ref){
  if(ref?.movieCue)this.cue({...ref.movieCue,kind:'dismissed'})
 }
 lowSound(result,stamp){
  if(!this.current||stamp-(this.lastLow||0)<1250)return;
  const label=nearMiss(result,this.session.cfg.allowCough);
  if(!label)return;
  this.lastLow=stamp;
  this.cue({key:uid(),kind:'weak',activity:this.tracker.activity,trigger:stamp,stamp:Math.max(this.continuousFrom,stamp-400),
    labels:[label],scores:[...result.scores]})
 }
 begin(){
  if(this.closed||this.failure||this.current)return;
  if(!this.opened){
   this.ready.then(()=>{if(this.opened&&this.session.canRecord())this.begin()});
   return
  }
  try{
   const tracks=[...this.session.cam.getVideoTracks(),...(this.session.mic?.getAudioTracks()||[])];
   if(tracks.some(t=>t.readyState!=='live'||!t.enabled||t.muted))throw Error('录像设备无法采集，请检查摄像头和麦克风。');
   const rec=new MediaRecorder(new MediaStream(tracks),this.options);
   const part={rec,start:Date.now(),seq:0,reason:'',end:null,index:null};
   if(this.state!=='split')this.continuousFrom=part.start;
   let writes=this.serial,done;
   const completion=new Promise(resolve=>{done=resolve});
   const enqueue=task=>{
    writes=writes.then(async()=>{if(!this.failure)await task()}).catch(e=>this.fail(e))
   };
   rec.ondataavailable=({data})=>{
    if(!data.size||this.failure)return;
    const end=part.end??Date.now();
    this.pending+=data.size;
    if(this.pending>24*1024*1024){this.fail(Error('写入速度跟不上录像，已停止，前面的内容仍可回看。'));return}
    enqueue(async()=>{
     part.index??=this.next++;
     const result=await this.transport.write(this.id,part.index,part.seq++,part.start,end,data);
     this.bytes=result.bytes;this.written=result.duration;this.free=result.free;this.pending-=data.size;
     this.changed()
    })
   };
   rec.onerror=()=>this.fail(Error('摄像头编码中断，请检查本次已存录像。'));
   rec.onstop=()=>{
    if(!part.reason)this.fail(Error('录制意外停止，请检查已保存的片段。'));
    enqueue(async()=>{
     if(part.index!==null){
      const payload={id:this.id,part:part.index,end:part.end,reason:part.reason};
      if(part.guards){
       // Metadata contains timestamps only. Do not copy ratings or outcomes
       // into the recording. Its normal lifetime is that of this part.
       payload.guards=Object.fromEntries(Object.entries(part.guards)
        .map(([k,v])=>[k,v.filter(t=>t<=part.end).slice(0,4096)]))
      }
      await this.api('recordSeal',payload)
      this.emptyStalls=0
     }else{
      // Some drivers interrupt the camera before the first encoded frame.
      // Re-enter only through the normal presence check. Never save an
      // empty WebM or count the failed interval as recorded time.
      this.duration=Math.max(0,this.duration-(part.end-part.start));
      this.missedParts++;
      if(part.reason==='stall'){
       if(++this.emptyStalls>1)throw Error('摄像头反复中断，未收到可保存的画面。请检查设备。')
      }else if(part.end-part.start>1000)throw Error('这段时间没有收到可保存的画面，请检查设备。')
     }
    });
    writes.finally(done)
   };
   rec.start(2000);
   this.serial=completion;this.current=part;this.state='live';this.changed();
   this.timer=setTimeout(()=>{if(this.current===part){
    this.pause('split');if(this.session.canRecord())this.begin()
   }},this.split)
  }catch(e){
   this.fail(Error(e.name==='Error'?e.message:'无法启动本机录像。请检查设备权限和剩余空间，或改用持续记录。'))
  }
 }
 pause(reason='away'){
  clearTimeout(this.timer);
  const part=this.current;
  this.state=reason;
  if(part){
   this.current=null;
   part.reason=reason;part.end=Math.max(part.start,Date.now());
   this.duration+=part.end-part.start;
   if(part.rec.state!=='inactive')part.rec.stop()
  }
  if(reason!=='split')this.changed()
 }
 get elapsed(){return this.duration+(this.current?Math.max(0,Date.now()-this.current.start):0)}
 async close(){
  if(this.closed)return;
  this.closed=true;this.pause(this.failure?'error':'stop');
  const end=Date.now();
  let timer;
  await Promise.race([Promise.all([this.serial,this.cues]),new Promise(resolve=>{
   timer=setTimeout(()=>{this.fail(Error('录像收尾超时，请到回看页检查已存片段。'));resolve()},30000)
  })]);
  clearTimeout(timer);
  if(!this.opened)return;
  try{
   const info=await this.api('recordFinish',{id:this.id,end,failed:!!this.failure});
   if(info.state!=='saved'&&!this.failure)this.fail(Error('录像收尾中断，已存的画面可以尝试回看。'));
   return info
  }catch(e){this.fail(e)}
 }
}
