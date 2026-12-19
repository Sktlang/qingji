import {cueStyles,drawCue,cueDuration} from './cue-art.mjs';
import {isAudio} from './pairing.mjs';

const defaults={animation:true,desktop:true,style:'fox',sound:false,level:25,gap:0,targets:'all'};
const $=id=>document.getElementById(id);
export function wanted(targets,label){
 return targets==='all'||(targets==='eyesOnly'&&label==='eyes')||(targets==='eyesMouth'?['lookUp','mouth'].includes(label):
  targets==='actions'?!isAudio(label):targets==='sounds'&&isAudio(label))
}
export const allowCue=(event,prefs)=>!event.uncertain||prefs.uncertain===true;
export class CueGate{
 constructor(){this.reset()}
 reset(){this.groups=new WeakSet();this.last=-Infinity}
 accept(group,label,prefs,t){
  if(!group||this.groups.has(group)||!wanted(prefs.targets,label))return false;
  this.groups.add(group);
  if(!(prefs.sound||prefs.animation)||t-this.last<prefs.gap*1000)return false;
  this.last=t;return true
 }
}
export function installReminders({api,mini,toast}){
 const prefs={...defaults},panel=$('cuePrefs'),gate=new CueGate(),cards=new Map();
 const reduced=matchMedia('(prefers-reduced-motion: reduce)');
 const audio=new Audio('/cues/drop.wav');audio.preload='auto';
 let work=Promise.resolve(),version=0,muted=false,seq=0,desktopUntil=0,lastTone=-Infinity;
 let playback=0,example=0,disposed=false;
 const running=new Map();
 function problem(text){
  $('cueProblem').textContent=text;$('cueProblem').hidden=!text;
  if(!panel.open&&text)toast(text)
 }
 function still(canvas,key){drawCue(canvas,key,.42,true)}
 function end(c){
  const entry=running.get(c);
  if(!entry)return;
  entry.win.cancelAnimationFrame(entry.frame);clearTimeout(entry.timer);
  running.delete(c);
  if(entry.reset)still(c,entry.key);
  else if(c.id==='modalCue')c.remove();
  else c.hidden=true
 }
 function play(c,key,reset=false){
  if(!c||!c.ownerDocument.defaultView)return;
  end(c);
  const win=c.ownerDocument.defaultView,job={win,reset,key,t0:performance.now()};
  running.set(c,job);
  c.hidden=false;c.dataset.style=key;
  function frame(){
   if(win.closed||!c.isConnected)return end(c);
   const t=(performance.now()-job.t0)/cueDuration;
   if(t>=1)return end(c);
   drawCue(c,key,t,reduced.matches);
   if(!reduced.matches)job.frame=win.requestAnimationFrame(frame)
  }
  job.timer=setTimeout(()=>end(c),cueDuration+20);
  frame()
 }
 function flash(style,testing=false,checkWindow=false){
  const id=seq=Math.max(seq+1,Date.now()*100);
  desktopUntil=style?performance.now()+cueDuration+200:0;
  api('flash',{style,seq:id,still:reduced.matches,checkWindow},!style).then(({shown})=>{
   if(!shown&&id===seq&&style&&testing)problem('桌面浮层不可用。仍可使用主窗口和伴随小窗。')
  }).catch(()=>{if(id===seq&&style)problem('桌面提醒未能显示，可改用伴随小窗。')})
 }
 function silence(){playback++;audio.pause()}
 function tone(test=false){
  // Never layer sounds or echo a rapid burst of detections.
  const now=performance.now();
  if(!test&&now-lastTone<1300)return;
  lastTone=now;
  const id=++playback;
  audio.volume=prefs.level/100;audio.currentTime=0;
  audio.play().catch(()=>{if(id===playback)problem('未能播放提示音，可点「试听」检查输出设备。')})
 }
 let hintTimer;
 function clearHint(){
  clearTimeout(hintTimer);
  $('timingHint').hidden=true;
  const w=mini(),other=w&&!w.closed?w.document.getElementById('miniTiming'):null;
  if(other)other.hidden=true
 }
 function timing(kind){
  if(muted||!['all','actions'].includes(prefs.targets)||!prefs.animation&&!prefs.sound)return;
  const ahead=kind==='ahead';
  const line=ahead?'可能有变化 · 留意一下此刻的感觉':kind==='onset'?'可能是动作起点':'捕捉到相似动作';
  const w=mini(),other=w&&!w.closed?w.document.getElementById('miniTiming'):null;
  if(prefs.animation){
   clearHint();
   for(const el of [$('timingHint'),other].filter(Boolean)){
    el.textContent=line;el.hidden=false;el.classList.toggle('pre',ahead)
   }
   hintTimer=setTimeout(clearHint,ahead?2400:1300)
  }
  if(!ahead)return;
  if(!gate.accept({},'action',prefs,performance.now()))return;
  if(prefs.animation&&prefs.desktop&&!other)flash('ahead',false,!document.hidden&&document.hasFocus());
  if(prefs.sound)tone()
 }
 function clear(reset=false){
  clearHint();
  if(reset){gate.reset();lastTone=-Infinity;muted=false;syncMini()}
  for(const c of [...running.keys()])end(c);
  if(desktopUntil>performance.now())flash('');
  silence()
 }
 function display(testing=false){
  const small=mini();
  if(prefs.animation){
   const dialog=document.querySelector('dialog[open]');
   if(dialog&&dialog!==panel){
    const canvas=document.createElement('canvas');
    canvas.id='modalCue';canvas.width=340;canvas.height=258;canvas.className='floatCue';
    canvas.setAttribute('aria-hidden','true');dialog.append(canvas);play(canvas,prefs.style)
   }else if(panel.open)play(cards.get(prefs.style),prefs.style,true);
   else play($('liveCue'),prefs.style);
   if(small&&!small.closed)play(small.document.getElementById('miniCue'),prefs.style);
   const inBackground=(document.hidden||!document.hasFocus())&&(!small||small.closed);
   if(prefs.desktop&&(testing||!small||small.closed))flash(prefs.style,testing,!testing&&!inBackground);
  }
  if(prefs.sound)tone(testing);
 }
 function absence(reason){
  if(muted)return;
  const w=mini();
  if(prefs.desktop&&prefs.animation&&(!w||w.closed))
   flash(reason==='stall'?'stall':'away',false,!document.hidden&&document.hasFocus());
  if(prefs.sound)tone()
 }
 function hit(group,event){
  if(!muted&&allowCue(event,prefs)&&gate.accept(group,event.label,prefs,performance.now()))display()
 }
 function syncMini(){
  const w=mini(),b=w&&!w.closed?w.document.getElementById('miniMute'):null;
  if(!b)return;
  b.disabled=!prefs.animation&&!prefs.sound;
  b.textContent=b.disabled?'提醒已关':muted?'恢复提醒':'暂停提醒';
  b.setAttribute('aria-pressed',String(muted));
  b.onclick=()=>{muted=!muted;if(muted)clear();update()}
 }
 function attach(w){
  const c=w.document.createElement('canvas');
  c.id='miniCue';c.width=280;c.height=213;c.className='floatCue';c.hidden=true;
  c.setAttribute('aria-hidden','true');w.document.body.append(c);syncMini();
  w.addEventListener('pagehide',()=>end(c),{once:true})
 }
 function update(){
  $('cueSummary').textContent=muted?'已暂停':prefs.animation?cueStyles[prefs.style]:prefs.sound?'仅声音':'已关闭';
  still($('cueIcon'),prefs.style);$('cueIcon').hidden=muted||!prefs.animation;
  $('cueResume').hidden=!muted;
  $('cueEnabled').checked=prefs.animation;
  $('cueDesktop').checked=prefs.desktop;$('cueDesktop').disabled=!prefs.animation;
  $('chime').checked=$('cueChime').checked=prefs.sound;
  $('cueUncertain').checked=prefs.uncertain===true;
  $('cueGap').value=String(prefs.gap);$('cueTargets').value=prefs.targets;
  $('cueLevel').value=prefs.level;$('cueValue').value=prefs.level+'%';
  $('cueTest').disabled=!(prefs.animation||prefs.sound);
  for(const [k,c] of cards)c.parentElement.setAttribute('aria-pressed',String(prefs.animation&&k===prefs.style));
  syncMini()
 }
 function save(){
  const id=++version,snapshot={...prefs};
  $('cueSaved').textContent='正在保存…';
  work=work.then(async()=>{
   if(version!==id)return;
   try{
    await api('reminderPrefs',snapshot,true);
    if(id===version)$('cueSaved').textContent='本机已保存'
   }catch(e){if(id===version){$('cueSaved').textContent='仅本次有效';problem(e.message)}}
  })
 }
 function change(values){
  clear();muted=false;problem('');Object.assign(prefs,values);update();save()
 }
 for(const [k,name] of Object.entries(cueStyles)){
  const b=document.createElement('button'),c=document.createElement('canvas');
  c.width=280;c.height=213;c.setAttribute('aria-hidden','true');
  b.type='button';b.dataset.style=k;b.title='选用并预览'+name;b.append(c,name);
  cards.set(k,c);$('cueStyles').append(b);still(c,k);
  b.onclick=()=>{change({style:k,animation:true});play(c,k,true)}
 }
 $('cueResume').onclick=()=>{muted=false;update();$('cueSaved').textContent='本场提醒已恢复'};
 $('cueOptions').onclick=()=>{
  panel.showModal();panel.querySelector('.dialogBody').scrollTop=0;
  if(muted)$('cueSaved').textContent='调整后恢复提醒'
 };
 panel.addEventListener('close',()=>{if(example)clear();example=0});
 $('cueEnabled').onchange=e=>change({animation:e.target.checked});
 $('chime').onchange=$('cueChime').onchange=e=>change({sound:e.target.checked});
 $('cueDesktop').onchange=e=>change({desktop:e.target.checked});
 $('cueUncertain').onchange=e=>change({uncertain:e.target.checked});
 $('cueGap').onchange=e=>change({gap:Number(e.target.value)});
 $('cueTargets').onchange=e=>change({targets:e.target.value});
 $('cueLevel').oninput=e=>{
  prefs.level=Number(e.target.value);audio.volume=prefs.level/100;$('cueValue').value=prefs.level+'%';
 };
 $('cueLevel').onchange=()=>save();
 $('tryChime').onclick=()=>{problem('');example=1;tone(true)};
 $('cueTest').onclick=()=>{clear();problem('');example=1;display(true)};
 update();
 api('reminderPrefs',{}).then(v=>{if(!version&&!disposed){Object.assign(prefs,v);update()}}).catch(e=>problem(e.message));
 return {hit,attach,absence,timing,clear,close:()=>{disposed=true;clear(true)}}
}
