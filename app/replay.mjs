import {observedText,spanLabel} from './duration.mjs';
import {pins,dismissPins} from './tide.mjs';
import {caption,moodsOf} from './pairing.mjs';
import {lengthText,spaceText} from './recorder.mjs';
import {timeOf,titleOf,detailOf} from './status.mjs';
import {makeClip} from './clip.mjs';
import {scanRecording} from './scan.mjs';

const $=id=>document.getElementById(id);
const text=(id,value)=>{$(id).textContent=value};
const show=(id,visible)=>{$(id).hidden=!visible};
const stampText=t=>timeOf(t)+'.'+String(t%1000).padStart(3,'0');
const clamp=(value,a,b)=>Math.max(a,Math.min(b,value));
const verdict={possible:'疑似',ordinary:'普通',unsure:'拿不准'};
const moves={lookUp:'上看',nod:'点头',shake:'左右转头',gaze:'视线',eyes:'眼部',head:'头部',mouth:'嘴部',nose:'鼻部',shoulder:'肩部',face:'面部',mixed:'多种动作',other:'其他动作'};
const klass={av:'声画切片',mine:'我的标记',auto:'自动候选',weak:'低分线索',dismissed:'已标误报',scan:'补充候选'};
const endText={split:'连续录制',away:'未检测到人',stall:'画面中断',hold:'暂停查看',stop:'手动停止',error:'中断','':'未正常结束'};

// Chromium's streaming muxer omits Segment.Info.Duration. For its known
// unknown-size segment and millisecond time base only, add this optional
// field to the playback Blob. Never mutate the encrypted original.
export async function playable(blob,ms){
 const head=new Uint8Array(await blob.slice(0,512).arrayBuffer());
 const match=(offset,bytes)=>bytes.every((n,i)=>head[offset+i]===n);
 const at=5+(head[4]&127);
 if(!(head[4]&128)||!match(0,[26,69,223,163])||
    !match(at,[24,83,128,103,1,255,255,255,255,255,255,255,21,73,169,102]))return blob;
 const size=at+16,old=head[size]-128;
 if(old<7||old>=116||!match(size+1,[42,215,177,131,15,66,64]))return blob;
 let pos=size+8; // skip the verified 3-byte TimestampScale id, size and value
 const end=size+1+old;
 while(pos<end){
  if(match(pos,[68,137])||!(head[pos+2]&128))return blob;
  pos+=3+(head[pos+2]&127)
 }
 if(pos!==end)return blob;
 const extra=new Uint8Array(11);
 extra.set([68,137,136]);
 new DataView(extra.buffer).setFloat64(3,Math.max(1,ms),false);
 head[size]+=extra.length;
 return new Blob([head.subarray(0,end),extra,blob.slice(end)],{type:'video/webm'})
}

export function findPosition(parts,stamp,lead=0){
 // Parts are in monotonic order. A long day can have thousands of marks.
 let lo=0,hi=parts.length;
 while(lo<hi){
  const mid=(lo+hi)>>1;
  if(parts[mid].end<stamp)lo=mid+1;else hi=mid
 }
 const i=lo;
 if(!parts[i]||stamp<parts[i].start)return null;
 let index=i;
 while(index>0&&parts[index].start>stamp-lead&&parts[index-1].reason==='split'&&
       parts[index].start-parts[index-1].end<250)index--;
 return {index,stamp:Math.max(stamp-lead,parts[index].start)}
}

export function clipRange(parts,mark){
 const end=mark.clip?.end??mark.trigger??mark.stamp;
 const lead=clamp(end-(mark.clip?.start??end-10000),0,10000);
 const found=findPosition(parts,end,lead);
 if(!found)return null;
 return {first:found.index,last:findPosition(parts,end).index,start:found.stamp,end}
}
export function eventRange(parts,m){
 if(m.type!=='mine'||!Number.isInteger(m.spanMs)||m.spanMs<=0)return null;
 const found=findPosition(parts,m.stamp);
 if(!found)return null;
 const start=m.stamp,until=start+m.spanMs,first=found.index;
 let last=first;
 while(parts[last].end<until&&parts[last].reason==='split'&&parts[last+1]&&
  parts[last+1].start>=parts[last].end&&parts[last+1].start-parts[last].end<250&&parts[last+1].start<until)last++;
 const end=Math.min(until,parts[last].end);
 return end>start?{first,last,start,end,timed:true,partial:end<until}:null
}
const spanText=range=>{
 if(range.timed)return spanLabel(range.end-range.start);
 const ms=range.end-range.start;
 return ms>=10000?'10 秒':ms<100?'不足 0.1 秒':(Math.floor(ms/100)/10)+' 秒'
};

export function timeline(data){
 const mine=data.notes.map(n=>({...n,key:n.id,type:'mine'}));
 const automatic=data.cues.filter(c=>c.kind!=='weak'&&c.labels.some(k=>['sniff','throat','cough'].includes(k)))
     .map(c=>c.stamp).sort((a,b)=>a-b);
 const cues=data.cues.filter(c=>{
  if(c.kind!=='weak')return true;
  let lo=0,hi=automatic.length;
  while(lo<hi){const mid=(lo+hi)>>1;if(automatic[mid]<=c.stamp-1150)lo=mid+1;else hi=mid}
  return lo===automatic.length||automatic[lo]>=c.stamp+1150
 });
 return [...mine,...cues.map(c=>({...c,type:c.kind}))].sort((a,b)=>a.stamp-b.stamp)
}
// Compare a live tap, never a backfilled note, with the first *subsequent*
// observed peak. A paused interval or the end of a clip censors the result.
export function urgeWindows({parts,notes,cues}){
 const events=cues.filter(c=>c.kind==='auto').sort((a,b)=>a.stamp-b.stamp);
 const taps=notes.filter(n=>n.via==='quick'&&n.status==='urge').sort((a,b)=>a.stamp-b.stamp);
 let j=0;
 return taps.map((n,i)=>{
  const t=n.stamp,p=findPosition(parts,t);
  if(!p)return {id:n.id,text:'标记时没有画面'};
  let h=p.index;
  while(parts[h].reason==='split'&&parts[h+1]&&parts[h+1].start-parts[h].end<250)h++;
  const end=Math.min(parts[h].end,t+10000,taps[i+1]?.stamp-1||Infinity);
  while(j<events.length&&events[j].stamp<=t)j++;
  const after=events[j];
  if(after&&after.stamp<=end){
   const diff=after.stamp-t;
   return {id:n.id,diff,text:diff<250?'候选几乎同时出现，先后不明':(diff/1000).toFixed(1)+' 秒后有候选 · '+caption(after.labels)}
  }
  return {id:n.id,text:end<t+10000?'连续观察不足 10 秒':'随后 10 秒未记到候选'}
 })
}

export function installArchive({api,transport,reports,openDialog,notice}){
 const dialog=$('archive'),video=$('filmVideo'),shelf=$('filmSelect'),selector=$('filmPart'),list=$('filmMarks');
 let detail=null,items=[],marks=[],current=-1,url=null,version=0,request=0,ticket=0,ready=false;
 let clip=null,watchClip=0;
 const error=message=>{text('filmError',message);show('filmError',!!message)};
 const empty=message=>{text('filmEmpty',message);show('filmEmpty',!!message)};
 const laneFor=type=>type==='av'?'laneAV':type==='mine'?'laneMine':type==='weak'?'laneWeak':type==='scan'?'laneScan':'laneAuto';
 const lanes=['laneMine','laneAuto','laneAV','laneScan','laneWeak'];
 let scanning=null,extra=[],gaps=[],urgeInfo=new Map();
 function clearScan(){
  scanning?.abort();scanning=null;extra=[];gaps=[];show('scanGaps',false);$('gapList').replaceChildren();
  text('scanFilm','查找上看和张口');text('scanInfo','本机逐帧复查，结果只在本次回看显示。');
  show('scanFilter',false);show('scanLane',false);
  if($('filmFilter').value==='scan')$('filmFilter').value='all'
 }
 $('scanFilm').onclick=async()=>{
  if(!detail||!dialog.open)return;
  if(scanning){
   clearScan();text('scanInfo','复查已取消。原来的标记和统计不变。');return
  }
  if(extra.length||gaps.length){
   if(clip?.mark.type==='scan'){video.pause();clearClip()}
   clearScan();refreshNotes();return
  }
  const job=scanning=new AbortController(),data=detail;
  video.pause();text('scanFilm','取消复查');text('scanInfo','正在准备本机模型…');
  try{
   const result=await scanRecording(data,i=>transport.read(data.info.id,i),job.signal,n=>{
    if(job===scanning)text('scanInfo','正在本机复查 '+n+'% · 仅分析已录画面')
   });
   if(scanning!==job||!dialog.open)return;
   extra=result.marks;
   gaps=result.gaps;
   show('scanGaps',!!gaps.length);
   text('gapCount','面部跟踪不足 '+gaps.length+' 段');
   $('gapList').replaceChildren(...gaps.map((g,i)=>new Option(stampText(g.start)+' · '+((g.end-g.start)/1000).toFixed(1)+' 秒',i)));
   const n=extra.length;
   text('scanInfo',(n?'找到 '+n+' 组，标注后才保存。':'未找到新的候选。')+
    '可跟踪面部 '+result.faces+' / '+result.frames+' 帧。'+(result.skipped?'有 '+result.skipped+' 段未能分析。':''));
   show('scanFilter',!!n);show('scanLane',!!n);
   if(n){
    $('filmFilter').value='scan';list.scrollTop=0;
    refreshNotes()
   }
  }catch(e){
   if(job===scanning)text('scanInfo',e.message||'复查未完成，可稍后重试。')
  }finally{
   if(job===scanning){
    scanning=null;text('scanFilm',extra.length||gaps.length?'清除复查结果':'查找上看和张口')
   }
  }
 };
 $('playGap').onclick=()=>{
  const gap=gaps[Number($('gapList').value)];
  const target=gap&&detail&&findPosition(detail.parts,gap.start,1000);
  if(target){clearClip();loadPart(target.index,target.stamp,true)}
 };
 function clearClip(){
  clearInterval(watchClip);clip=null;show('clipBox',false);
  for(const b of list.querySelectorAll('button[aria-current=true]'))b.removeAttribute('aria-current')
 }
 function finishClip(){
  if(!clip||clip.finished)return;
  clip.finished=true;clearInterval(watchClip);video.pause();
  const p=detail.parts[current];
  if(at()>clip.end+24)video.currentTime=Math.max(0,(clip.end-p.start)/1000);
  text('clipRange',clip.label+' · 已到标记处')
 }
 function release(){
  request++;ready=false;
  video.onloadedmetadata=video.onended=video.onerror=video.ontimeupdate=video.onplay=null;
  video.pause();video.removeAttribute('src');video.load();
  if(url)URL.revokeObjectURL(url);
  url=null;current=-1;$('markHere').disabled=true
 }
 function reset(){
  dismissPins($('filmTrack'));clearScan();clearClip();release();detail=null;marks=[];version++;
  list.replaceChildren();selector.replaceChildren();
  for(const k of lanes)$(k).replaceChildren();
  show('filmTrack',false);show('filmLayout',false);error('');empty('');text('filmSize','');text('filmGap','')
 }
 function at(){
  const p=detail?.parts[current];if(!p)return 0;
  return clamp(p.start+Math.round(video.currentTime*1000),p.start,p.end)
 }
 function clock(){
  if(!detail||current<0)return;
  const stamp=at();
  text('filmClock',stampText(stamp));
  $('filmTrack').style.setProperty('--cursor',ratio(stamp)+'%')
  if(clip&&ready&&!video.seeking&&current===clip.last&&stamp>=clip.end)finishClip()
 }
 function ratio(stamp){
  const {stamp:first,end:last}=detail.info;
  return clamp((stamp-first)*100/Math.max(1,last-first),0,100)
 }
 function tag(mark){
  if(mark.type==='av')return mark.kind==='shriek'?'持续尖锐声':(mark.burst?'快速大动作':'持续大动作')+(moves[mark.motionHuman||mark.motion]?' · '+moves[mark.motionHuman||mark.motion]:'');
  return mark.type==='mine'?titleOf(mark):caption(mark.labels)
 }
 function partInfo(i){
  const p=detail.parts[i],n=detail.parts[i+1],gap=n?n.start-p.end:0;
  return timeOf(p.start)+' 至 '+timeOf(p.end)+'　'+endText[p.reason]+
   (gap>250?'，随后 '+lengthText(gap)+' 没有录像。':p.reason==='split'?'，播放完自动接下一段。':'。')
 }
 async function loadPart(index,stamp=null,autoplay=false){
  if(!detail||!dialog.open||!detail.parts[index])return;
  const p=detail.parts[index];
  const seconds=clamp(((stamp??p.start)-p.start)/1000,0,Math.max(0,(p.end-p.start)/1000-.05));
  const play=()=>{if(autoplay&&!clip?.finished)video.play().catch(()=>{})};
  if(index===current&&ready){
   video.currentTime=seconds;clock();play();return
  }
  release();error('');const job=request;
  current=index;selector.value=String(index);text('filmGap',partInfo(index));clock();
  show('filmLoading',true);text('filmLoading','正在读取本机录像…');
  const problem=message=>{
   if(job!==request)return;
   show('filmLoading',true);text('filmLoading','这段暂时无法播放');error(message);ready=false;$('markHere').disabled=true
  };
  try{
   const blob=await playable(await transport.read(detail.info.id,index),p.end-p.start);
   if(!dialog.open||job!==request)return;
   url=URL.createObjectURL(blob);
   video.onerror=()=>problem('这段录像不完整或浏览器不支持，请选择其他时段。');
   video.onloadedmetadata=()=>{
    if(job!==request)return;
    ready=true;show('filmLoading',false);$('markHere').disabled=false;
    video.playbackRate=Number($('filmRate').value);
    if(seconds>0)video.currentTime=seconds;
    clock();play()
   };
   video.ontimeupdate=clock;
   video.onplay=()=>{if(clip?.finished)clearClip()};
   video.onended=()=>{
    if(job!==request)return;
    if(clip&&index>=clip.last){finishClip();return}
    if(p.reason==='split'&&detail.parts[index+1])loadPart(index+1,null,true);
    else if(detail.parts[index+1])text('filmGap',partInfo(index)+' 请在时段列表选择下一段。')
   };
   video.src=url;video.load()
  }catch(e){problem(e.message)}
 }
 function jump(mark,timed=false){
  clearClip();video.pause();
  const range=timed?eventRange(detail.parts,mark):clipRange(detail.parts,mark);
  if(!range){error('这个时间没有保存画面，标记仍在时间线上。');return}
  error('');
  for(const b of list.querySelectorAll('button[data-key]'))b.setAttribute('aria-current',String(b.dataset.key===mark.key));
  const label=timeOf(range.start)+' – '+timeOf(range.end)+' · '+spanText(range);
  clip={...range,mark,label,finished:false};
  text('clipRange',label+(timed?(range.partial?' · 仅播放暂停前的部分':' · 标记时段')+(range.end-range.start>10000?' · 超过 10 秒，仅回看':''):range.end-range.start<10000?' · 仅回看本段已有画面':' · 到标记处暂停'));
  show('clipBox',true);$('clipExport').disabled=range.end===range.start||range.end-range.start>10000;
  watchClip=setInterval(()=>{if(clip&&ready&&!video.paused&&!video.seeking)clock()},35);
  loadPart(range.first,range.start,true)
 }
 $('clipAgain').onclick=()=>{if(clip)jump(clip.mark,clip.timed)};
 $('clipContinue').onclick=()=>{
  if(!clip)return;
  const {end,last}=clip;
  clearClip();loadPart(last,end,true)
 };
 $('clipExport').onclick=async()=>{
  if(!clip||!detail)return;
  video.pause();
  const chosen=clip,{parts,info}=detail;
  if(!confirm('将这段约 '+spanText(chosen)+' 的'+(info.audio?'有声':'无声')+'画面另存为未加密的 WebM 文件？开头会对齐关键帧，可能稍短。文件独立保留，请妥善保管。'))return;
  $('clipExport').disabled=true;error('');
  try{
   const result=await makeClip(parts,chosen,i=>transport.read(info.id,i));
   if(chosen!==clip||!dialog.open)return;
   const link=document.createElement('a');
   link.href=URL.createObjectURL(result.blob);
   link.download='轻记片段-'+new Date(chosen.end).toISOString().replace(/[-:.]/g,'')+'.webm';
   link.click();setTimeout(()=>URL.revokeObjectURL(link.href),30000);
   text('clipRange',chosen.label+' · 已请求另存 '+spanText(result))
  }catch(e){if(clip===chosen)error(e.message)}
  finally{if(clip===chosen)$('clipExport').disabled=false}
 };
 function create(tagName,content,cls=''){
  const el=document.createElement(tagName);el.textContent=content;el.className=cls;
  if(tagName==='button')el.type='button';
  return el
 }
 function refreshNotes(){
  urgeInfo=new Map(urgeWindows(detail).map(x=>[x.id,x.text]));
  show('urgeSummary',!!urgeInfo.size);
  text('urgeSummary',urgeInfo.size?'已标记 '+urgeInfo.size+' 次预感。下方显示手动标记后 10 秒内的候选，仅供回看。':'');
  marks=[...timeline(detail),...(detail.avMarks||[]),...extra].sort((a,b)=>a.stamp-b.stamp);
  const counts=['mine','auto','weak',...(detail.avMarks?.length?['av']:[])].map(k=>klass[k]+' '+marks.filter(m=>m.type===k).length);
  text('filmSummary',counts.join('　'));renderList();track()
 }
 function saved(item){
  if(!detail||item.recording!==detail.info.id)return;
  detail.notes=[item,...detail.notes.filter(n=>n.id!==item.id)];
  $('filmFilter').value='all';refreshNotes();
  const row=list.querySelector('[data-key="'+item.id+'"]');
  if(row){row.setAttribute('aria-current','true');row.scrollIntoView({block:'nearest'})}
 }
 function report(stamp,mark=null){
  if(!detail)return;
  video.pause();
  const recording=detail.info.id;
  reports.open({done:saved,replay:{stamp,recording,detected:mark?.labels||[],activity:mark?.activity||'',via:'replay'}})
 }
 function renderList(){
  list.replaceChildren();
  const filter=$('filmFilter').value;
  const shown=marks.filter(m=>filter==='all'||m.type===filter||(m.type==='dismissed'&&filter==='auto'));
  if(!shown.length)list.append(create('p','这组还没有标记。看到想记的动作时，暂停后点「在这里补记」。','fine'));
  let offset=0;
  function more(){
   const fragment=document.createDocumentFragment();
   for(const m of shown.slice(offset,offset+100)){
    const row=create('article','','cueRow '+m.type);
    const b=create('button','');b.dataset.key=m.key;b.onclick=()=>jump(m);
    const range=clipRange(detail.parts,m);
    b.append(create('time',stampText(m.stamp)+'　'+klass[m.type]),create('b',tag(m)));
    b.append(create('span',range?'▷ 回看前 '+spanText(range):'无画面','cuePlay'));
    if(clip?.mark.key===m.key)b.setAttribute('aria-current','true');
    if(m.trigger&&m.trigger>m.stamp)b.title='估计发生在 '+stampText(m.stamp)+'，检测到的时间为 '+stampText(m.trigger)+'。';
    const line=m.type==='mine'?[detailOf(m),...moodsOf(m),m.note].filter(Boolean).join(' · '):[observedText(m),m.activity].filter(Boolean).join(' · ');
    if(line)b.append(create('small',line));
    if(m.type==='mine'&&urgeInfo.has(m.id))b.append(create('small',urgeInfo.get(m.id),'urgeLine'));
    if(m.scores?.length){
     const s=m.scores.map(v=>v<0?'—':(v/1000).toFixed(3));
     b.title+='声音模型原始分数，清嗓 '+s[0]+'，咳嗽 '+s[1]+'，吸鼻 '+s[2]+'。分数不代表抽动概率。'
    }
    row.append(b);
    if(eventRange(detail.parts,m)){
     const timed=create('button','播放这段','plain');timed.onclick=()=>jump(m,true);row.append(timed)
    }
    if(m.type==='mine'&&m.status){
     const edit=create('button','修改','plain');
     edit.onclick=()=>{video.pause();reports.open({row:m,done:saved})};row.append(edit)
    }else if(m.type!=='mine'){
     const verify=create('button','标注','plain');verify.onclick=()=>report(m.stamp,m);row.append(verify)
    }
    fragment.append(row)
   }
   offset+=100;
   if(offset<shown.length){
    const b=create('button','再看 100 条','plain');b.onclick=()=>{b.remove();more()};fragment.append(b)
   }
   list.append(fragment)
  }
  more()
 }
 function track(){
  const {stamp,end}=detail.info;
  text('trackFirst',timeOf(stamp));text('trackLast',timeOf(end));
  for(const id of lanes){
   const root=$(id);root.replaceChildren();
   for(const p of detail.parts){
    const bar=create('span','','trackRange');
    bar.style.left=ratio(p.start)+'%';bar.style.width=(ratio(p.end)-ratio(p.start))+'%';root.append(bar)
   }
   root.onclick=e=>{
    if(e.target.closest('button'))return;
    const rect=root.getBoundingClientRect(),t=stamp+Math.round((end-stamp)*(e.clientX-rect.left)/rect.width);
    const found=findPosition(detail.parts,t);
    if(found){clearClip();loadPart(found.index,t,false)}
    else error('所选时间没有录制，点有颜色的标记或切换时段。')
   }
  }
  show('avLane',!!detail.avMarks?.length);
  show('filmTrack',detail.parts.length>0);place();clock()
 }
 function place(){
  if(!detail||!dialog.open||$('filmTrack').hidden)return;
  const filter=$('filmFilter').value;
  const byLane=Object.fromEntries(lanes.map(id=>[id,[]]));
  for(const m of marks){
   if(filter!=='all'&&m.type!==filter&&!(filter==='auto'&&m.type==='dismissed'))continue;
   const range=clipRange(detail.parts,m),mine=m.type==='mine',urge=mine&&m.status==='urge';
   const actions=[];
   if(range)actions.push(['回看前 '+spanText(range),()=>jump(m)]);
   if(eventRange(detail.parts,m))actions.push(['播放标记时段',()=>jump(m,true)]);
   if(mine&&m.status)actions.push(['修改标注',()=>{video.pause();reports.open({row:m,done:saved})}]);
   else if(!mine)actions.push(['在这里标注',()=>report(m.stamp,m)]);
   const note=mine?[detailOf(m),...moodsOf(m),m.note,urgeInfo.get(m.id)]:m.type==='av'?
    [observedText(m),verdict[m.local]&&'本机 '+verdict[m.local],m.online&&'云端画面 '+verdict[m.online]+(moves[m.motionCloud]?' · '+moves[m.motionCloud]:''),
     m.human&&'你标为'+verdict[m.human],m.kind==='shriek'?'请听原声核对':'']:
    [observedText(m),m.activity,m.trigger>m.stamp?'检测于 '+stampText(m.trigger):'',m.type==='weak'?'低分线索，可能是环境声':''];
   byLane[laneFor(m.type)].push({x:ratio(m.stamp),m,key:m.key,title:tag(m)||klass[m.type],time:stampText(m.stamp),group:klass[m.type],
    type:urge?'urge':m.type==='av'&&m.kind==='shriek'?'voice':m.type,badge:range?'有画面':'无画面',note:note.filter(Boolean).join(' · '),actions})
  }
  for(const id of lanes)pins($(id),byLane[id],{cl:'trackPoint',select:entry=>jump(entry.m)})

 }
 async function select(target=null){
  reset();const v=version,id=shelf.value,data=items.find(r=>r.id===id);
  $('filmFilter').value='all';
  if(!data)return;
  text('filmSize',spaceText(data.bytes));
  if(data.state==='unreadable'){empty('这场录像的索引无法解密，请检查当前 Windows 账户。文件仍在本机。');return}
  try{
   const result=await api('recordDetail',{id});
   if(v!==version||!dialog.open)return;
   let slices=[];
   try{slices=(await api('learnTrack',{id})).marks}catch{error('声画标记暂未加载，仍可回看原录像。')}
   if(v!==version||!dialog.open)return;
   detail=result;
   detail.avMarks=slices.map(e=>({...e,type:'av',labels:[]}));
   const {info,parts}=detail;
   if(!parts.length){empty('这场没有保存到画面。已填写的状态可以在「本机记录」找到。');return}
   text('filmSize',lengthText(info.duration)+' · '+spaceText(info.bytes)+' · '+(info.audio?'有声':'无声'));
   if(info.state==='interrupted')empty('这场录像中途退出，下面显示已写入的部分，最后一段可能不完整。');
   selector.replaceChildren(...parts.map((p,i)=>new Option((i+1)+' / '+parts.length+'　'+timeOf(p.start)+'　'+endText[p.reason],i)));
   show('filmLayout',true);refreshNotes();
   const chosen=target&&marks.find(m=>m.type==='mine'&&m.key===target.id);
   if(chosen){
    $('filmFilter').value='mine';renderList();place();
    const b=list.querySelector('button[data-key="'+chosen.key+'"]');
    if(b)b.scrollIntoView({block:'nearest'});
    if(clipRange(parts,chosen))jump(chosen);
    else{await loadPart(0);error('标记时没有录制画面，状态已保留。')}
   }else loadPart(0)
  }catch(e){if(v===version)error(e.message)}
 }
 async function reload(target=null){
  reset();shelf.replaceChildren();items=[];const job=++ticket;
  show('filmDelete',false);show('filmSelect',false);empty('正在读取录像目录…');
  try{
   const index=await api('recordIndex');
   if(job!==ticket||!dialog.open)return;
   items=index.items;
   text('filmSpace',items.length+' 场录像　磁盘可用 '+spaceText(index.free));
   if(target&&!items.some(r=>r.id===target.recording)){
    empty('这条记录对应的录像已删除或移动，你的状态和感受仍在日记中。');return
   }
   if(!items.length){empty('还没有录像。选择「全程录像」并点开始，稳定入镜后就会录制。旧版照片和声音特征不能还原为录像。');return}
   shelf.replaceChildren(...items.map(r=>new Option(r.stamp?new Date(r.stamp).toLocaleString('zh-CN',{hour12:false})+(r.state==='interrupted'?'（中断）':''):'无法读取 · '+r.id.slice(-6),r.id)));
   if(target)shelf.value=target.recording;
   show('filmDelete',true);show('filmSelect',true);await select(target)
  }catch(e){if(job===ticket){empty('');error(e.message)}}
 }
 $('filmDelete').onclick=async()=>{
  const id=shelf.value;
  if(!id||!confirm('删除这一场的音视频、候选、训练标定和起始特征？依赖它的个人模型会停用。日记和频率统计保留。删除后无法恢复。'))return;
  clearScan();release();$('scanFilm').disabled=$('filmDelete').disabled=shelf.disabled=true;
  try{await api('recordDelete',{id,confirmed:true});await reload()}
  catch(e){await select();error(e.message)}
  finally{$('scanFilm').disabled=$('filmDelete').disabled=shelf.disabled=false}
 };
 new ResizeObserver(()=>place()).observe($('filmTrack'));
 $('filmFilter').onchange=()=>{renderList();place();list.scrollTop=0};
 shelf.onchange=()=>select();selector.onchange=()=>{clearClip();loadPart(Number(selector.value))};
 $('markHere').onclick=()=>{if(ready)report(at())};
 $('filmRate').onchange=()=>{video.playbackRate=Number($('filmRate').value)};
 function step(seconds){
  if(!ready)return;
  const p=detail.parts[current],target=at()+seconds*1000;
  if(clip&&(target>clip.end||target<clip.start||clip.finished))clearClip();
  const position=findPosition(detail.parts,target);
  const across=position&&Math.abs(position.index-current)===1&&detail.parts[Math.min(position.index,current)].reason==='split';
  if(across)loadPart(position.index,target,!video.paused);
  else video.currentTime=clamp((target-p.start)/1000,0,Math.max(0,(p.end-p.start)/1000-.05))
 }
 $('rewind').onclick=()=>step(-3);$('advance').onclick=()=>step(3);
 dialog.addEventListener('close',()=>{if(dialog.open)return;ticket++;reset();items=[];shelf.replaceChildren();text('filmSpace','')});
 return {open:(target=null)=>{if(!dialog.open){openDialog('archive');reload(target)}}}
}
