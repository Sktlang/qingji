// The horizontal scale is the order of observed snapshots, NOT elapsed time.
import {evolve,installFlight,monotonePath} from './flight.mjs';
import {installMarkView,markSessions} from './mark-view.mjs';
import {visibleLabel} from './pairing.mjs';
import {longNames} from './long-events.mjs';
import {needsReview} from './dual.mjs';

const $=id=>document.getElementById(id);
const put=(id,s)=>$(id).textContent=s;
const name=k=>({all:'统一模型 · 总览',opportunity:'提醒时机',ahead:'动作前变化',onset:'动作起点',action:'动作发生',joint:'声画联合',squeeze:'双眼收紧补查'}[k]||longNames[k]||visibleLabel(k));
const dual=k=>k==='joint'||Object.hasOwn(longNames,k);
const last=a=>a[a.length-1];
const when=t=>t?new Date(t).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}):'当前';
const pct=v=>!Number.isFinite(v)?'—':v>0&&v<.05?'<0.1%':v>99.95&&v<100?'>99.9%':Number(v.toFixed(1))+'%';
const count=v=>Number.isFinite(v)?String(v):'—';
const total=p=>p.counts[0]+p.counts[1];
const append=(parent,tag,txt,cls='')=>{
 const el=document.createElement(tag);el.textContent=txt;el.className=cls;parent.append(el);return el
};
const reviewable=e=>!e.review||e.review==='conflict';
const casesFor=(state,k)=>['ahead','onset','action'].includes(k)?state.queue.filter(reviewable).length+state.longs.filter(r=>r.pending).length:dual(k)?state.longs.filter(g=>needsReview(g,k)).length:
 state.queue.filter(item=>reviewable(item)&&(k==='squeeze'?item.reason.includes('squeeze'):[...item.proposals,...item.correct,...(item.ordinary||[])].includes(k))).length;
const decisionName={passed:'验证通过',kept:'保留原方案',rolled:'已回退',revoked:'标定变化，模型撤销',label:'标定更新',now:'当前样本'};
export function phase(c){
 const p=last(c.points);
 if(c.ready)return '可以验证';
 if(p.model)return '已通过验证';
 if(p.kind==='rolled')return '已回退';
 if(p.kind==='revoked')return '等待重新学习';
 if(p.kind==='kept')return '本轮未替换';
 if(!total(p))return '等待标定';
 return c.fit[0]>=4&&c.fit[1]>=4&&c.fit[2]>=2?'等待新验证':'积累训练样本'
}
export function remaining(c){
 const rest=(row,goal)=>row.map((x,i)=>Math.max(0,goal[i]-x));
 return [rest(c.fit,[4,4,2]),rest(c.hold,[2,2,1])]
}
export function nextStep(c){
 const [fit,hold]=remaining(c);
 const need=xs=>[xs[0]&&xs[0]+' 个确认',xs[1]&&xs[1]+' 个普通样本'].filter(Boolean).join('、');
 if(c.ready)return '样本已分好。点击上方「立即检查」或等待下一轮后台训练。';
 if(fit.some(Boolean))return '训练还需'+[need(fit),fit[2]&&'新增 '+fit[2]+' 场带样本的录像'].filter(Boolean).join('，')+'。之后另留新场次验证。';
 if(!hold.some(Boolean))return '这项样本已齐。下一轮仍需在同一验证场次覆盖所有已启用输出。';
 return (c.fresh?'下一轮须用上次验证后开始的录像。':'训练样本已齐。')+(hold[2]?'另用新场次验证，还需':'验证还需')+need(hold)+'。'
}
export function plotSeries(points,all,tests){
 const rows=[];
 let gap='';
 const number=x=>Number.isFinite(x)&&x>=0;
 for(const p of points){
  let a,b;
  if(tests&&!all){
   const r=p.test?.result;
   if(!r||!number(r.pos)||!number(r.neg)||!r.pos||!r.neg||
      !number(r.miss)||!number(r.fp)||r.miss>r.pos||r.fp>r.neg){
    // Ordinary annotations between rounds are not evaluations. A missing
    // evaluation, version rollback or withdrawn model is a real boundary.
    if(p.test||['passed','kept'].includes(p.kind))gap='missing';
    else if(['rolled','revoked'].includes(p.kind)&&!gap)gap=p.kind;
    continue
   }
   a=100*r.miss/r.pos;b=100*r.fp/r.neg
  }else{
   [a,b]=tests?[p.models,p.counts[2]]:p.counts;
   if(!number(a))a=null;
   if(!number(b))b=null;
   if(a===null&&b===null){gap='missing';continue}
  }
  const previous=last(rows)?.p,point={p,a,b};
  if(previous){
   const from=previous.test?.number,to=p.test?.number;
   if(gap==='missing'||(tests&&!all&&Number.isInteger(from)&&Number.isInteger(to)&&to!==from+1))point.gap='missing';
   else if(gap)point.gap=gap;
   else if(p.version!==previous.version||p.model!==previous.model||['rolled','revoked'].includes(p.kind))point.gap='version'
  }
  rows.push(point);gap=''
 }
 return rows
}
export function niceTop(max){
 const unit=10**Math.floor(Math.log10(Math.max(1,max/4)));
 return 4*unit*[1,2,2.5,5,10].find(x=>4*unit*x>=max&&Number.isInteger(unit*x))
}
function svgChild(box,tag,attr,text){
 const el=document.createElementNS('http://www.w3.org/2000/svg',tag);
 for(const [k,v] of Object.entries(attr))el.setAttribute(k,v);
 if(text!==undefined)el.textContent=text;
 box.append(el);return el
}
function draw(rows,percent,index){
 const svg=$('evSvg'),canvas=$('evCanvas');
 const width=Math.max(160,Math.round(canvas.clientWidth)),height=canvas.clientHeight||190;
 const high=percent?100:niceTop(Math.max(0,...rows.flatMap(t=>[t.a,t.b])));
 const left=percent?43:13+Math.max(3,String(high).length)*7,right=width-17,top=18,bottom=height-29;
 const x=i=>rows.length===1?(left+right)/2:left+(right-left)*i/Math.max(1,rows.length-1);
 const y=v=>bottom-(bottom-top)*v/high;
 const fmt=percent?pct:count;
 svg.replaceChildren();svg.setAttribute('viewBox','0 0 '+width+' '+height);
 for(let k=0;k<=4;k++){
  const value=high*k/4,py=y(value);
  svgChild(svg,'line',{x1:left,y1:py,x2:right,y2:py,class:'evGrid'});
  svgChild(svg,'text',{x:left-9,y:py+4,'text-anchor':'end'},fmt(value))
 }
 if(!rows.length){svg.setAttribute('aria-label',percent?'暂无验证结果':'暂无样本记录');return}
 const chosen=rows[index];
 const tick=i=>percent&&rows[i].p.test.number?'第 '+rows[i].p.test.number+' 轮':!rows[i].p.at&&rows.length===1?'当前':String(i+1);
 const minTick=percent?Math.max(70,48+8*String(last(rows).p.test.number??'').length):56;
 const stride=Math.max(1,Math.ceil(minTick*(rows.length-1)/(right-left)));
 for(let i=0;i<rows.length;i++){
  const end=i===rows.length-1;
  if(i&&!end&&(i%stride||right-x(i)<minTick))continue;
  const anchor=percent&&rows.length>1?(i===0?'start':end?'end':'middle'):'middle';
  svgChild(svg,'text',{x:x(i),y:height-6,'text-anchor':anchor},tick(i))
 }
 // A change of checkpoint and an absent round both stop the line.
 // Keep markers distinct from the actual measured values.
 let until=-Infinity;
 rows.forEach(({gap,p},i)=>{
  if(!gap)return;
  const middle=(x(i-1)+x(i))/2;
  svgChild(svg,'line',{x1:middle,x2:middle,y1:top,y2:bottom,class:'evBoundary '+gap});
  const label=gap==='missing'?'缺测':gap==='revoked'||p.kind==='revoked'?'已撤销':gap==='rolled'||p.kind==='rolled'?'回退':Number.isInteger(p.version)?'v'+p.version:'切换';
  const half=label.length*6+5;
  const cx=Math.min(right-half+8,Math.max(left+half-8,middle));
  if(cx-half<until)return;
  svgChild(svg,'text',{x:cx,y:11,'text-anchor':'middle',class:'evBoundaryLabel '+gap},label);
  until=cx+half
 });
 const guide=svgChild(svg,'line',{x1:x(index),y1:top,x2:x(index),y2:bottom,class:'evGuide'});
 const active=svgChild(svg,'g',{class:'evActive'});
 function focus(i){
  active.replaceChildren();
  guide.setAttribute('x1',x(i));guide.setAttribute('x2',x(i));
  const r=rows[i];
  for(const col of ['a','b']){
   if(!Number.isFinite(r[col]))continue;
   const cls=col==='a'?'evA':'evB',overlap=r.a===r.b;
   svgChild(active,'circle',{cx:x(i),cy:y(r[col]),r:overlap&&col==='a'?7.7:5.1,class:cls+' active'})
  }
 }
 for(const col of ['a','b']){
  const cls=col==='a'?'evA':'evB';
  const d=monotonePath(rows.map((r,i)=>Number.isFinite(r[col])?{x:x(i),y:y(r[col]),breakBefore:!!r.gap}:null));
  if(d)svgChild(svg,'path',{d,class:cls});
  rows.forEach((r,i)=>{
   if(!Number.isFinite(r[col]))return;
   const edge=!i||i===rows.length-1||r.gap||rows[i+1]?.gap||!Number.isFinite(rows[i-1]?.[col])||!Number.isFinite(rows[i+1]?.[col]);
   const dense=(right-left)/(rows.length-1)<11;
   if(dense&&!edge&&!r.p.test)return;
   const size=(dense?2:2.9)+(col==='a'&&r.a===r.b?2:0);
   svgChild(svg,'circle',{cx:x(i),cy:y(r[col]),r:size,class:cls,'data-point':i})
  })
 }
 svg.append(active);focus(index);
 svg.setAttribute('aria-label',when(chosen.p.at)+'，'+$('evNameA').textContent+' '+fmt(chosen.a)+'，'+$('evNameB').textContent+' '+fmt(chosen.b));
 return {left,right,width,height,x,y,focus}
}

function detail(point,all,tests){
 const host=$('evPicked');host.replaceChildren();
 if(!point){
  append(host,'span',tests?'还没有独立验证结果。先看样本积累，够条件后再比较。':'没有保留这个输出的样本记录。');return
 }
 const text=append(host,'div','', 'evMoment');
 append(text,'b',when(point.at));
 const c=point.counts;
 let event=decisionName[point.kind]||'样本记录';
 if(tests&&point.test?.number)event='第 '+point.test.number+' 轮 · '+event;
 append(text,'span',event,'evEvent '+point.kind);
 append(text,'span',(point.model?'统一模型':'基础识别')+' · v'+point.version);
 if(point.test&&tests){
  const t=point.test;
  const grid=append(host,'div','','evCompare');
  for(const title of ['同一批验证片段','漏记 / 确认','误报 / 普通'])append(grid,'span',title);
  const write=(label,r)=>{
   if(!r)return;
   append(grid,'b',label);append(grid,'span',count(r.miss)+' / '+count(r.pos));append(grid,'span',count(r.fp)+' / '+count(r.neg))
  };
  write('基础规则',t.baseline);
  if(point.compared)write('原个人模型',t.previous);
  if(t.audioOnly)write('纯声音对照',t.audioOnly);
  write('本轮候选',t.result);
  append(host,'span','拟合 '+t.train+' 例 · 另留 '+t.hold+' 场验证，共 '+(t.result.pos+t.result.neg)+' 例')
 }else{
  append(host,'span','已确认 '+count(c[0])+' · 普通 '+count(c[1])+(all?' · 来自 '+count(c[2])+' 场 · '+point.models+' 项已验证':' · 来自 '+count(c[2])+' 场录像'))
 }
}
function setBar(host,title,done,goal){
 const box=append(host,'div','','evBar');
 append(box,'span',title);
 const bar=append(box,'progress','');bar.max=goal;bar.value=Math.min(goal,done);bar.setAttribute('aria-label',title);
 append(box,'b',done+' / '+goal)
}
function showSide(state,k,order,onJump){
 const side=$('evSteps');side.replaceChildren();
 const action=$('evAction'),charts=state.evolution;
 const passed=order.filter(k=>last(charts[k].points).model);
 const ready=order.filter(k=>charts[k].ready);
 const waiting=state.queue.filter(reviewable).length+state.longs.filter(r=>r.pending).length;
 if(k==='all'){
  const withData=order.filter(key=>total(last(charts[key].points)));
  const focus=ready[0]||withData.find(k=>!passed.includes(k))||withData[0];
  put('evPhase',passed.length?(state.use?'统一模型已通过验证':'个人模型已停用'):ready.length?'可以开始验证':withData.length?'正在积累样本':'等待首次标定');
  put('evStatus',passed.length+' / '+order.length+' 项输出已验证');
  for(const [s,v] of [['已有样本',withData.length+' 项'],['可做新验证',ready.length+' 项'],['待人工判断',waiting+' 组']]){
   const el=append(side,'div','','evStat');append(el,'span',s);append(el,'b',v)
  }
  put('evNext',state.oldParts&&!withData.length?'先在上方补齐旧录像特征，再核对标记。只有明确标过的片段才能用于个人训练。':focus?name(focus)+' · '+nextStep(charts[focus]):state.pending?
    '还有录像待复查。处理完成后，在片段里标出确认和普通动作。':waiting?
    '先从熟悉的一类动作开始。确认和普通样本都需要，看不准可以跳过。':
    state.waiting?'本场还在记录。保存完成后再核对标记。':state.files?'复查已结束的录像。优先核对你手动记录的动作，也确认一些普通片段。':'先在「全程录像」记录一场，结束后复查标定。单次点击只提供时间线索。');
  const target=focus||((!state.queue.some(reviewable)&&waiting)?'longPending':'');
  put('evAction',focus?'查看'+name(focus):waiting?'去判断片段':'查看训练设置');
  action.onclick=()=>focus?onJump('track',focus):waiting?onJump('review',target):onJump('settings');
  return
 }
 const c=charts[k],p=last(c.points);
 put('evPhase',phase(c));put('evStatus',p.model?(state.use?'下次识别载入':'个人模型已停用'):'使用基础识别');
 for(const [i,s] of ['训练','验证'].entries()){
  const [pos,neg,n]=i?c.hold:c.fit;
  append(side,'strong',s+' · 录像 '+n+' / '+(i?1:2)+' 场');
  setBar(side,k==='opportunity'?'有预感':'确认',pos,i?2:4);setBar(side,k==='opportunity'?'无预感':'普通',neg,i?2:4)
 }
 put('evNext',(k==='opportunity'?'用你确认的提醒前感受校准。提醒后没抽动也可以有效。':'')+nextStep(c)+(c.limited?' 按最近 1,600 条计算。':''));
 const n=casesFor(state,k);
 put('evAction',k==='opportunity'?'看提醒与预感':c.ready?'检查并训练':n?'去标定 · '+n+' 组':dual(k)?'查看双路标定':'查看相关片段');
 action.onclick=()=>onJump(c.ready?'run':'review',k)
}
function roster(charts,order,onJump){
 const host=$('evRosterRows');host.replaceChildren();
 const head=append(host,'div','','evRosterRow');
 for(const title of ['输出','确认','普通','场次','状态'])append(head,'span',title);
 for(const k of order){
  const c=charts[k],p=last(c.points);
  const btn=append(host,'button','','evRosterRow');
  btn.onclick=()=>onJump('track',k);
  for(const s of [name(k),...p.counts.map(count),phase(c)])append(btn,'span',s)
 }
}

export function installEvolution({jump}){
 const marks=installMarkView(jump),flight=installFlight(name,when);
 let locating=null;
 let state=null,tests=false,rows=[],index=0,domain,all=true,selection='';
 const choose=$('evTrack'),range=$('evRange'),canvas=$('evCanvas');
 const tip=append(canvas,'div','','evTooltip');
 tip.hidden=true;tip.setAttribute('aria-hidden','true');
 const tipTitle=append(tip,'b',''),tipTime=append(tip,'small','');
 const pairs=['A','B'].map(col=>{
  const line=append(tip,'span','','evTip'+col);
  return [append(line,'span',''),append(line,'b','')]
 });
 let preview=-1;
 function clearPreview(){
  if(preview>=0&&rows[index])domain?.focus(index);
  tip.hidden=true;preview=-1
 }
 function inspect(i){
  if(!domain||!rows[i]||preview===i)return;
  const r=rows[i],p=r.p,fmt=tests?pct:count;
  preview=i;domain.focus(i);
  const label=tests&&p.test.number?'第 '+p.test.number+' 轮':'记录 '+(i+1);
  tipTitle.textContent=label+' · '+(decisionName[p.kind]||'样本记录');
  tipTime.textContent=when(p.at)+' · v'+p.version;
  pairs.forEach(([name,value],j)=>{
   const totals=tests&&p.test.result;
   name.textContent=tests?(j?'误报 '+totals.fp+'/'+totals.neg:'漏记 '+totals.miss+'/'+totals.pos):$(j?'evNameB':'evNameA').textContent;
   value.textContent=fmt(j?r.b:r.a)
  });
  tip.hidden=false;
  const x=domain.x(i),w=tip.offsetWidth,h=tip.offsetHeight;
  const toLeft=x>domain.width/2;
  const left=toLeft?x-w-14:x+14;
  const y=domain.y(Math.max(r.a,r.b));
  const alongside=left>=0&&left+w<=domain.width;
  const top=alongside?(domain.height-h)/2:y<domain.height/2?domain.height-h-2:2;
  tip.style.left=Math.max(0,Math.min(domain.width-w,left))+'px';
  tip.style.top=Math.max(0,top)+'px'
 }
 function show(i){
  preview=-1;tip.hidden=true;
  index=Math.max(0,Math.min(i,rows.length-1));
  const selected=rows[index],percent=tests;
  range.value=String(index);
  $('evBack').disabled=!index;$('evForward').disabled=$('evLast').disabled=index===rows.length-1;
  const fmt=percent?pct:count;
  put('evValueA',selected?fmt(selected.a):'—');put('evValueB',selected?fmt(selected.b):'—');
  const partial=percent&&rows.some((r,i)=>r.p.test.number!==i+1);
  put('evAxis',rows.length?(index+1)+' / '+rows.length+(percent&&!partial?' 轮':' 个点'):percent?'尚无验证':'暂无记录');
  const empty=$('evEmpty');
  empty.hidden=rows.length>1;
  if(selected&&!empty.hidden){
   const high=percent?100:niceTop(Math.max(selected.a,selected.b));
   const positions=[selected.a,selected.b].filter(Number.isFinite).map(v=>.85-.74*v/high);
   const space=y=>Math.min(...positions.map(v=>Math.abs(v-y)));
   empty.style.top=100*[.5,.25,.73].sort((a,b)=>space(b)-space(a))[0]+'%'
  }else empty.style.top='50%';
  if(rows.length<2)put('evEmpty',!selected?(percent?'独立验证后显示首个结果':'还没有样本记录'):percent?'仅有一轮验证记录':!total(selected.p)?'当前起点 · 暂无可训练样本':'只有一个记录点，暂不连线');
  domain=draw(rows,percent,index);
  const chart=$('evSvg');
  range.setAttribute('aria-valuetext',(selected?(index+1)+' / '+rows.length+'，':'')+chart.getAttribute('aria-label'));
  detail(selected?.p,all,tests)
 }
 function onJump(action,k){
  if(action==='track'){
   choose.value=k;render(true);$('paneEvolution').scrollIntoView({block:'start'});choose.focus({preventScroll:true})
  }else jump(action,k)
 }
 function render(force=false){
  if(!state?.evolution||$('paneEvolution').hidden||!$('study').open)return;
  const charts=state.evolution;
  const order=Object.keys(charts).sort((a,b)=>Number(charts[b].ready)-Number(charts[a].ready)||total(last(charts[b].points))-total(last(charts[a].points)));
  const track=choose.value||'all';
  const opts=['all',...order].map(k=>[k,name(k)+(k==='all'?'':' · '+total(last(charts[k].points))+' 例')]);
  if(choose.dataset.keys!==JSON.stringify(opts)){
   choose.replaceChildren(...opts.map(([value,label])=>new Option(label,value)));
   choose.dataset.keys=JSON.stringify(opts);choose.value=charts[track]?track:'all'
  }
  const k=choose.value;
  all=k==='all';
  const sessions=all?markSessions(state):[];
  if(!all)locating=false;
  const timing=all&&sessions.length>0&&!tests&&(locating??!total(last(state.journey)));
  $('evMarks').hidden=!sessions.length;$('evMarks').setAttribute('aria-pressed',String(timing));
  $('evTime').hidden=!timing;$('evTrend').hidden=timing;
  if(timing)marks.show(sessions);else marks.clear();
  $('evSamples').setAttribute('aria-pressed',String(!tests&&!timing));$('evTests').setAttribute('aria-pressed',String(tests));
  put('evTests','验证误差');
  const series=tests?['候选漏记率','候选误报率']:['确认样本','普通样本'];
  put('evNameA',series[0]);put('evNameB',series[1]);
  const hold=!force&&selection===k+tests&&index<rows.length-1?rows[index]?.p:null;
  selection=k+tests;
  rows=plotSeries(all?state.journey:charts[k].points,false,tests);
  const was=hold?rows.findIndex(r=>r.p.at===hold.at&&r.p.kind===hold.kind&&r.p.version===hold.version&&r.p.rounds===hold.rounds&&r.p.counts.join()===hold.counts.join()):-1;
  range.max=String(Math.max(0,rows.length-1));$('evSeek').hidden=rows.length<2;
  show(was>=0?was:rows.length-1);
  showSide(state,k,order,onJump);roster(charts,order,onJump);flight(state,$('evNext').textContent);
  const marked=state.queue.filter(r=>r.quickTimes?.length);
  const unreviewed=marked.filter(reviewable);
  const available=marked.filter(r=>!r.active&&!r.legacy&&r.trainable>0);
  const near=marked.filter(r=>r.reason.includes('nearGap'));
  $('evManual').hidden=!all||!state.manual;
  put('evClicks','快捷标记 '+state.manual+' 次');
  put('evGrouped',marked.length?'已定位 '+marked.length+' 组 · 待判断 '+unreviewed.length+' 组 · 含可训练样本 '+available.length+' 组'+
   (near.length?' · 此前有跟踪缺口 '+near.length+' 组':''):'等待复查定位。快捷标记只记录时间，不会自动变成训练样本。');
  $('evReview').hidden=!unreviewed.length;
  $('evReview').onclick=()=>jump('taps');
  const read=rows.length>1?'悬停预览，点击或用方向键选点。曲线只连接相邻实测点。':'';
  const scope=tests?'各轮留出的录像不同，误差只反映已标样本。':all?'按标签合计，一个窗口可标多项，样本量不等于抽动次数。':'横轴按记录先后排列，间距不代表时间长短。';
  put('evScope',timing?'横轴是从本场开始经过的时间。曲线只累计已定位的按键次数。点选标记再回看，确认后切到「样本积累」查看可训练数量。':read+scope)
 }
 $('evMarks').onclick=()=>{locating=true;tests=false;render(true)};
 $('evSamples').onclick=()=>{locating=false;tests=false;render(true)};
 $('evTests').onclick=()=>{locating=false;tests=true;render(true)};
 choose.onchange=()=>render(true);
 $('evBack').onclick=()=>show(index-1);$('evForward').onclick=()=>show(index+1);$('evLast').onclick=()=>show(rows.length-1);
 range.oninput=()=>show(Number(range.value));
 function pointer(e,commit){
  if(!domain||!rows.length)return;
  const rect=canvas.getBoundingClientRect();
  const dx=(e.clientX-rect.left)*domain.width/rect.width-domain.left;
  const closest=Math.max(0,Math.min(rows.length-1,Math.round(dx/(domain.right-domain.left)*(rows.length-1))));
  if(commit&&closest!==index)show(closest);
  inspect(closest)
 }
 canvas.onpointerdown=e=>{
  if(!e.isPrimary||e.button!==0)return;
  if(rows.length>1)range.focus({preventScroll:true});
  canvas.setPointerCapture(e.pointerId);pointer(e,true)
 };
 canvas.onpointermove=e=>{if(e.isPrimary&&(e.pointerType!=='touch'||canvas.hasPointerCapture(e.pointerId)))pointer(e,canvas.hasPointerCapture(e.pointerId))};
 canvas.onpointerleave=canvas.onpointercancel=clearPreview;
 canvas.onpointerup=e=>{if(e.pointerType==='touch')clearPreview()};
 new ResizeObserver(()=>{if(!canvas.clientWidth||!state)return;clearPreview();domain=draw(rows,tests,index)}).observe(canvas);
 return {
  update(data){state=evolve(data);render()},
  open(data){state=evolve(data);render(true)},
  reset(){clearPreview();marks.clear();locating=null;state=null;rows=[];domain=null;selection='';choose.value='all';tests=false;for(const id of ['evSvg','evRosterRows','evPicked','evSteps','runRows'])$(id).replaceChildren()}
 }
}
