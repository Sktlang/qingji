import {RATE,bursts,describe} from './acoustics.mjs';
import {wavData} from './sensors.mjs';
import {names} from './detector.mjs';

const $=id=>document.getElementById(id);
const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
const seconds=samples=>(samples/RATE).toFixed(2)+' 秒';
const fmt=v=>(v/10).toFixed(1);
const reasons={
 floor:'整窗音量太低，未送入声音模型',quiet:'整窗音量低于当前灵敏度的门槛',
 cool:'距上次触发不足 1.2 秒，这个窗口没有重复提示',disabled:'最高目标为咳嗽声，本轮未启用咳嗽',
 score:'模型返回的分数中，没有目标声达到对应门槛',compete:'其他类别的声音与目标声较难区分',
 breath:'呼吸声分数与目标声较接近或更高',laugh:'笑声分数触发了过滤规则',
 delay:'处于逐次确认的提醒间隔内',pending:'没有完整分析窗覆盖选段的主要部分',
 off:'声音识别未开启'
};
function decision(f){
 if(!f.hz)return '选段过轻或没有清晰频谱，换一段试试。';
 if(f.reason==='score'&&f.label==='none')return '本次分析窗里，模型没有返回清嗓、咳嗽或吸鼻的分数。';
 return f.reason==='pass'?'有重叠窗口通过「'+names[f.label]+'」筛选。手动记录不重复计数。':
  '所选分析窗 · '+(reasons[f.reason]||'无判断')+'。'
}
function explain(f){
 const score=v=>v===-1?'—':(v/1000).toFixed(3);
 const s=f.scores.map(score);
 const level={normal:'适中',high:'高',low:'低'}[f.sensitivity];
 const threshold={normal:'0.190',high:'0.1444',low:'0.2432'}[f.sensitivity];
 return (f.hz?'频段能量占比 · 62.5–500 Hz '+f.bands[0]+'%，500–2000 Hz '+f.bands[1]+'%，2000–8000 Hz '+f.bands[2]+'%。':'频段能量不足。')+
  ' 峰值 '+fmt(f.peak)+' dBFS。'+(f.reason==='pending'?'没有可比较的识别分数。':
  ' 取覆盖选段能量最多的 0.975 秒窗口，约占 '+f.coverage+'%。清嗓 '+s[0]+'，咳嗽 '+s[1]+'，吸鼻 '+s[2]+'。灵敏度为'+level+'，清嗓门槛 '+threshold+'。相邻窗口的判断可能不同。')
}
export function appendNumbers(article,f,previous){
 const box=document.createElement('details'),summary=document.createElement('summary');
 box.className='soundLog';
 summary.textContent='选段 '+f.duration+' 毫秒 · '+fmt(f.rms)+' dBFS · '+(f.hz?'主峰 '+f.hz+' Hz':'无清晰主峰');
 box.append(summary);
 const text=s=>{const el=document.createElement('p');el.textContent=s;box.append(el)};
 text(decision(f));text(explain(f));
 if(previous?.soundStats?.hz&&f.hz){
  const prev=previous.soundStats;
  const when=new Date(previous.stamp).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
  const diff=(n,unit,inc,dec)=>n===0?'没有变化':(n>0?inc:dec)+Math.abs(n)+unit;
  text('和上一次同类记录（'+when+'）相比，选段'+diff(f.duration-prev.duration,' 毫秒','长了 ','短了 ')+
    '，平均电平'+diff((f.rms-prev.rms)/10,' dB','高了 ','低了 ')+'，主峰频率'+diff(f.hz-prev.hz,' Hz','高了 ','低了 ')+'。')
 }
 text('电平为有效值。选段边界、麦克风增益和背景声会影响比较。分数不是诊断概率。');
 article.append(box)
}

export function createListening(){
 let trace=null,regions=[],start=0,end=0,anchor=null,stats=null,player=null,deadline=0,teacher=null;
 const wave=$('wave'),context=wave.getContext('2d'),play=$('playCut'),keep=$('keepNumbers');
 const left=$('leftCut'),right=$('rightCut'),box=$('listening');
 function stop(){
  if(player){player.onended=null;player.onerror=null;player.pause();player.removeAttribute('src');player.load();player=null}
  play.textContent='试听选段'
 }
 function clear(){
  stop();trace?.samples.fill(0);trace?.windows.splice(0);
  trace=null;anchor=null;stats=null;regions=[];deadline=0;start=end=0;teacher=null;
  box.hidden=true;keep.checked=false;keep.disabled=true;$('keepChoice').hidden=true;
  $('adjustCut').open=$('explainCut').open=false;
  context.clearRect(0,0,wave.width,wave.height);
  for(const id of ['soundNumbers','soundDecision','soundDetails','spanTime'])$(id).replaceChildren();
  for(const input of [left,right]){input.value=0;input.max=0;input.nextElementSibling.textContent=''}
  $('timeAxis').firstElementChild.textContent=''
 }
 function paint(){
  const x=trace.samples,w=wave.width,h=wave.height,m=h/2;
  const a=start*w/x.length,b=end*w/x.length;
  context.clearRect(0,0,w,h);context.fillStyle='#265a52';context.fillRect(a,0,b-a,h);
  let peak=.003;
  for(const v of x)peak=Math.max(peak,Math.abs(v));
  for(let i=0;i<w;i+=3){
   const limit=Math.floor((i+3)*x.length/w);
   let p=0;for(let j=Math.floor(i*x.length/w);j<Math.min(x.length,limit);j++)p=Math.max(p,Math.abs(x[j]));
   const size=1.4+(m-5)*Math.pow(p/peak,.72);
   context.fillStyle=i>=a&&i<=b?'#a2f3ce':'#649289';context.fillRect(i,m-size,2.3,2*size)
  }
  context.fillStyle='#ffda91';for(const i of [a,b])context.fillRect(clamp(i-2,0,w-4),0,4,h)
 }
 function updateKind(){
  const sound=['throat','cough','sniff'].includes($('soundType').value);
  keep.disabled=!trace||!stats?.hz||!sound;
  if(keep.disabled)keep.checked=false;
  $('keepChoice').querySelector('small').textContent=!stats?.hz?'选段太轻，无法保存可靠的频谱。':
   !sound?'请先选清嗓声、咳嗽声或吸鼻声。':'保留数字和模型判断，不保存录音。'
 }
 function pick(a,b){
  if(!trace)return;
  stop();
  const n=trace.samples.length;
  start=clamp(Math.round(a),0,n-640);end=clamp(Math.round(b),start+640,n);
  left.value=start;right.value=end;
  left.nextElementSibling.textContent='前 '+seconds(n-start);right.nextElementSibling.textContent='前 '+seconds(n-end);
  left.setAttribute('aria-valuetext',left.nextElementSibling.textContent);right.setAttribute('aria-valuetext',right.nextElementSibling.textContent);
  const index=regions.findIndex(r=>r.start===start&&r.end===end);
  $('prevCut').disabled=regions.length===0||index===0;
  $('nextCut').disabled=regions.length===0||index===regions.length-1;
  $('spanTime').textContent=index===-1?'自选范围':'片段 '+(index+1)+' / '+regions.length;
  $('listenHint').textContent=regions.length?'请试听确认。可拖动波形，避开说话和点击声。':'未分出明显的短声。可试听或拖动波形选取。';
  paint();
  stats=describe(trace,start,end);keep.checked=false;updateKind();
  const fields=[['选段时长',stats.duration+' ms'],['平均电平',fmt(stats.rms)+' dBFS'],['频谱主峰',stats.hz?stats.hz+' Hz':'—']];
  $('soundNumbers').replaceChildren(...fields.map(([k,v])=>{
   const el=document.createElement('div'),n=document.createElement('b');
   n.textContent=v;el.append(k,n);return el
  }));
  $('soundDecision').textContent=decision(stats);$('soundDetails').textContent=explain(stats);
  teacher?.onPick?.()
 }
 function jump(delta){
  if(!trace||!regions.length)return;
  const index=regions.findIndex(r=>r.start===start&&r.end===end);
  const r=regions[index===-1?(delta===1?0:regions.length-1):index+delta];
  if(r)pick(r.start,r.end)
 }
 function open(snapshot,stamp,options=null){
  clear();trace=snapshot;deadline=stamp+120000;teacher=options;
  box.hidden=false;$('keepChoice').hidden=!!teacher;
  $('listenTitle').textContent=teacher?'选出一声':'刚才的声音';
  const n=trace.samples.length;
  left.max=right.max=n;left.step=right.step=16;
  $('timeAxis').firstElementChild.textContent=teacher?.auto?'片段开头':'约 '+seconds(n)+'前';
  $('timeAxis').lastElementChild.textContent=teacher?.auto?'片段末尾':'手动标记前';
  regions=bursts(trace.samples);
  const last=regions.at(-1);
  if(last)pick(last.start,last.end);else pick(0,n)
 }
 function pos(e){
  const rect=wave.getBoundingClientRect();
  return clamp((e.clientX-rect.left)/rect.width,0,1)*trace.samples.length
 }
 wave.onpointerdown=e=>{
  if(!trace||e.button!==0||!e.isPrimary)return;
  anchor=pos(e);wave.setPointerCapture(e.pointerId)
 };
 wave.onpointermove=e=>{
  if(anchor===null||!trace||!e.isPrimary)return;
  const p=pos(e);if(Math.abs(p-anchor)>640)pick(Math.min(anchor,p),Math.max(anchor,p))
 };
 wave.onpointerup=e=>{
  if(!trace||anchor===null||!e.isPrimary)return;
  const p=pos(e);
  if(Math.abs(p-anchor)<=640){
   const r=regions.find(r=>r.start<=p&&r.end>=p);
   if(r)pick(r.start,r.end);else pick(p-RATE*.28,p+RATE*.28)
  }else pick(Math.min(anchor,p),Math.max(anchor,p));
  anchor=null
 };
 wave.onpointercancel=()=>{anchor=null};
 left.oninput=()=>pick(Math.min(+left.value,end-640),end);
 right.oninput=()=>pick(start,Math.max(+right.value,start+640));
 $('allCut').onclick=()=>{if(trace)pick(0,trace.samples.length)};
 $('prevCut').onclick=()=>jump(-1);$('nextCut').onclick=()=>jump(1);
 let assigned='';
 play.onclick=()=>{
  if(player){stop();return}
  if(!trace||Date.now()>=deadline){if(teacher)teacher.expire();else clear();return}
  const p=player=new Audio(wavData(trace.samples.subarray(start,end)));
  play.textContent='停止试听';
  p.onended=stop;
  const error=()=>{if(p===player){stop();$('listenHint').textContent='无法试听，请检查本机的声音输出。'}};
  p.onerror=error;p.play().catch(error)
 };
 return {open,clear,stop,active:()=>!!trace,selection:()=>{
  if(!teacher||!trace||Date.now()>=deadline)return null;
  return {trace,regions,start,end,stats}
 },changed:key=>{
  if(key!==assigned){assigned=key;keep.checked=false}
  updateKind()
 },selected:()=>{
  if(!trace||!keep.checked||keep.disabled||Date.now()>=deadline)return null;
  return stats
 }}
}
