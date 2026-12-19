import {groups,minute,kinds,groupIndex,bucket,withChecks,pairedSummary,sharedTime} from './rhythm.mjs';
import {caption} from './pairing.mjs';
import {dayKey,dateOf} from './paper.mjs';
import {names} from './detector.mjs';

const $=id=>document.getElementById(id);
const pad=t=>String(t).padStart(2,'0');
const at=t=>{const d=new Date(t);return pad(d.getHours())+':'+pad(d.getMinutes())};
const shift=(day,amount)=>{const d=dateOf(day);d.setDate(d.getDate()+amount);return dayKey(d)};
const short=day=>Number(day.slice(5,7))+'/'+Number(day.slice(8,10));
export function duration(ms){
 const s=Math.floor(ms/1000);
 if(ms<1000&&ms>0)return '< 1 秒';
 return (s>=3600?Math.floor(s/3600)+' 时 ':'')+(s>=60?Math.floor(s/60)%60+' 分 ':'')+s%60+' 秒'
}
const number=n=>n===0?'0':n<.01?'<0.01':n.toFixed(2).replace(/0$/,'').replace(/\.0$/,'');
const rate=m=>m.ms>=60000?number(m.rate):'—';
const cell=(tag,text)=>{const el=document.createElement(tag);el.textContent=text;return el};
export function period(span,day,now=Date.now()){
 if(span==='recent'){
  const base=minute(now)-29*60000;
  return {dates:Array.from({length:30},(_,i)=>base+i*60000),from:dayKey(new Date(base)),to:dayKey(new Date(now)),
    belongs:t=>minute(t),title:t=>at(t),long:t=>at(t),step:6};
 }
 if(span==='day'){
  return {dates:Array.from({length:24},(_,i)=>i),from:day,to:day,
   belongs:t=>new Date(t).getHours(),title:h=>pad(h)+'时',long:h=>pad(h)+':00 – '+pad(h)+':59',step:4};
 }
 const n=span==='week'?7:30,from=shift(day,1-n);
 return {dates:Array.from({length:n},(_,i)=>shift(from,i)),from,to:day,
   belongs:t=>dayKey(new Date(t)),title:short,long:k=>k,step:n===7?1:6};
}
export function installTrends({api,openDialog,recording}){
 let group=0,index=-1,span='week',rows=[],range=null,serial=0,selected=null;
 const date=$('trendDate'),root=$('trends'),move=$('movement'),activity=$('activityFilter');
 function filterOptions(){
  const choices=[...new Set(rows.map(r=>r.activity))].sort((a,b)=>a.localeCompare(b,'zh-CN'));
  if(!choices.includes(selected))selected=null;
  activity.replaceChildren(new Option('全部活动',''));
  for(const a of choices)activity.add(new Option(a||'未标注活动','a'+a));
  activity.value=selected===null?'':'a'+selected;
  activity.disabled=!choices.length
 }
 function buttons(){
  [...$('groups').children].forEach((b,i)=>{
   b.setAttribute('aria-pressed',String(i===group));
   b.classList.toggle('available',rows.some(row=>row.active[i]>0&&(selected===null||row.activity===selected)))
  });
  for(const b of $('range').children)b.setAttribute('aria-pressed',String(b.dataset.span===span));
  date.disabled=span==='recent';$('dropDay').hidden=span!=='day'||!rows.length;
  move.replaceChildren(new Option('全部'+groups[group],'-1'));
  kinds.forEach((k,i)=>{if(groupIndex[i]===group)move.add(new Option(names[k],i))});
  move.value=String(index)
 }
 function explain(message=''){
  $('trendError').textContent=message;$('trendError').hidden=!message
 }
 function chart(data){
  const graph=$('graph');graph.replaceChildren();const hint=$('reading');
  const minimum=span==='recent'?30000:60000;
  const top=Math.max(...data.filter(m=>m.ms>=minimum).map(m=>m.rate),.5);
  const max=Math.ceil(top*2)/2;
  const ticks=cell('div','');ticks.className='ticks';ticks.append(cell('span',number(max)),cell('span',number(max/2)),cell('span','0'));
  const plot=cell('div','');plot.className='plot';
  graph.append(ticks,plot);
  const describe=(m,t)=>{
   if(!m.ms)return range.long(t)+'　没有有效采样';
   return range.long(t)+'　有效 '+duration(m.ms)+' · '+m.count+' 次候选 · 已确认 '+m.confirmed+' 次'+
     (m.ms<minimum?' · 采样时间太短':(' · '+number(m.rate)+' 次/分'))
  };
  data.forEach((m,i)=>{
   const t=range.dates[i],b=cell('button',''),desc=describe(m,t);
   b.setAttribute('aria-label',desc);b.title=desc;
   const bar=cell('i','');b.append(bar);
   if(!m.ms)b.className='missing';
   else if(m.ms<minimum)b.className='brief';
   else {bar.style.height=Math.max(3,m.rate/max*100)+'%';if(m.rate===0)b.classList.add('zero')}
   if(i%range.step===0||i===data.length-1)b.append(cell('small',range.title(t)));
   b.onclick=b.onfocus=b.onmouseenter=()=>{
    hint.textContent=desc;plot.querySelector('.pointed')?.classList.remove('pointed');b.classList.add('pointed')
   };
   b.onkeydown=e=>{
    if(['ArrowLeft','ArrowRight'].includes(e.key)){
     e.preventDefault();plot.children[i+(e.key==='ArrowLeft'?-1:1)]?.focus()
    }
   };
   plot.append(b)
  });
  hint.textContent='选一列看详情。横线表示零次，圆点表示时长太短，空白表示没有采样。'
 }
 function activities(list){
  const by=new Map(),byStatus=selected!==null;
  $('activityTitle').textContent=byStatus?(selected||'未标注活动')+' · 不同状态时':'不同活动时';
  for(const r of list){
   const title=byStatus?r.situation||'未标注状态':r.activity||'未标注活动';
   if(!by.has(title))by.set(title,[]);
   by.get(title).push(r)
  }
  const table=cell('table',''),head=table.createTHead().insertRow();
  for(const text of [byStatus?'状态':'活动','有效时长','候选','已确认','候选/分'])head.append(cell('th',text));
  const body=table.createTBody();
  const totals=[...by].map(([key,arr])=>[key,bucket(arr,group,index)]).filter(x=>x[1].ms>0).sort((a,b)=>b[1].ms-a[1].ms);
  for(const [key,m] of totals){
   const tr=body.insertRow();
   for(const value of [key,duration(m.ms),m.count,m.confirmed,rate(m)])tr.append(cell('td',value))
  }
  $('breakdown').replaceChildren(table);
 }
 function show(){
  buttons();
  const source=rows.filter(r=>range.dates.includes(range.belongs(r.start))&&(selected===null||r.activity===selected));
  const joint=pairedSummary(source),shared=sharedTime(source);
  $('pairedTrend').hidden=!joint.length&&!shared.available;
  $('overlapTime').hidden=!shared.available;
  $('overlapTime').textContent=shared.available?'面部和声音同时有效 '+duration(shared.ms)+(shared.legacy?' · 不含旧版时段':''):'';
  $('pairLabels').hidden=!joint.length;
  $('pairList').replaceChildren(...joint.map(({labels,observed,saved})=>{
   const row=cell('div',''),name=caption(labels);
   row.append(cell('span',name),cell('b',observed+' 组'),cell('b',saved+' 组'));
   row.setAttribute('aria-label',name+'，自动提示 '+observed+' 组，你记下的 '+saved+' 组');return row
  }));
  $('pairHelp').textContent=joint.length?'按时间和活动统计所有部位。右列只算由候选保存的记录，按你最后的勾选归类。两列不相加。':
   shared.ms?'这段时间还没有组合提示。普通动作也可能被识别，时间接近可能只是巧合。':
   '还没有同时有效的采样。让脸入镜，等面部和声音都显示就绪。';
  const stat=bucket(source,group,index),metric=$('metric'),why=$('trendReason');
  const legacy=source.some(r=>r.active[group]>0&&index>=r.counts.length);
  $('graphBlock').hidden=!stat.ms;
  if(!stat.ms){
   why.textContent=legacy?'旧版没有识别「'+names[kinds[index]]+'」，这些时段留空。':rows.some(r=>r.active.some(Boolean))?
     '当前时段和活动没有'+groups[group]+'的有效采样。可以切换到其他部位或活动查看。':
     '这段时间还没有持续记录。开始持续记录后，这里会显示每分钟的变化。未开始、暂停和未入镜的时段留空。';
   return
  }
  metric.replaceChildren(cell('strong',rate(stat)),cell('span',' 次候选 / 分钟'),cell('small','有效 '+duration(stat.ms)+' · '+stat.count+' 次候选 · 已确认 '+stat.confirmed+' 次'));
  const data=range.dates.map(key=>bucket(source.filter(r=>range.belongs(r.start)===key),group,index));
  chart(data);activities(source);
  const varied=new Set(source.filter(s=>s.active[group]>0).map(r=>r.config+(group===0&&index===-1?r.counts.length:''))).size>1;
  why.textContent=(varied?'这段时间识别设置不同，请谨慎比较。':'')+(span==='recent'?'每分钟至少采样 30 秒才画柱。':'')+(selected===null?'选定一项活动，可按状态比较。':'')+'有效时长满 1 分钟才显示汇总频率。自然动作也会被计入，已确认次数只统计主动保存的候选。'
  if(legacy)why.textContent='不含尚未支持此动作的旧版时段。'+why.textContent
 }
 async function load(auto=false){
  if(!date.value||!date.validity.valid){explain('请选择今天或之前的日期。');return}
  const n=++serial;
  range=period(span,date.value);rows=[];buttons();explain();activity.disabled=true;
  $('pairedTrend').hidden=true;$('pairList').replaceChildren();
  $('graphBlock').hidden=true;$('trendReason').textContent='正在读取本机统计…';
  try{
   const data=await api('trend',{from:range.from,to:range.to});
   if(n!==serial||!root.open)return;
   rows=withChecks(data.blocks,data.confirmed,data.savedPairs);filterOptions();
   if(auto){
    const totals=groups.map((_,i)=>bucket(rows,i));
    const top=Math.max(...totals.map(m=>m.count));
    group=top>0?totals.findIndex(m=>m.count===top):totals.findIndex(m=>m.ms);
    if(group<0)group=0;index=-1
   }
   show()
  }catch(e){if(n===serial){explain(e.message);$('trendReason').textContent=''}}
 }
 function open(day=null){
  const now=dayKey();date.max=now;date.value=day||now;selected=null;
  span=day?'day':recording()?'recent':'week';openDialog('trends');load(true)
 }
 $('trend').onclick=()=>open();
 for(const [i,name] of groups.entries()){
  const b=cell('button',name);b.onclick=()=>{group=i;index=-1;show()};$('groups').append(b)
 }
 for(const b of $('range').children)b.onclick=()=>{
  span=b.dataset.span;
  if(span==='recent')date.value=dayKey();
  load()
 };
 move.onchange=()=>{index=Number(move.value);show()};date.onchange=()=>load();
 activity.onchange=()=>{selected=activity.value?activity.value.slice(1):null;show()};
 $('dropDay').onclick=async()=>{
  if(recording()){explain('请完成候选确认并停止持续记录后，再删除统计。');return}
  const day=date.value;
  if(span!=='day'||day!==range.to||!confirm('删除 '+day+' 的自动统计和活动标注？本机文字记录与印章会保留。'))return;
  try{await api('dropDay',{day,confirmed:true});await load()}catch(e){explain(e.message)}
 };
 root.addEventListener('close',()=>{
  if(root.open)return;
  $('pairList').replaceChildren();$('pairedTrend').hidden=true;$('overlapTime').textContent='';
  serial++;rows=[];selected=null;activity.replaceChildren();$('activityTitle').textContent='不同活动时';$('graph').replaceChildren();$('metric').replaceChildren();$('breakdown').replaceChildren();$('reading').textContent=''
 });
 return open
}
