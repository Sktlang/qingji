import {reviewPlayback} from './playback.mjs';
import {caption as names,visibleLabel as baseLabel,isAudio} from './pairing.mjs';
import {installEvolution} from './evolution.mjs';
import {installCheckup} from './checkup.mjs';
const special={squeeze:'双眼收紧补查',otherSound:'其他声音',otherMotion:'其他动作'};
const visibleLabel=k=>special[k]||baseLabel(k);
const caption=ks=>[names(ks),...Object.keys(special).filter(k=>ks.includes(k)).map(visibleLabel)].filter(Boolean).join(' ＋ ');
import {playable} from './replay.mjs';
import {installDual,motionLabel} from './dual.mjs';
import {makeReviewSpan} from './clip.mjs';
import {installSupport} from './support.mjs';

const $=id=>document.getElementById(id);
const text=(id,value)=>{$(id).textContent=value};
const show=(id,on=true)=>{$(id).hidden=!on};
const elem=(tag,value)=>{const e=document.createElement(tag);e.textContent=value;return e};
const date=t=>new Date(t).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
const moment=t=>date(t)+'.'+String(t%1000).padStart(3,'0');
const selected=(el,yes)=>el.setAttribute('aria-pressed',String(yes));
const labels=['lookUp','mouth','eyes','nose','nod','shake','shoulder','sniff','throat','cough'];
const explanation={
 squeeze:'双眼一起收紧，持续时间较短。请和自然眨眼、看屏幕用力时对照。',
 shortVoice:'本地发现一段较短的尖声。请开原声，核对声源和画面。提示音、音乐也可能被选中。',
 untimed:'按标记时摄像头中断，这里只显示中断前的画面。若看得见实际动作，请先校准起点，否则请跳过。',
 conflict:'两次标定不一致，需要你再核对。',
 unsure:'你曾标记“不确定”，可以慢放再看。',
 tap:'你点过“刚才抽动了”，还没选动作。',
 close:'个人模型的区分度较低，需要你判断。',
 disagree:'统一模型和基础规则给出了不同结果。',
 different:'现场提示和回放结果不一致。',
 replay:'回放发现了现场没有记到的相似变化。',
 border:'刚开始有轻微变化，证据还不够。',
 weak:'声音信号低于常规提醒门槛。',
 gap:'这段时间面部跟踪不足，可能漏掉动作。',
 live:'现场出现过候选。请判断是否只是普通动作。',
 missed:'你标记过软件漏记，可以修正识别结果。',
 base:'基础模型发现了相似的动作。',
 human:'这段已有你保存的动作标记。',
 dismissed:'你在识别时把它标成了误报。'
};
const details={lookUp:'双眼视线与虹膜位置',mouth:'下颌与唇间距',eyes:'闭眼幅度',nose:'鼻翼与上唇变化',nod:'头部俯仰',
 shake:'头部转动',shoulder:'肩部位置与耳肩距离',throat:'清嗓声音特征',sniff:'吸鼻声音特征',cough:'咳嗽声音特征'};
const reviewNames={conflict:'标定有冲突，请核对',yes:'已确认',human:'来自手动记录',ordinary:'普通动作 / 没有',unclear:'看不清',skip:'已跳过'};

const aiDifferent=row=>{
 const c=row.cloud;
 if(c?.status!=='done'||c.verdict==='unsure')return false;
 const proposed=row.proposals.filter(k=>!isAudio(k)&&k!=='otherSound');
 if(!proposed.length)return false;
 return c.verdict==='ordinary'?row.decision.some(k=>proposed.includes(k)):
  !proposed.includes(c.motion)||row.normal?.includes(c.motion)
};
export function filterLessons(queue,filter,label=''){
 return queue.filter(item=>{
  if(label&&![...item.proposals,...item.correct,...(item.ordinary||[]),item.cloud?.motion].includes(label))return false;
  const pending=!item.review||item.review==='conflict';
  if(filter==='timed')return pending&&item.cloud?.anchor!=null;
  if(filter==='cloudDiff')return pending&&aiDifferent(item);
  if(filter==='squeeze'||filter==='shortVoice')return item.reason?.includes(filter);
  if(filter==='audio'||filter==='av'){
   const items=[...item.proposals,...item.correct,...(item.measured||[]),...(item.ordinary||[])];
   return (items.some(isAudio)||items.includes('otherSound')||item.reason?.includes('shortVoice'))&&
    (filter==='audio'||items.some(k=>!isAudio(k)&&k!=='other'&&k!=='otherSound'))
  }
  if(filter==='tap')return pending&&(item.reason.includes('quick')||item.reason.includes('tap')||item.reason.includes('missed'));
  if(filter==='doubt')return pending&&(item.rank>=70||item.reason.includes('gap'));
  if(filter==='gap')return item.reason.includes('gap')||item.reason.includes('nearGap');
  if(filter==='human')return ['yes','ordinary','human'].includes(item.review);
  if(filter==='later')return ['skip','unclear'].includes(item.review);
  return filter==='all'||pending
 })
}

export function lessonWindow(part,stamp,short=false){
 const start=Math.max(part.start,stamp-(short?550:2300));
 const end=Math.min(part.end,stamp+(short?580:2100));
 return {start,end,stamp:Math.min(end,Math.max(start,stamp))}
}
// Only continuous system splits can be traversed. Never join a hold,
// missing camera, active/unsealed segment, or a break of 250 ms or more.
export function reviewSpan(parts,item){
 const sealed=p=>!!p?.reason&&p.reason!=='error'&&p.bytes>0;
 const follows=i=>sealed(parts[i-1])&&sealed(parts[i])&&parts[i-1].reason==='split'&&
  parts[i].start>=parts[i-1].end&&parts[i].start-parts[i-1].end<250;
 let first=item.part,last=first;
 while(first>0&&parts[first].start>item.stamp-10000&&follows(first))first--;
 while(last+1<parts.length&&parts[last].end<item.stamp+2100&&follows(last+1))last++;
 return {first,last,start:Math.max(parts[first].start,item.stamp-11500),end:Math.min(parts[last].end,item.stamp+2100)}
}
import {pins,dismissPins} from './tide.mjs';
function player({api,transport,movie,error,neighbors}){
 const v=$('lessonVideo'),range=$('lessonSeek');
 const frameTools=import('./frame-anchor.mjs');
 let original=null,frames=null,edge=null;
 const mark=$('setAnchor'),markTitle='标记当前显示帧。按住 Shift 点击前后按钮可逐帧移动。';
 let ticket=0,url=null,part=null,win=null,ready=false,clock=0,item=null,audio=false,anchor=null,parts=[];
 const controls=reviewPlayback({api,key:'lesson',v,movie,available:()=>ready&&audio,pause,play});
 function pause(){
  controls.cancel();clearInterval(clock);clock=0;v.pause();text('lessonPlay','播放')
 }
 function release(){
  frames?.release();frames=edge=null;
  ticket++;pause();ready=false;original=null;$('lessonSave').disabled=true;item=part=win=anchor=null;parts=[];
  dismissPins($('lessonPins'));$('lessonPins').replaceChildren();
  v.onloadedmetadata=v.onerror=v.onended=null;
  v.muted=true;v.removeAttribute('src');v.load();
  if(url)URL.revokeObjectURL(url);url=null;
  for(const id of ['lessonPlay','lessonOnset','lessonSound','lessonSeek','lessonBack','lessonForward','lessonEarlier','setAnchor','revertAnchor'])$(id).disabled=true
 }
 function at(){
  const now=part.start+Math.round(v.currentTime*1000);
  // Keep the requested range cursor distinct from the first displayable
  // frame. The calibration itself always comes from the decoded media.
  if(edge&&v.paused&&Math.abs(now-edge.target)<=1)return edge.cursor;
  return now
 }
 function seekTo(t){
  const left=Math.max(part.start,item.stamp-10000);
  edge=t<=left?{cursor:left,shown:frames.first(left,win.end)}:null;
  if(edge)edge.target=frames.seekPoint(edge.shown,win.end);
  const to=edge?edge.target:t;
  v.currentTime=Math.max(0,(to-part.start)/1000);tick()
 }
 function tick(){
  if(!ready)return;
  const t=at(),delta=t-win.stamp;
  const wait=v.seeking?'正在定位画面，请等画面停稳后再标记。':
   !parts.some(p=>p.start<=t&&t<p.end)?'当前位置在录像空隙中，请移动到有画面的地方。':'';
  if(mark.title!==(wait||markTitle)){
   mark.disabled=!!wait;mark.title=wait||markTitle;
   mark.textContent=wait?(v.seeking?'定位中…':'录像空隙'):'这里开始'
  }
  if(!v.seeking&&t>=win.end-20&&!v.paused){
   if(controls.repeat()&&win.end-win.start>120){seekTo(win.start);return}
   pause();v.currentTime=Math.max(0,(win.end-part.start-30)/1000)
  }
  range.value=String(t-win.start);
  text('lessonClock',(delta>0?'+':'')+(delta/1000).toFixed(2)+' 秒');
  $('lessonClock').title=edge&&edge.shown>edge.cursor&&t===edge.cursor?'定位到回看边界，实际首帧晚 '+(edge.shown-edge.cursor)+' 毫秒。':'';
  show('lessonTag',Math.abs(delta)<210)
 }
 function setWindow(short,wide=false,stay=false){
  pause();win=lessonWindow(part,anchor??item.stamp,short);
  win.start=Math.max(item.stamp-10000,wide?part.start:win.start);
  win.end=Math.min(item.stamp+2100,win.end);
  if(wide)win.end=Math.min(part.end,item.stamp+2100);
  range.max=String(Math.max(1,win.end-win.start));
  const locate=t=>{if(!ready)return;pause();seekTo(t)};
  const list=neighbors().filter(m=>m.id===item.id&&(m.key===item.key||m.stamp>=win.start&&m.stamp<=win.end));
  const stamps=list.map(m=>{
   const selected=m.key===item.key,t=selected?win.stamp:m.anchor??m.stamp;
   return {time:new Date(t).toLocaleTimeString('zh-CN',{hour12:false})+'.'+String(t%1000).padStart(3,'0'),
     type:selected?'current':m.review?'mine':'auto',group:selected?'当前起点':'相邻标记',stamp:t,
     title:caption(m.correct?.length?m.correct:m.proposals)||'手动标记',note:m.review?'已有人工记录':'候选，待核对',
     x:100*(t-win.start)/Number(range.max),actions:[['定位画面',()=>locate(t)]]}
  }).filter(m=>m.x>=0&&m.x<=100);
  pins($('lessonPins'),stamps,{select:m=>locate(m.stamp)});
  $('anchorTick').style.left=((win.stamp-win.start)/Number(range.max)*100)+'%';
  if(!stay)seekTo(win.start);
  else edge=anchor===null?null:{cursor:anchor,shown:anchor,target:part.start+Math.round(v.currentTime*1000)};
  v.playbackRate=Number($('lessonRate').value);tick();
  text('lessonOnset',short?'看前后':'只看开始');
  selected($('lessonOnset'),short);
  show('revertAnchor',anchor!==null);
  text('lessonTag',anchor===null?'待核对时刻':'校准起点');
  text('lessonHint',anchor!==null?'已对准 '+moment(anchor)+'。确认动作或普通动作时保存，仅用于训练。':
    (wide?'尽量回到标记前 10 秒。':short?'起点前后约半秒。':'起点前后约 2 秒。')+
    (edge&&edge.shown>edge.cursor?'边界内首帧晚 '+(edge.shown-edge.cursor)+' 毫秒。':'')+
    '金线是待核对时刻。按住 Shift 点前后按钮逐帧查看，在动作第一帧点“这里开始”。')
 }
 async function play(){
  if(!ready)return;
  if(!v.paused){pause();return}
  if(at()>=win.end-65||at()<win.start-30)seekTo(win.start);
  const id=ticket;
  try{
   await controls.begin();if(id!==ticket||v.paused)return;
   edge=null;text('lessonPlay','暂停');clearInterval(clock);clock=setInterval(tick,25)
  }catch(e){if(id===ticket&&e.name!=='AbortError')error('播放未开始，请再点一次。')}
 }
 function sound(){
  controls.display();
  text('lessonSave',audio?'另存声画片段':'另存视频')
 }
 async function load(row){
  release();const id=ticket;item=row;anchor=row.anchor??null;
  show('lessonTag',false);show('lessonLoad');text('lessonLoad','正从本机读取…');text('lessonClock','');
  text('lessonHint','');range.value='0';
  try{
   const data=await api('recordDetail',{id:row.id});
   if(id!==ticket)return;
   original=data.parts;part=data.parts[row.part];
   if(!part||part.start>row.stamp||part.end<row.stamp)throw Error('当前片段不可用。');
   const span=reviewSpan(data.parts,row);
   let b;
   parts=data.parts.slice(span.first,span.last+1);
   if(span.first!==span.last){
    try{
     const clip=await makeReviewSpan(data.parts,span,i=>{
      if(id!==ticket)throw Error('cancel');
      return transport.read(row.id,i)
     });
     if(id!==ticket)return;
     b=clip.blob;part={start:clip.start,end:clip.end}
    }catch(e){
     if(id!==ticket)return;
     error('相邻录像段暂时无法拼接。当前只播放这一段，可从“录像回看”查看完整画面。');
     parts=[part]
    }
   }
   if(!b)b=await playable(await transport.read(row.id,row.part),part.end-part.start);
   if(id!==ticket)return;
   const {frameIndex,watchFrames}=await frameTools,times=await frameIndex(b);
   if(id!==ticket)return;
   frames=watchFrames(v,times,part.start,parts,range);
   audio=data.info.audio;url=URL.createObjectURL(b);
   v.onerror=()=>{if(id===ticket){ready=false;mark.disabled=true;show('lessonLoad');text('lessonLoad','本段读取失败，请先跳过。')}};
   v.onloadedmetadata=()=>{
    if(id!==ticket)return;
    ready=true;show('lessonLoad',false);
    for(const k of ['lessonPlay','lessonOnset','lessonSeek','lessonBack','lessonForward','lessonEarlier','revertAnchor'])$(k).disabled=false;
    mark.title='';
    setWindow(false);sound();$('lessonSave').disabled=false;controls.start()
   };
   v.onended=()=>{if(id===ticket&&ready&&win.end-win.start>120&&controls.repeat()){seekTo(win.start);controls.start(true)}else pause()};v.src=url;v.load()
  }catch(e){if(id===ticket){text('lessonLoad','这段暂时无法播放');error(e.message)}}
 }
 v.onseeked=tick;v.onpause=()=>{if(v.paused){clearInterval(clock);text('lessonPlay','播放')}};
 $('lessonPlay').onclick=v.onclick=play;
 $('lessonOnset').onclick=()=>{if(ready){setWindow($('lessonOnset').getAttribute('aria-pressed')!=='true');play()}};
 $('lessonEarlier').onclick=()=>{if(ready)setWindow(false,true)};
 function step(ms,single){
  if(!ready)return;
  pause();
  // Step the media clock, even at a clipped review boundary whose first frame is later.
  let target=Math.max(win.start,Math.min(win.end-1,part.start+Math.round(v.currentTime*1000)+ms));
  if(single){
   const hit=frames.read(win.start,win.end,ms);
   if(hit.stamp===null){text('lessonHint',hit.reason);return}
   target=frames.seekPoint(hit.stamp,win.end)
  }
  seekTo(target)
 }
 $('lessonBack').title=$('lessonForward').title='按住 Shift 点击可逐帧移动';
 $('lessonBack').onclick=e=>step(-100,e.shiftKey);$('lessonForward').onclick=e=>step(100,e.shiftKey);
 mark.onclick=()=>{
  if(!ready||!frames)return;
  const hit=frames.read(Math.max(part.start,item.stamp-10000),Math.min(part.end,item.stamp+2100));
  if(hit.stamp===null){text('lessonHint',hit.reason);return}
  pause();anchor=hit.stamp;
  setWindow(false,true,true);
  $('lessonHint').textContent+=hit.gap===null?'这是片段第一帧，请核对动作是否已开始。':'前一帧相隔 '+hit.gap+' 毫秒。'
 };
 $('revertAnchor').onclick=()=>{if(ready){anchor=null;setWindow(false)}};
 $('lessonRate').onchange=()=>{v.playbackRate=Number($('lessonRate').value)};
 $('lessonSave').onclick=async()=>{
  if(!original||!ready||!win)return;
  pause();
  if(!confirm('将当前复核范围的'+(audio?'录像和原声':'无声录像')+'另存为未加密的 WebM？为保留关键帧，开头最多多带 1.5 秒。请妥善保管。'))return;
  const id=ticket,source=original,rid=item.id,start=Math.max(parts[0].start,win.start-1500),end=win.end;
  const first=parts.find(p=>p.end>=start)?.part,last=parts.findLast(p=>p.start<end)?.part;
  $('lessonSave').disabled=true;
  try{
   const result=await makeReviewSpan(source,{first,last,start,end},i=>transport.read(rid,i));
   if(id!==ticket)return;
   const a=document.createElement('a');a.href=URL.createObjectURL(result.blob);a.download='轻记-复核片段.webm';a.click();
   setTimeout(()=>URL.revokeObjectURL(a.href),30000)
  }catch(e){if(id===ticket)error(e.message)}
  finally{if(id===ticket)$('lessonSave').disabled=false}
 };
 range.oninput=()=>{if(ready){pause();seekTo(win.start+Number(range.value))}};
 return {load,release,pause,sound,seekAt(t){
  if(!ready||!parts.some(p=>p.start<=t&&t<p.end))return;
  setWindow(false,true,true);pause();seekTo(t)
 },resume(){if(ready){sound();controls.start()}},anchor:()=>anchor}
}

function modelRows(state){
 const host=$('modelRows');host.replaceChildren();
 const row=(a,b,c)=>{
  const d=elem('div','');d.className='modelRow';d.append(elem('b',a),elem('span',b),elem('span',c));host.append(d)
 };
 const f=state.fusion,trained=f.enabled;
 row('统一模型输出','确认 / 普通 / 场次','样本与验证');
 const ai=state.lead||{},score=f.journal.find(x=>x.byLabel?.ahead)?.byLabel.ahead.result;
 const s=state.support;
 const next=s?.opted?(state.use?'已选固定候选，下一场全程录像试用。':'试用已暂停，个人模型已停用。'):
  s?.primary?(state.use?(trained.includes('opportunity')?'预感提醒已通过离线验证。':'动作前信号已通过离线验证。')+'实际帮助见「提醒与预感」。':'提前提醒已通过离线验证，当前已停用。'):
  s?.candidate?'候选尚未达到自动提醒条件。可在「提醒与预感」选择试用。':
  f.ready.includes('opportunity')||f.ready.includes('ahead')?'可用新场次验证提醒时机。':'正在积累样本，尚未开启提前提示。';
 text('aheadStatus',next);
 $('leadNumbers').replaceChildren(...[['人工起点',ai.manual],['辅助窗口',f.weakCount],['加密图组',ai.photos],['共性对照',ai.pairs]].map(([k,n])=>{
  const d=elem('div','');d.append(elem('b',String(n||0)),elem('span',k));return d
 }));
 const hints=Object.entries(ai.cues||{}).sort((a,b)=>b[1]-a[1]).map(([k,n])=>motionLabel[k]+' '+n+' 组');
 const possible=Object.entries(ai.exploratory||{}).map(([k,n])=>motionLabel[k]+' '+n+' 组');
 text('leadSignals',(hints.length?'AI 在两次动作前都观察到变化，普通对照未见同样变化。'+hints.join('、')+'。这些线索可能不稳定。':
  possible.length?'':ai.pairs?'比较完成，暂无清晰共性。':'两次动作前的画面就能比较。再补一段普通活动，有助于排除日常变化。')+(possible.length?'缺少普通对照，仅供观察。'+possible.join('、')+'。':''));
 text('leadStudyResult',score?'动作前回放命中 '+score.hits+' / '+score.pos+'，漏掉 '+score.miss+'，普通片段误报 '+score.fp+' / '+score.neg+'。'+
   (score.unverified!=null?'另有 '+score.unverified+' 次触发未核实。':'旧版结果未统计未核实触发。')+
   (score.medianMs!=null?'在起点前 1.5 至 0.5 秒的验证区间内，命中提前量中位数为 '+(score.medianMs/1000).toFixed(2)+' 秒。':''):'还没有用独立场次验证预判。请标出动作起点，也标出容易混淆的普通动作。');
 const order=['opportunity','ahead','onset','action',...Object.keys(f.totals).filter(k=>!['opportunity','ahead','onset','action'].includes(k))];
 for(const k of order){
  const counts=f.totals[k]||[0,0,0];
  const note=f.ready.includes(k)?'就绪，等待整场验证':trained.includes(k)&&['opportunity','ahead'].includes(k)?
    (!s?.primary?'保留识别 · 自动提醒未启用':!state.use?'离线通过 · 已停用':k==='ahead'&&trained.includes('opportunity')?'仅作动作对照':'离线通过 · 提醒可用'):
    trained.includes(k)?'验证通过'+(state.use?' · 已启用':' · 已停用'):
    counts[0]+counts[1]?'积累标注，另留新场次验证':'等待标注';
  row(({opportunity:'提醒时机',ahead:'动作前变化',onset:'动作起点',action:'动作发生',largeFace:'大动作',shriek:'尖锐声',joint:'声画同时出现'})[k]||visibleLabel(k),counts.join(' / '),note+(f.weak?.[k]?.[0]+f.weak?.[k]?.[1]?' · 辅助 '+(f.weak[k][0]+f.weak[k][1]):''))
 }
 $('learnLog').replaceChildren(...f.journal.map(x=>elem('p',date(x.at)+'　第 '+x.number+' 轮 · '+
  x.train+' 个训练窗口 · '+x.test+' 个验证窗口 · '+(x.kind==='passed'?'验证通过，启用 v'+x.version:'保留原方案'))));
 const early=state.early;
 text('earlyReport',early?'即时预感 '+early.taps+' 次，人工校准起点 '+early.anchors+' 次。10 秒内能配对 '+early.pairs+' 次。'+
   (early.pairs?'预感先于标定起点的时间中位数为 '+(early.median/1000).toFixed(1)+' 秒。':''):'还没有可核对的预感标记。');
 text('currentVersion',trained.length?(state.use?'统一模型 · 第 '+f.version+' 版':'统一模型已停用'):'基础识别 · 等待验证');
 text('lastLearn','共训练 '+f.rounds+' 轮，更新 '+f.promoted+' 次'+(f.last?' · 上次验证 '+date(f.last):' · 尚无独立验证结果'));
 $('learnRollback').disabled=!f.undo;$('learnMinutes').value=String(state.minutes);
 $('learnAuto').checked=state.auto;$('learnUse').checked=state.use
}

export function installLearning({api,transport,movie,openDialog,resetProfile,desk,online}){
 const dialog=$('study'),choices=$('lessonLabels'),shelf=$('learnSelect');
 let state=null,timer=0,timerAt=Infinity,job=null,request=0,closed=false,busy=false,failures=0;
 let rows=[],current=null,answers=[],ordinary=[],index=0,jobText='',reading=false;
 function error(msg=''){show('learnError',!!msg);text('learnError',msg)}
 const video=player({api,transport,movie,error,neighbors:()=>state?.queue||[]});
 let photoRequest=0,photoIndex=0,mediaVersion='';
 function hidePhoto(){
  ++photoRequest;
  show('leadViewer',false);show('leadPreview',false);
  $('leadPreview').removeAttribute('src');$('leadSlots').replaceChildren();
  show('leadOpen',!!state?.lead?.photos);text('leadCaption','');text('leadVerdict','')
 }
 function photoState(){
  const version=[state.epoch,state.lead?.photos,state.lead?.timed,state.lead?.pairs].join('/');
  if(version!==mediaVersion){hidePhoto();mediaVersion=version}
  show('leadOpen',$('leadViewer').hidden&&!!state.lead?.photos);
  $('leadSection').options[0].disabled=!state.comparisons?.length
 }
 async function photos(index,slot=0){
  const ticket=++photoRequest;
  photoIndex=index;
  show('leadOpen',false);show('leadViewer');show('leadPreview',false);
  $('leadPreview').removeAttribute('src');$('leadSlots').replaceChildren();
  $('leadPrev').disabled=$('leadNext').disabled=true;
  text('leadPosition','');text('leadCaption','只在本机解密…');text('leadVerdict','');
  try{
   const section=$('leadSection').value;
   const data=await api('leadView',{epoch:state.epoch,index,section,slot});
   if(ticket!==photoRequest||!dialog.open||$('paneModel').hidden||document.hidden)return;
   text('leadPosition',(index+1)+' / '+data.count);
   $('leadPrev').disabled=!index;$('leadNext').disabled=index>=data.count-1;
   if(data.size>1)for(let i=0;i<data.size;i++){
    const b=elem('button',['第一段','第二段','普通对照'][i]);
    selected(b,i===slot);b.onclick=()=>photos(index,i);
    $('leadSlots').append(b)
   }
   const when=ms=>(-ms/1000).toFixed(2)+' 秒';
   text('leadCaption',(data.positive?'动作前':'普通对照')+' · '+moment(data.anchor)+' · '+(data.manual?'人工标记':'AI 参考')+
      '。从此前 '+when(data.first)+' 到此前 '+when(data.last)+'，角标从这组开头算起。');
   const note=data.status==='done'?(data.cues.length?'共同变化 · '+data.cues.map(k=>motionLabel[k]).join('、'):'没有找到清晰共性')+
    (data.size===2?'。缺少普通对照，未据此加权。':'。已与普通片段比较。'):
     data.status==='individual'?(data.clean?'':'附近有点击或其他动作，不参与预判训练。'):'等待线上比较。';
   text('leadVerdict',note);$('leadPreview').src=data.image;show('leadPreview')
  }catch{if(ticket===photoRequest)text('leadCaption','这组照片已变化或不可用，请收起再打开。')}
 }
 $('leadOpen').onclick=()=>{$('leadSection').value=state.comparisons.length?'comparison':'photo';photos(0)};
 $('leadSection').onchange=()=>photos(0);$('leadHide').onclick=hidePhoto;
 $('leadNext').onclick=()=>photos(photoIndex+1);$('leadPrev').onclick=()=>photos(photoIndex-1);
 document.addEventListener('visibilitychange',()=>{if(document.hidden)hidePhoto()});
 dialog.addEventListener('close',hidePhoto);
 const evolution=installEvolution({jump(action,k){
  if(k==='opportunity')return supportTab();
  if(action==='settings')return tab(false);
  if(action==='taps'){$('reviewTaps').click();return}
  if(action==='locate'){
   if(busy||!state?.queue.some(r=>r.key===k))return;
   $('learnLabel').value='';$('learnFilter').value='all';tab(true,false,false,false,k);return
  }
  if(action==='run'){if(!job&&!busy)$('learnRun').click();return}
  if(['ahead','onset','action'].includes(k)){
   $('learnLabel').value='';$('learnFilter').value=state.queue.some(r=>!r.review)?'pending':'all';
   if(!state.queue.length&&state.longs.length){$('avFilter').value='all';tab(false,true)}else tab(true);
   return
  }
  if(['largeFace','shriek','joint','longPending'].includes(k)){
   $('avFilter').value=k==='largeFace'?'face':k==='longPending'?'open':'voice';
   tab(false,true);dual.firstInTrack(k);return
  }
  $('learnLabel').value=k==='squeeze'?'':k;
  $('learnFilter').value=k==='squeeze'?'squeeze':filterLessons(state.queue,'pending',k).length?'pending':'all';
  tab(true)
 }});
 const checkup=installCheckup({api,transport,movie,coverage:()=>state?.coverage});
 const dual=installDual({api,transport,movie,online,sync:()=>sync(),apply:data=>{request++;update(data)},scheduled:trainingChanged});
 const ready=()=>state?.use&&state.fusion?.net?state.fusion:null;
 const personal=installSupport({api,error,refresh:()=>sync(),changed:trainingChanged,
  stopTrial:resetProfile,run:()=>{if(!job&&!busy)run(true)},
  jump:(route,key)=>{
   if(route==='model'){tab(false);return}
   if(route==='clips'){$('learnLabel').value='';$('learnFilter').value='all';tab(true,false,false,false,key)}
   if(route==='long'){$('avFilter').value='all';tab(false,true);dual.render(key)}
  }});
 const work=()=>!!job;
 function status(){
  if(!state)return;
  const short=filterLessons(state.queue,'pending').length,long=state.longs.filter(r=>r.pending).length;
  const n=short+long;
  $('learnBadge').title=n+' 组待判断片段';
  $('learnOptions').setAttribute('aria-label',n?'个人训练，'+n+' 组待判断片段':'个人训练');
  text('learnBadge',n>99?'99+':String(n));show('learnBadge',n>0);
  const b=$('learnRun');
  b.textContent=work()?'停止本轮':state.pending?'立即复查':'立即检查';
  b.disabled=busy||(!work()&&!state.files);
  $('supportFit').disabled=busy||work()||!state.files;
  text('supportFit',work()?'正在检查…':'检查训练条件');
  $('fillFlow').disabled=b.disabled||work();
  text('fillFlow',work()?'复查中…':'补齐旧录像特征');
  text('learnStatus',jobText||(state.auto?'后台学习已开 · 每 '+state.minutes+' 分钟检查':'后台学习已关闭'));
  const taps=filterLessons(state.queue,'tap').length;
  const located=filterLessons(state.queue,'timed').length;
  const diff=filterLessons(state.queue,'cloudDiff').length;
  for(const [id,count,title] of [['jumpTimed',located,'核对 AI 起点'],['jumpDifferences',diff,'核对不同意见']]){
   show(id,count>0);text(id,title+' · '+count);$(id).disabled=busy
  }
  show('reviewTaps',taps>0&&!$('paneClips').hidden&&$('learnFilter').value!=='tap');text('reviewTaps','先看手动标记 · '+taps);
  const trained=state.fusion?.enabled.length||0;
  const openFeedback=state.support?.history?.filter(p=>!p.calm&&(!state.support.chosen||p.model===state.support.chosen)&&!p.answer).length||0;
  desk.task({taps,short,long,openFeedback,pending:state.pending,trained,files:state.files,processing:work(),use:state.use,auto:state.auto});
  const prefix=trained?(state.use?'统一模型已通过验证，覆盖 '+trained+' 项输出。':'个人模型已停用。'):'当前使用基础识别，尚无通过验证的个人模型。';
  text('learnExplain',prefix+'已复查 '+state.processed+' 段 · 待复查 '+state.pending+' 段'+
       (state.oldParts?' · '+state.oldParts+' 段旧缓存，点「进化曲线 → 补齐旧录像特征」':'')+
    (state.waiting?' · '+state.waiting+' 段尚未封存':'')+(state.unreadable?' · '+state.unreadable+' 场无法读取':'')+
   (state.silent?' · '+state.silent+' 段声音不足或未解码':'')+
   (state.auto?'。只在轻记运行时处理。':'。可手动复查。'));
  show('learnProgress',work())
 }
 function selection(){
  for(const b of choices.children)selected(b,answers.includes(b.dataset.label));
  const others=$('lessonOrdinary');
  for(const b of others.children){
   const key=b.dataset.label;
   b.hidden=answers.includes(key)||![...(current?.proposals||[]),...(current?.measured||[]),...ordinary].includes(key);
   selected(b,ordinary.includes(key))
  }
  show('mixedReview',!!answers.length&&[...others.children].some(b=>!b.hidden));
  text('mixedTitle',ordinary.length?'同组普通动作 · '+caption(ordinary):'同组里也有普通动作？可选');
  $('lessonYes').disabled=busy||!answers.length;
  if(answers.includes('otherMotion'))text('lessonEffect','“其他动作”可教模型识别动作是否发生。请标出起点，帮助学习提前变化。');
  else if(answers.includes('otherSound'))text('lessonEffect','“其他声音”只做记录，不会训练成某个具体声音。');
  else if(current)text('lessonEffect',current.active?'录像结束后再训练。':current.review?(current.trainable?'可用起始特征 '+current.trainable+' 条':'已保存判断，样本可用性见模型与设置。'):'想训练预判，请先在第一帧变化处点「这里开始」。拿不准可跳过。')
 }
 for(const k of [...labels,'otherSound','otherMotion']){
  $('learnLabel').add(new Option(visibleLabel(k),k));
  const b=elem('button',visibleLabel(k));b.dataset.label=k;
  b.onclick=()=>{
   answers=answers.includes(k)?answers.filter(x=>x!==k):[...answers,k];
   ordinary=ordinary.filter(x=>x!==k);selection()
  };
  choices.append(b);
  if(special[k]){b.className='noteOnly';b.title=k==='otherMotion'?'学习是否发生动作，不指定具体类别':'只保留你的判断，不作为某个声音的训练样本';continue}
  const other=elem('button',visibleLabel(k));other.dataset.label=k;
  other.onclick=()=>{ordinary=ordinary.includes(k)?ordinary.filter(x=>x!==k):[...ordinary,k];selection()};
  $('lessonOrdinary').append(other)
 }
 function fillShelf(target){
  const offset=rows.length<=300?0:Math.max(0,Math.min(rows.length-300,target-150));
  const options=rows.slice(offset,offset+300).map((r,i)=>new Option((i+offset+1)+' / '+rows.length+'　'+moment(r.stamp),i+offset));
  if(offset)options.unshift(new Option('↑ 前一批',offset-1));
  if(offset+300<rows.length)options.push(new Option('↓ 后一批',offset+300));
  shelf.replaceChildren(...options)
 }
 function cloudHint(row){
  const c=row?.cloud;
  show('guessCloud',!!c);
  if(!c)return;
  const info=c.status==='done'?(c.verdict==='possible'?'可见变化 · '+(motionLabel[c.motion]||'待分类'):c.verdict==='ordinary'?'普通活动':'看不清，等待你判断'):
    c.status==='failed'?'未完成，请到双路标定重试':'等待结果';
  text('guessAnswer',(aiDifferent(row)?'与本机意见不同 · ':'线上复核 · ')+info+(c.anchor!=null?'。起点约 '+moment(c.anchor)+'，第 '+c.frame+' 帧，前一帧相隔 '+c.precision+' 毫秒':'')+
    (c.duration?'，持续约 '+(c.duration/1000).toFixed(2)+' 秒':'')+(row.review?'。优先保留你的判断。':'。仅作参考。'));
  show('guessJump',c.anchor!=null);$('guessJump').onclick=()=>video.seekAt(c.anchor)
 }
 function choose(i){
  if(busy||!rows.length)return;
  index=Math.max(0,Math.min(rows.length-1,i));current=rows[index];
  if(rows.length>300)fillShelf(index);
  const row=current;shelf.value=String(index);cloudHint(row);
  $('learnPrev').disabled=!index;$('learnNext').disabled=index===rows.length-1;
  const why=row.reason[0],specific=caption(row.decision),suggestion=caption(row.proposals);
  const result=[];
  if(row.match.length)result.push('像已标定的动作 · '+caption(row.match));
  if(row.normal.length)result.push('像普通动作 · '+caption(row.normal));
  if(row.undecided.length)result.push('拿不准 · '+caption(row.undecided));
  const base=caption(row.decision.filter(k=>!row.personal.includes(k)));
  if(base)result.push('基础识别 · '+base);
  text('guessTitle',result.length?result.join('。'):(suggestion?'拿不准 · '+suggestion:'请你核对这个时刻'));
  text('guessOrigin',row.personal.length?'本机 AI · 统一模型':'本机 AI · 基础候选');
  text('guessBaseline',row.personal.length?(specific?'模拟实时结果 · '+specific:'模拟实时结果 · 本组不触发'):'');
  show('guessBaseline',!!row.personal.length);
  text('guessWhy',(explanation[why]||'请核对前后画面。')+
   (row.reason.includes('nearGap')?' 按键前 2.5 秒内有面部跟踪缺口。':why!=='gap'&&row.reason.includes('gap')?' 面部细节曾跟丢。':'')+
   (row.reason.includes('bodyVisible')?' 缺口中仍有头肩可见，不能判断眼鼻口。':'')+
   (why!=='squeeze'&&row.reason.includes('squeeze')?' 同组有双眼收紧线索。':'')+
   (why!=='shortVoice'&&row.reason.includes('shortVoice')?' 同组有短声，请开原声核对。':''));
  const measured=row.measured.map(k=>details[k]).filter(Boolean);
  const duration=row.spans.length?'起始变化约 '+Math.min(...row.spans)+(Math.min(...row.spans)!==Math.max(...row.spans)?'–'+Math.max(...row.spans):'')+' 毫秒。':'';
  const signals=[...row.measured,...row.proposals,...row.correct];
  const voice=(signals.some(isAudio)||row.reason.includes('shortVoice')||signals.includes('otherSound'))?(signals.some(k=>!isAudio(k)&&k!=='other'&&k!=='otherSound')?'声画同组，':'声音候选，')+'可开原声对照动作。':'';
  text('guessSlice',voice+(measured.length?duration+'依据为'+measured.join('、')+'。':'没有足够的起始特征，标记留作人工记录。'));
  answers=[...row.correct];ordinary=answers.length?[...(row.ordinary||[])]:[];
  $('mixedReview').open=!!ordinary.length;selection();
  text('priorAnswer',row.review?reviewNames[row.review]+(answers.length?' · '+caption(answers):''):suggestion?'金点是候选，请按画面独立选择。':'只选你能够确认的动作。');
  for(const el of choices.children)el.classList.toggle('suggested',row.proposals.includes(el.dataset.label));
  if(row.reason.includes('squeeze')&&!row.review)text('lessonEffect','基础计数不变。选择“眨眼 / 挤眼”或普通动作，可为统一模型补充眼部标注。');
  show('lessonRemove',!!row.review&&row.review!=='human');video.load(row)
 }
 function render(keep=null,fallback=0){
  if(!state||!dialog.open)return;
  rows=filterLessons(state.queue,$('learnFilter').value,$('learnLabel').value);
  const remaining=filterLessons(state.queue,'pending').length;
  text('learnNumbers','待判断 '+remaining+' · 本组 '+rows.length);
  show('learnEmpty',!rows.length);show('lesson',!!rows.length);
  if(!rows.length){
   text('learnEmptyTitle',!state.files?'还没有录像':state.pending?'等待本机复查':'这组没有待看片段');
   text('learnEmptyText',!state.files?'在主窗口选“全程录像”。结束后，轻记会找出需要你判断的片段。':
    state.pending?'复查完成后，手动标记、识别分歧和低分线索会排到前面。可点“立即复查”。':
    '可以换个筛选条件，或到“录像回看”给遗漏的动作补上标记。');
   current=null;shelf.replaceChildren();video.release();return
  }
  const i=rows.findIndex(x=>x.key===keep);
  fillShelf(Math.max(0,Math.min(rows.length-1,i>=0?i:fallback)));
  if(i!==-1&&current?.key===keep&&JSON.stringify({...rows[i],cloud:null})===JSON.stringify({...current,cloud:null})){
   current=rows[i];cloudHint(current);
   index=i;shelf.value=String(i);$('learnPrev').disabled=!index;$('learnNext').disabled=index===rows.length-1;
   return
  }
  choose(i>=0?i:fallback)
 }
 function update(data,keep=current?.key,fallback=0){
  const prior=ready(),rolled=state?.fusion?.undo&&!data.fusion?.undo;state=data;
  if(prior&&(!ready()||rolled||prior.trial&&prior.trialKey!==ready()?.trialKey))resetProfile();
  personal.update(data);
  photoState();dual.update(data);checkup.refresh();evolution.update(data);
  // A promoted checkpoint starts with the next session. Revocations stop immediately.
  status();
  if(dialog.open){modelRows(data);if(!$('paneClips').hidden)render(keep,fallback)}
 }
 async function sync(action='learnState'){
  const id=++request;
  try{
   const data=await api(action,{});
   if(closed)return false;
   if(id!==request)return true;
   update(data);return true
  }catch(e){if(id===request)error('训练数据未能载入。'+e.message);return false}
 }
 function clearSchedule(){
  clearTimeout(timer);timer=0;timerAt=Infinity
 }
 function schedule(delay){
  if(closed||!state?.auto){clearSchedule();return}
  const wait=delay??state.minutes*60000,at=performance.now()+wait;
  // A queue of rapid reviews must not continually postpone the first run.
  if(timerAt<=at)return;
  clearSchedule();timerAt=at;
  timer=setTimeout(()=>{
   clearSchedule();
   if(busy)schedule(1500);else run(false)
  },wait)
 }
 function trainingChanged(){
  if(job)job.changed=true;
  else schedule(6000)
 }
 function cancel(){
  job?.reject?.(new Error('cancel'));
  job?.worker?.terminate();job=null;jobText='';status()
 }
 function one(session,task,buffer,rest){
  return new Promise((resolve,reject)=>{
   const w=session.worker??=new Worker('/learning-worker.js');
   let timeout;
   function finish(e,value){clearTimeout(timeout);session.reject=null;e?reject(e):resolve(value)}
   const watch=()=>{clearTimeout(timeout);timeout=setTimeout(()=>finish(Error('复查耗时过长。')),90000)};
   watch();session.reject=e=>finish(e);
   w.onerror=()=>finish(Error('本机复查线程未能启动。'));
   w.onmessage=({data})=>{
    if(job!==session)return;
    if(data.type==='progress'){$('learnProgress').value=data.done;watch();return}
    if(data.type==='done')finish(null,data.result);
    else {console.warn('学习线程',data.message);finish(Error('片段解码或本机模型运行失败。'))}
   };
   w.postMessage({info:task.info,part:task.part,buffer,rest},[buffer])
  })
 }
 async function run(manual=false){
  if(closed||job||busy||(!manual&&!state?.auto))return;
  clearSchedule();error();failures=0;
  const session=job={manual};
  jobText='检查本机录像…';status();
  try{
   const plan=await api('learnPlan',manual?{upgrade:true}:{});
   if(job!==session||(!manual&&!plan.auto))return;
   for(const [i,task] of plan.jobs.entries()){
    if(job!==session)return;
    jobText='复查起始片段 · '+(i+1)+' / '+plan.jobs.length;
    $('learnProgress').value=0;status();
    try{
     const buffer=await (await transport.read(task.id,task.part.part)).arrayBuffer();
     if(job!==session)return;
     const data=await one(session,task,buffer,movie()?28:manual?1:8);
     if(job!==session)return;
     await api('learnPart',{id:task.id,part:task.part.part,tag:task.tag,data,epoch:plan.epoch});
     if(job!==session)return;
     if(dialog.open||i===0||data.bursts?.length||data.signals?.largeFace?.length>1||data.signals?.shriek?.length>1)await sync()
    }catch(e){
     if(job!==session)return;
     console.warn('学习片段',e.message);failures++;session.worker?.terminate();session.worker=null
    }
   }
   if(job!==session)return;
   jobText='比较人工标定与起始识别…';status();
   const ok=await sync('fusionTrain');
   if(job!==session)return;
   if(failures)error(failures+' 段未完成，未作负例。可稍后重试。');
   if(ok&&manual&&dialog.open)text('learnResponse','本轮已结束。'+(state.pending?'尚有 '+state.pending+' 段待处理。':'没有重复加入已复查的片段。'))
  }catch(e){if(job===session)error('本轮复查未完成。'+e.message)}
  finally{
   if(job===session){
    cancel();schedule(session.changed||state?.pending>0&&!failures?5000:undefined)
   }
  }
 }
 function lock(flag){
  busy=flag;
  for(const id of ['learnRun','lessonNo','lessonBlur','lessonSkip','lessonRemove','learnAuto','learnUse','learnMinutes','learnWipe'])$(id).disabled=flag;
  $('paneClips').inert=flag;$('reviewTaps').disabled=flag;
  $('learnRollback').disabled=flag||!state?.fusion?.undo;
  selection();status()
 }
 async function mark(kind){
  if(!current||busy||kind==='yes'&&!answers.length)return;
  video.pause();error();lock(true);request++;
  const key=current.key,previous=index;
  try{
   const data=await api('learnReview',{key,kind,epoch:state.epoch,labels:kind==='yes'?answers:[],
     ordinary:kind==='yes'?ordinary:[],anchor:kind==='ordinary'||kind==='yes'?video.anchor():null});
   const result=data.queue.find(x=>x.key===key);
   lock(false);
   update(data,null,previous);
   text('learnResponse',kind==='remove'?'已撤销训练标定，保留原日记。':kind==='skip'?'已跳过，可在“看不清或跳过”里找回。':
     kind==='unclear'?'已标为看不清，没有加入训练。':result?.review==='conflict'?'同一起点的判断冲突，请核对后再训练。':result?.trainable?'已标定 · '+result.trainable+' 条起始特征等待训练。':'已保留判断，缺少对应起始特征，不用于训练。');
   if(result?.active&&result?.trainable)text('learnResponse','已标定，本场结束后再用于训练。');
   if(result?.review==='yes'&&!result?.trainable&&result?.correct?.includes('otherMotion'))
    text('learnResponse','已保留其他动作标记。通用动作与起点的可用样本见「模型与设置」。');
   if(result?.legacy&&result?.trainable&&['ordinary','yes'].includes(kind))text('learnResponse','已标定。请在「进化曲线」中补齐旧录像特征，再查看可用样本。');
   trainingChanged()
  }catch(e){error(e.message)}
  finally{lock(false)}
 }
 for(const [button,kind] of Object.entries({lessonYes:'yes',lessonNo:'ordinary',lessonBlur:'unclear',lessonSkip:'skip',lessonRemove:'remove'}))
  $(button).onclick=()=>mark(kind);
 $('learnFilter').onchange=$('learnLabel').onchange=()=>{render();status()};
 $('learnPrev').onclick=()=>choose(index-1);$('learnNext').onclick=()=>choose(index+1);
 shelf.onchange=()=>choose(Number(shelf.value));
 let previousStudy='clips';
 function tab(clips,av=false,audit=false,trend=false,keep=current?.key,support=false){
  if(!trend)previousStudy=support?'support':clips?'clips':av?'dual':audit?'audit':'settings';
  const settings=!clips&&!av&&!audit&&!trend&&!support;
  show('paneSupport',support);selected($('tabSupport'),support);
  if(support&&state)personal.open(state);
  if(!settings)hidePhoto();
  show('paneClips',clips);show('paneModel',settings);show('paneDual',av);show('paneCheck',audit);show('paneEvolution',trend);
  selected($('tabClips'),clips);selected($('tabModel'),settings);selected($('tabDual'),av);selected($('tabCheck'),audit);desk.studyRoute(trend);
  if(trend)evolution.open(state);
  if(!clips){video.pause();$('lessonVideo').muted=true;video.sound()}else if(state){render(keep);video.resume()}
  if(av)dual.render();else dual.suspend();
  if(audit)checkup.showTab();else checkup.pause();
  if(state)status();
  text('studyFoot',support?'感受和反馈只存在本机，不计入动作次数。':trend?'只在本机记录训练变化':audit?'关闭后清空本轮核对，不写入训练。':'声画标定不改变自动次数');
  dialog.querySelector('.dialogBody').scrollTop=0
 }
 function supportTab(){tab(false,false,false,false,null,true)}
 $('tabSupport').onclick=supportTab;
 $('tabDual').onclick=()=>tab(false,true);
 $('tabCheck').onclick=()=>tab(false,false,true);
 for(const [id,filter] of [['jumpTimed','timed'],['jumpDifferences','cloudDiff']]){
  $(id).onclick=()=>{
   $('learnFilter').value=filter;$('learnLabel').value='';tab(true,false,false,false,null)
  }
 }
 $('jumpTraining').onclick=()=>tab(false);
 $('jumpReview').onclick=()=>tab(false,true);
 $('reviewTaps').onclick=()=>{
  $('learnFilter').value='tap';$('learnLabel').value='';tab(true)
 };
 $('tabClips').onclick=()=>tab(true);$('tabModel').onclick=()=>tab(false);
 $('learnRun').onclick=()=>{if(job){cancel();schedule();text('learnResponse','本轮已停止，已经完成的段落保留。')}else run(true)};
 async function manage(action,data){
  if(busy)return;
  clearSchedule();cancel();error();lock(true);request++;
  try{
   if(action==='learnReset'){dual.reset();checkup.clear();evolution.reset()}
   await api(action,data);
   if(action!=='learnPrefs'||!data.use)resetProfile();
   lock(false);await sync()
  }catch(e){error(e.message);if(state)modelRows(state)}
  finally{lock(false);schedule(state?.pending?4500:undefined)}
 }
 for(const key of ['learnAuto','learnUse','learnMinutes'])$(key).onchange=()=>manage('learnPrefs',
  {auto:$('learnAuto').checked,use:$('learnUse').checked,minutes:Number($('learnMinutes').value)});
 $('learnRollback').onclick=()=>{if(confirm('回退个人模型？标定和原录像都会保留。'))manage('fusionUndo',{})};
 $('learnWipe').onclick=()=>{if(confirm('清除所有提醒反馈、平稳标记、训练标定、动作前和对照照片、起始特征、进化曲线和个人模型，并停用后台学习？原录像、日记和自动统计保留。清除的训练标定无法恢复。'))manage('learnReset',{confirmed:true})};
 async function enter(destination='clips'){
  if(dialog.open){
   if(destination==='evolution')tab(false,false,false,true);
   else if(destination==='support'||previousStudy==='support')supportTab();
   else if(previousStudy==='audit')tab(false,false,true);
   else if(previousStudy==='dual')tab(false,true);
   else if(previousStudy==='settings')tab(false);
   else tab(true);
   return
  }
  previousStudy=destination==='evolution'&&onlyLongPending()?'dual':'clips';
  if(destination==='dual'||previousStudy==='dual')$('avFilter').value='open';
  $('learnFilter').value=destination==='tap'?'tap':'pending';$('learnLabel').value='';
  openDialog('study');
  if(destination==='support')supportTab();
  else tab(destination==='tap'||destination==='clips',destination==='dual',false,destination==='evolution');
  error();text('learnResponse','');
  if(reading)return;
  reading=true;
  try{
   if(await sync()&&state.auto&&state.pending&&!job)run(false)
  }finally{reading=false}
 }
 function onlyLongPending(){return state?.longs.some(r=>r.pending)&&!filterLessons(state.queue,'pending').length}
 $('learnOptions').onclick=()=>enter(!dialog.open&&personal.priority()?'support':onlyLongPending()?'dual':'clips');
 $('tabEvolution').onclick=()=>enter('evolution');
 $('nextAction').onclick=()=>{
  const route=$('nextAction').dataset.next;
  if(route==='help')$('about').click();else enter(route)
 };
 dialog.addEventListener('close',()=>{
  if(dialog.open)return;
  dual.release();video.release();checkup.clear();current=null;answers=[];ordinary=[];rows=[];shelf.replaceChildren();show('lesson',false);
  text('learnResponse','')
 });
 async function changed(action,data){
  if(closed)return;
  if(action==='status'&&!Object.hasOwn(data,'version')&&data.via!=='replay')return;
  if(['recordDelete','clear'].includes(action)){cancel();dual.reset();checkup.clear();evolution.reset();if(dialog.open&&!$('paneCheck').hidden)checkup.showTab()}
  if(action==='recordSeal'){if(!job)schedule(1250);return}
  if(action==='recordFinish'){
   if(dialog.open){
    video.sound();dual.sound();checkup.sound();
    if(!$('paneCheck').hidden)checkup.showTab()
   }
   // A disabled training timer should not hide newly saved recordings.
   if(!job&&!busy)await sync()
  }
  if(['clear','delete','edit','recordDelete','status'].includes(action)){
   if(['clear','recordDelete'].includes(action))resetProfile();
   const ok=await sync();
   if(!ok&&ready())resetProfile()
  }
  if(!job&&!closed)schedule(action==='recordFinish'?1800:8000)
 }
 sync().then(()=>schedule(state?.pending?9000:undefined));
 function profile(record=true){
  const cfg=ready();
  if(!cfg?.trial||record)return cfg;
  const net=cfg.trialOnly?cfg.regularNet:cfg.net;
  return net?{...cfg,net,notifyAhead:false,trialOnly:false,trial:false,trialKey:''}:null
 }
 return {profile,epoch:()=>state?.epoch??0,
  feedbackChanged:(label)=>{if(label)trainingChanged();if(dialog.open&&!busy)sync()},
  pendingAudit:checkup.pending,changed,stop:()=>{closed=true;dual.dispose();checkup.clear();clearTimeout(timer);cancel();video.release()},
  begin:()=>{if(job&&!job.manual){cancel();schedule()}},sync}
}
