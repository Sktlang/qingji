import {dateOf,dayKey,paper,serial} from './paper.mjs';
import {drawLandscape,motifs,stamp} from './landscape.mjs';

const $=id=>document.getElementById(id);
const pretty=d=>d.toLocaleDateString('zh-CN',{month:'long',day:'numeric',weekday:'long'});
export function gridFor(day){
 const d=dateOf(day),month=d.getMonth(),year=d.getFullYear();
 const n=new Date(year,month+1,0).getDate();
 const start=(new Date(year,month,1).getDay()+6)%7;
 return Array.from({length:start+n},(_,i)=>i<start?null:dayKey(new Date(year,month,i+1-start,12)));
}
export function shiftMonth(day,by){
 const d=dateOf(day),y=d.getFullYear(),m=d.getMonth()+by;
 return dayKey(new Date(y,m,Math.min(d.getDate(),new Date(y,m+1,0).getDate()),12))
}
export function installLake({api,openDialog,renderList,openTrend,openStudio}){
 let selected=dayKey(),book,busy=false,revision=0;
 const dialog=$('calendar'),grid=$('days'),err=$('calError'),notes=$('dayNotes');
 const sealButtons=[];
 function error(e,box=err){box.hidden=!e;box.textContent=e?.message||''}
 function buttons(){
  const blocked=busy||!book||selected>dayKey();
  $('jot').disabled=blocked;
  $('openStudio').disabled=blocked;
  for(const b of sealButtons)b.disabled=blocked;
  $('keepMemo').disabled=busy||!$('memoText').value.trim()
 }
 function choose(key,focus=false){
  if(key<'1900-01-01'||key>'9999-12-31')return;
  const restore=focus||grid.contains(document.activeElement);
  const today=dayKey(),date=dateOf(key),month=key.slice(0,7);
  const mapping=new Map();
  for(const entry of book?.items||[]){
   const k=entry.day||dayKey(new Date(entry.stamp));
   if(!mapping.has(k))mapping.set(k,[]);
   mapping.get(k).push(entry)
  }
  selected=key;
  $('monthTitle').textContent=date.getFullYear()+' 年 '+(date.getMonth()+1)+' 月';
  $('prevMonth').disabled=month==='1900-01';$('nextMonth').disabled=month==='9999-12';
  grid.replaceChildren();
  const tracked=new Set(book?.tracked||[]);
  const photoDays=new Set(book?.photoDays||[]),cardDays=new Set(book?.cardDays||[]);
  for(const day of gridFor(key)){
   if(!day){grid.append(document.createElement('span'));continue}
   const b=document.createElement('button'),icon=book?.seals[day];
   b.dataset.day=day;b.tabIndex=day===key?0:-1;
   b.classList.toggle('future',day>today);
   b.setAttribute('aria-label',pretty(dateOf(day))+(day===today?' 今天':'')+(icon?' '+motifs[icon][0]:'')+(mapping.has(day)?' 有记录':'')+(tracked.has(day)?' 有统计':''));
   if(day===today)b.setAttribute('aria-current','date');
   b.setAttribute('aria-pressed',String(day===key));
   const number=document.createElement('span');number.textContent=Number(day.slice(-2));b.append(number);
   if(icon)b.insertAdjacentHTML('beforeend',stamp(icon));
   if(photoDays.has(day)||cardDays.has(day)){
    const star=document.createElement('i');star.className='adStar';star.textContent='✦';b.append(star);
    b.setAttribute('aria-label',b.getAttribute('aria-label')+(cardDays.has(day)?' 有明信片':' 有照片'))
   }
   if(mapping.has(day)||tracked.has(day)){const dot=document.createElement('i');dot.className='drop';b.append(dot)}
   b.onclick=()=>choose(day,true);grid.append(b)
  }
  if(restore)grid.querySelector('[aria-pressed=true]')?.focus({preventScroll:true});
  const seal=book?.seals[key];
  for(const b of sealButtons)b.setAttribute('aria-pressed',String(seal===b.dataset.seal));
  $('illustration').innerHTML=drawLandscape(key,serial(key),seal);
  $('lakeDate').textContent=pretty(date);
  paper($('lakePaper'),key);
  $('dayTitle').textContent=key===today?'今天的记录':'这天的记录';
  $('dayTrend').hidden=!tracked.has(key);
  $('artStatus').textContent=cardDays.has(key)?'查看明信片':photoDays.has(key)?'抽几张照片':key>today?'这天还没到':'做一张明信片';
  if(key>today)notes.textContent='可以提前看看风景。等这天到了再盖章、写随记。';
  else if(!book)notes.textContent='正在打开本机记录…';
  else if(!mapping.has(key)&&tracked.has(key))notes.textContent='这天有持续记录，点「查看频率」可以按小时回看。';
  else renderList(mapping.get(key)||[],notes,id=>change('delete',{id}),next=>{
   if(!dialog.open)return;
   book=next;choose(selected)
  });
  buttons()
 }
 async function change(endpoint,payload={}){
  if(busy||!dialog.open)return;
  const index=revision;
  const focus=document.activeElement;
  busy=true;buttons();error(null);error(null,$('memoError'));
  try{
   const response=await api(endpoint,payload);
   if(!dialog.open||index!==revision)return;
   book=response;
   if(endpoint==='memo')$('memo').close();
   choose(selected);
   if(endpoint==='seal'&&payload.name&&selected===payload.day){
    const icon=grid.querySelector('[aria-pressed=true] svg');
    if(icon&&!matchMedia('(prefers-reduced-motion:reduce)').matches)icon.animate([{transform:'scale(2.1) rotate(-18deg)',opacity:.1},{transform:'scale(.9) rotate(6deg)'},{transform:'scale(1)'}],{duration:360});
   }
  }catch(e){
   if(index===revision&&dialog.open){
    if(!book)notes.textContent='暂时无法加载记录，请关闭日历后重试。';
    error(e,$('memo').open?$('memoError'):err)
   }
  }finally{
   if(index===revision){busy=false;buttons();if(focus?.dataset?.seal)focus.focus({preventScroll:true})}
  }
 }
 for(const [name,[title]] of Object.entries(motifs)){
  const b=document.createElement('button');
  b.dataset.seal=name;b.innerHTML=stamp(name)+'<span>'+title+'</span>';b.title=title;
  b.onclick=()=>{if(book)change('seal',{day:selected,name:book.seals[selected]===name?'':name})};
  $('seals').append(b);sealButtons.push(b)
 }
 $('prevMonth').onclick=()=>choose(shiftMonth(selected,-1));
 $('nextMonth').onclick=()=>choose(shiftMonth(selected,1));
 $('today').onclick=()=>choose(dayKey(),true);
 grid.addEventListener('keydown',e=>{
  const moves={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7};
  if(moves[e.key]){
   e.preventDefault();const date=dateOf(selected);date.setDate(date.getDate()+moves[e.key]);
   if(date.getFullYear()>=1900&&date.getFullYear()<=9999)choose(dayKey(date),true)
  }else if(['PageUp','PageDown'].includes(e.key)){
   e.preventDefault();choose(shiftMonth(selected,e.key==='PageUp'?-1:1),true)
  }
 });
 $('jot').onclick=()=>{
  $('memoDate').textContent=pretty(dateOf(selected));$('memoText').value='';error(null,$('memoError'));
  buttons();openDialog('memo');$('memoText').focus()
 };
 $('memo').addEventListener('close',()=>{$('memoText').value=''});
 $('memoText').oninput=buttons;
 $('keepMemo').onclick=()=>change('memo',{day:selected,note:$('memoText').value.trim()});
 $('lake').onclick=()=>{revision++;book=null;busy=false;choose(dayKey());openDialog('calendar');change('list')};
 $('dayTrend').onclick=()=>openTrend(selected);
 $('openStudio').onclick=()=>openStudio(selected);
 $('studio').addEventListener('close',()=>{if(dialog.open)change('list')});
 $('trends').addEventListener('close',()=>{if(dialog.open)change('list')});
 $('archive').addEventListener('close',()=>{if(dialog.open)change('list')});
 dialog.addEventListener('close',()=>{
  if(dialog.open)return;
  revision++;book=null;notes.replaceChildren();grid.replaceChildren();$('illustration').replaceChildren();
  for(const b of sealButtons)b.removeAttribute('aria-pressed');
 });
 return ()=>change('list')
}
