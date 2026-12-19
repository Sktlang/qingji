// A separate time axis for manual marks. Only already-reviewed recording parts
// are available here. A jump uses a real queue key and never creates a label.
const $=id=>document.getElementById(id);
const text=(id,t)=>$(id).textContent=t;
const date=t=>new Date(t).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
function add(host,tag,attrs,value=''){
 const e=document.createElementNS('http://www.w3.org/2000/svg',tag);
 for(const [n,v] of Object.entries(attrs))e.setAttribute(n,v);
 e.textContent=value;host.append(e);return e
}
export function markSessions(state){
 const grouped=new Map();
 for(const item of state.queue){
  const cov=state.coverage?.[item.id];
  if(!cov?.periods?.length||!item.quickTimes?.length)continue;
  let group=grouped.get(item.id);
  if(!group){
   group={id:item.id,start:cov.session,end:cov.periods.at(-1)[1],periods:cov.periods,gaps:cov.issues,marks:[]};
   grouped.set(item.id,group)
  }
  for(const [i,at] of item.quickTimes.entries()){
   group.end=Math.max(group.end,at);
   const gap=cov.issues.some(g=>g.start<=at&&g.end>at-2500);
   group.marks.push({at,key:item.key,gap,review:item.review,prior:item.previousClues?.[i],outage:item.reason.includes('untimed'),trainable:!item.active&&item.trainable>0,hasStart:!!item.measured?.length,active:item.active})
  }
 }
 for(const group of grouped.values())group.marks.sort((a,b)=>a.at-b.at);
 return [...grouped.values()].sort((a,b)=>b.start-a.start)
}
export function installMarkView(jump){
 const svg=$('evTimeChart'),select=$('evSession'),range=$('evTimeRange');
 let groups=[],g=null,index=0;
 const stamp=t=>((t-g.start)/1000).toFixed(2)+' 秒';
 function paint(){
  if(!g||!svg.clientWidth)return;
  const w=svg.clientWidth,h=svg.clientHeight;
  const end=Math.max(1,g.end-g.start),n=g.marks.length;
  const left=Math.max(29,String(n).length*9+12),right=w-20,top=15,bottom=h-26;
  const x=t=>left+(right-left)*Math.max(0,Math.min(1,(t-g.start)/end));
  const y=i=>bottom-(bottom-top)*i/n;
  svg.replaceChildren();svg.setAttribute('viewBox','0 0 '+w+' '+h);
  const bar=(a,b,fill)=>{if(b>a)add(svg,'rect',{x:x(a),y:top,width:Math.max(1,x(b)-x(a)),height:bottom-top,fill})};
  let endOfPart=g.start;
  for(const [start,stop] of g.periods){
   if(start-endOfPart>250)bar(endOfPart,start,'#e4ebea');
   endOfPart=stop
  }
  if(g.end>endOfPart)bar(endOfPart,g.end,'#e4ebea');
  for(const gap of g.gaps)bar(gap.start,gap.end,'#f8e2c0');
  const ticks=Math.min(n,5);
  for(let i=0;i<=ticks;i++){
   const v=Math.round(i*n/ticks);
   add(svg,'line',{x1:left,x2:right,y1:y(v),y2:y(v),class:'evGrid'});
   add(svg,'text',{x:left-8,y:y(v)+4,'text-anchor':'end'},v)
  }
  const unit=end>180000?60000:1000,steps=w>430?5:3;
  for(let i=0;i<=steps;i++){
   const val=Number((i*end/steps/unit).toFixed(1));
   add(svg,'text',{x:x(g.start+end*i/steps),y:h-5,'text-anchor':i===steps?'end':i?'middle':'start'},val+(i===steps?(unit===60000?' 分':' 秒'):''))
  }
  const path=g.marks.map((m,i)=>'H'+x(m.at)+' V'+y(i+1)).join(' ');
  add(svg,'path',{d:'M'+left+' '+bottom+' '+path+' H'+right,stroke:'#0a7665','stroke-width':2.6,fill:'none'});
  g.marks.forEach((m,i)=>{
   if(i===index||n>60)return;
   add(svg,'circle',{cx:x(m.at),cy:y(i+1),r:4.5,fill:'#0a7665',stroke:'white','stroke-width':1.4})
  });
  const t=g.marks[index].at;
  add(svg,'line',{x1:x(t),x2:x(t),y1:top,y2:bottom,class:'evGuide'});
  add(svg,'circle',{cx:x(t),cy:y(index+1),r:6,fill:'#af5b1e',stroke:'white','stroke-width':2});
  svg.setAttribute('aria-label','本场已定位 '+n+' 次快捷标记，选中第 '+(index+1)+' 次，开始后 '+stamp(t));
  svg.onclick=ev=>{
   const rect=svg.getBoundingClientRect(),dx=ev.clientX-rect.left,dy=ev.clientY-rect.top;
   const distance=(m,i)=>(dx-x(m.at))**2+(dy-y(i+1))**2;
   pick(g.marks.reduce((best,m,i)=>distance(m,i)<distance(g.marks[best],best)?i:best,0))
  }
 }
 function pick(i){
  if(!g)return;
  index=Math.max(0,Math.min(i,g.marks.length-1));
  const m=g.marks[index];
  range.value=String(index);
  $('evTimeBack').disabled=!index;$('evTimeNext').disabled=index===g.marks.length-1;
  text('evPosition','第 '+(index+1)+' / '+g.marks.length+' 次 · '+stamp(m.at));
  range.setAttribute('aria-valuetext',$('evPosition').textContent);
  const first=m.outage?'按键时录像中断，定位到此前画面。':m.gap?'前 2.5 秒有跟踪缺口。':'';
  text('evTimeHelp',first+(m.active?'录像结束后再学习。':m.trainable?'同组已有可训练样本。':m.review==='conflict'?'同组标定有冲突，请核对。':m.review?'已处理，暂未计入训练。':m.hasStart?'有起始特征待你确认。':'没有对上起始特征，可看前 10 秒校准。'));
  $('evLocate').onclick=()=>jump('locate',m.key);
  $('evBefore').hidden=!m.prior;
  text('evDistance',m.prior?'另一组早 '+(m.prior.offset/1000).toFixed(2)+' 秒，未自动关联。':'');
  $('evViewClue').onclick=m.prior?()=>jump('locate',m.prior.key):null;
  paint()
 }
 function enter(){
  const previous=g?.marks[index];
  g=groups[Number(select.value)]||null;
  if(!g)return;
  range.max=String(g.marks.length-1);
  const saved=g.marks.findIndex(m=>m.key===previous?.key&&m.at===previous.at);
  const open=g.marks.findIndex(m=>!m.review&&!m.gap);
  const any=g.marks.findIndex(m=>!m.review);
  text('evSessionLabel',date(g.start));
  pick(saved>=0?saved:open>=0?open:any>=0?any:g.marks.length-1)
 }
 select.onchange=enter;
 range.oninput=()=>pick(Number(range.value));
 $('evTimeBack').onclick=()=>pick(index-1);$('evTimeNext').onclick=()=>pick(index+1);
 new ResizeObserver(paint).observe(svg);
 return {
  show(list){
   groups=list;
   const prev=groups.findIndex(r=>r.id===g?.id);
   select.replaceChildren(...groups.map((v,i)=>new Option(date(v.start)+' · '+v.marks.length+' 次',i)));
   select.hidden=groups.length<2;$('evSessionLabel').hidden=groups.length>1;
   select.value=String(Math.max(0,prev));enter()
  },
  clear(){
   groups=[];g=null;svg.onclick=null;$('evLocate').onclick=null;$('evViewClue').onclick=null;svg.replaceChildren();select.replaceChildren();
   for(const id of ['evSessionLabel','evTimeHelp','evPosition'])text(id,'')
  }
 }
}
