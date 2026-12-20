// A local WebM source is the only timeline. The cloud never receives a
// recording, audio track, human label, local verdict or wall clock.
import {reviewPlayback} from './playback.mjs';
import {makeReviewSpan,audioSamples,videoSamples} from './clip.mjs';
import {decode} from './scan.mjs';
import {longNames} from './long-events.mjs';
import {visibleLabel} from './pairing.mjs';

const $=id=>document.getElementById(id);
const txt=(id,v)=>{$(id).textContent=v};
const show=(id,on)=>{$(id).hidden=!on};
const add=(el,tag,label,cls='')=>{
 const child=document.createElement(tag);child.className=cls;child.textContent=label;el.append(child);return child
};
const voice=e=>e.kind==='shriek';
const face=r=>r.items.find(e=>!voice(e));
const clipID=r=>r.key+'-'+r.lo+'-'+r.hi;
const relative=ms=>(ms/1000).toFixed(2)+' s';
const format=t=>new Date(t).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
const answers={possible:'像抽动',ordinary:'普通',unsure:'拿不准'};
export const motionLabel={nod:'点头',shake:'摇头',lookUp:'眼球上转',eyes:'眼睑',gaze:'视线',mouth:'口部',nose:'鼻部',head:'头部',shoulder:'肩部',mixed:'多种动作',face:'其他面部变化',other:'其他动作',unknown:'不确定',none:'普通'};
const moveOf=e=>motionLabel[e?.motion]&&!['none','unknown'].includes(e.motion)?' · '+motionLabel[e.motion]:'';
const reasons={abrupt:'突然变化',repeated:'重复变化',sustained:'持续变化',speaking:'像在说话',yawn:'像在打哈欠',pose:'自然姿态',unclear:'画面依据不足'};
const trouble={network:'网络或响应异常',format:'结果无法解析',key:'密钥或权限异常',quota:'繁忙或额度不足'};

export function needsReview(r,k){
 return r.pending&&r.items.some(e=>(k==='joint'?e.kind==='shriek':e.kind===k)&&
  (!e.human||e.human==='unsure'||(k==='joint'&&e.together==='unsure')))
}
export function filterAV(rows,filter){
 return rows.filter(r=>({open:r.pending,mix:r.both||r.other.length>0||r.items.some(e=>e.together==='yes'),different:r.different,
  voice:r.items.some(voice),face:!!face(r),done:!r.pending,all:true})[filter])
}
export async function readSpan(row,api,transport,signal){
 const {parts}=await api('recordDetail',{id:row.id});
 signal.throwIfAborted();
 const range={first:row.first,last:row.last,start:row.guard,end:row.hi};
 const clip=await makeReviewSpan(parts,range,i=>{
  signal.throwIfAborted();
  return transport.read(row.id,i)
 });
 signal.throwIfAborted();
 if(clip.start>row.start+180)throw Error('起点缺少关键帧，请从录像回看核对。');
 return clip
}
// Use actual VP8 timestamps rather than a frame-rate assumption. Minimise
// squared distance to the 32 centres with a strictly increasing assignment.
// A missed bin at 12 fps is fine; padding, a real gap or a missed onset isn't.
export function chooseStamps(stamps,lo,hi,start,at,slots=32){
 const width=(hi-lo)/slots;
 if(!(lo<=start&&start<at&&at<=hi&&width>0))return [];
 const times=[];
 for(const stamp of stamps){
  if(!Number.isFinite(stamp)||stamp<lo||stamp>=hi)continue;
  if(times.length&&stamp<times.at(-1))return [];
  if(times.at(-1)!==stamp)times.push(stamp)
 }
 const n=times.length,gap=Math.max(175,width*1.75);
 if(n<slots||n>2048||times[0]-lo>gap||hi-times[n-1]>gap||
    times.some((t,i)=>i&&t-times[i-1]>gap))return [];
 // Require a sample of the actual event even for a very short gesture.
 const mid=Math.min(slots-1,Math.floor(((start+at)*.5-lo)/width));
 const trace=[];
 let prev=new Float64Array(n).fill(Infinity);
 for(let i=0;i<slots;i++){
  const row=new Float64Array(n).fill(Infinity),link=new Int32Array(n);
  const centre=lo+(i+.5)*width;
  let best=i?Infinity:0,index=-1;
  for(let j=i;j<=n-slots+i;j++){
   if(i&&prev[j-1]<best){best=prev[j-1];index=j-1}
   const t=times[j];
   if(i===mid&&(t<start||t>at)||Math.abs(t-centre)>gap)continue;
   row[j]=best+(t-centre)**2;link[j]=index
  }
  trace.push(link);prev=row
 }
 const cost=Math.min(...prev);
 if(!Number.isFinite(cost))return [];
 const selected=Array(slots);
 for(let i=slots-1,j=prev.indexOf(cost);i>=0;i--){
  selected[i]=times[j];j=trace[i][j]
 }
 return selected
}
export async function picture(row,clip,signal,offsets=[],lead=false){
 const e=lead?{start:row.lo,at:row.hi}:face(row)||row.items.find(voice);
 if(!e)throw Error('无可用的画面。');
 const lo=Math.max(row.lo,e.start-1400),hi=Math.min(row.hi,e.at+1400);
 const bytes=new Uint8Array(await clip.blob.arrayBuffer());
 signal.throwIfAborted();
 const targets=chooseStamps(videoSamples(bytes).map(b=>clip.start+Math.round(b.ms)),lo,hi,e.start,e.at,lead?16:32);
 if(!targets.length)throw Error('画面不足，已留给人工查看。');
 const seen=targets.map(()=>null);
 const pages=(lead?[0]:[0,1]).map(()=>{const c=document.createElement('canvas');c.width=1024;c.height=768;return c});
 const contexts=pages.map(c=>c.getContext('2d',{alpha:false}));
 try{
  await decode(bytes,clip,signal,(v,ms)=>{
   const stamp=clip.start+ms,i=targets.indexOf(stamp);
   if(i<0||seen[i]!==null)return;
   const ctx=contexts[Math.floor(i/16)],x=i%4*256,y=Math.floor(i%16/4)*192;
   const scale=Math.min(256/v.displayWidth,172/v.displayHeight);
   const w=scale*v.displayWidth,h=scale*v.displayHeight;
   ctx.fillStyle='#101713';ctx.fillRect(x,y,256,192);
   ctx.drawImage(v,x+(256-w)/2,y+(172-h)/2,w,h);
   ctx.fillStyle='#ffffff';ctx.font='14px monospace';
   ctx.fillText(String(i+1).padStart(2,'0')+'   '+relative(stamp-lo),x+8,y+187);
   seen[i]=stamp
  });
  signal.throwIfAborted();
  if(seen.some(t=>t===null))throw Error('画面不连贯，已留给人工查看。');
  const uris=pages.map(c=>c.toDataURL('image/jpeg',.84));
  if(uris.some(im=>im.length>850000))throw Error('图片过大，未发送。');
  offsets.push(...seen.map(t=>t-lo));
  return uris
 }finally{for(const c of pages)c.width=c.height=1}
}

// Envelope over actual audio presentation timestamps, never inferred
// from a face detection. PCM exists for one frame at a time.
export async function waveform(clip,row,signal){
 if(!row.audio||typeof AudioDecoder==='undefined')return null;
 const packets=audioSamples(new Uint8Array(await clip.blob.arrayBuffer()));
 if(!packets.length)return null;
 const peaks=new Float32Array(240);
 const scale=peaks.length/(row.hi-row.lo);
 let error=null;
 const decoder=new AudioDecoder({
  error:e=>{error=e},
  output:frame=>{
   try{
    if(signal.aborted)return;
    const start=clip.start+frame.timestamp/1000-row.lo;
    const pcm=new Float32Array(frame.numberOfFrames);
    frame.copyTo(pcm,{format:'f32-planar',planeIndex:0});
    for(let j=0;j<pcm.length;j++){
     const i=Math.floor((start+1000*j/frame.sampleRate)*scale);
     if(i>=0&&i<peaks.length)peaks[i]=Math.max(peaks[i],Math.abs(pcm[j]))
    }
   }catch(e){error=e}finally{frame.close()}
  }
 });
 try{
  decoder.configure({codec:'opus',sampleRate:48000,numberOfChannels:1});
  for(const [i,b] of packets.entries()){
   signal.throwIfAborted();
   if(error)throw error;
   decoder.decode(new EncodedAudioChunk({timestamp:b.ms*1000,type:'key',data:b.payload}));
   if(i%36===35)await new Promise(resolve=>setTimeout(resolve,0))
  }
  await decoder.flush();signal.throwIfAborted();
  if(error)throw error;
  return peaks
 }finally{if(decoder.state!=='closed')decoder.close()}
}
function drawWave(p,row){
 const c=$('avWave'),g=c.getContext('2d');
 c.width=960;c.height=78;
 const peak=Math.max(.015,...p);
 g.fillStyle='#f4f7f4';g.fillRect(0,0,c.width,c.height);
 for(let i=0;i<p.length;i++){
  const t=row.lo+(row.hi-row.lo)*(i+.5)/p.length;
  const inside=row.items.some(e=>voice(e)&&e.start<=t&&t<=e.end);
  g.fillStyle=inside?'#a55a20':'#6d9087';
  const h=Math.max(2,Math.round(68*Math.sqrt(p[i]/peak)));
  g.fillRect(i*4,(c.height-h)/2,3,h)
 }
 show('avWave',true)
}

function makeViewer({api,transport,movie}){
 const v=$('avVideo'),range=$('avSeek');
 const frameTools=import('./frame-anchor.mjs');
 let row=null,clip=null,control=null,ready=false,url='',timer=0,frames=null;
 const at=()=>clip.start+Math.round(v.currentTime*1000);
 const controls=reviewPlayback({api,key:'av',v,movie,available:()=>ready&&row?.audio,pause,play});
 function pause(){controls.cancel();v.pause();clearInterval(timer);txt('avPlay','播放')}
 function sound(){
  controls.display();
  txt('avSave',row?.audio?'另存声画片段':'另存视频');

 }
 function disable(flag){
  ready=!flag;
  for(const key of ['avPlay','avReplay','avSeek','avRate','avSave','avBackward','avForward','avVoiceStart','avFaceStart'])$(key).disabled=flag;
  sound()
 }
 function release(){
  frames?.release();frames=null;
  control?.abort();control=null;pause();v.muted=true;row=clip=null;
  v.onloadeddata=v.onerror=v.onended=v.onseeked=null;
  show('avWave',false);$('avWave').width=1;$('avLine').style.left='0%';
  v.removeAttribute('src');v.load();
  if(url)URL.revokeObjectURL(url);url='';disable(true)
 }
 function tick(){
  if(!ready||!clip)return;
  const t=at(),offset=Math.max(0,t-row.lo);
  if(!v.seeking&&t>=row.hi-20&&!v.paused){
   if(controls.repeat()&&row.hi-row.lo>120){v.currentTime=(row.lo-clip.start)/1000;return}
   pause()
  }
  range.value=String(offset);
  $('avLine').style.left=Math.min(100,offset*100/(row.hi-row.lo))+'%';
  txt('avTiming',relative(offset)+' / '+relative(row.hi-row.lo));
  const labels=row.items.filter(e=>e.start<=t&&t<=e.end).map(e=>voice(e)?'尖锐声':'面部');
  txt('avOverlay',labels.length===2?'声画重叠':labels.join(''))
 }
 const seek=t=>{if(ready){v.currentTime=Math.max(0,(t-clip.start)/1000);tick()}};
 async function play(){
  if(!ready)return;
  if(!v.paused){pause();return}
  if(at()>=row.hi-70||at()<row.lo-20)seek(row.lo);
  const id=control;
  try{
   await controls.begin();
   if(id!==control||v.paused)return;
   txt('avPlay','暂停');clearInterval(timer);timer=setInterval(tick,35)
  }catch(e){if(id===control&&e.name!=='AbortError')txt('avOverlay','请再点播放')}
 }
 async function load(next){
  if(row&&clipID(row)===clipID(next)){row=next;sound();return}
  release();row=next;const current=control=new AbortController();
  txt('avOverlay','本机读取中…');txt('avTiming','');
  range.value='0';range.max=String(row.hi-row.lo);
  const fail=()=>{if(control===current){disable(true);txt('avOverlay','片段不可用，请到录像回看核对')}};
  try{
   const detail=await api('recordDetail',{id:row.id});
   if(current!==control)return;
   const result=await readSpan(row,()=>detail,transport,current.signal);
   if(current!==control)return;
   const {frameIndex,watchFrames}=await frameTools,times=await frameIndex(result.blob);
   if(current!==control)return;
   frames=watchFrames(v,times,result.start,detail.parts.slice(row.first,row.last+1),range);
   clip=result;url=URL.createObjectURL(clip.blob);
   waveform(clip,row,current.signal).then(p=>{
    if(p&&control===current)drawWave(p,row)
   }).catch(()=>{if(control===current)show('avWave',false)});
   v.onloadeddata=()=>{
    if(current!==control)return;
    disable(false);v.playbackRate=Number($('avRate').value);
    v.onseeked=tick;seek(row.lo);tick();controls.start()
   };
   v.onerror=fail;v.onended=()=>{if(ready&&controls.repeat()&&row.hi-row.lo>120){seek(row.lo);controls.start(true)}else{pause();tick()}};v.src=url
  }catch{fail()}
 }
 function jump(t){
  if(!ready||!row)return;
  pause();seek(Math.max(row.lo,Math.min(row.hi-50,t)))
 }
 $('avBand').onclick=evt=>{
  if(!ready)return;
  const pos=$('avBand').getBoundingClientRect();
  jump(row.lo+(evt.clientX-pos.left)*(row.hi-row.lo)/pos.width)
 };
 function step(ms,single){
  if(!ready||!frames)return;
  if(!single)return jump(at()+ms);
  pause();
  const hit=frames.read(row.lo,row.hi,ms);
  if(hit.stamp===null){txt('avReport',hit.reason);return}
  seek(frames.seekPoint(hit.stamp,row.hi))
 }
 $('avForward').title=$('avBackward').title='按住 Shift 点击可逐帧移动';
 $('avForward').onclick=e=>step(100,e.shiftKey);
 $('avBackward').onclick=e=>step(-100,e.shiftKey);
 $('avVoiceStart').onclick=()=>jump(row.items.find(voice).start);
 $('avFaceStart').onclick=()=>jump(face(row).start);
 $('avSave').onclick=()=>{
  if(!ready||!clip||!row)return;
  pause();
  const note=row.audio?'画面与原声':'画面（本场未录声音）';
  if(!confirm('另存本段'+note+'？文件是未加密的 WebM，可能包含他人或环境。为保证可以播放，起点最多会多带 1.5 秒。导出后请自行保管。'))return;
  const a=document.createElement('a');a.href=url;a.download='轻记-声画片段.webm';a.click()
 };
 $('avPlay').onclick=play;
 $('avReplay').onclick=()=>{if(ready){pause();seek(Math.max(row.lo,row.start-370));play()}};
 $('avRate').onchange=()=>{v.playbackRate=Number($('avRate').value)};
 range.oninput=()=>{if(ready){pause();seek(row.lo+Number(range.value))}};

 function frame(){
  return ready&&frames?frames.read(row.lo,row.hi):{stamp:null,reason:'还没有可见画面，请等待视频载入。'}
 }
 return {load,release,sound,pause,jump,at:()=>ready?at():null,frame}
}

export function corpus(rows){
 // New random session handles per export prevent joins on absolute time or recording id.
 const ids=new Map(),out=[];
 for(const r of rows)if(!r.active){
  if(!ids.has(r.id))ids.set(r.id,crypto.randomUUID());
  for(const e of r.items)out.push({
   schema:'qingji-av-v2',group:ids.get(r.id),clip_ms:r.lo-r.session,
   onset_ms:e.start-r.lo,threshold_ms:e.at-r.lo,observed_end_ms:e.end-r.lo,source:e.live?(e.replayed?'live+replay':'live'):'replay',
   clip_length_ms:r.hi-r.lo,kind:e.kind,x:e.x,joint:e.joint||null,base:e.base,local:e.local,local_version:e.version,
   visual_review:e.cloud?.status==='done'?{local:e.viewLocal||e.local,model:e.cloud.model,verdict:e.cloud.verdict,evidence:e.cloud.evidence}:null,
   disagree:!!e.different,automatic_overlap_ms:r.overlap,other_cues:r.other.map(t=>[t.at-r.lo,t.label]),
   human_onset_ms:e.humanAnchor==null?null:e.humanAnchor-r.lo,
   ai_onset_ms:e.cloud?.anchor==null?null:e.cloud.anchor-r.lo,ai_duration_ms:e.cloud?.duration??null,
   human_motion:e.humanMotion||null,local_motion:e.motion||null,review_motion:e.cloud?.motion||null,local_recheck:e.recheck||null,
   paired_by_user:voice(e)?e.together:null,joint_eligible:!!e.joint?.length&&e.together!=='unsure'&&['possible','ordinary'].includes(e.human),label:e.human||null,
   label_source:e.human?'human':null,eligible:['possible','ordinary'].includes(e.human)
  })
 }
 return out
}

import {bindPin} from './tide.mjs';
export function installDual({api,transport,movie,sync,apply,scheduled,online}){
 const viewer=makeViewer({api,transport,movie});
 let state=null,current=null,rows=[],enabled='',retiring='',stopping=false,generation=0,sending=null,loadKey='',busy=false,opening=false,disposed=false;
 const skipped=new Set(),attempted=new Set(),co=new Map(),corrections=new Map(),anchors=new Map();
 const missing=new Set();
 let saving=null;
 const candidates=()=>[...(state?.longs||[]),...(state?.shortCloud||[])];
 const context=()=>$('avContext').checked;
 const allowedPattern=row=>context()||row.requiresContext===false;
 const patterns=()=>(state?.comparisons||[]).filter(allowedPattern);
 const due=c=>c.status==='pending'&&!attempted.has(c.key);
 const retryable=c=>c?.status==='failed'||c?.status==='sending'&&Date.now()-c.at>=90000;
 const unsent=()=>candidates().find(r=>{
  if(!r.short)return false;
  const e=targetOf(r);
  return e&&!e.human&&(retryable(e.cloud)||e.cloud?.status==='pending'&&skipped.has(e.key))
 });
 const visible=()=>$('study').open&&!$('paneDual').hidden;
 let configWarning=false;
 const warn=(message,configuration=false)=>{configWarning=configuration;txt('avError',message);show('avError',!!message)};
 const client=online.bindQueue(()=>{if(configWarning)warn(client.check(),true);service()},()=>enable());
 const targetOf=r=>face(r)||(context()?r.items.find(voice):null);
 const available=()=>candidates().filter(r=>{
  const e=targetOf(r);
  return !e?.human&&e?.cloud?.status==='pending'&&!skipped.has(e.key)&&!attempted.has(e.key)
 })||[];
 function service(){
  const images=candidates().flatMap(r=>r.items.filter(e=>e.cloud))||[];
  const n=available().length,comp=patterns().filter(due).length,done=images.filter(e=>e.cloud.status==='done').length;
  const bad=images.filter(e=>e.cloud.status==='failed'||skipped.has(e.key)).length;
  const status=stopping?'正在清除本次授权…':retiring?'队列已暂停，请重试停止':enabled?(sending?'正在单独复核画面':'本次已开 · 自动看图'):'本次未开 · 默认只在本机';
  txt('avService',client.name()+'　'+status);
  txt('avNetwork','待发 '+n+' · 已复核 '+done+(bad?' · 需处理 '+bad:'')+' · 已清除 '+(state?.discarded||0)+'。每段 32 帧 · 共性对照待发 '+comp+' 组。');
  txt('preCounts','已加密保存 '+(state?.lead?.photos||0)+' 组动作前与对照画面，完成 '+(state?.lead?.pairs||0)+' 组比较。'+(missing.size?' 有 '+missing.size+' 组缺帧或未保存。':''));
  show('retryPre',!!missing.size);
  $('retryPre').disabled=!!saving;
  show('retryShort',!!unsent()||patterns().some(retryable));
  $('retryShort').disabled=!enabled||!!sending;
  $('avContext').disabled=opening||!!enabled||!!retiring;client.state(stopping?'stopping':retiring?'retry':opening?'opening':enabled?'running':'');
  txt('avPermit',stopping?'停止中…':retiring?'重试停止':enabled?'停止发送':'开启本次复核');
  $('avPermit').disabled=opening||stopping||client.testing();
  $('avPermit').setAttribute('aria-pressed',String(!!enabled));
  show('avWarning',!!enabled||!!retiring);$('avStop').disabled=stopping;
  txt('avWarningText',retiring?status:client.name()+' 画面复核已开启 · 仅本次运行 · 待发 '+n+'，对照 '+comp);
  if($('tabDual'))txt('tabDual','双路标定'+(state?.longs.some(r=>r.pending)?' · '+state.longs.filter(r=>r.pending).length:''))
 }
 async function stop(){
  if(stopping)return;
  generation++;
  const permit=enabled||retiring;
  retiring=permit;enabled='';sending?.abort();
  stopping=!!permit;service();
  if(permit){
   try{
    const result=await api('dualPermit',{enable:false,permit});
    if(result.enabled!==false)throw Error();
    retiring=''
   }catch{warn('已停止排队，但清除本次授权未获确认。请点「重试停止」或退出轻记。')}
   finally{stopping=false;service()}
  }
  if(visible())render()
 }
 async function enable(){
  if(opening||stopping||client.testing())return;
  if(enabled||retiring){await stop();if(!retiring)warn('已停止后续发送。已经发出的请求可能仍会完成。');return}
  if(client.check()){warn(client.check(),true);client.edit();return}
  if(!confirm('开启本次 '+client.name()+' 画面复核？\n\n将把本机现有的 '+available().length+' 条和本次新增的短动作、拿不准的候选、大动作'+(context()?'及声音对应的画面':'')+'发送到 '+client.address()+'。每条两张拼图，共 32 帧，用于识别动作和起止帧。还会发送两组动作前照片，有合适的普通片段时加一组对照，每张 16 帧，用于比较共性。可用结果将作为低权重参考参与本机训练。\n\n画面包含你本人，可能拍到他人和环境，请确认有权发送。接口可能计费。不会发送原声、整段视频、日记或标记文字。仅由画面触发、云端确认普通的自动候选将从待判断列表移除，普通对照仍可参与训练。原片和人工标记保留。关闭面板或收进托盘仍会继续，可随时停止发送。彻底退出后需要重新开启。'))return;
  const own=++generation;opening=true;service();warn('');
  try{
   const result=await api('dualPermit',{enable:true,approved:true,extended:true,context:context(),service:client.service()});
   if(!result.enabled)throw Error('请前往「设置 → 线上 AI」检查画面复核密钥。');
   if(disposed||own!==generation){api('dualPermit',{enable:false,permit:result.permit}).catch(()=>{});return}
   enabled=result.permit;render();pump()
  }catch(e){warn(e.message)}
  finally{opening=false;service()}
 }
 service();
 $('avContext').onchange=()=>{service();if(visible())render()};
 $('avPermit').onclick=enable;$('avStop').onclick=stop;
 // Only replay local, read-only extraction. An upload or a vault write
 // must never be repeated just because its acknowledgement was lost.
 async function extract(row,signal,lead=false){
  for(let attempt=0;;attempt++){
   signal.throwIfAborted();
   try{
    const clip=await readSpan(row,api,transport,signal),offsets=[];
    const images=await picture(row,clip,signal,offsets,lead);
    return {images,offsets}
   }catch(error){
    if(attempt||signal.aborted)throw error;
    await new Promise(resolve=>setTimeout(resolve,360))
   }
  }
 }
 // Store only the ordered, pre-onset 16-frame sheet in the local vault.
 // This queue remains independent from the optional network permit.
 async function preserve(){
  if(disposed||!state||saving||(!state.auto&&!enabled&&!$('study').open))return;
  const row=state.leadJobs?.find(r=>!missing.has(r.key));
  if(!row)return;
  const epoch=state.epoch,controller=saving=new AbortController(),signal=controller.signal;
  try{
   const {images:[image],offsets}=await extract(row,signal,true);
   signal.throwIfAborted();
   if(epoch!==state.epoch||!state.leadJobs.some(r=>r.key===row.key))return;
   await api('leadSave',{epoch,key:row.key,offsets,image});
   if(!disposed&&!signal.aborted)await sync()
  }catch{
   if(!signal.aborted&&epoch===state.epoch)missing.add(row.key)
  }finally{
   saving=null;
   if(!disposed){service();setTimeout(preserve,250)}
  }
 }
 $('retryPre').onclick=()=>{
  if(disposed||saving)return;
  const row=state?.leadJobs?.find(r=>missing.has(r.key));
  if(!row)return;
  missing.delete(row.key);
  preserve();service()
 };
 async function compare(row){
  if(!enabled||!row||!allowedPattern(row)||sending||disposed)return;
  const permit=enabled,epoch=state.epoch;
  const controller=sending=new AbortController();
  attempted.add(row.key);service();
  try{
   const result=await api('leadSend',{key:row.key,epoch,permit,retry:row.status!=='pending'});
   if(result.status==='failed'){
    stop();warn('共性对照未完成，已暂停发送。'+(trouble[result.reason]||'请检查接口是否支持三张图。'))
   }else if(result.status==='done')scheduled()
  }catch{
   if(!controller.signal.aborted){stop();warn('未取得共性对照结果，已暂停队列。')}
  }finally{
   if(!disposed)await sync();
   sending=null;service();
   if(permit===enabled)setTimeout(()=>pump(),300)
  }
 }
 $('retryShort').onclick=()=>{
  if(!enabled||sending||!confirm('只重试一条未完成的复核或共性对照？如果上次已送达，可能重复计费。'))return;
  const r=unsent();
  if(r)pump(r);else compare(patterns().find(retryable))
 };
 async function pump(retryRow=null){
  preserve();
  if(!enabled||sending||busy||!state||disposed)return;
  const row=retryRow||available()[0];
  if(!row)return compare(patterns().find(due));
  const e=targetOf(row),permit=enabled,epoch=state.epoch;
  const controller=sending=new AbortController();
  const {signal}=controller;loadKey=e.key;
  let posted=false,proceed=true;
  service();if(visible())render();
  try{
   const {images,offsets}=await extract(row,signal);
   signal.throwIfAborted();
   if(enabled!==permit||state.epoch!==epoch||!candidates().some(r=>{
    const now=targetOf(r);
    return now?.key===e.key&&!now.human&&now.cloud?.status===e.cloud.status
   }))return;
   posted=true;attempted.add(e.key);skipped.delete(e.key);
   const result=await api('dualSend',{key:e.key,epoch,permit,retry:!!retryRow&&e.cloud.status!=='pending',images,offsets});
   if(result.status==='done'||result.status==='discarded')scheduled();
   if(result.status==='key'||result.status==='failed'&&['key','quota','network','format'].includes(result.reason)){
    stop();proceed=false;warn('已暂停队列。'+(trouble[result.reason||result.status]||'服务不可用')+'，未自动重发。')
   }
  }catch(err){
   if(!signal.aborted){
    if(posted){stop();proceed=false;warn('发出请求后未取得有效结果。已停止发送，请先核对状态。')}
    else{
     skipped.add(e.key);
     warn('有一段画面未能提取，保留在本机人工查看。'+(err?.message||''))
    }
   }
  }finally{
   if(posted&&!disposed){
    const updated=await sync();
    if(!updated&&enabled===permit){
     stop();proceed=false;warn('已停止发送。未能刷新记录，重新打开训练查看结果。')
    }
   }
   sending=null;loadKey='';service();if(visible())render();
   if(proceed&&enabled===permit)setTimeout(()=>pump(),300)
  }
 }
 function retry(row){
  if(!enabled){warn('请先开启本次复核。');return}
  if(sending||!confirm('单独重试该片段？如果之前的请求已经送达，可能重复计费。'))return;
  warn('');pump(row)
 }
 function trainInfo(){
  const el=$('avTotals');el.replaceChildren();
  for(const [kind,name] of Object.entries({...longNames,joint:'声音结合画面'})){
   const [pos,neg,n]=state.fusion?.totals[kind]||[0,0,0],report=state.fusion?.journal.find(r=>r.keys.includes(kind))?.byLabel[kind];
   const caption=state.fusion?.enabled.includes(kind)?(state.use?'统一模型已启用':'统一模型已停用'):(kind==='joint'?'等待独立验证':'使用基础规则');
   const box=add(el,'div','');
   add(box,'b',name+'　'+caption);
   add(box,'span','确认 '+pos+' · 普通 '+neg+' · '+n+' 场');
   if(report?.result)add(box,'p','上次验证 '+(report.result.pos+report.result.neg)+' 条，漏记 '+report.result.miss+'，误报 '+report.result.fp+'。'+
      '统一版本见进化曲线。')
  }
  show('avUndo',false);
  $('avExport').disabled=!state.longs.some(r=>!r.active)
 }
 function drawCards(row){
  const target=$('avCards');target.replaceChildren();
  const marks=$('avMarks');marks.replaceChildren();
  const width=row.hi-row.lo;
  show('avVoiceStart',row.items.some(voice));show('avFaceStart',!!face(row));
  for(const e of row.items){
   const area=add(target,'div','',voice(e)?'avCard voice':'avCard');
   const track=add(marks,'div','',voice(e)?'avTrack voice':'avTrack');
   const line=add(track,'span','');
   line.style.marginLeft=((e.start-row.lo)/width*100)+'%';
   line.style.width=((Math.min(row.hi,e.end)-e.start)/width*100)+'%';
   const pin=add(track,'button','');
   pin.style.left='clamp(6px,'+((e.start-row.lo)/width*100)+'%,calc(100% - 6px))';
   const jump=()=>$(voice(e)?'avVoiceStart':'avFaceStart').click();
   bindPin(pin,[{time:relative(e.start-row.lo),group:voice(e)?'声音起点':'动作起点',type:voice(e)?'voice':'mine',
    title:e.burst?'快速大动作':longNames[e.kind],note:'持续 '+relative(e.end-e.start)+' · 本机 '+answers[e.local]+
      (e.human?' · 已标为'+answers[e.human]:' · 待你核对'),actions:[['定位起点',jump]]}],{jump});
   const title=add(area,'div','','avCardHead');
   add(title,'strong',e.burst?'快速大动作':longNames[e.kind]);
   const tag=e.replayConflict?'现场和回放不同':e.triage==='different'?'动作类型不同':e.conflict?'意见相反':e.different?'一方拿不准':voice(e)?'听原声确认':e.cloud.status==='done'?(e.local==='unsure'?'都拿不准':'意见一致'):'待复核';
   add(title,'span',tag,e.different?'avTag warn':'avTag');
   add(area,'p',relative(e.start-row.lo)+' – '+relative(e.end-row.lo)+'　持续 '+relative(e.end-e.start)+(e.end>row.hi?' · 已截取前段':''),'fine');
   const info=add(area,'div','','avOpinion');
   add(info,'span',e.live?'现场初判':'本机初判');add(info,'b',answers[e.local]+(voice(e)?'':moveOf(e))+(e.version?' · 统一模型 v'+e.version:' · 基础规则'));
   if(e.recheck){
    add(info,'span','本机同步复核');
    add(info,'b',answers[e.recheck.local]+(e.recheck.version?' · 统一模型 v'+e.recheck.version:' · 基础规则'))
   }
   if(voice(e)){
    if(e.coPrediction){add(info,'span','声画同时出现');add(info,'b',({yes:'可能',no:'未见',unsure:'不确定'})[e.coPrediction])}
    add(info,'span','声音复核');add(info,'b','原声和画面一起看，声音由你判断');
    if(!row.both&&e.cloud&&(context()||e.cloud.status!=='pending')){
     add(info,'span','本机画面');add(info,'b',answers[e.viewLocal||'unsure']);
     add(info,'span',e.cloud?.model||'云端画面');
     const c=e.cloud,detail=c.status==='done'?answers[c.verdict]+' · '+reasons[c.evidence]:c.status==='failed'?'未完成 · '+(trouble[c.reason]||'需检查'):
      loadKey===e.key?'正在处理…':c.status==='sending'?'等待结果':skipped.has(e.key)?'画面不完整':'未发送';
     add(info,'b',detail+(e.different?' · 画面意见不同':''));
     if(context()&&(c.status==='failed'||skipped.has(e.key)||c.status==='sending'&&Date.now()-c.at>=90000)){
      const again=add(area,'button','重试对应画面');again.onclick=()=>retry(row);again.disabled=!!sending
     }
    }
    add(area,'p',e.joint?.length?'已有同步面部特征。标明是否伴有动作，可用于声画联合训练。':'面部特征不足，视频仍可人工核对。此次只训练声音。','fine');
    const label=add(area,'label','声音同时伴有动作吗？','avPair');
    const field=add(label,'select','');
    field.setAttribute('aria-label','声音同时伴有动作吗');
    for(const [value,name] of [['unsure','未确定'],['yes','有动作'],['no','没有动作']])field.add(new Option(name,value));
    field.value=co.get(e.key)??e.together;
    field.onchange=()=>{
     co.set(e.key,field.value);
     txt('avReport','选好后点下方声音标签一起保存。')
    };
   }else{
    const c=e.cloud;
    const what=add(area,'label','你看到的动作','avType');
    const choose=add(what,'select','');choose.setAttribute('aria-label','确认动作类型');
    choose.add(new Option('先不分类',''));
    for(const [value,name] of Object.entries(motionLabel))if(value!=='none')choose.add(new Option(name,value));
    choose.value=corrections.get(e.key)??e.humanMotion??'';
    choose.onchange=()=>{corrections.set(e.key,choose.value);txt('avReport','点击「像抽动」，一起保存动作类型。')};
    const status={pending:'未发送',sending:'已发出，等待结果',failed:'未完成 · '+(trouble[c.reason]||'需检查'),done:answers[c.verdict]+' · '+reasons[c.evidence]};
    const label=loadKey===e.key?'正在处理…':skipped.has(e.key)?'画面不完整，未发送':status[c.status];
    add(info,'span',c.model||'云端画面');add(info,'b',label+(c.status==='done'?moveOf(c):''));
    if(c.status==='failed'||skipped.has(e.key)||c.status==='sending'&&Date.now()-c.at>=90000){
     const again=add(area,'button','单独重试');again.onclick=()=>retry(row);again.disabled=!!sending
    }
   }
   if(e.cloud?.anchor!=null){
    const ai=e.cloud,go=add(area,'button','看 AI 起点 · '+relative(ai.anchor-row.lo)+(ai.duration?' · 持续约 '+relative(ai.duration):''));
    go.onclick=()=>viewer.jump(ai.anchor);
    add(area,'p','取样第 '+ai.frame+' 帧，前一帧相隔 '+ai.precision+' 毫秒。'+(e.human?'以人工标定为准。':'仅作训练参考。'),'fine')
   }
   if(!voice(e)){
    const chosen=anchors.get(e.key)??e.humanAnchor;
    const here=add(area,'button',chosen!=null?'人工起点 '+relative(chosen-row.lo)+' · 重新标记':'标当前帧为起点');
    here.title='按住 Shift 点击前后按钮逐帧查看，在动作第一帧标记起点。';
    here.onclick=()=>{
     const {stamp:at,gap,reason}=viewer.frame();
     if(at===null){txt('avReport',reason);return}
     viewer.pause();anchors.set(e.key,at);here.textContent='人工起点 '+relative(at-row.lo)+' · 重新标记';
     txt('avReport',(gap===null?'这是片段第一帧，请核对动作是否已开始。':'前一帧相隔 '+gap+' 毫秒。')+'核实后，点「像抽动」保存动作和起点。')
    }
   }
   if(e.live&&!e.replayed)add(area,'p','现场命中，回放未再次检出。请对照原片确认。','fine');
   const actions=add(area,'div','','avActions');
   for(const [value,name] of Object.entries({...answers,...(e.human?{remove:'撤销'}:{})})){
    const b=add(actions,'button',name);
    b.dataset.mark=value;b.dataset.kind=e.kind;
    b.setAttribute('aria-pressed',String(e.human===value));
    b.disabled=busy;b.onclick=()=>mark(e,value)
   }
  }
  const other=[...new Set(row.other.map(t=>visibleLabel(t.label)))];
  txt('avDetails',(row.both?'青色为动作，橙色为声音。重叠 '+relative(row.overlap)+'。':row.items.some(voice)?'橙色为声音。请同时看脸部、头肩和其他可见动作。':'青色为动作变化。')+
   (other.length?' 同时检测到 '+other.join('、')+'。':'')+
   (!row.audio?' 本场没有录音。':!row.decoded?' 有部分声音未能分析。':''));
  txt('avTogether',(row.active?'录像结束后才进入训练。':'')+'时间相近不一定有关联，请分别判断。');
 }
 function render(key=current?.key,fallback=0){
  if(!visible()||!state)return;
  trainInfo();
  rows=filterAV(state.longs,$('avFilter').value);
  const n=state.longs.filter(r=>r.pending).length,conflict=state.longs.filter(r=>r.different).length;
  txt('avCounts','待判断 '+n+' · 意见不同 '+conflict+' · 共 '+state.longs.length);
  const i=rows.findIndex(r=>r.key===key);
  const index=i<0?Math.min(fallback,rows.length-1):i;
  const first=Math.max(0,index-100);
  $('avShelf').replaceChildren(...rows.slice(first,first+201).map((r,j)=>new Option((j+first+1)+' / '+rows.length+'　'+format(r.start),j+first)));
  $('avShelf').value=String(index);
  $('avPrev').disabled=index<=0;$('avNext').disabled=index>=rows.length-1;
  show('avGrid',!!rows.length);show('avBlank',!rows.length);show('avNav',!!rows.length);
  if(!rows.length){
   viewer.release();current=null;
   txt('avBlankTitle',state.longs.length?'这组没有待看片段':state.pending?'正在等待本机复查':'还没有需要复核的大动作或持续声音');
   txt('avBlankInfo',state.longs.length?'切换到“全部片段”可以查看或修改标记。':'用“全程录像”打开面部和声音。轻记会保留带原声的画面，尖锐声即使没有匹配到面部大动作也能回看。');
   return
  }
  if(current?.key!==rows[index].key)txt('avReport','');
  current=rows[index];drawCards(current);viewer.load(current)
 }
 async function mark(e,label){
  if(busy||!current)return;
  if(voice(e)&&label!=='remove'&&label!=='unsure'&&movie()){
   warn('录像中暂时静音。请结束录像后再听原声、确认声音标签。');return
  }
  busy=true;warn('');viewer.pause();const key=current.key,index=rows.indexOf(current);
  $('avCards').inert=true;
  try{
   const data=await api('dualReview',{key:e.key,label,...(!voice(e)&&label==='possible'?{motion:corrections.get(e.key)??e.humanMotion??'',anchor:anchors.get(e.key)??e.humanAnchor??null}:{}),together:voice(e)?co.get(e.key)??e.together:'unsure',epoch:state.epoch});
   co.delete(e.key);corrections.delete(e.key);anchors.delete(e.key);apply(data);
   render(key,index);scheduled();
   txt('avReport',label==='remove'?'已撤销，相关训练样本已移除。':label==='unsure'?'已保留，暂不用于训练。':'已保存「'+longNames[e.kind]+' · '+answers[label]+'」。')
  }catch(err){warn('标定没有保存。'+err.message)}
  finally{busy=false;$('avCards').inert=false;render(current?.key,index);pump()}
 }
 $('avFilter').onchange=()=>render(null);
 $('avShelf').onchange=()=>render(rows[Number($('avShelf').value)]?.key);
 $('avPrev').onclick=()=>render(rows[rows.indexOf(current)-1]?.key);
 $('avNext').onclick=()=>render(rows[rows.indexOf(current)+1]?.key);
 $('avUndo').onclick=async()=>{
  if(busy||!confirm('回退整个统一模型？已保存的人工标签将保留。'))return;
  try{apply(await api('fusionUndo'))}catch(e){warn(e.message)}
 };
 $('avExport').onclick=()=>{
  if(!confirm('导出本机已结束场次的特征、标注和模型意见？文件不含图像和原声，但仍有敏感行为信息。导出的 JSONL 未加密，请妥善保管。'))return;
  const lines=corpus(state.longs).map(x=>JSON.stringify(x)+'\n');
  const url=URL.createObjectURL(new Blob(lines,{type:'application/x-ndjson'}));
  const a=document.createElement('a');a.href=url;a.download='轻记-声画标定.jsonl';a.click();
  setTimeout(()=>URL.revokeObjectURL(url),15000)
 };
 return {
  update:data=>{
   state=data;
   if(missing.size){
    const waiting=new Set((state.leadJobs||[]).map(r=>r.key));
    for(const key of missing)if(!waiting.has(key))missing.delete(key)
   }
   service();render();pump()
  },
  render,firstInTrack(k){
   const match=k==='longPending'?rows[0]:rows.find(r=>needsReview(r,k))||rows[0];
   if(match&&match.key!==current?.key)render(match.key)
  },
  suspend(){viewer.pause();$('avVideo').muted=true;viewer.sound()},
  release:()=>{viewer.release();current=null;co.clear();corrections.clear();anchors.clear()},sound:viewer.sound,
  reset:()=>{stop();saving?.abort();missing.clear();skipped.clear();attempted.clear();co.clear();corrections.clear();anchors.clear();viewer.release();current=null},
  dispose:()=>{disposed=true;enabled='';saving?.abort();sending?.abort();viewer.release()}
 }
}
