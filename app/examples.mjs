import {RATE,quarterEnergy} from './acoustics.mjs';
const $=id=>document.getElementById(id);
const labels={yes:'是我清嗓',miss:'漏记的清嗓',other:'其他声音'};
const message=(id,value='')=>{const el=$(id);el.textContent=value;el.hidden=!value};
const make=(tag,value)=>{const el=document.createElement(tag);el.textContent=value;return el};
const ms=n=>Math.round(n*1000/RATE);
const time=stamp=>new Date(stamp).toLocaleString('zh-CN',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
export function overlaps(a,b){
 const overlap=Math.min(a.end,b.end)-Math.max(a.start,b.start);
 return a.source===b.source&&overlap>0&&2*overlap>=Math.min(a.end-a.start,b.end-b.start)
}
export function prepare(selection,clip,kind){
 if(!selection||!clip||clip.expired||Date.now()>=clip.deadline)return {error:'临时片段已清除。'};
 const {trace,regions,start,end,stats}=selection;
 const cut={source:trace.source,start:trace.origin+start,end:trace.origin+end};
 const known=clip.saved.find(s=>overlaps(s,cut));
 if(known)return {known,error:'这一声已标注为「'+labels[known.kind]+'」。'};
 if(end-start>2*RATE)return {error:'选段太长，请缩短到 2 秒以内。'};
 if(!stats.hz||stats.rms < -650)return {error:'这段声音太轻了。可选另一段，或直接跳过。'};
 const distinct=regions.filter(r=>Math.min(end,r.end)-Math.max(start,r.start)>=640);
 if(distinct.length>1)return {error:'这里有几段声音。请点波形或用「上一声」「下一声」单独选取。'};
 const shape=quarterEnergy(trace.samples,start,end);
 if(!shape)return {error:'选段里没有足够清晰的声音。'};
 return {data:{...cut,kind,via:clip.auto?'auto':'recent',stamp:clip.stamp-ms(trace.samples.length-start),stats,shape}}
}

export function createExamples({api,listening,openDialog,back,refreshRecords}){
 const buttons=[...$('teachActions').querySelectorAll('button')];
 let clip=null,busy=false,bookVersion=0,bookBusy=false;
 const book=$('exampleBook');
 function status(){
  if(!clip)return;
  const selection=listening.selection(),{error,known}=prepare(selection,clip);
  const total=clip.saved.length;
  $('cutSummary').textContent=error||'已选 '+selection.stats.duration+' 毫秒 · 试听后点一项保存';
  $('cutSummary').classList.toggle('marked',!!known);
  for(const b of buttons){
   b.disabled=busy||!!error;
   b.classList.toggle('selected',b.dataset.kind===known?.kind)
  }
  $('undoExample').hidden=!known;
  $('undoExample').disabled=busy;
  $('openExamples').disabled=$('finishTeaching').disabled=busy;
  $('annotated').textContent=total?'本段已标注 '+total+' 声':'';
  $('finishTeaching').textContent=clip.auto?'返回本次确认':total?'完成并继续':'跳过并继续'
 }
 function clearNotices(){message('teachError');message('teachOutcome')}
 function updateBook(samples){
  if(clip){
   const ids=new Set(samples.map(s=>s.id));
   clip.saved=clip.saved.filter(s=>ids.has(s.id));
   clip.remember(clip.saved);
   clearNotices();status()
  }
 }
 function changeCut(){clearNotices();status()}
 async function edit(kind){
  if(busy||!clip||clip.expired||book.open||document.querySelector('dialog[open]'))return;
  if(Date.now()>=clip.deadline){clip.expire();return}
  const current=clip,{data,known}=prepare(listening.selection(),current,kind);
  if(kind?!data:!known)return;
  busy=true;listening.stop();clearNotices();status();
  try{
   const result=kind?await api('addExample',{...data,approved:true}):await api('removeExample',{id:known.id});
   if(clip!==current)return;
   if(kind)clip.saved.push({id:result.added,source:data.source,start:data.start,end:data.end,kind});
   updateBook(result.samples);
   message('teachOutcome',kind?'已保存「'+labels[kind]+'」的特征。'+
    (listening.selection()?.regions.length>1?'还有一声？可切换选段继续标注。':''):'已撤销，可以重新选。')
  }catch(e){if(clip===current)message('teachError',e.message)}
  finally{busy=false;status()}
 }
 for(const b of buttons)b.onclick=()=>edit(b.dataset.kind);
 $('undoExample').onclick=()=>edit(null);
 $('finishTeaching').onclick=()=>{if(!busy&&clip)back(clip.saved.length)};
 function render(samples){
  const missed=samples.filter(x=>x.kind==='miss').length;
  const other=samples.filter(x=>x.kind==='other').length,yes=samples.length-other;
  const totals=$('sampleTotals');
  totals.replaceChildren();
  for(const [name,n] of [['清嗓总数',yes],['其中漏记',missed],['其他声音',other]]){
   const el=make('div',name);el.append(make('b',String(n)));totals.append(el)
  }
  $('sampleTip').textContent=!yes?'自然遇到清嗓时，先标一声就好。不用刻意发声。':
    !other?'有机会时，再标一声容易混淆的声音，例如说话或咳嗽。':
    '两类声音都已收集。这里统计的是你选的样本，无法据此估算识别准确率。';
  $('wipeExamples').disabled=!samples.length;
  const list=$('exampleRows');list.replaceChildren();
  let shown=0;
  function more(){
   const next=samples.slice(shown,shown+20);
   for(const s of next){
    const row=document.createElement('article'),body=document.createElement('div');
    const remove=make('button','删除');
    remove.className='danger';
    const label=labels[s.kind],when=time(s.stamp);
    remove.setAttribute('aria-label','删除 '+when+' 的'+label+'样本');
    remove.onclick=()=>{
     if(!bookBusy&&confirm('删除「'+label+'」这条样本？不影响日记和次数。'))loadBook('removeExample',{id:s.id})
    };
    body.append(make('b',label),make('span',s.duration+' 毫秒 · '+s.hz+' Hz'),
      make('small',when+' · '+(s.via==='auto'?'自动片段':'手动选段')));
    row.append(body,remove);list.append(row)
   }
   shown+=next.length;
   if(shown<samples.length){
    const button=make('button','再看 '+Math.min(20,samples.length-shown)+' 条');
    button.onclick=()=>{button.remove();more()};list.append(button)
   }
  }
  more()
 }
 async function loadBook(method='examples',data={}){
  if(bookBusy||busy||!book.open)return;
  const version=++bookVersion;
  bookBusy=true;message('exampleError');$('wipeExamples').disabled=true;
  for(const b of book.querySelectorAll('button'))b.disabled=true;
  try{
   const {samples}=await api(method,data);
   if(version!==bookVersion||!book.open)return;
   updateBook(samples);render(samples)
  }catch(e){if(book.open&&version===bookVersion)message('exampleError',e.message)}
  finally{
   bookBusy=false;
   for(const b of book.querySelectorAll('button'))if(b.id!=='wipeExamples')b.disabled=false;
   $('wipeExamples').disabled=!$('exampleRows').querySelector('article')&&!$('exampleError').textContent
  }
 }
 $('wipeExamples').onclick=()=>{
  if(!bookBusy&&confirm('清空所有清嗓和其他声音样本？日记和次数不变，删除后无法恢复。'))loadBook('wipeExamples',{confirmed:true})
 };
 $('manageExamples').onclick=$('openExamples').onclick=()=>{
  if(bookBusy||busy||book.open)return;
  openDialog('exampleBook');loadBook()
 };
 book.addEventListener('cancel',e=>{if(bookBusy)e.preventDefault()});
 book.addEventListener('close',()=>{
  ++bookVersion;
  for(const id of ['sampleTotals','sampleTip','exampleRows','exampleError'])$(id).replaceChildren();
  refreshRecords()
 });
 return {
  open(trace,options){
   clip={...options,expired:false};
   $('teacher').hidden=false;
   $('fromSound').textContent='清嗓样本 · '+(clip.auto?'自动片段':'手动选段')+' · 仅本机';
   listening.open(trace,clip.deadline-120000,{auto:clip.auto,onPick:changeCut,expire:clip.expire});
   $('teachTitle').focus({preventScroll:true})
  },
  active:()=>!!clip,
  expire(){
   if(!clip||clip.expired)return;
   clip.expired=true;listening.clear();clearNotices();status()
  },
  clear(){
   if(clip)listening.clear();
   clip=null;$('teacher').hidden=true;
   clearNotices();$('cutSummary').textContent=$('annotated').textContent=''
  }
 }
}
