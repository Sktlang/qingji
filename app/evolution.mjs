// The horizontal scale is the order of observed snapshots, NOT elapsed time.
import {evolve,installFlight} from './flight.mjs';
import {installMarkView,markSessions} from './mark-view.mjs';
import {visibleLabel} from './pairing.mjs';
import {longNames} from './long-events.mjs';
import {needsReview} from './dual.mjs';

const $=id=>document.getElementById(id);
const put=(id,s)=>$(id).textContent=s;
const name=k=>({all:'统一模型 · 总览',ahead:'提前变化',onset:'动作起点',action:'动作发生',joint:'声画联合',squeeze:'双眼收紧补查'}[k]||longNames[k]||visibleLabel(k));
const dual=k=>k==='joint'||Object.hasOwn(longNames,k);
const last=a=>a[a.length-1];
const when=t=>t?new Date(t).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}):'当前';
const pct=v=>v===null?'—':Number(v.toFixed(1))+'%';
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
 const use=tests&&!all?points.filter(p=>p.test?.result?.pos>0&&p.test?.result?.neg>0):points;
 return use.map(p=>{
  if(!tests)return {p,a:p.counts[0],b:p.counts[1]};
  if(all)return {p,a:p.models,b:p.counts[2]};
  const r=p.test.result;
  return {p,a:100*r.miss/r.pos,b:100*r.fp/r.neg}
 })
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
 const width=Math.max(210,Math.round(canvas.clientWidth)),height=canvas.clientHeight||190;
 const high=percent?100:niceTop(Math.max(0,...rows.flatMap(t=>[t.a,t.b])));
 const left=16+Math.max(3,String(high).length)*7,right=width-15,top=12,bottom=height-26;
 const x=i=>rows.length===1?(left+right)/2:left+(right-left)*i/Math.max(1,rows.length-1);
 const y=v=>bottom-(bottom-top)*v/high;
 const fmt=percent?pct:String;
 svg.replaceChildren();svg.setAttribute('viewBox','0 0 '+width+' '+height);
 for(let k=0;k<=4;k++){
  const value=high*k/4,py=y(value);
  svgChild(svg,'line',{x1:left,y1:py,x2:right,y2:py,class:'evGrid'});
  svgChild(svg,'text',{x:left-9,y:py+4,'text-anchor':'end'},fmt(value))
 }
 if(!rows.length)return;
 const chosen=rows[index];
 const labels=rows.length===1?[[0,rows[0].p.at?'1':'当前']]:[[0,'1'],[rows.length-1,String(rows.length)]];
 if(rows.length>3)labels.push([Math.floor((rows.length-1)/2),String(Math.floor((rows.length-1)/2)+1)]);
 for(const [i,v] of labels)svgChild(svg,'text',{x:x(i),y:height-5,'text-anchor':'middle'},v);
 svgChild(svg,'line',{x1:x(index),y1:top,x2:x(index),y2:bottom,class:'evGuide'});
 for(const col of ['a','b']){
  const cls=col==='a'?'evA':'evB';
  if(rows.length>1)svgChild(svg,'polyline',{points:rows.map((r,i)=>[x(i),y(r[col])].join(',')).join(' '),class:cls});
  rows.forEach((r,i)=>{
   if(rows.length>28&&i!==index&&!r.p.test)return;
   const size=(i===index?5:2.8)+(col==='a'&&r.a===r.b?2:0);
   const dot=svgChild(svg,'circle',{cx:x(i),cy:y(r[col]),r:size,class:cls+(i===index?' active':'')});
   svgChild(dot,'title',{},when(r.p.at)+' · '+fmt(r[col]))
  })
 }
 svg.setAttribute('aria-label',when(chosen.p.at)+'，'+$('evNameA').textContent+' '+fmt(chosen.a)+'，'+$('evNameB').textContent+' '+fmt(chosen.b));
 return {left,right}
}

function detail(point,all,tests){
 const host=$('evPicked');host.replaceChildren();
 if(!point){
  append(host,'span','还没有独立验证结果。先看样本积累，够条件后再比较。');return
 }
 const text=append(host,'div','', 'evMoment');
 append(text,'b',when(point.at));
 const c=point.counts;
 let event=decisionName[point.kind];
 if(tests&&point.test?.number)event='第 '+point.test.number+' 轮 · '+event;
 append(text,'span',event);
 append(text,'span',(point.model?'统一模型':'基础识别')+' · v'+point.version);
 if(point.test&&tests){
  const t=point.test;
  const grid=append(host,'div','','evCompare');
  for(const title of ['同一批验证片段','漏记 / 确认','误报 / 普通'])append(grid,'span',title);
  const write=(label,r)=>{
   append(grid,'b',label);append(grid,'span',r.miss+' / '+r.pos);append(grid,'span',r.fp+' / '+r.neg)
  };
  write('基础规则',t.baseline);
  if(point.compared)write('原个人模型',t.previous);
  if(t.audioOnly)write('纯声音对照',t.audioOnly);
  write('本轮候选',t.result);
  append(host,'span','拟合 '+t.train+' 例 · 另留 '+t.hold+' 场验证，共 '+(t.result.pos+t.result.neg)+' 例')
 }else{
  append(host,'span','已确认 '+c[0]+' · 普通 '+c[1]+(all?' · 来自 '+c[2]+' 场 · '+point.models+' 项已验证':' · 来自 '+c[2]+' 场录像'))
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
  setBar(side,'确认',pos,i?2:4);setBar(side,'普通',neg,i?2:4)
 }
 put('evNext',nextStep(c)+(c.limited?' 按最近 1,600 条计算。':''));
 const n=casesFor(state,k);
 put('evAction',c.ready?'检查并训练':n?'去标定 · '+n+' 组':dual(k)?'查看双路标定':'查看相关片段');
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
  for(const s of [name(k),...p.counts,phase(c)])append(btn,'span',s)
 }
}

export function installEvolution({jump}){
 const marks=installMarkView(jump),flight=installFlight(name,when);
 let locating=null;
 let state=null,tests=false,rows=[],index=0,domain,all=true,selection='';
 const choose=$('evTrack'),range=$('evRange'),canvas=$('evCanvas');
 function show(i){
  index=Math.max(0,Math.min(i,rows.length-1));
  const selected=rows[index],percent=tests;
  range.value=String(index);
  $('evBack').disabled=!index;$('evForward').disabled=$('evLast').disabled=index===rows.length-1;
  const fmt=percent?pct:String;
  put('evValueA',selected?fmt(selected.a):'—');put('evValueB',selected?fmt(selected.b):'—');
  put('evAxis',rows.length?(index+1)+' / '+rows.length+(percent?' 轮':' 个点'):'尚无验证');
  const empty=$('evEmpty');
  empty.hidden=rows.length>1;
  empty.style.top=selected&&Math.max(selected.a,selected.b)>0?'auto':'37%';
  if(selected&&Math.max(selected.a,selected.b)>0)empty.hidden=true;
  if(rows.length<2)put('evEmpty',!selected?'独立验证后显示首个结果':percent?'首次验证，等待下一轮':!total(selected.p)?'当前起点 · 暂无可训练样本':'记录开始 · 等待第二个点');
  domain=draw(rows,percent,index);
  const chart=$('evSvg');
  if(!selected)chart.setAttribute('aria-label','暂无验证结果');
  range.setAttribute('aria-valuetext',(index+1)+' / '+rows.length+'，'+chart.getAttribute('aria-label'));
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
  const was=hold?rows.findIndex(r=>r.p.at===hold.at&&r.p.kind===hold.kind&&r.p.counts.join()===hold.counts.join()):-1;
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
  put('evScope',timing?'横轴是从本场开始经过的时间。曲线只累计已定位的按键次数。点选标记再回看，确认后切到「样本积累」查看可训练数量。':all?'同一个窗口可标多项。图中按标签合计，样本量不等于抽动次数。各轮验证录像不同，误差只反映已标片段。':
    tests?'每点只比较该轮留出的已标样本。每轮录像不同，误差变化不能直接代表日常准确率。':
    '按记录先后排列，可拖动选点。进度栏显示下一轮的准备情况，训练和验证分场计算。')
 }
 $('evMarks').onclick=()=>{locating=true;tests=false;render(true)};
 $('evSamples').onclick=()=>{locating=false;tests=false;render(true)};
 $('evTests').onclick=()=>{locating=false;tests=true;render(true)};
 choose.onchange=()=>render(true);
 $('evBack').onclick=()=>show(index-1);$('evForward').onclick=()=>show(index+1);$('evLast').onclick=()=>show(rows.length-1);
 range.oninput=()=>show(Number(range.value));
 function pointer(e){
  if(rows.length<2||!domain)return;
  const rect=canvas.getBoundingClientRect();
  const closest=Math.round((e.clientX-rect.left-domain.left)/(domain.right-domain.left)*(rows.length-1));
  if(closest!==index)show(closest)
 }
 canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);pointer(e)};
 canvas.onpointermove=e=>{if(canvas.hasPointerCapture(e.pointerId))pointer(e)};
 new ResizeObserver(()=>{if(!canvas.clientWidth||!state)return;domain=draw(rows,tests,index)}).observe(canvas);
 return {
  update(data){state=evolve(data);render()},
  open(data){state=evolve(data);render(true)},
  reset(){marks.clear();locating=null;state=null;rows=[];selection='';choose.value='all';tests=false;for(const id of ['evSvg','evRosterRows','evPicked','evSteps'])$(id).replaceChildren()}
 }
}
