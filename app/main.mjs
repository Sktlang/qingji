import {names} from './detector.mjs';
import {Session} from './sensors.mjs';
import {wantsCamera} from './presence.mjs';
import {paper,todayPaper,dayKey} from './paper.mjs';
import {installLake} from './lake.mjs';
import {Companion} from './companion.mjs';
import {installTrends} from './trends.mjs';
import {createListening,appendNumbers} from './listening.mjs';
import {createExamples} from './examples.mjs';
import {createPhotoMode} from './photo-mode.mjs';
import {installStudio} from './album.mjs';
import {installOnline} from './review-service.mjs';
import {installWindowSettings} from './window-settings.mjs';
import {createPicker,installEditor} from './choices.mjs';
import {Recorder,recordTransport,lengthText,spaceText} from './recorder.mjs';
import {installReports,titleOf,detailOf} from './status.mjs';
import {installArchive} from './replay.mjs';
import {installReminders} from './reminders.mjs';
import {LongGroup} from './long-events.mjs';
import {installLearning} from './learning.mjs';
import {installSupportLive} from './support-live.mjs';
import {installWorkbench} from './workbench.mjs';
import {caption,labelsOf,moodsOf,dropMedia,nearbySuggestion,checkSignals} from './pairing.mjs';
import {readDuration,fillDuration} from './duration.mjs';
const $=id=>document.getElementById(id);
const show=(id,yes=true)=>{$(id).hidden=!yes};
const txt=(id,text)=>{$(id).textContent=text};
const icon={
 monitor:'<rect x="2.5" y="4" width="19" height="16" rx="4"/><circle cx="12" cy="12" r="3.6"/><path d="M18 7h.01"/>',
 study:'<path d="M20 8V5a2 2 0 0 0-2-2h-3M9 3H6a2 2 0 0 0-2 2v3m0 8v3q0 2 2 2h3m6 0h3q2 0 2-2v-3M8 12l3 3 6-7"/>',
 curve:'<path d="M3 19h18M3 15c4 0 6-8 10-8h3"/><circle cx="18.5" cy="7" r="2.5"/>',
 more:'<circle cx="4" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="20" cy="12" r="1"/>',
 help:'<circle cx="12" cy="12" r="9.5"/><path d="M9 9a3 3 0 1 1 4.5 2.6Q12 12.5 12 14m0 3h.01"/>',
 down:'<path d="m6 9 6 6 6-6"/>',right:'<path d="M4 12h16m-6-6 6 6-6 6"/>',
 bookmark:'<path d="M6 4a1.5 1.5 0 0 1 1.5-1.5h9A1.5 1.5 0 0 1 18 4v17l-6-4-6 4z"/><path d="M9.5 8H15"/>',
 sliders:'<path d="M3 5h11m4 0h3m-18 7h3m4 0h11M3 19h9m4 0h5"/><circle cx="16" cy="5" r="2"/><circle cx="8" cy="12" r="2"/><circle cx="14" cy="19" r="2"/>',
 film:'<rect x="2" y="4" width="20" height="16" rx="3"/><path d="m10 9 5 3-5 3zM6 4v16M18 4v16M2 9h4m12 0h4M2 15h4m12 0h4"/>',
 trend:'<path d="M3 4v16h18M6 14l5-6 4 4 6-7m-5 0h5v5"/>',
 pin:'<rect x="2" y="4" width="20" height="16" rx="3"/><rect x="11" y="11" width="8" height="6" rx="1"/>',
 leave:'<path d="M14 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h9M10 12h12m-4-4 4 4-4 4"/>',
 calendar:'<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18M8 14h.1m4 0h.1m4 0h.1M8 17h.1m4 0h.1"/>',
 note:'<rect x="4" y="3" width="16" height="18" rx="3"/><path d="M8 8h8m-8 4h8m-8 4h5"/>',
 settings:'<path d="M3 7h3m5 0h10M3 17h10m5 0h3"/><circle cx="8.5" cy="7" r="2.5"/><circle cx="15.5" cy="17" r="2.5"/>',
 face:'<path d="M5 9C4 2 20 1 20 9c0 8-5 12-8 12S4 16 5 9M8 10h1m6 0h1m-6 5q2 2 4 0"/>',
 body:'<path d="M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM3 20v-2c0-4 4-5 6-5l3 3 3-3c2 0 6 1 6 5v2"/>',
 mic:'<rect x="9" y="2.5" width="6" height="12" rx="3"/><path d="M5 10.5a7 7 0 0 0 14 0M12 18v3M9 21h6"/>',
 hide:'<path d="M3 3l18 18M5.5 6.5A17 17 0 0 0 2 12c5 7 11 8 15 5M9 5c5-1 10 2 13 7l-2 3M10 10a3 3 0 0 0 4 4"/>',
 play:'<path fill="currentColor" stroke="none" d="M6 5a2 2 0 0 1 3-1.8l12 7a2 2 0 0 1 0 3.6l-12 7A2 2 0 0 1 6 19Z"/>',
 stop:'<rect x="5" y="5" width="14" height="14" rx="3" fill="currentColor"/>',
 plus:'<path d="M12 5v14M5 12h14"/>',check:'<path d="m4 12 5 5L20 6"/>',x:'<path d="M6 6l12 12m0-12L6 18"/>',
 shield:'<path d="M12 2 4 5v6q0 7 8 11 8-4 8-11V5Z"/><path d="m8.5 12 2.5 2.5 5-5"/>',
 cloud:'<path d="M8 18H6C0 18 0 8 6 8a7 7 0 0 1 14 2q6 6-2 8h-2M12 21V11m-4 4 4-4 4 4"/>'
};
function draw(el,name){el.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24">'+icon[name]+'</svg>';el.setAttribute('aria-hidden','true')}
document.querySelectorAll('[data-icon]').forEach(el=>draw(el,el.dataset.icon));
const token=location.hash.substring(1)||sessionStorage.getItem('session')||'';
if(token)sessionStorage.setItem('session',token);
history.replaceState(null,'','/');
import {liveStrip} from './tide.mjs';
const stripNow=liveStrip(caption,titleOf);
async function api(method,data={},keepalive=false){
 // Include the physical click in the recording that is live now, even
 // when the edit concerns a reminder from another day.
 if(method==='supportReview' && data.respondedAt===undefined || method==='supportRemoveCalm' || method==='supportCalm')movie?.maskInput('replies');
 let r;
 const external=['review','illustrate','greeting','dualSend','leadSend','dualProbe'].includes(method);
 try{r=await fetch('/api/'+method,{method:'POST',headers:{'X-Session':token,'Content-Type':'application/json'},body:JSON.stringify(data),cache:'no-store',keepalive,signal:AbortSignal.timeout(method==='illustrate'?155000:external?50000:(method.startsWith('learn')||method.startsWith('lead')||method.startsWith('fusion'))?60000:10000)})}
 catch{throw Error(external?'连接中断，结果未知，没有自动重发。':'本机服务没有响应，请重新打开软件。')}
 const response=await r.json();
 if(!r.ok)throw Error(response.error||'操作未完成。');
 if(['recordSeal','recordFinish','recordDelete','delete','clear','edit','status','save'].includes(method))
  learning.changed(method,data);
 if(method==='clear')online.clear();
 stripNow.record(method,data,response);
 if(method==='status'&&data.via==='quick'){
  if($('records').open)listAction();
  if($('calendar').open)refreshLake()
 }
 return response;
}
function notice(message=''){txt('notice',message);show('notice',!!message)}
let toastTimer;
function toast(message){clearTimeout(toastTimer);txt('toast',message);show('toast');toastTimer=setTimeout(()=>show('toast',false),2500)}
function ping(){api('alive').catch(e=>{if(state!=='entry')stop();notice(e.message)})}
const channels=['face','body','sound'];
const clock=(stamp,date=false)=>new Date(stamp).toLocaleString('zh-CN',{month:date?'2-digit':undefined,day:date?'2-digit':undefined,year:date?'numeric':undefined,hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
let cfg={sensitivity:'normal',delay:30,allowCough:true,interval:10,showCount:true};
let continuous=true,watch=null,closing=Promise.resolve(true);
let filmMode=true,movie=null,finishing=null;
const baseTitle=document.title,transport=recordTransport(token);
let session=null,state='idle',masked=true,event=null,previewItem=null,locked=false,transmitting=false,frozenForDialog=false;
let checkingWindow=false,returnUntil=0,trayActive=false,trayQuit=false,trayAck=0;
function trayState(){
 if(!session)return finishing?'saving':'idle';
 if(session.held)return 'paused';
 if(session.gate&&!session.gate.active)return session.pauseReason||'wait';
 return movie?.current?'recording':movie?'wait':'listening'
}
async function pollTray(){
 if(trayQuit)return;
 let next=850;
 try{
  const result=await api('tray',{state:trayState(),ack:trayAck});
  trayActive=!!result.enabled;
  windowPrefs.reflect(result);
  show('trayLine',trayActive);
  if(!trayActive&&!result.waiting)return;
  if(result.command&&result.seq>trayAck){
   const shutdown=result.command==='quit';
   if(shutdown){trayQuit=true;learning.stop();$('start').disabled=true}
   await reports.timer.finish(true);
   stop(shutdown?'正在保存本场，完成后将退出轻记。':'已从托盘停止，正在保存本场。');
   await Promise.allSettled([closing,finishing,photos.flush()]);
   trayAck=result.seq;
   if(shutdown){
    reminders.close();
    await api('tray',{finish:result.seq});return
   }
   notice('已从托盘停止识别。')
  }
 }catch{
  if(trayQuit){trayQuit=false;trayAck=0;notice('退出未获确认，正在重试。')}
  next=1500
 }
 setTimeout(pollTray,next)
}
$('trayPark').onclick=()=>api('tray',{park:true}).catch(e=>notice(e.message));
$('trayQuit').onclick=()=>api('tray',{quit:true}).catch(e=>notice(e.message));

const returning=()=>performance.now()<returnUntil;
function backToMain(){
 returnUntil=performance.now()+2600;
 window.focus();
 api('window',{restore:true}).catch(()=>{});
}
async function checkWindow(){
 const s=session;
 if(!s||s.cfg.record||checkingWindow||returning()||(watch?.pip&&!watch.pip.closed))return;
 checkingWindow=true;
 try{
  const info=await api('window');
  if(session===s&&!info.parked&&!returning()&&info.minimized&&(!watch?.pip||watch.pip.closed)){
   stop('主窗口已最小化，设备已停止。需要继续记录时，请先打开伴随小窗。');
   if(event)expireMedia(event)
  }
 }catch{if(session===s)stop('无法确认主窗口状态，已停止使用设备。')}
 finally{checkingWindow=false}
}
setInterval(checkWindow,950);
let expiry;
let active={},lastWarnings=[],silent=new Map(),pendingReview=null;
const stage=$('stage'),preview=$('camera');
const listening=createListening();
const photos=createPhotoMode({api,openDialog,notice,idle:()=>state==='idle'});
const trainer=createExamples({api,openDialog,listening,back:endLabeling,
 refreshRecords:()=>{if($('records').open)listAction()}});
const picker=createPicker('',(count,audio)=>{
 $('save').disabled=locked||!count;
 listening.changed(audio)
});
const editEntry=installEditor({api,openDialog});
const reports=installReports({api,toast,notice,flush:()=>movie?.flushMark(),context:()=>{
 const stamp=Date.now();
 return {stamp,recording:movie?.id||'',start:movie?.stamp||0,via:session?'live':'manual',
  activity:watch?.tracker.activity||'',present:!!movie?.current,
  detected:movie?.current?nearbySuggestion(watch?.recent,stamp)?.labels||[]:[]}
}});
const archive=installArchive({api,transport,reports,openDialog,notice});
const reminders=installReminders({api,mini:()=>watch?.pip,toast,maskCue:kind=>movie?.maskInput(kind)});
const desk=installWorkbench({canWatch:()=>!movie&&!session?.cfg.record&&!finishing,announce:toast,
 guardStudy:()=>learning.pendingAudit()});
const windowPrefs=installWindowSettings(api);
const online=installOnline({api,openDialog,loadLocal,applyLocal,toast,windowPrefs});
const learning=installLearning({api,transport,openDialog,desk,online,movie:()=>!!movie,
 resetProfile:()=>session?.setPersonal(null)});
const supportLive=installSupportLive({api,movie:()=>movie,session:()=>session,learning,reminders,toast});
$('movies').onclick=()=>archive.open();
$('deskStop').onclick=()=>{
 if(!movie)return;
 const title=$('pageCapture').closest('dialog')?.querySelector('.dialogHead .x');
 stop();title?.focus({preventScroll:true})
};
function filmUI(){
 stripNow.reflect(movie);
 show('recBar',!!movie);
 document.body.classList.toggle('recordActive',!!movie?.current);
 document.body.classList.toggle('recordMuted',!!movie?.current&&!movie.audio);
 if(!movie){desk.capture();document.title=baseTitle;reports.refresh();return}
 const live=!!movie.current,paused=movie.state==='hold';
 const status=live?(movie.audio?'录像中 · 含声音':'录像中 · 无声音'):
  paused?'录像暂停 · 正在查看':movie.state==='stall'?'录像暂停 · 画面中断':movie.state==='away'?'录像暂停 · 等候入镜':'录像准备中';
 desk.capture(status,live);
 $('recBar').classList.toggle('taking',live);
 txt('recStatus',status);txt('recTime',lengthText(movie.elapsed));
 txt('recDisk','本机已存 '+spaceText(movie.bytes)+(movie.free?'　可用 '+spaceText(movie.free):'')+(movie.avCueMiss?' · 现场索引不完整，请复查录像':''));
 const title=(live?'● ':'')+status+' · '+baseTitle;
 if(document.title!==title)document.title=title;
 reports.refresh()
}
setInterval(()=>{if(movie)filmUI()},1000);
function endMovie(){
 if(!movie)return;
 const old=movie;
 movie=null;filmUI();
 finishing=old.close().then(info=>{
  if(old.failure)notice(old.failure+' 请到「录像回看」核对已保存的内容。');
  else if(info)toast(info.parts?'本机录像已保存 · '+lengthText(info.duration)+(old.missedParts?' · 有中断时段没录到画面':' · 点「录像回看」查看'):'本场没有录到画面，已填写的状态仍在日记。')
 }).catch(()=>notice('本次录像没有正常结束，请打开「录像回看」检查。')).finally(()=>{
  finishing=null;
  if(state==='idle')setStart('idle')
 })
}
$('inspectSound').checked=false;
$('useExamples').checked=false;
for(let k=0;k<21;k++)$('bars').append(document.createElement('b'));
function meter(rms){
 $('meter').value=Math.min(1,rms*7);
 const peak=Math.min(106,rms*670);
 [...$('bars').children].forEach((el,i)=>{el.style.height=(7+(7+peak)*(.32+.68*Math.cos((i-10)*.13))*(.5+.5*Math.sin(i*6.91+performance.now()/130)**2))+'px'})
}
meter(0);
function selected(){return Object.fromEntries(channels.map(k=>[k,$(k).checked]))}
function setStart(mode){
 const running=mode!=='idle';
 photos.ui(running);
 const onlySound=$('sound').checked&&!$('face').checked&&!$('body').checked;
 const canFilm=$('face').checked||$('body').checked;
 $('filmMode').disabled=!canFilm;
 $('filmMode').title=canFilm?'在场期间连续保存本机录像':'请先开启面部或头肩';
 show('reportTools',mode!=='starting');
 show('quickMark',mode==='live'&&!!watch);
 show('urgeMark',mode==='live');
 show('calmMark',mode==='live'&&filmMode);
 show('timeEvent',mode==='live'&&!!watch);
 show('manual',!filmMode||$('inspectSound').checked);
 txt('manualLabel',filmMode?'暂停并回听':'手动记一次');
 txt('inspectLabel',filmMode?'另外开启声音选段工具':'手动标记时回听前 6 秒');
 txt('inspectTip',filmMode?'可暂停回听前 6 秒，另存声音特征':'仅在内存中暂留，可选存特征数字');
 show('presenceChoice',!running&&onlySound);
 $('presenceOnly').disabled=running||!onlySound;
 if(!running){
  if(!onlySound)$('presenceOnly').checked=false;
  txt('presenceHint',$('presenceOnly').checked?'离开即暂停声音，不保留复核图片':'未勾选时，离开后仍会记录声音');
  const hint=onlySound?($('presenceOnly').checked?'检测到人脸才记录声音。':'仅用麦克风，无法判断你是否离开。'):
    $('body').checked||$('face').checked?'离开镜头自动暂停，稳定入镜约 1 秒后恢复。':'先选一项，或直接手动记录。';
  txt('lead',filmMode?($('sound').checked?'画面和环境声':'无声画面')+'加密存本机，可回看标记前 10 秒。最小化继续录，离席暂停。':
    (canFilm||onlySound?(continuous?'自动记下候选，不保存整场录像。':'每组候选由你确认，不保存整场录像。'):'')+hint+(continuous?($('face').checked&&$('sound').checked?'可自动合并眨眼、皱鼻和清嗓。':'可随时补记感受。'):'相近信号合并后再请你确认。'))
 }
 $('start').querySelector('span').textContent=finishing?'正在保存录像…':mode==='starting'?'取消启动':running?(filmMode?'停止录像与识别':'停止识别'):filmMode?'开始录像与识别':continuous?'开始持续记录':'开始识别';
 show('modes',!running);
 $('home').classList.toggle('watching',mode==='live'&&!!watch);
 draw($('start').querySelector('i'),running?'stop':'play');
 $('start').disabled=trayQuit||!!finishing||(!running&&!Object.values(selected()).some(Boolean));
 $('manual').disabled=mode==='starting';
 show('inspectChoice',!running&&$('sound').checked);
 $('inspectSound').disabled=running||!$('sound').checked;
 show('examplesChoice',!running&&$('sound').checked);
 $('useExamples').disabled=running||!$('sound').checked;
 show('markSound',false);
 show('traceOn',mode==='live'&&!!active.sound&&!!active.inspectSound&&!active.examples);
 txt('traceOn',filmMode?'声音选段工具已开 · 点「暂停并回听」':'回听已开 · 听到后点“手动记一次”');
 show('pairState',mode==='live'&&!!active.face&&!!active.sound);
 if(mode==='live')txt('pairState','正在准备面部和声音的组合识别…');
 for(const k of channels){
  $(k).disabled=running;show(k,!running);show(k+'State',running);
  if(running)channelStatus(k,mode==='starting'&&$(k).checked?'准备中':'未启用',false)
 }
 desk.setup(mode)
}
function channelStatus(k,s,ok){
 if($(k+'State').textContent!==s)txt(k+'State',s);
 $(k+'State').classList.toggle('good',ok)
}
for(const k of channels)$(k).onchange=()=>{
 photos.changed();
 if(!$('sound').checked)$('inspectSound').checked=$('useExamples').checked=false;
 if(filmMode&&!$('face').checked&&!$('body').checked)modeSelect(true,false);
 else setStart('idle')
};
$('inspectSound').onchange=()=>setStart('idle');
$('presenceOnly').onchange=()=>setStart('idle');
function resetChannels(){for(const k of channels)show(k+'State',false)}
function modeSelect(enabled,film=false){
 if(state!=='idle')return;
 continuous=enabled;filmMode=film;
 $('filmMode').setAttribute('aria-pressed',String(filmMode));
 $('ongoing').setAttribute('aria-pressed',String(continuous&&!filmMode));$('single').setAttribute('aria-pressed',String(!continuous));
 setStart('idle')
}
$('filmMode').onclick=()=>modeSelect(true,true);
$('ongoing').onclick=()=>modeSelect(true);$('single').onclick=()=>modeSelect(false);
function idle(){
 txt('soundTypes',cfg.allowCough?'吸鼻、清嗓、咳嗽、持续尖锐声':'吸鼻、清嗓、持续尖锐声');
 state='idle';active={};stage.className='';show('home');show('check',false);show('captured',false);
 txt('headline','记录方式');modeSelect(continuous,filmMode);
 txt('statusText','设备未开启');txt('stageMsg','无需登录，可以离线使用');
 paper($('homePaper'),dayKey());show('homePaper');
 for(const k of ['mask','camera','focusGuide','level','soundView'])show(k,false);
 show('stageBottom',false);setStart('idle');meter(0)
}
function stop(msg=''){
 supportLive.stop();
 reports.timer.enable(false);returnUntil=0;
 presenceNotice('');reminders.clear(true);
 endMovie();
 photos.stop();
 $('useExamples').checked=false;
 if(event)expireMedia(event);
 if(watch){closing=watch.close();watch=null}
 session?.close();session=null;frozenForDialog=false;silent.clear();
 if(state!=='entry')idle();else{txt('statusText','采集已停止');show('mask',false)}
 notice(msg);
}
function liveUI(){
 state='live';show('home');show('check',false);show('captured',false);
 show('homePaper');
 const camera=wantsCamera(active);
 stage.className=camera&&masked?'live quiet':'live';
 show('camera',camera&&!masked);show('focusGuide',camera&&!masked);
 show('soundView',!camera);show('bars',active.sound);
 txt('soundTitle','声音在本机识别');
 show('mask',camera);$('mask').querySelector('span').textContent=masked?'显示预览':'隐藏预览';
 draw($('mask').querySelector('i'),'hide');
 show('stageBottom');
 setStart('live');
 presenceUI(!session?.gate||session.gate.active);
 notice(lastWarnings.length?lastWarnings.join('，')+'。其他已开启的项目可以继续使用。':'')
}
let presenceTimer;
function presenceNotice(message,restored=false){
 clearTimeout(presenceTimer);
 const el=$('presenceBanner');
 el.hidden=!message;el.textContent=message;el.classList.toggle('restored',restored);
 if(restored)presenceTimer=setTimeout(()=>presenceNotice(''),3500)
}
function presenceUI(present){
 if(state!=='live')return;
 photos.ui(true,present);
 reports.timer.enable(!!watch&&present&&!session?.held);
 const camera=wantsCamera(active);
 stage.classList.toggle('away',!present);
 show('level',present&&active.sound);show('traceOn',present&&active.sound&&active.inspectSound&&!active.examples);
 show('markSound',present&&active.sound&&active.examples);
 show('pairState',present&&active.face&&active.sound);
 if(!present){
  const stalled=session?.pauseReason==='stall';
  txt('statusText',stalled?'画面中断 · 已暂停':'未检测到人 · 已暂停');
  txt('headline',stalled?'等待画面恢复':'等你入镜');
  txt('lead',stalled?'摄像头暂时没有新画面。画面恢复后会自动确认在场。':'摄像头只在本机检查是否有人。稳定入镜约 1 秒后自动恢复，其他人入镜也可能触发。');
  txt('stageMsg',active.sound?'麦克风已静音 · 暂停计时':'自动记录和计时已暂停');
  for(const k of channels)if(active[k])channelStatus(k,k==='sound'?'已静音':'已暂停',false);
  return
 }
 txt('statusText',camera?(masked?'已入镜 · 画面已隐藏':'已入镜 · 本机识别'):'仅麦克风 · 无在场检测');
 txt('stageMsg',camera?'已入镜，保持自然就好':'不需要特意发出声音');
 txt('headline',movie?'自然活动就好':watch?'正在持续记录':'自然活动就好');
 txt('lead',(camera?(active.presenceOnly?'摄像头只判断是否在场。':'离开镜头会自动暂停。'):'只开了麦克风，离开后仍会记录声音。')+
  (movie?'最小化继续录像，点标记可回看前 10 秒。':watch?'候选自动计数，想核对时再点开。':'随时可以停止，也可以手动记一次。'));
}
function updateStatus(info){
 if(state!=='live')return;
 supportLive.tick(info);
 if(session?.gate&&!session.gate.active){
  const text=info.checking?'正在确认入镜 · 已暂停':session.pauseReason==='stall'?'画面中断 · 已暂停':'未检测到人 · 已暂停';
  if($('statusText').textContent!==text)txt('statusText',text);
  return
 }
 watch?.observe(info);
 if(session?.gather?.pending)checkSignals(session.gather.pending,info.valid);
 const {face,pose,mic,cooldown}=info;
 const camera=active.face||active.body;
 if(active.face)channelStatus('face',{missing:'重新跟踪',wait:info.valid[0]?'上看和张口':'适应中',ok:info.oblique?'部分识别':'识别中'}[face],!!info.valid[0]);
 if(active.body){
  const msg=face==='ok'&&pose==='ok'?'识别中':(face==='wait'||pose==='wait')?'适应中':face==='ok'?'仅头部':pose==='ok'?'仅肩部':'重新跟踪';
  channelStatus('body',msg,face==='ok'||pose==='ok');
 }
 if(active.sound)channelStatus('sound',mic==='ok'?'识别中':'准备中',mic==='ok');
 if(active.face&&active.sound){
  const ok=info.valid[0]&&info.valid[3];
  const status=ok?'面部和声音均已就绪 · 可识别组合':
    face==='missing'?'正在重新跟踪面部 · 组合识别暂缓':
    face==='wait'?'正在适应面部 · 自然朝向摄像头即可':'等待麦克风采样 · 暂时无法识别组合';
  if($('pairState').textContent!==status)txt('pairState',status);
  $('pairState').classList.toggle('ready',ok)
 }
 let message=active.presenceOnly?'在场检测已开 · 仅识别声音':camera?'已入镜，保持自然就好':'声音只在本机处理';
 if(camera){
  if(info.uncertain)message='正在重新跟踪画面';
  else if(face==='missing')message='仍在镜头内 · 正在重新跟踪面部';
  else if(active.face&&info.oblique)message='仍在镜头内 · 角度较大，上看和张口暂缓识别';
  else if(face==='wait'&&active.face&&info.valid[0])message='已可识别上看和张口 · 其他动作适应中';
  else if(face==='wait'||(active.body&&pose==='wait'))message='保持自然坐姿约 3 秒，正在适应';
  else if(active.body&&pose==='missing')message='稍坐远一点，让双肩入镜';
 }
 if(cooldown)message='暂不提醒，还有 '+cooldown+' 秒';
 if($('stageMsg').textContent!==message)txt('stageMsg',message);
}
function start(){
 if(finishing||trayQuit)return;
 if(state!=='idle'){stop();return}
 returnUntil=0;presenceNotice('');learning.begin();reminders.clear(true);notice();lastWarnings=[];masked=true;state='starting';setStart('starting');
 stage.className='starting';show('homePaper');show('stageBottom');
 txt('headline','正在准备');txt('lead','请在浏览器提示中允许所选设备。点停止可关闭设备。');
 txt('statusText','等待设备权限');txt('stageMsg','仅请求你选择的设备');
 const groupLong=new LongGroup();let absent=false;
 const s=new Session({...selected(),record:filmMode,presenceOnly:$('presenceOnly').checked&&!$('face').checked&&!$('body').checked&&$('sound').checked,
  examples:$('sound').checked&&$('useExamples').checked,inspectSound:$('sound').checked&&$('inspectSound').checked,photos:photos.enabled(),
  sensitivity:cfg.sensitivity,allowCough:cfg.allowCough,continuous,interval:cfg.interval,showCount:cfg.showCount},preview,{
  profile:()=>learning.profile(filmMode),
  timing:signal=>{if(session===s&&state==='live'&&!s.held)supportLive.timing(signal)},
  longHit:e=>{
   if(session!==s)return;
   movie?.flushLong?.(e);
   if(e.verdict==='ordinary')return;
   reminders.hit(groupLong.next(e.kind,performance.now()),{label:e.kind,uncertain:e.verdict==='unsure'});
  },
  stage:t=>{if(session===s)txt('statusText',t)},
  on:(options,warnings)=>{
   if(s!==session)return;
   active=options;lastWarnings=warnings;
   if(continuous)watch=new Companion(options,{api,notice,markSound:markRecent,picture:photos.store,photoOn:photos.enabled,
    quick:reports.quick,calm:supportLive.markCalm,timer:reports.timer,backToMain,span:(ref,label,ms)=>movie?.span(ref,label,ms),cue:(group,item)=>movie?.observed(group,item),reminders,
    inspect:e=>{if(s===session&&state==='live'){s.freeze();entry(e)}},
    stop:()=>{if(session===s)stop('已停止采集，统计留在本机。')}
   });
   if(options.record){
    movie=new Recorder({api,transport,session:s,tracker:watch.tracker,changed:filmUI,
      fatal:message=>{if(s===session)stop(message)}});
    filmUI()
   }
   liveUI();
   if(document.querySelector('dialog[open]')&&!options.record){s.freeze();frozenForDialog=true;txt('statusText','采集已暂停')}
  },
  remind:(group,item)=>{if(session===s)reminders.hit(group,item)},
  pause:()=>{if(session===s){supportLive.stop();reports.timer.enable(false);presenceNotice('');absent=false;groupLong.reset();reminders.clear();movie?.pause('hold');watch?.pause()}},
  presence:(here,reason)=>{if(session===s){
   if(!here){
    supportLive.stop();
    reports.timer.enable(false);groupLong.reset();reminders.clear();
    absent=reason==='away'||reason==='stall';
    if(absent){
     presenceNotice((reason==='stall'?'画面中断':'已离开画面')+' · 识别暂停，稳定入镜后自动恢复');
     reminders.absence(reason)
    }else presenceNotice('')
   }else if(absent){
    absent=false;reminders.clear();presenceNotice('已重新入镜 · 识别和有效时长已恢复',true)
   }
   if(here)movie?.begin();else movie?.pause(reason);
   watch?.presence(here,reason);presenceUI(here)
  }},
  lowSound:(result,time)=>{if(session===s)movie?.lowSound(result,time)},
  state:updateStatus,meter,muted:label=>(silent.get(label)||0)>Date.now(),
  hit:e=>{
   if(session!==s)return;
   if(watch){watch.hit(e,s.ready());return}
   entry(e)
  },
  error:m=>{if(session===s)stop(m)}
 });
 session=s;s.open()
}
$('start').onclick=start;
$('mask').onclick=()=>{
 if(state==='entry'){stop();return}
 if(state==='live'){masked=!masked;liveUI()}
};
function clearMedia(id){
 for(const a of $(id).querySelectorAll('audio')){a.pause();a.removeAttribute('src');a.load()}
 $(id).replaceChildren()
}
function renderMedia(id,item){
 clearMedia(id);
 if(item.mode==='audio'){
  const audio=document.createElement('audio');audio.controls=true;audio.preload='metadata';audio.src=item.media[0];
  audio.setAttribute('controlsList','nodownload');$(id).append(audio)
 }else{
  item.media.forEach((src,i)=>{
   const fig=document.createElement('figure'),img=document.createElement('img'),cap=document.createElement('figcaption');
   img.src=src;img.alt='第 '+(i+1)+' 帧，点击放大';img.tabIndex=0;img.setAttribute('role','button');
   img.onclick=()=>{
    const view=document.createElement('dialog');view.className='enlarge';
    const close=document.createElement('button');close.textContent='关闭大图';close.onclick=()=>view.close();
    const image=document.createElement('img');image.src=src;image.alt='本次动作画面';
    view.append(image,close);view.onclose=()=>view.remove();document.body.append(view);view.showModal()
   };
   img.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();img.click()}};
   cap.textContent='+'+(item.offsets[i]/1000).toFixed(2)+' 秒';
   fig.append(img,cap);$(id).append(fig)
  })
 }
}
function openPreview(item){
 if(!item?.media?.length||!event||transmitting||locked||trainer.active())return;
 previewItem=item;
 show('teachAuto',!!active.examples&&item.mode==='audio'&&!!item.teaching);
 clearMedia('sample');show('aiResult',!!item.observation);txt('aiResult',item.observation||'');
 show('mediaTabs',!!event.alternate);
 for(const mode of ['Image','Audio'])$('view'+mode).setAttribute('aria-pressed',String(mode.toLowerCase()===item.mode));
 const privateImage=item.mode==='image'&&masked;
 show('reveal',privateImage);show('askCloud',!item.observation);
 if(!privateImage)renderMedia('sample',item);
 txt('sampleNote',item.mode==='image'?(privateImage?'图片已隐藏，想看时再点开。':'点图片可放大。'):'约 '+item.duration.toFixed(1)+' 秒，点播放才能听到。');
 $('askCloud').querySelector('i').nextSibling.nodeValue=event.alternate?'仅复核这次'+(item.mode==='image'?'画面':'声音'):'让 AI 复核这一次'
}
function switchPreview(mode){
 if(!event||!event.alternate)return;
 openPreview(event.mode===mode?event:event.alternate)
}
$('viewImage').onclick=()=>switchPreview('image');
$('viewAudio').onclick=()=>switchPreview('audio');
function entry(e,soundSnapshot=null){
 clearTimeout(toastTimer);show('toast',false);
 notice();state='entry';event=e;locked=false;
 if(movie)e.recording=movie.id;
 show('homePaper',false);
 show('home',false);show('check');$('note').value='';
 fillDuration($('entrySeconds'),e.spanMs);
 const manual=!e.media;
 const detected=manual&&!e.suggested?[]:labelsOf(e);
 picker.reset({chosen:detected,detected,audio:!!soundSnapshot});
 show('mediaTabs',false);
 $('save').querySelector('i').nextSibling.nodeValue=e.ref?'确认并记下':'记在本机';
 txt('skip',e.ref?'跳过感受，保留计数':'跳过，不保存');
 const pendingShot=!e.ref&&photos.enabled()&&[e,e.alternate].some(m=>m?.mode==='image'&&m.media?.length);
 show('shotHint',!!e.photoRef||pendingShot);
 txt('shotHint',e.photoRef?'正在核对本机留图…':pendingShot?'已开启留图。记下动作时可留一帧，跳过不留图。':'');
 e.photoRef?.pending?.then(kept=>{
  if(event===e)txt('shotHint',kept?'本组已留一张照片。跳过感受仍保留，标误报会删除。':'本组没有留图。')
 });
 txt('falseHit',detected.length>1?(e.ref?'整组误报，扣除':'整组误报'):e.ref?'误报，减去这次':'这是误报');
 stage.className=manual&&!soundSnapshot?'':'sample';
 txt('candidateTime',(manual?(e.suggested?'手动记录 · 已预选 '+detected.length+' 项':'手动记录'):'自动提示 '+detected.length+' 项')+'  ·  '+clock(e.stamp));
 const hint=e.suggested?'金点是刚才 3 秒内的提示。可补选或取消。':'';
 txt('reason',hint||e.reason||'选出一起出现的项目。感受和备注可以留空。');
 txt('statusText',session?'已暂停采集':'设备未开启');show('mask',!!session);
 $('mask').querySelector('span').textContent='结束识别';draw($('mask').querySelector('i'),'stop');
 for(const id of ['camera','focusGuide','soundView','level','aiResult','saveError'])show(id,false);
 show('stageBottom',manual&&!soundSnapshot);txt('stageMsg',e.ref?'沿用刚才的候选，不重复计数':'只有点击“记在本机”才会保存文字');
 show('captured',!manual);show('falseHit',!manual||!!e.ref);show('askCloud',!manual);
 if(soundSnapshot){
  txt('reason',hint?hint+'请试听后确认选段和声音类别。':'先试听再选声音类别。选段太短或夹杂别的声音时，可调整范围。');
  listening.open(soundSnapshot,e.stamp);
  expiry=setTimeout(()=>expireMedia(e),Math.max(0,120000-(Date.now()-e.stamp)))
 }
 if(!manual){
  openPreview(e);
  txt('expiryNote','复核用的临时片段会在 2 分钟后清除。');
  show('expiryNote');expiry=setTimeout(()=>expireMedia(e),Math.max(0,120000-(Date.now()-e.stamp)));
 }
 $('question').focus({preventScroll:true})
}
$('reveal').onclick=()=>{
 if(!previewItem?.media?.length)return;
 renderMedia('sample',previewItem);show('reveal',false);txt('sampleNote','点图片可放大。');
};
function expireMedia(e){
 if(e&&event===e&&trainer.active()){
  trainer.expire();stage.className='';show('stageBottom');
  txt('stageMsg','已清除临时片段。已保存的样本可以在样本库管理。')
 }
 if(e&&event===e&&listening.active()){
  listening.clear();picker.hideSound();stage.className='';show('stageBottom');
  txt('stageMsg','回听片段已清除。仍可以记下文字。');
  txt('reason','没有保留录音和选段特征。');
  return
 }
 if(!e?.media?.length||event!==e)return;
 for(const dialog of document.querySelectorAll('dialog.enlarge'))dialog.close();
 if($('consent').open&&!transmitting)$('consent').close();
 if($('prefs').open)online.expired();
 pendingReview=null;dropMedia(e);previewItem=null;show('mediaTabs',false);
 clearMedia('sample');clearMedia('reviewMedia');
 show('askCloud',false);show('teachAuto',false);show('reveal',false);show('expiryNote',false);
 txt('sampleNote','临时片段已清除。仍可以记录感受，或直接跳过。');
 if(!e.photoRef)show('shotHint',false);
}
function labelSound(trace,stamp){
 const e=event;
 for(const audio of $('sample').querySelectorAll('audio'))audio.pause();
 show('captured',false);show('check',false);show('stageBottom',false);
 stage.className='sample';
 trainer.open(trace,{stamp,deadline:e.stamp+120000,auto:!e.trainingOnly,expire:()=>expireMedia(e),
  saved:e.marked??=[],remember:rows=>{if(event===e)e.marked=rows}});
}
function markRecent(){
 if(state!=='live'||!active.examples||!active.sound||!session||session.held||document.querySelector('dialog[open]'))return;
 const snapshot=session.recentSound();
 if(!snapshot){toast('还没有连续的声音数据，请稍等一下。');return}
 const e={stamp:Date.now(),label:'other',trainingOnly:true};
 session.freeze();entry(e);
 expiry=setTimeout(()=>expireMedia(e),120000);
 labelSound(snapshot,e.stamp)
}
$('markSound').onclick=markRecent;
$('teachAuto').onclick=()=>{
 if(!event||!active.examples||!previewItem?.teaching||previewItem.mode!=='audio'||trainer.active()||locked||transmitting)return;
 if(Date.now()>=event.stamp+120000){expireMedia(event);return}
 const t=previewItem.teaching;
 labelSound({...t,samples:t.samples.slice(),windows:t.windows.slice()},previewItem.stamp)
};
function endLabeling(count){
 if(!event||!trainer.active())return;
 if(event.trainingOnly){finish(count?'已保存 '+count+' 条样本，日记和次数不变':'已跳过，未新增样本');return}
 trainer.clear();show('stageBottom',false);stage.className='sample';show('captured');show('check');
 $('question').focus({preventScroll:true})
}
$('manual').onclick=()=>{
 if(state!=='live'&&state!=='idle')return;
 const stamp=Date.now(),wanted=state==='live'&&active.inspectSound&&active.sound;
 const snapshot=wanted?session.recentSound():null;
 const group=watch?.recent||session?.gather?.pending;
 if(group)checkSignals(group,session.ready());
 const suggestion=state==='live'?nearbySuggestion(group,stamp):null;
 if(suggestion&&group?.photoRef)suggestion.photoRef=group.photoRef;
 if(state==='live'){
  session.freeze();
  if((watch&&suggestion)||(snapshot&&[watch?.recent?.mode,watch?.recent?.alternate?.mode].includes('audio')&&stamp-watch.recent.stamp<=snapshot.samples.length/16)){
   watch.drop();watch.refresh()
  }
 }
 entry(suggestion||{label:'other',stamp,reason:wanted&&!snapshot?'刚才没有连续的声音数据，可以直接记下这次。':''},snapshot)
};
function resetEvent(){
 clearTimeout(expiry);
 trainer.clear();show('teachAuto',false);
 listening.clear();
 if(!event)return;
 dropMedia(event);event=previewItem=null;picker.reset();show('mediaTabs',false);
 $('note').value='';clearMedia('sample');clearMedia('reviewMedia');
 pendingReview=null;txt('aiResult','')
}
function finish(msg){
 const delay=event?.trainingOnly&&session?Math.max(0,(session.okAfter-performance.now())/1000):cfg.delay;
 resetEvent();notice();
 if(session){liveUI();session.resume(watch?0:delay);watch?.resume()}
 else idle();
 if(msg)toast(msg);
 $('headline').focus({preventScroll:true});
}
async function uncount(){
 if(!event?.ref)return true;
 locked=true;
 const ok=await event.tracker.remove(event.ref);
 locked=false;
 if(!ok){txt('saveError','这次候选尚未从统计中移除，请检查本机存储后再试。');show('saveError');return false}
 return true
}
$('falseHit').onclick=async()=>{
 if(locked||!event||trainer.active())return;
 if(event.ref){
  if(await uncount()){
   movie?.dismissed(event.ref);
   locked=true;
   const removed=await photos.remove(event);locked=false;
   finish('已从候选次数中减去这次误报');
   if(!removed)notice('这组照片暂未删除，请在日历的“今日奇遇”中检查。')
  }
  return
 }
 for(const label of labelsOf(event))silent.set(label,Date.now()+Math.max(90000,2*cfg.delay*1000));
 finish('已忽略，暂时减少同类提醒')
};
$('skip').onclick=()=>{
 if(!locked&&event&&!trainer.active())finish(event.ref?(event.photoRef?'已跳过感受，候选计数和已留照片不变':'已跳过感受，保留候选计数'):'已跳过，未保存')
};
$('save').onclick=async()=>{
 if(locked||!event||trainer.active())return;
 const {labels,moods,soundLabel}=picker.read();
 if(!labels.length)return;
 locked=true;$('save').disabled=true;show('saveError',false);
 try{
  const spanMs=readDuration($('entrySeconds'));
  const soundStats=listening.selected();
  listening.stop();
  if(event.ref&&!(await event.tracker.flush()))throw Error('频率记录未写入，请检查本机存储。');
  const link=event.ref?{block:event.ref.id,original:event.label,originals:labelsOf(event)}:{};
  await api('save',{label:labels[0],mood:moods[0]||'',note:$('note').value,stamp:event.stamp,spanMs,...link,
   ...(event.recording?{recording:event.recording}:{}),
   ...(labels.length>1?{labels}:{}),...(moods.length>1?{moods}:{}),...(soundStats?{soundStats,...(labels.length>1?{soundLabel}:{})}:{})});
  const visual=labels.some(k=>['eyes','nose','lookUp','mouth','nod','shake','shoulder'].includes(k));
  const removed=visual||await photos.remove(event);
  const retained=visual&&(event.photoRef?await event.photoRef.pending:!event.ref&&await photos.store(event));
  finish(retained?'已记在本机，照片可在日历查看':soundStats?(event.recording?'已保存选段特征，整场录像另存':'已保存选段特征，没有保存录音'):'已记在本机');
  if(!removed)notice('这组照片暂未删除，请在日历的“今日奇遇”中检查。')
 }catch(e){txt('saveError',e.message);show('saveError')}
 finally{locked=false;$('save').disabled=!picker.read().labels.length}
};
function openDialog(id){
 listening.stop();
 if(state==='live'&&session&&!session.held&&!session.cfg.record){session.freeze();frozenForDialog=true;txt('statusText','采集已暂停')}
 desk.present($(id))
}
for(const b of document.querySelectorAll('[data-dismiss]'))b.onclick=()=>b.closest('dialog').close();
for(const d of document.querySelectorAll('dialog'))d.addEventListener('close',()=>{
 if(frozenForDialog&&!document.querySelector('dialog[open]')&&state==='live'&&session){
  frozenForDialog=false;
  session.resume(Math.ceil(Math.max(0,session.okAfter-performance.now())/1000));watch?.resume();liveUI()
 }
});
$('about').onclick=()=>openDialog('help');
function loadLocal(){
 $('sens').value=cfg.sensitivity;$('delay').value=String(cfg.delay);$('allowCough').checked=cfg.allowCough;
 $('interval').value=String(cfg.interval);$('showCount').checked=cfg.showCount
}
function applyLocal(){
 cfg={sensitivity:$('sens').value,delay:Number($('delay').value),allowCough:$('allowCough').checked,
  interval:Number($('interval').value),showCount:$('showCount').checked};
 if(state==='idle')txt('soundTypes',cfg.allowCough?'吸鼻、清嗓、咳嗽、持续尖锐声':'吸鼻、清嗓、持续尖锐声')
}
function reviewDestination(){
 const p=pendingReview;
 if(!p||p.original!==event||p.item!==previewItem||!$('consent').open)return;
 p.route=online.read(p.mode);
 txt('destination',p.route?p.route.description+'\n'+p.route.endpoint:'请先配置当前用途的线上 AI。');
 $('sendOnce').disabled=!p.route
}
$('singleSettings').onclick=()=>{
 if(!pendingReview||transmitting)return;
 for(const audio of $('reviewMedia').querySelectorAll('audio'))audio.pause();
 online.edit(pendingReview.mode,reviewDestination)
};
function requestReview(){
 const item=previewItem;
 if(!event||!item?.media?.length||transmitting||locked||trainer.active())return;
 if(Date.now()-event.stamp>=120000){expireMedia(event);return}
 for(const audio of $('sample').querySelectorAll('audio'))audio.pause();
 if(!online.read(item.mode)){
  online.edit(item.mode,()=>{if(item===previewItem)requestReview()});return
 }
 pendingReview={mode:item.mode,original:event,item};
 renderMedia('reviewMedia',item);
 txt('cloudWhat',item.mode==='image'?'仅发送这 '+item.media.length+' 张图片，不带声音。':'仅发送这段约 '+item.duration.toFixed(1)+' 秒的声音，不带画面。');
 show('cloudError',false);show('sendOnce');txt('sendOnce','确认发送这一次');$('sendOnce').disabled=false;
 openDialog('consent');reviewDestination();$('cancelCloud').focus()
}
$('askCloud').onclick=requestReview;
$('consent').addEventListener('close',()=>{clearMedia('reviewMedia');pendingReview=null});
$('consent').addEventListener('cancel',e=>{if(transmitting)e.preventDefault()});
$('sendOnce').onclick=async()=>{
 const p=pendingReview;
 if(!p||!event||p.original!==event||p.item!==previewItem||transmitting||!$('consent').open)return;
 if(Date.now()-event.stamp>=120000){expireMedia(event);return}
 if(!online.current(p.route)){
  reviewDestination();txt('cloudError','设置已变化，请重新核对本次服务。');show('cloudError');return
 }
 transmitting=true;pendingReview=null;
 const buttons=[...$('consent').querySelectorAll('button')];
 for(const b of buttons)b.disabled=true;
 txt('sendOnce','复核中…');
 try{
   const response=await api('review',{approved:true,requestId:crypto.randomUUID(),...p.route.config,
      mode:p.mode,media:p.item.media.map(src=>src.split(',')[1])});
   if(p.original===event&&p.item===previewItem){
    p.item.observation='AI 观察到的现象为「'+response.observation+'」。请按实际感受确认。';
    txt('aiResult',p.item.observation);
    show('aiResult');show('askCloud',false);
   }
   $('consent').close()
 }catch(e){
   txt('cloudError',e.message+' 如需重试，请关闭本页后重新确认。');show('cloudError');show('sendOnce',false)
 }finally{transmitting=false;for(const b of buttons)b.disabled=false}
};
function renderList(items,list=$('entries'),remove=id=>listAction('delete',{id}),onEdit=displayBook){
 const isDay=list.id==='dayNotes';
 list.replaceChildren();
 if(!isDay){
  const groups=new Map(),box=$('entryCombos');
  for(const row of items){
   const labels=labelsOf(row);if(labels.length<=1)continue;
   const key=caption(labels);groups.set(key,1+(groups.get(key)||0))
  }
  const top=[...groups].sort((a,b)=>b[1]-a[1])[0];
  box.textContent=top?'记录中常见的组合　'+top[0]+'　· '+top[1]+' 次':'';
  box.hidden=!top
 }
 if(!items.length){
  if(isDay){list.textContent='这天还没写过。想留点什么，点「写一句」就好。';return}
  const empty=document.createElement('div'),symbol=document.createElement('i'),title=document.createElement('strong'),hint=document.createElement('span');
  empty.className='deskEmpty';draw(symbol,'note');title.textContent='还没有文字记录';
  hint.textContent='在「实时记录」里点「填写抽动状态」，就能记下当时的感受。';
  empty.append(symbol,title,hint);list.append(empty);return
 }
 const prior=new Map(),last=new Map();
 for(const row of items.filter(r=>r.soundStats).sort((a,b)=>a.stamp-b.stamp)){
  const key=row.soundLabel||row.label;
  prior.set(row.id,last.get(key));last.set(key,row)
 }
 for(const row of items){
  const article=document.createElement('article'),time=document.createElement('time'),title=document.createElement('b'),button=document.createElement('button');
  title.textContent=row.label==='memo'?'随记':row.status?titleOf(row):caption(labelsOf(row));
  time.textContent=row.label==='memo'?(isDay?'':row.day):(isDay?'':(row.day||dayKey(new Date(row.stamp)))+' ')+clock(row.stamp);
  button.textContent='删除';button.setAttribute('aria-label','删除 '+time.textContent+' 的记录');
  button.onclick=async()=>{if(confirm('删除这条本机记录？'))await remove(row.id)};
  const actions=document.createElement('div');actions.className='entryActions';
  button.className='deleteEntry';actions.append(button);
  if(row.label!=='memo'){
   const edit=document.createElement('button');edit.textContent='修改';edit.className='editRow';
   edit.setAttribute('aria-label','修改 '+time.textContent+' 的记录');
   edit.onclick=()=>row.status?reports.open({row,done:async()=>onEdit(await api('list'))}):editEntry(row,onEdit);actions.prepend(edit)
  }
  if(row.recording&&!session?.cfg.record){
   const replay=document.createElement('button');replay.className='openClip';replay.textContent='回看';
   replay.setAttribute('aria-label','回看 '+time.textContent+' 标记前的录像');
   replay.onclick=async()=>{await finishing;if(replay.isConnected&&replay.closest('dialog[open]')&&!session?.cfg.record)archive.open(row)};
   actions.prepend(replay)
  }
  article.append(actions,time,title);
  if(row.status||row.spanMs){
   const info=document.createElement('div');info.className='chosenMoods';
   info.textContent=[row.status?'自己标记':'',detailOf(row)].filter(Boolean).join(' · ');article.append(info)
  }
  if(moodsOf(row).length){
   const moods=document.createElement('div');moods.className='chosenMoods';moods.textContent=moodsOf(row).join(' · ');article.append(moods)
  }
  if(row.note){const p=document.createElement('p');p.textContent=row.note;article.append(p)}
  if(row.soundStats){
   appendNumbers(article,row.soundStats,prior.get(row.id));
   if(row.soundLabel)article.querySelector('summary').prepend(names[row.soundLabel]+' · ')
  }
  list.append(article)
 }
}
function displayBook({items,seals,tracked,hasExamples,photoDays,cardDays,hasRecordings}){
 if(!$('records').open)return;
 renderList(items);$('clearAll').disabled=!items.length&&!Object.keys(seals).length&&!tracked.length&&!hasExamples&&!photoDays?.length&&!cardDays?.length&&!hasRecordings
}
async function listAction(method='list',arg={}){
 show('entryError',false);
 try{
  displayBook(await api(method,arg))
 }catch(e){txt('entryError',e.message);show('entryError')}
}
$('history').onclick=()=>{openDialog('records');listAction()};
$('archive').addEventListener('close',()=>{if($('records').open)listAction()});
$('clearAll').onclick=async()=>{
 if(watch||event?.ref||trainer.active()){txt('entryError','请先完成标注或本次确认并停止持续记录，再清空全部内容。');show('entryError');return}
 await closing;
 await photos.flush();
 await finishing;
 if(!$('records').open||watch||event?.ref||trainer.active())return;
 if(confirm('清空全部录像、训练标定与个人模型、状态、记录、随记、频率统计、日历印章、清嗓样本、照片和明信片收藏？清空后无法恢复。'))listAction('clear',{confirmed:true})
};
$('records').addEventListener('close',()=>{if($('records').open)return;$('entries').replaceChildren();$('entryCombos').replaceChildren();show('entryCombos',false)});
async function synced(method,arg={}){
 if(['list','trend'].includes(method)){await closing;await photos.flush();if(watch)await watch.tracker.flush()}
 return api(method,arg)
}
const openTrend=installTrends({api:synced,openDialog,recording:()=>!!(watch||event?.ref)});
const openStudio=installStudio({api,openDialog,online});
const refreshLake=installLake({api:synced,openDialog,renderList,openTrend,openStudio});
let lastDay=dayKey();
$('lineSources').ontoggle=async()=>{
 if(!$('lineSources').open||$('lineNotices').textContent)return;
 try{
  const response=await fetch('./public-notices.txt',{cache:'no-store'});
  if(!response.ok)throw Error();
  txt('lineNotices',await response.text())
 }catch{txt('lineNotices','暂时无法打开。也可以阅读便携包里的第三方说明。')}
};
setInterval(()=>{if(lastDay!==dayKey()){lastDay=dayKey();todayPaper(lastDay);desk.date()}},30000);
document.addEventListener('visibilitychange',()=>{
 if(document.hidden&&session&&!session.cfg.record){
  const original=session;
  setTimeout(async()=>{
   if(session!==original||!document.hidden||returning()||watch?.pip&&!watch.pip.closed)return;
   if(trayActive)try{if((await api('window')).parked)return}catch{}
   if(session===original&&document.hidden&&!returning()&&(!watch?.pip||watch.pip.closed))stop('窗口已切到后台，设备已停止。')
  },300)
 }
 if(document.hidden&&event)expireMedia(event);
 if(!document.hidden)ping()
});
addEventListener('pagehide',()=>{
 reports.timer.enable(false);learning.stop();
 reminders.close();
 if(movie){movie.closed=true;movie.pause('stop');movie=null}
 if(watch){watch.close();watch=null}
 session?.close();session=null;online.clear();resetEvent();api('close',{},true).catch(()=>{})
});
addEventListener('beforeunload',e=>{
 if(movie||finishing){e.preventDefault();e.returnValue=''}
});
window.addEventListener('keydown',ev=>{
 if(ev.key==='Escape'&&!document.querySelector('dialog[open]')){
  if(session)stop('已停止使用设备。');
 }
});
resetChannels();idle();ping();setInterval(ping,15000);pollTray();
