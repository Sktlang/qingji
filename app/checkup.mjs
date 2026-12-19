// A check independent of the detector's proposals. No image, mark or score
// leaves this dialog. The audit has no write API and never trains the model.
import {reviewPlayback} from './playback.mjs';
import {visibleLabel} from './pairing.mjs';
import {playable} from './replay.mjs';
const $=id=>document.getElementById(id);
const text=(id,s)=>{$(id).textContent=s};
const show=(id,value=true)=>{$(id).hidden=!value};
const fmt=t=>new Date(t).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
const sec=t=>(t/1000).toFixed(2)+' 秒';
const percent=(n,d)=>d?Math.round(100*n/d)+'%':'—';

export function targets(info){
 const bits=(info.config||'').split('-')[1]||'';
 return [...(bits[0]==='1'?['eyes','lookUp','mouth','nose']:[]),
         ...(bits[1]==='1'?['nod','shake','shoulder']:[]),
         ...(info.audio&&bits[2]==='1'?['throat','sniff',...(bits[3]==='1'?['cough']:[])]:[])]
}
// Use only the clock, never the number or location of machine proposals.
// Keep the final sliver with the previous window and avoid crossing file gaps.
export function windows(parts){
 const rows=[];
 for(const p of parts){
  const n=p.end-p.start;
  if(!p.reason||p.reason==='error'||!(p.bytes>0)||n<350)continue;
  const pieces=Math.max(1,Math.round(n/10000));
  for(let i=0;i<pieces;i++)rows.push({part:p.part,
   start:p.start+Math.round(n*i/pieces),end:p.start+Math.round(n*(i+1)/pieces),
   marks:[],status:'open'})
 }
 return rows
}
export function joinTimes(reference,observed,radius=800){
 // Sorted interval matching gives maximum cardinality for a uniform
 // ±radius. Every candidate and every user mark is consumed at most once.
 const truth=[...reference].sort((a,b)=>a-b),pred=[...observed].sort((a,b)=>a-b);
 const miss=[],extra=[],pairs=[];
 let i=0,j=0;
 while(i<truth.length&&j<pred.length){
  if(pred[j]<truth[i]-radius)extra.push(pred[j++]);
  else if(truth[i]<pred[j]-radius)miss.push(truth[i++]);
  else pairs.push([truth[i++],pred[j++]])
 }
 return {pairs,miss:miss.concat(truth.slice(i)),extra:extra.concat(pred.slice(j))}
}
export function auditScore(rows,cues,label,radius=800,index=null){
 const ranges=[];
 for(const w of rows){
  if(w.status!=='done')continue;
  let run=ranges.at(-1);
  if(!run||run.end!==w.start||run.part!==w.part){
   run={part:w.part,start:w.start,end:w.end,truth:[]};ranges.push(run)
  }
  run.end=w.end;
  run.truth.push(...w.marks.filter(t=>t>=w.start&&t<w.end))
 }
 const live=cues.filter(c=>['auto','dismissed'].includes(c.kind)&&c.labels.includes(label)).map(c=>c.stamp).sort((a,b)=>a-b);
 const possible=index?.filter(r=>r[1]===label).map(r=>r[0]).sort((a,b)=>a-b);
 const result={ms:0,total:0,hit:0,extra:0,miss:0,located:possible?0:null,missedAt:[],extraAt:[]};
 let a=0,b=0;
 for(const r of ranges){
  result.ms+=r.end-r.start;result.total+=r.truth.length;
  while(a<live.length&&live[a]<r.start)a++;
  let from=a;while(a<live.length&&live[a]<r.end)a++;
  const s=joinTimes(r.truth,live.slice(from,a),radius);
  result.hit+=s.pairs.length;result.miss+=s.miss.length;result.extra+=s.extra.length;
  result.missedAt.push(...s.miss);result.extraAt.push(...s.extra);
  if(possible){
   while(b<possible.length&&possible[b]<r.start)b++;
   from=b;while(b<possible.length&&possible[b]<r.end)b++;
   result.located+=joinTimes(r.truth,possible.slice(from,b),radius).pairs.length
  }
 }
 return result
}
export function coverageText(report){
 if(!report?.frames)return '训练复查尚未完成。仍可先核对现场记录。';
 const {frames,usable,poseOnly,legacy,issues}=report;
 return '面部细节可用 '+usable.toLocaleString('zh-CN')+' / '+frames.toLocaleString('zh-CN')+
  ' 帧（'+percent(usable,frames)+'）。'+(legacy?'含旧版抽帧结果。':
  (poseOnly?'另有 '+poseOnly+' 帧能跟踪头肩，但无法测量脸部细节。':''))+
  (issues.length?'有 '+issues.length+' 段面部跟踪不足至少半秒。':'')+
  '这些数字只反映画面质量。'
}

export function installCheckup({api,transport,movie,coverage}){
 const select=$('checkFile'),v=$('checkVideo'),focus=$('checkTarget'),range=$('checkSeek');
 let detail=null,items=[],rows=[],pos=0,rev=0,run=0,url=null,part=-1,ready=false,clock=0,locked=false,revealed=false,listBusy=false;
 const row=()=>rows[pos],stamp=()=>part>=0?detail.parts[part].start+Math.round(v.currentTime*1000):0;
 const result=()=>coverage()?.[detail?.info.id];
 const confirmed=()=>rows.filter(w=>w.status==='done');
 const controls=reviewPlayback({api,key:'check',v,movie,available:()=>ready&&detail?.info.audio,pause,play:()=>$('checkPlay').click()});
 function pause(){
  controls.cancel();clearInterval(clock);clock=0;v.pause();text('checkPlay','播放')
 }
 function release(){
  run++;pause();ready=false;v.muted=true;part=-1;
  v.onloadedmetadata=v.onerror=null;v.removeAttribute('src');v.load();
  if(url)URL.revokeObjectURL(url);url=null
 }
 function clear(){
  rev++;release();items=[];rows=[];detail=null;pos=0;revealed=locked=listBusy=false;
  text('checkResult','');text('checkNote','');text('checkMarks','');text('checkQuality','');
  select.replaceChildren();focus.replaceChildren();select.disabled=focus.disabled=false;
  show('checkResult',false);show('checkSetup',false);show('checkWork',false);show('checkActions',false)
 }
 function sound(){
  controls.display()
 }
 function tick(){
  if(!ready||!row())return;
  const t=stamp(),w=row();
  if(!v.seeking&&t>=w.end-20&&!v.paused){
   if(controls.repeat()&&w.end-w.start>120){v.currentTime=(w.start-detail.parts[part].start)/1000;return}
   pause();v.currentTime=Math.max(0,(w.end-detail.parts[part].start-45)/1000)
  }
  range.value=String(Math.max(0,Math.min(w.end-w.start,t-w.start)));
  text('checkTime',sec(Number(range.value))+' / '+sec(w.end-w.start));
  $('checkMark').disabled=v.seeking||t<w.start||t>=w.end||w.marks.some(x=>Math.abs(x-t)<100)
 }
 function step(delta){
  if(!ready)return;
  pause();const w=row(),d=detail.parts[part];
  const t=Math.max(w.start,Math.min(w.end-1,stamp()+delta));
  v.currentTime=(t-d.start)/1000;tick()
 }
 function status(){
  const w=row();if(!w)return;
  const n=confirmed().length;
  text('checkPosition','第 '+(pos+1)+' / '+rows.length+' 段　·　已核对 '+n+' 段');
  text('checkInfo',w.status==='skip'?'已跳过，只有重新确认才会计入。':w.status==='done'?'已核对。修改后请重新确认。':
   '只标 '+visibleLabel(focus.value)+'。看到开始时暂停，按“标在这里”。');
  $('checkPrev').disabled=pos===0;$('checkNext').disabled=pos===rows.length-1;
  $('checkScore').disabled=!n||revealed||rows.some(x=>x.marks.length&&x.status==='open');
  select.disabled=focus.disabled=locked;
  $('checkBack').disabled=$('checkForward').disabled=$('checkPlay').disabled=
   $('checkMark').disabled=$('checkDone').disabled=range.disabled=!ready;
  text('checkDone',w.marks.length?'确认这 '+w.marks.length+' 次':'确认这段没有');
  const list=$('checkMarks');list.replaceChildren();
  if(!w.marks.length)list.textContent='还没有标记';
  for(const t of w.marks){
   const b=document.createElement('button');
   b.textContent=sec(t-w.start)+' ×';b.title='移除此处标记';
   b.onclick=()=>{if(!ready||revealed||row()!==w)return;w.marks=w.marks.filter(x=>x!==t);w.status='open';status()};
   list.append(b)
  }
  sound();tick()
 }
 function setWindow(){
  const w=row();
  ready=true;range.max=String(w.end-w.start);v.currentTime=(w.start-detail.parts[part].start)/1000;
  v.playbackRate=Number($('checkRate').value);text('checkNote','');status();controls.start()
 }
 async function jump(i){
  if(i<0||i>=rows.length||revealed)return;
  pause();v.muted=true;pos=i;
  const w=row();
  if(w.part===part&&ready){setWindow();return}
  release();const id=run,p=detail.parts[w.part];
  status();text('checkTime','');text('checkNote','载入本机片段…');
  function failed(){
   if(id!==run)return;
   ready=false;status();text('checkNote','这段画面无法载入。可以跳过，不能当作没有动作。')
  }
  try{
   const buf=await transport.read(detail.info.id,w.part);
   if(id!==run)return;
   const b=await playable(buf,p.end-p.start);
   if(id!==run)return;
   part=w.part;url=URL.createObjectURL(b);
   v.onloadedmetadata=()=>{if(id===run)setWindow()};
   v.onerror=failed;v.src=url;v.load()
  }catch{failed()}
 }
 function reset(){
  if(!detail)return;
  release();locked=false;revealed=false;
  rows=windows(detail.parts);pos=0;
  text('checkResult','');text('checkNote','');
  show('checkResult',false);show('checkWork',!!rows.length);show('checkActions',!!rows.length);
  show('checkRadiusWrap',true);show('checkScore',true);show('checkProgress',true);
  if(!rows.length){text('checkNote','没有长度足够且已写完的录像段。');return}
  jump(0)
 }
 async function open(){
  if(locked)return;
  const id=++rev;
  release();detail=null;rows=[];focus.replaceChildren();
  show('checkWork',false);show('checkActions',false);show('checkResult',false);
  text('checkQuality','');text('checkNote','正在读取录像目录…');
  try{
   const d=await api('recordDetail',{id:select.value});
   if(id!==rev)return;
   detail=d;
   const choices=targets(d.info);
   focus.replaceChildren(...choices.map(k=>new Option(visibleLabel(k),k)));
   if(!choices.length){text('checkNote','这一场没有可核对的目标。');return}
   text('checkQuality',coverageText(result()));reset()
  }catch{if(id===rev)text('checkNote','录像目录无法读取，请选择其他场次。')}
 }
 async function showTab(){
  if(detail||listBusy){if(detail){text('checkQuality',coverageText(result()));sound()}return}
  const id=++rev;listBusy=true;
  text('checkNote','正在读取本机目录…');
  try{
   const index=await api('recordIndex',{});
   if(id!==rev)return;
   items=index.items.filter(x=>x.state==='saved'&&x.duration>0&&targets(x).length);
   if(!items.length){text('checkNote','还没有可核对的录像。选择“全程录像”，结束这一场后再来。');return}
   show('checkSetup');
   select.replaceChildren(...items.map(x=>new Option(fmt(x.stamp)+' · '+Math.round(x.duration/1000)+' 秒',x.id)));
   await open()
  }catch{if(id===rev)text('checkNote','本地录像目录暂时不可用。')}
  finally{listBusy=false}
 }

 function save(skip){
  if(!row()||revealed||!ready&&!skip)return;
  if(skip&&row().marks.length&&!confirm('跳过这一段会移除本段标记，继续吗？'))return;
  pause();locked=true;
  if(skip)row().marks=[];
  row().status=skip?'skip':'done';
  const idx=rows.findIndex((w,i)=>i>pos&&w.status==='open'),next=idx>=0?idx:rows.findIndex(w=>w.status==='open');
  if(next>=0)jump(next);
  else{status();text('checkNote',confirmed().length?'这一轮已看完，可以查看对照。':'至少核对一段才能计算。')}
 }
 function reveal(){
  if(!detail||!confirmed().length||revealed||rows.some(x=>x.marks.length&&x.status==='open'))return;
  release();revealed=locked=true;
  const r=result(),radius=Number($('checkRadius').value);
  const full=r&&r.parts===detail.parts.length&&!r.legacy&&
   (!['throat','cough','sniff'].includes(focus.value)||!r.missingAudio);
  const s=auditScore(rows,detail.cues,focus.value,radius,full?r.index:null);
  const root=$('checkResult');root.replaceChildren();
  function line(type,txt){const p=document.createElement(type);p.textContent=txt;root.append(p);return p}
  const v=visibleLabel(focus.value);
  line('h3',v+'　·　已核对 '+(s.ms/1000).toFixed(1)+' 秒');
  line('p','你标了 '+s.total+' 次。现场有 '+(s.hit+s.extra)+' 条同类候选。每次只配对一条，允许相差 '+radius+' 毫秒。');
  const nums=line('div','');nums.className='checkNumbers';
  for(const [n,label] of [[s.hit,'时间相符'],[s.miss,'未对上现场'],[s.extra,'现场多出的候选']]){
   const p=document.createElement('div'),b=document.createElement('strong');
   b.textContent=n;p.append(b,document.createTextNode(label));nums.append(p)
  }
  line('p','手标里有 '+percent(s.hit,s.total)+' 对上现场，现场候选里有 '+percent(s.hit,s.hit+s.extra)+
   ' 对上手标。没有分母时显示“—”。');
  line('p',full?'把本机逐帧复查的弱线索也算上，在 '+s.total+' 个手标里可定位 '+s.located+
    ' 个。定位只说明附近有可查线索，不代表当时提醒过。':'逐帧复查数据还不完整或为旧版缓存，只列现场结果。');
  const times=a=>a.slice(0,12).map(t=>'+'+sec(t-detail.info.stamp)).join('、')+(a.length>12?' 等':'');
  if(s.miss)line('p','手标未对上的位置（距开录）　'+times(s.missedAt));
  if(s.extra)line('p','现场多出的位置（距开录）　'+times(s.extraAt));
  line('p','只统计已确认的 '+confirmed().length+' / '+rows.length+' 段。不跨文件边界或跳过的片段配对。'+
   '现场按合组时间记录，含已否决的候选。相邻动作可能合并。手标、时间误差和跟踪缺口都会影响结果，不能据此判断病情。').className='fine';
  text('checkNote','');show('checkResult');show('checkWork',false);show('checkScore',false);show('checkRadiusWrap',false);show('checkProgress',false)
 }
 v.onpause=()=>{if(v.paused){clearInterval(clock);text('checkPlay','播放')}};
 v.onended=()=>{if(ready&&row()&&controls.repeat()&&row().end-row().start>120){setWindow();controls.start(true)}else pause()};v.onseeked=tick;
 $('checkPlay').onclick=v.onclick=async()=>{
  if(!ready)return;
  if(!v.paused){pause();return}
  if(stamp()<row().start||stamp()>=row().end-80)step(-600000);
  const rid=run;
  try{
   await controls.begin();
   if(rid!==run||v.paused)return;
   text('checkPlay','暂停');clearInterval(clock);clock=setInterval(tick,20)
  }catch(e){if(rid===run&&e.name!=='AbortError')text('checkNote','暂时无法播放，请重试。')}
 };
 range.oninput=()=>{if(ready){pause();v.currentTime=(row().start+Number(range.value)-detail.parts[part].start)/1000;tick()}};
 $('checkRate').onchange=()=>{v.playbackRate=Number($('checkRate').value)};
 $('checkBack').onclick=()=>step(-80);$('checkForward').onclick=()=>step(80);
 $('checkPrev').onclick=()=>jump(pos-1);$('checkNext').onclick=()=>jump(pos+1);

 $('checkMark').onclick=()=>{
  if(!ready||revealed||v.seeking)return;
  pause();const w=row(),t=stamp();
  if(t<w.start||t>=w.end||w.marks.some(x=>Math.abs(x-t)<100))return;
  locked=true;w.marks.push(t);w.marks.sort((a,b)=>a-b);w.status='open';status()
 };
 $('checkDone').onclick=()=>save(false);$('checkSkip').onclick=()=>save(true);
 $('checkScore').onclick=reveal;
 $('checkRestart').onclick=()=>{
  if(!locked||revealed||confirm('重开会清除本轮核对标记，不改原录像。继续吗？')){clear();showTab()}
 };
 select.onchange=open;focus.onchange=()=>{if(!locked)reset()};
 return {showTab,clear,sound,pending:()=>locked&&!revealed,pause:()=>{pause();v.muted=true},
  refresh:()=>{if(detail)text('checkQuality',coverageText(result()))}}
}
