import {attrs,Rhythm,groups,situations} from './rhythm.mjs';
import {asGroup,caption,fits,mergeInto,dropMedia,JOIN_MS,checkSignals} from './pairing.mjs';
import {observedText} from './duration.mjs';
import {mountPet} from './isle.mjs';
import {wantsCamera} from './presence.mjs';
import {paper,unmountPaper,dayKey} from './paper.mjs';

const $=id=>document.getElementById(id);
const elapsed=ms=>[Math.floor(ms/60000),Math.floor(ms/1000)%60].map(x=>String(x).padStart(2,'0')).join(':');
const section=(host,css)=>host.querySelector(css);
const miniSize={width:288,compact:180,paper:334,activity:376,feedback:336};

// requestWindow sizes the document, but resizeTo includes the browser frame.
// Keep manual sizing and positioning under the user's control. Never refit in a
// resize loop or require a successful resize to reach a control.
function miniLayout(w,asking){
 const d=w.document,body=d.body,panel=d.getElementById('miniPanel'),button=d.getElementById('miniExpand');
 let paper=false,full=asking,feedback=false;
 let width=0,rest=miniSize.compact,wasRoomy=false;
 const roomy=()=>w.innerHeight>=305;
 function update(){
  const open=full||roomy();
  body.classList.toggle('miniExpanded',open);
  body.classList.toggle('miniAsking',asking);
  button.setAttribute('aria-expanded',String(open));
  button.textContent=open?'收起':feedback?'更多反馈':asking?'选活动':'展开';
  button.title=open?'收起小窗':'展开'+(feedback?'提醒反馈':asking?'活动选择':'湖边纸条');
 }
 function fit(height){
  if(w.closed)return;
  // High-DPI window borders can round up by one CSS pixel per resize.
  // On small displays Edge can narrow an expanded PiP to fit its area
  // limit. Keep the width the user picked in compact mode for the return.
  if(!width)width=w.outerWidth;
  const frame=Math.max(0,w.outerHeight-w.innerHeight);
  const limit=w.screen.availHeight-frame;
  const target=Math.min(height,limit>0?limit:height);
  if(Math.abs(target-w.innerHeight)>2||Math.abs(w.outerWidth-width)>2){
   try{w.resizeTo(width,target+frame)}catch{ /* Automatic prompts may have no user activation. */ }
  }
  update()
 }
 function show(open){
  if(!full&&!roomy()){
   if(Math.abs(rest-w.innerHeight)>2)rest=w.innerHeight;
   if(Math.abs(w.outerWidth-width)>2)width=w.outerWidth
  }
  full=open;
  fit(open?(feedback?miniSize.feedback:asking?miniSize.activity:miniSize.paper):rest);
  panel.scrollTop=0
 }
 button.onclick=()=>{
  const open=!(full||roomy());
  paper=open&&!asking&&!feedback;
  show(open)
 };
 const observer=new w.MutationObserver(()=>{
  const notice=d.getElementById('miniCalmStatus');
  if(notice?.parentElement===body){panel.prepend(notice);panel.scrollTop=0}
  const active=!!d.getElementById('miniPromptFeedback');
  if(active!==feedback){
   feedback=active;
   if(!active&&full&&!asking&&!paper)show(false);
   update()
  }
  if(active||!d.getElementById('miniTiming').hidden)panel.scrollTop=0
 });
 observer.observe(body,{childList:true});
 observer.observe(panel,{childList:true});
 observer.observe(d.getElementById('miniTiming'),{attributes:true,attributeFilter:['hidden']});
 function resized(){
  if(wasRoomy&&!roomy())full=paper=false;
  wasRoomy=roomy();update()
 }
 w.addEventListener('resize',resized);
 w.addEventListener('pagehide',()=>{observer.disconnect();w.removeEventListener('resize',resized)},{once:true});
 wasRoomy=roomy();
 update();
 return q=>{
  if(q===asking)return;
  asking=q;
  if(q){
   if(!full&&(roomy()||!w.navigator.userActivation.isActive)){update();panel.scrollTop=0;return}
   show(true)
  }
  else if(full&&!feedback)show(paper);
  update()
 }
}
export class Companion{
 constructor(cfg,controls){
  this.controls=controls;this.cfg=cfg;this.hosts=[$('companion')];this.lastUI=0;this.prompting=false;
  this.away=wantsCamera(cfg);this.awayAt=Date.now();this.entered=!this.away;
  this.tracker=new Rhythm({cfg,save:(blocks,final)=>controls.api('tally',{blocks},final),notify:controls.notice,
    signal:(why,diff)=>{if(!this.prompting)this.ask(why,diff)}});
  this.mount($('companion'));
  $('pin').textContent='伴随小窗';$('pin').hidden=false;$('pin').onclick=()=>this.pin();
  if(!this.away&&cfg.interval>0)this.ask('first');else this.format();
 }
 mount(root){
  root.hidden=false;root.classList.add('companion');
  root.innerHTML='<div class="watchHead"><span class="duration"></span><button class="viewLast plain" hidden>查看最近一次</button></div>'+
    '<div class="autoGroup" hidden></div>'+
    '<div class="busyAt"><b></b><button class="editAt plain">换活动</button></div>'+
    '<div class="askAt" hidden><div class="askHeader"><strong role="status"></strong><button class="defer">跳过</button></div><p class="why fine"></p>'+
    '<div class="choices"></div><div class="situations choices" hidden></div><div class="typeAt" hidden><input autocomplete="off" spellcheck="false" placeholder="写下正在做的事" aria-label="自定义活动" maxlength="24"><button>确定</button></div>'+
    '<label class="retro">活动从何时开始？<select aria-label="活动开始时间"><option value="0">现在</option><option value="1">约 1 分钟前</option><option value="3">约 3 分钟前</option></select></label></div>';
  section(root,'.viewLast').onclick=()=>this.inspect();
  section(root,'.editAt').onclick=()=>this.ask('manual');
  section(root,'.defer').onclick=()=>this.answer('',0);
  const input=section(root,'input'),ok=section(root,'.typeAt button');
  ok.onclick=()=>{if(input.value.trim())this.answer(input.value,Number(section(root,'select').value))};
  input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)ok.click()};
  const buttons=section(root,'.choices');
  const tags=section(root,'.situations');
  for(const name of ['没变','状态变了',...attrs,'自填']){
   const b=document.createElement('button');b.textContent=name;
   b.onclick=()=>{
    if(name==='状态变了'){
     buttons.hidden=true;tags.hidden=false;section(root,'.typeAt').hidden=true;
     section(root,'.why').textContent='还是同一件事。现在有什么不同？';
     section(root,'.retro').hidden=false;return
    }
    if(name==='自填'){
     const box=section(root,'.typeAt');box.hidden=!box.hidden;
     if(!box.hidden)input.focus();return
    }
    const same=name==='没变';
    const prev=this.beforeBreak||this.tracker;
    this.answer(same?prev.activity:name,same?0:Number(section(root,'select').value),same?prev.situation:'')
   };
   buttons.append(b)
  }
  for(const value of ['返回',...situations,'清除状态']){
   const b=document.createElement('button');b.textContent=value;
   b.onclick=()=>{
    if(value==='返回'){this.format();return}
    this.answer((this.beforeBreak||this.tracker).activity,Number(section(root,'select').value),value==='清除状态'?'':value,true)
   };
   tags.append(b)
  }
 }
 ask(why,diff){
  if(this.away||this.paused||this.tracker.closed)return;
  this.prompting=true;this.why=why;this.diff=diff;
  this.tracker.lastAsked=Date.now();
  this.format();
 }
 answer(text,lookback,situation='',onlyStatus=false){
  if(this.tracker.closed||this.paused||this.away)return;
  this.tracker.setActivity(text,Date.now(),lookback,situation,onlyStatus);
  this.beforeBreak=null;this.prompting=false;this.format()
 }
 format(){
  const {activity,situation}=this.beforeBreak||this.tracker;
  const text=[activity,situation].filter(Boolean).join(' · '),q=this.prompting&&!this.away;
  for(const root of this.hosts){
   section(root,'.busyAt').hidden=q||this.away;section(root,'.askAt').hidden=!q;
   section(root,'.busyAt b').textContent=text?'正在做 · '+text:'活动未标注';
   section(root,'.askHeader strong').textContent=text?'还在「'+text+'」吗？':'你现在在做什么？';
   section(root,'.choices').hidden=false;section(root,'.situations').hidden=true;
   section(root,'.choices').children[0].hidden=section(root,'.choices').children[1].hidden=!text;
   section(root,'.why').textContent=this.why==='change'?
     '这几分钟的'+groups[this.diff.group]+'提示'+(this.diff.after>this.diff.before?'多':'少')+'了些。刚才换了事情，还是状态有变化？':
     this.why==='back'?'欢迎回来。事情或状态有变化吗？可以跳过。':
     this.why==='timer'?'事情或状态有变化吗？忙的话可以跳过。':'只按你的选择记录，不读取屏幕。';
   section(root,'.typeAt').hidden=true;section(root,'input').value='';section(root,'select').value='0';
   section(root,'.retro').hidden=this.why==='first'||this.why==='back';
  }
  this.miniLayout?.(q);
  this.refresh()
 }
 presence(present,reason){
  if(this.tracker.closed||present===!this.away)return;
  this.waiting=!present&&!reason;this.stalled=reason==='stall';
  const now=Date.now();
  this.away=!present;this.valid=[];
  if(!present){
   this.awayAt=now;this.drop();this.tracker.pause(now);
   this.format();return
  }
  const gap=Math.max(0,now-this.awayAt),first=!this.entered;
  this.entered=true;
  // Freeze the activity timer and prevent a later edit spanning the gap.
  this.tracker.lastAsked+=gap;this.tracker.t0=now;
  if(this.cfg.interval>0&&(first||gap>=60000)){
   if(!first&&!this.beforeBreak){
    // A previous activity is an option to confirm, not evidence of what the
    // user is doing after a break. Count new time as unlabelled until answered.
    const {activity,situation}=this.tracker;
    this.beforeBreak={activity,situation};this.tracker.setActivity('',now)
   }
   this.ask(first?'first':'back');return
  }
  this.format()
 }
 observe(info){
  if(this.paused||this.away||!info.valid)return;
  const now=Date.now();
  if(this.prompting&&this.why!=='manual'&&now-this.tracker.lastAsked>=90000&&!this.hosts.some(h=>!section(h,'.typeAt').hidden||!section(h,'.situations').hidden)){
   this.answer('',0)
  }
  this.tracker.observe(now,info.valid);this.valid=info.valid;
  checkSignals(this.recent,info.valid);
  if(this.recent&&now-this.recent.stamp>=120000)this.drop();
  if(now-this.lastUI>=950){this.lastUI=now;this.refresh()}
 }
 refresh(){
  const mark=this.pip&&!this.pip.closed&&this.pip.document.getElementById('miniTeach');
  const mini=this.pip&&!this.pip.closed&&this.pip.document.querySelector('.miniHead strong');
  if(mini)mini.textContent=this.controls.photoOn?.()?(this.paused||this.away?'轻记 · 留图暂停':'轻记 · 留图已开'):'轻记 · 本机识别';
  if(mini&&this.cfg.record)mini.textContent=(this.paused||this.away?'录像暂停':this.cfg.sound?'录像中 · 含声音':'录像中 · 无声音')+(this.controls.photoOn?.()?' · 留图已开':'');
  if(mark)mark.disabled=!!this.paused||this.away;
  if(mini){
   const d=mini.ownerDocument;
   d.body.dataset.state=this.paused?'paused':this.away?'away':'live';
   if(this.paused)mini.textContent='复核中 · 已暂停';
   else if(this.away)mini.textContent=this.entered&&!this.waiting?(this.stalled?'画面中断':'已离开画面')+' · 已暂停':'等候入镜';
   else if(!this.cfg.record&&!this.controls.photoOn?.())mini.textContent='持续记录 · 本机识别';
   d.getElementById('miniTime').textContent=elapsed(this.tracker.duration);
   const hint=d.getElementById('miniCount');
   hint.textContent=this.paused?'回到主窗继续':this.away?'稳定入镜后恢复':this.cfg.showCount===false?'有效时长':'候选 '+this.tracker.count+' 次'
  }
  for(const root of this.hosts){
   const status=section(root,'.duration');
   status.textContent=this.paused?'已暂停 · 请回到主窗口':
     this.away?(this.entered&&!this.waiting?(this.stalled?'画面中断':'未检测到人')+' · 已暂停 · 有效 '+elapsed(this.tracker.duration):'等候入镜 · 尚未记录'):
     (this.valid?.some(Boolean)?'有效 ':'准备中 ')+elapsed(this.tracker.duration)+(this.cfg.showCount===false?'':'  ·  '+this.tracker.count+' 次候选');
   const view=section(root,'.viewLast');
   view.hidden=!this.recent||this.paused||this.away;
   const joint=section(root,'.autoGroup');
   joint.hidden=this.paused||this.away||!this.recent||this.cfg.showCount===false;
   const line=joint.hidden?'':['最近候选',caption(this.recent.labels),observedText(this.recent)].filter(Boolean).join(' · ');
   if(joint.textContent!==line)joint.textContent=line;
   view.textContent=this.inspecting?'正在合并…':this.cfg.record?'暂停复核':this.recent?.labels.length>1?'查看这组':'查看最近一次';
   view.title=this.recent&&this.cfg.showCount!==false?'最近一次提示为'+caption(this.recent.labels)+'，点击确认或排除':'';
   for(const el of root.querySelectorAll('button,select,input'))el.disabled=!!this.paused||this.away;
  }
 }
 hit(event,ready){
  if(this.paused||this.away||this.tracker.closed){dropMedia(event);return}
  checkSignals(this.recent,ready);
  const recent=this.recent;
  const join=fits(recent,event);
  const ref=this.tracker.hit(event,ready,join?recent.ref:null);
  if(!ref){dropMedia(event);return}
  this.controls.reminders?.hit(ref,event);
  this.controls.cue?.({ref},event);
  if(!join&&this.inspecting&&recent){
   // An unrelated later signal must not replace the group the user opened.
   dropMedia(event);recent.sealed=true;this.inspect();return
  }
  if(join)mergeInto(recent,event);
  else{
   this.drop();this.recent={...asGroup(event),ref,tracker:this.tracker};
   this.expiry=setTimeout(()=>{this.drop();this.refresh()},Math.max(0,event.stamp+120000-Date.now()))
  }
  const group=this.recent;
  if(event.spanWatch)event.spanWatch.finish=ms=>{
   if(this.tracker.closed||ref.removed||this.paused||this.away||ms>86400000)return;
   this.controls.span?.(ref,event.label,ms);
   if(this.recent===group){
    group.spans[event.label]=ms;if(group.labels.length===1)group.spanMs=ms;
    this.refresh()
   }
  };
  if(this.cfg.photos)this.controls.picture?.(this.recent);
  this.refresh()
 }
 drop(){
  clearTimeout(this.expiry);clearTimeout(this.waitForPair);this.inspecting=false;
  dropMedia(this.recent);
  this.recent=null
 }
 inspect(){
  if(!this.recent||this.paused||this.away)return;
  if(Date.now()-this.recent.stamp>=120000){this.drop();this.refresh();return}
  const left=this.recent.stamp+JOIN_MS-Date.now();
  if(left>0&&!this.recent.sealed){
   clearTimeout(this.waitForPair);
   const current=this.recent;this.inspecting=true;
   this.waitForPair=setTimeout(()=>{
    if(this.recent===current&&!this.paused){current.sealed=true;this.inspect()}
   },Math.min(JOIN_MS,left)+5);
   for(const root of this.hosts)section(root,'.viewLast').textContent='正在合并…';
   return
  }
  clearTimeout(this.expiry);
  const sample=this.recent;this.recent=null;this.inspecting=false;
  if(this.pip)try{this.pip.opener?.focus()}catch{}
  this.controls.inspect(sample)
 }
 pause(){
  clearTimeout(this.waitForPair);this.inspecting=false;
  if(this.recent)this.recent.sealed=true;
  this.paused=true;this.tracker.pause();this.refresh()
 }
 resume(){this.paused=false;this.valid=[];this.refresh()}
 async pin(){
  if(this.pip&&!this.pip.closed){this.pip.close();return}
  if(!window.documentPictureInPicture){this.controls.notice('此浏览器不支持伴随小窗。请保持主窗口可见，可以缩窄后放到屏幕一侧。');return}
  try{
   const asking=this.prompting&&!this.away;
   const w=await window.documentPictureInPicture.requestWindow({
    width:miniSize.width,height:asking?miniSize.activity:miniSize.compact
   });
   if(this.tracker.closed){w.close();return}
   this.pip=w;
   const d=w.document;d.title='轻记 · 正在识别';
   // The PiP document may start with an opaque origin. Reuse the styles
   // already loaded by the local app so the first frame has readable controls.
   const style=d.createElement('style');
   style.textContent=Array.from(document.styleSheets,s=>Array.from(s.cssRules,r=>r.cssText).join('\n')).join('\n');
   d.head.append(style);
   d.body.className='mini';
   d.body.innerHTML=`<div class="miniHead">
    <div class="miniAvatar"><button type="button" id="miniPet" aria-label="让星汐挥爪"><canvas width="280" height="213" aria-hidden="true"></canvas></button></div>
    <div class="miniStatus"><strong role="status">本机识别</strong><div><time id="miniTime">00:00</time><span id="miniCount"></span></div></div>
    <button id="miniBack" title="返回主窗口，继续识别">回主窗</button></div>
    <div id="miniPanel">
     <div id="miniTiming" role="status" hidden></div>
     <div id="miniFeedback" role="status" hidden></div>
     <div id="watch"></div>
    </div>
    <div class="miniTools"><button id="miniExpand" aria-controls="miniPanel">展开</button>
     <button id="miniMute"></button><button id="miniStop">停止识别</button></div>`;
   const disposePet=mountPet(d.getElementById('miniPet'));
   d.getElementById('miniBack').onclick=()=>{try{w.opener?.focus()}catch{}w.close()};
   d.getElementById('miniStop').onclick=()=>this.controls.stop();
   const row=d.createElement('div');row.className='miniQuickRow';
   d.querySelector('.miniHead').after(row);
   const urge=d.createElement('button');urge.id='miniUrge';urge.textContent='有预感';
   urge.onclick=()=>{if(!this.tracker.closed)this.controls.quick(urge,'urge')};row.append(urge);
   {
    if(this.cfg.record)d.getElementById('miniStop').textContent='停止录像';
    const quick=d.createElement('button');quick.id='miniQuick';quick.textContent='刚才抽动了';
    quick.onclick=()=>{if(!this.tracker.closed)this.controls.quick(quick)};
    row.append(quick)
   }
   const time=d.createElement('button');time.id='miniTimeEvent';time.hidden=!this.controls.timer;row.append(time);this.controls.timer?.attach(time);
   if(this.cfg.record&&this.controls.calm){
    const calm=d.createElement('button');calm.id='miniCalm';calm.textContent='此刻平稳';
    calm.title='现在没有预感，记录一个训练对照';
    calm.onclick=()=>{if(!this.tracker.closed)this.controls.calm(calm)};
    d.getElementById('miniQuick').before(calm)
   }
   this.miniLayout=miniLayout(w,asking);
   this.controls.reminders?.attach(w);
   const cue=d.getElementById('miniCue');
   if(cue)d.querySelector('.miniAvatar').append(cue);
   if(this.cfg.sound&&this.cfg.examples){
    const mark=d.createElement('button');mark.id='miniTeach';mark.textContent='标记声音';
    mark.onclick=()=>{
     if(this.paused||this.away||this.tracker.closed)return;
     try{w.opener?.focus()}catch{}
     this.controls.markSound()
    };
    d.getElementById('miniStop').before(mark)
   }
   const card=d.createElement('section');card.id='miniPaper';card.className='paper';
   card.setAttribute('aria-label','今天的湖边小纸条');d.getElementById('miniPanel').append(card);
   w.addEventListener('pagehide',()=>{unmountPaper(card);disposePet()}, {once:true});
   paper(card,dayKey());
   const host=d.getElementById('watch');this.hosts.push(host);this.mount(host);this.format();this.refresh();
   $('pin').textContent='收起小窗';
   w.addEventListener('pagehide',()=>{
    this.hosts=this.hosts.filter(h=>h!==host);
    if(this.pip!==w)return;
    this.pip=null;this.miniLayout=null;this.controls.timer?.attach(null);
    if(!this.tracker.closed){
     $('pin').textContent='伴随小窗';this.controls.backToMain?.()
    }
   },{once:true})
  }catch{
   this.pip?.close();this.controls.notice('伴随小窗未能打开。保持主窗口可见即可继续记录。')
  }
 }
 close(){
  this.drop();const flushed=this.tracker.stop();
  this.controls.timer?.attach(null);this.pip?.close();$('companion').hidden=true;$('companion').replaceChildren();$('pin').hidden=true;
  $('pin').onclick=null;this.hosts=[];return flushed
 }
}
