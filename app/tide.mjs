import {observedText,spanLabel} from './duration.mjs';
// Lightweight timeline annotations, shared by capture, playback and training.
// A preview never starts media. One panel per document; moves inside modal top layers.
const node=(tag,cl,text='')=>{const el=document.createElement(tag);el.className=cl;el.textContent=text;return el};
const bounded=(v,a,b)=>Math.min(b,Math.max(a,v));
const clock=t=>new Date(t).toLocaleTimeString('zh-CN',{hour12:false});
const colors={mine:'#087263',auto:'#4364af',weak:'#886927',dismissed:'#68727f',scan:'#487881',
 av:'#995547',urge:'#8752a2',voice:'#a46220',current:'#af6800'};
let pop=null,target=null,timer=0,owner=null;
function hide(){
 clearTimeout(timer);target?.setAttribute('aria-expanded','false');
 target?.removeAttribute('aria-controls');target?.classList.remove('expandedPin');
 pop?.remove();target=pop=owner=null
}
export function dismissPins(within){
 if(!within||within.contains(target))hide()
}
function later(){
 clearTimeout(timer);
 timer=setTimeout(()=>{if(pop&&!pop.matches(':hover,:focus-within')&&!target?.matches(':hover,:focus-visible'))hide()},180)
}
function position(){
 if(!pop)return;
 if(!target.isConnected||!target.getClientRects().length||owner.tagName==='DIALOG'&&!owner.open){hide();return}
 const b=target.getBoundingClientRect();
 if(b.bottom<2||b.top>innerHeight-2){hide();return}
 const left=bounded(b.left+b.width/2-pop.offsetWidth/2,10,innerWidth-10-pop.offsetWidth);
 const above=b.top>=pop.offsetHeight+21||b.top>innerHeight-b.bottom;
 const top=bounded(above?b.top-pop.offsetHeight-9:b.bottom+9,9,innerHeight-9-pop.offsetHeight);
 Object.assign(pop.style,{top:top+'px',left:left+'px'});
 pop.classList.toggle('above',above)
}
let bound=false;
export function bindPin(b,entries,opts={}){
 if(!entries.length)return;
 if(!bound){
  bound=true;
  window.addEventListener('resize',position);
  document.addEventListener('pointerdown',e=>{if(pop&&!pop.contains(e.target)&&!target.contains(e.target))hide()},true);
  document.addEventListener('scroll',e=>{
   if(!pop||pop.contains(e.target))return;
   if(target.matches(':hover,:focus-visible'))position();else hide()
  },true);
  document.addEventListener('keydown',e=>{
   if(e.key==='Escape'&&pop){
    e.preventDefault();e.stopImmediatePropagation();
    if(pop.contains(document.activeElement))target.focus({preventScroll:true});
    hide()
   }
  },true);
  document.addEventListener('close',e=>{if(e.target===owner)hide()},true);
  document.addEventListener('visibilitychange',hide);
  new MutationObserver(()=>{if(pop&&(!target.isConnected||!target.getClientRects().length||document.querySelector('dialog[open]')&&!target.closest('dialog[open]')))hide()})
   .observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['open','hidden']})
 }
 const first=entries[0],many=entries.length>1;
 b.type='button';b.classList.add('timePin');b.style.setProperty('--pin',colors[first.type]||colors.auto);
 b.setAttribute('aria-expanded','false');b.setAttribute('aria-haspopup','dialog');
 b.setAttribute('aria-label',[first.time,first.group,first.title,many?'等 '+entries.length+' 处':''].filter(Boolean).join(' · '));
 if(many){b.dataset.count=entries.length>99?'99+':String(entries.length);b.classList.add('pinCluster')}
 function open(){
  clearTimeout(timer);if(target===b&&pop)return;
  hide();target=b;owner=b.closest('dialog')||document.body;
  b.setAttribute('aria-expanded','true');b.setAttribute('aria-controls','timePeek');b.classList.add('expandedPin');
  pop=node('section','timePeek');pop.id='timePeek';pop.setAttribute('role','dialog');pop.setAttribute('aria-label','时间标注');
  pop.style.setProperty('--pin',colors[first.type]||colors.auto);
  const head=node('div','peekHeader');
  head.append(node('strong','',many?entries.length+' 处相邻标记':first.group||'标记'));
  const close=node('button','peekClose','×');close.type='button';close.setAttribute('aria-label','收起标注');
  close.onclick=()=>{b.focus({preventScroll:true});hide()};head.append(close);pop.append(head);
  const body=node('div','peekBody');pop.append(body);
  let offset=0;
  const more=()=>{
   for(const m of entries.slice(offset,offset+20)){
    const item=node('div','peekEvent'),line=node('div','peekWhen');
    line.append(node('time','',m.time),node('span','',many?m.group||'':m.badge||''));
    item.append(line,node('b','',m.title));
    if(m.note)item.append(node('p','',m.note));
    if(m.actions?.length){
     const list=node('div','peekActions');
     for(const [s,fn] of m.actions){
      const a=node('button','',s);a.type='button';
      a.onclick=()=>{hide();fn()};list.append(a)
     }
     item.append(list)
    }
    body.append(item)
   }
   offset+=20;
   if(entries.length>offset){
    const next=node('button','peekMore','展开更多');next.type='button';
    next.onclick=()=>{next.remove();more();position()};body.append(next)
   }
  };
  more();pop.onpointerenter=()=>clearTimeout(timer);pop.onpointerleave=later;pop.onfocusout=later;
  owner.append(pop);position()
 }
 b.onpointerenter=e=>{if(e.pointerType!=='touch')open()};
 b.onpointerleave=later;b.onfocus=open;b.onblur=later;
 b.onclick=e=>{
  e.stopPropagation();
  if(!many&&opts.jump&&e.pointerType!=='touch'){hide();opts.jump();return}
  open();if(!e.detail)pop?.querySelector('.peekActions button,.peekClose')?.focus({preventScroll:true})
 };
 b.onkeydown=e=>{
  if(e.key==='ArrowDown'||e.key==='Tab'&&!e.shiftKey&&pop&&target===b){
   e.preventDefault();open();(pop?.querySelector('.peekActions button')||pop?.querySelector('button'))?.focus({preventScroll:true})
  }
 }
}
export function groups(entries,px,minGap=18){
 const out=[];
 for(const v of [...entries].sort((a,b)=>a.x-b.x)){
  const g=out.at(-1);
  if(g&&(v.x-g.x)*px/100<minGap){g.values.push(v);continue}
  out.push({x:v.x,values:[v]})
 }
 return out
}
export function pins(host,points,opts={}){
 dismissPins(host);
 host.querySelectorAll('.timePin').forEach(el=>el.remove());
 const width=host.getBoundingClientRect().width||opts.width||400;
 const frag=document.createDocumentFragment();
 for(const {x,values} of groups(points,width,opts.gap||21)){
  const b=node('button',(opts.cl||'')+' '+values[0].type);
  b.style.left='clamp(6px,'+bounded(x,0,100)+'%,calc(100% - 6px))';
  if(values[0].key)b.dataset.marker=values[0].key;
  bindPin(b,values,{jump:opts.select?()=>opts.select(values[0]):null});
  frag.append(b)
 }
 host.append(frag)
}

export function liveStrip(caption,titleOf){
 const box=document.getElementById('liveStrip'),lane=document.getElementById('livePins');
 const rows=new Map();
 let rec=null,minute=-1,dirty=false;
 function draw(){
  if(!rec||box.hidden)return;
  const stop=Date.now(),start=Math.max(rec.stamp,stop-90000);
  const bucket=Math.floor(stop/1000);
  if(!dirty&&minute===bucket||lane.querySelector(':hover,:focus-visible')||target&&lane.contains(target))return;
  dirty=false;minute=bucket;
  const values=[];
  for(const [id,m] of rows){
   if(m.stamp<start){rows.delete(id);continue}
   values.push({...m,time:clock(m.stamp),x:100*(m.stamp-start)/Math.max(1,stop-start)})
  }
  pins(lane,values);
  document.getElementById('liveFrom').textContent=clock(start);
  document.getElementById('liveUntil').textContent=clock(stop);
  document.getElementById('liveHint').textContent=values.length?'悬停查看标注':'标记会出现在这里'
 }
 return {
  reflect(movie){
   if(movie?.id!==rec?.id){
    rows.clear();dismissPins(box);lane.replaceChildren();minute=-1;dirty=true
   }
   rec=movie;box.hidden=!movie;draw()
  },
  record(method,data,result){
   if(!rec)return;
   if(method==='status'&&result?.item?.recording===rec.id){
    const n=result.item;
    rows.set(n.id,{stamp:n.stamp,title:[titleOf(n),observedText(n)].filter(Boolean).join(' · '),type:n.status==='urge'?'urge':'mine',group:'我的标记',note:'停止录制后可点标记回看。'})
   }else if(method==='recordCue'&&data.id===rec.id){
    rows.set(data.key,{stamp:data.stamp,type:data.kind,group:({weak:'低分线索',dismissed:'已标误报'})[data.kind]||'自动候选',
     title:[caption(data.labels)||'待核对',observedText(data)].filter(Boolean).join(' · '),note:data.kind==='weak'?'可能是环境声音。':'可在录像回看里标注。'})
   }else if(method==='recordLong'&&data.id===rec.id){
    rows.set(data.kind+':'+data.start,{stamp:data.start,type:data.kind==='shriek'?'voice':'av',group:'声画切片',
      title:data.kind==='shriek'?'持续尖锐声':data.burst?'快速大动作':'持续面部变化',note:(data.end>data.start?'约 '+spanLabel(data.end-data.start)+' · ':'')+'本机初判 · '+({ordinary:'普通行为',possible:'疑似动作或声音',unsure:'待核对'})[data.verdict]})
   }else if(method==='dualSend'&&result.status==='discarded'&&data.key.startsWith(rec.id+':')){
    rows.delete(data.key.slice(rec.id.length+1))
   }else if(method==='delete'||method==='clear'){if(method==='clear')rows.clear();else rows.delete(data.id)}
   else return;
   dirty=true;draw()
  }
 }
}
