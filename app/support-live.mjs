// Keep the camera loop independent of slow storage and/or manual answers.
// Interval endpoints and deliveries use the recorder's wall clock. Session
// timing decisions use performance.now(), converted once at the callback.
export const unique=()=>crypto.randomUUID().replaceAll('-','');
// main.api maps fetch failures (including its timeout) to this local error.
// Failures while reading r.json() still escape as native exceptions. A
// parsed HTTP error, including a refusal to write to disk, is final.
function missingReply(error){
 if(error?.status>=400||error?.response?.ok===false)return false;
 return error?.message==='本机服务没有响应，请重新打开软件。'||
  ['AbortError','TimeoutError','NetworkError','SyntaxError','TypeError'].includes(error?.name)
}
const retryAfter=[120,480];

export class Exposure{
 constructor(){this.reset()}
 reset(){this.last=null;this.ranges=[]}
 tick(time,ok){
  const last=this.last;this.last=ok?time:null;
  if(!ok||last===null||time<=last||time-last>800)return;
  const tail=this.ranges.at(-1);
  if(tail&&tail[1]===last)tail[1]=time;
  else this.ranges.push([last,time])
 }
 take(){return this.ranges.splice(0)}
}

export function installSupportLive({api,movie,session,learning,reminders,toast}){
 const exposure=new Exposure(),waiting=new Set();
 let slot=null,logged=0,lastWarning=-Infinity,lastTrial=null,leaving=false;
 function warn(){
  if(performance.now()-lastWarning<6000)return;
  lastWarning=performance.now();
  toast('部分提醒记录未确认保存，请到「提醒与预感」核对。')
 }
 function delay(ms){
  return new Promise(resolve=>{
   function wake(){clearTimeout(timer);waiting.delete(wake);resolve()}
   const timer=setTimeout(wake,ms);
   waiting.add(wake)
  })
 }
 // Only delivery keys and unions of exposure intervals are safe to replay.
 // Each write owns its snapshot even if a new take starts during backoff.
 // Never rebind an old write to a later epoch after clearing the archive.
 async function persist(method,record){
  for(let attempt=0;record.epoch===learning.epoch();attempt++){
   try{
    const reply=await api(method,record,true);
    if(reply?.saved===false||reply?.error)break;
    return true
   }catch(error){
    if(!missingReply(error)||attempt>=retryAfter.length||record.epoch!==learning.epoch())break;
    if(!leaving)await delay(retryAfter[attempt])
   }
  }
  warn();return false
 }
 function identity(){
  const m=movie(),s=session();
  if(!m?.current||!s?.trialKey||!s.notifyAhead||s.held)return null;
  return {id:m.id,model:s.trialKey,epoch:learning.epoch()}
 }
 function flush(end=false){
  const spans=exposure.take();
  if(slot&&spans.length)void persist('supportExposure',{...slot,spans});
  if(end){slot=null;exposure.reset()}
  logged=Date.now()
 }
 // Closing the page can bypass stop and suspend timers. Start the final
 // keepalive write and wake delayed retries. Never duplicate a pending fetch.
 globalThis.addEventListener?.('pagehide',()=>{
  leaving=true;
  flush(true);
  for(const wake of waiting)wake()
 });
 globalThis.addEventListener?.('pageshow',()=>{leaving=false});
 function tick(info){
  const target=identity(),s=session();
  if(slot&&(!target||target.id!==slot.id||target.model!==slot.model||target.epoch!==slot.epoch))flush(true);
  if(!target)return;
  slot=target;
  const signal=s.flow?.net?.enabled.includes('opportunity')?'opportunity':'ahead';
  const eligible=reminders.canPrompt()&&!info.uncertain&&!info.cooldown&&
    performance.now()-s.flow?.t<500&&Number.isFinite(s.flow?.result?.[signal]);
  const time=Date.now();
  exposure.tick(time,eligible);
  if(time-logged>=15000||exposure.ranges.length>=200)flush()
 }
 function timing(signal){
  const s=session(),target=identity();
  if(signal.kind!=='ahead'){
   if(!s.trialOnly)reminders.timing(signal.kind);
   return
  }
  if(!s?.notifyAhead||s.held||(s.trial||s.trialOnly)&&!target)return;
  if(!target){reminders.timing('ahead');return}
  // Limit interruptions from an explicitly opted-in checkpoint. This
  // guard never mutes recognition of movement, nor a validated policy.
  if(s.trial&&lastTrial?.id===target.id&&performance.now()-lastTrial.time<120000)return;
  const key=unique(),decision=Date.now()-Math.max(0,Math.ceil(performance.now()-signal.t));
  let delivered=false;
  reminders.timing('ahead',({at,channel})=>{
   if(delivered||movie()?.id!==target.id||s!==session()||s.trialKey!==target.model)return;
   delivered=true;
   if(target.epoch!==learning.epoch()){warn();return}
   if(s.trial)lastTrial={id:target.id,time:performance.now()};
   const record={...target,key,decision,at,channel};
   const saved=persist('supportDelivery',record);
   let answered=false;
   saved.then(ok=>{
    if(ok&&target.epoch===learning.epoch())learning.feedbackChanged(false)
   });
   return async answer=>{
    // Claim the answer before waiting. Two windows cannot both submit
    // revision zero, even if the delivery acknowledgment is still pending.
    if(answered)return;
    answered=true;
    // Mark the physical click immediately. A receipt may arrive after
    // this recording ends, including while another take is already live.
    const respondedAt=Date.now();
    if(target.epoch===learning.epoch())movie()?.maskInput?.('replies',respondedAt);
    if(!await saved||target.epoch!==learning.epoch()){warn();return}
    try{
     const adjusted=answer==='useful'?'yes':null;
     const reply=await api('supportReview',{id:target.id,key,revision:0,respondedAt,answer,outcome:null,adjusted},true);
     if(reply?.saved===false||reply?.error){warn();return}
     if(target.epoch!==learning.epoch())return;
     toast(answer==='useful'?'已记下有效提醒和调整。事前感受与后续结果留空。':'已记下这次感受。可在「提醒与预感」补记后续。');
     learning.feedbackChanged(true)
    }catch{warn()}
   }
  })
 }
 const calm=document.getElementById('calmMark');
 async function markCalm(button=calm){
  if(calm.disabled)return;
  const m=movie(),s=session(),mini=button===calm?null:button.ownerDocument;
  mini?.getElementById('miniCalmStatus')?.remove();
  function explain(message){
   toast(message);
   if(!mini)return;
   // The timer owns miniFeedback and may clear it independently.
   const line=mini.createElement('div');
   line.id='miniCalmStatus';line.setAttribute('role','status');
   line.style.textAlign='center';
   button.parentElement.before(line);
   line.textContent=message;
   setTimeout(()=>line.remove(),3200)
  }
  // canRecord() may itself close a stale part. Read the reason afterwards.
  if(!m?.current||m.closed||m.failure||!s||s.off||s.held||!s.canRecord?.()||
     s.gate?.uncertain||m.current?.rec?.state!=='recording'){
   const reason=s?.held?'录像暂停':m?.state==='away'?'已离开画面':
    m?.state==='stall'?'画面中断':s?.gate?.uncertain?'画面跟踪不稳':'录像未就绪';
   explain(reason+'，未记录平稳。录像恢复后可再点。');
   return
  }
  const stamp=Date.now(),epoch=learning.epoch();
  const before=button.textContent;
  calm.disabled=button.disabled=true;
  let reply;
  try{
   reply=await api('supportCalm',{id:m.id,at:stamp,key:unique(),epoch},true)
  }catch{ /* A missing receipt does not establish whether the write committed. */ }
  setTimeout(()=>{calm.disabled=button.disabled=false;button.textContent=before},1200);
  if(epoch!==learning.epoch()||m!==movie())return;
  if(reply?.saved!==true||reply.error){
   button.textContent='待核对';explain('平稳标记未确认保存，请先核对。');return
  }
  button.textContent='已记平稳';
  toast('已记下此刻没有预感。训练只用按键前的画面和声音。');
  learning.feedbackChanged(true)
 }
 calm.onclick=()=>markCalm();
 return {timing,tick,markCalm,stop:()=>flush(true)}
}
