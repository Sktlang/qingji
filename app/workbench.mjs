// A single navigation landmark follows the active work area. Keep real modal
// boundaries for consent, editing, playback from a diary entry and settings.
const $=id=>document.getElementById(id);
const pages=['archive','study','records','calendar','trends'];

export function nextTask({taps,short,long,openFeedback,pending,trained,files,processing,use,auto}){
 if(openFeedback)return ['还有 '+openFeedback+' 次提醒可补记','当时是否来得及调整？后来没有抽动也可以选有帮助。','补记感受','support'];
 if(taps)return ['先核对你的 '+taps+' 组标记','从这些片段开始，确认动作和声音。','去标定','tap'];
 if(short)return ['有 '+short+' 组片段等你判断','选出你确认的动作或声音，拿不准可以跳过。','看片段','clips'];
 if(long)return ['有 '+long+' 组持续信号待复核','结合画面和原声判断，也可以只在本机标定。','去复核','dual'];
 if(files&&(processing||pending))return [processing?'正在复查本机录像':'还有 '+pending+' 段录像待复查',
  processing?'可以继续使用轻记，完成后在个人训练里查看。':auto?'复查结束后，可在个人训练里查看候选。':'后台学习已关，可在个人训练里手动复查。','查看训练','clips'];
 if(files)return [trained?'统一模型已验证 '+trained+' 项输出':'已看完当前待判断片段',trained&&!use?'个人模型已暂停使用。':'进化曲线里可以查看样本和验证进度。','看进度','evolution'];
 return ['第一次录像','录制时点「刚才抽动了」，结束后再看标记前的画面。','怎么用','help']
}

import {installSkiff} from './isle.mjs';
export function installWorkbench({canWatch,announce,guardStudy}){
 const rail=$('workspaceRail'),more=$('railMore'),extras=$('railExtras'),home=$('deskHome');
 const compact=matchMedia('(max-width:750px)');
 const actions=[...rail.querySelectorAll('[data-route]')];
 const banner=$('avWarning'),toast=$('toast');
 const strip=$('pageCapture'),quick=$('quickMark'),urge=$('urgeMark');
 installSkiff();
 const toggle=$('railToggle');
 const anchors=[rail,toggle,banner,toast,strip,urge,quick].map(el=>{
  const anchor=document.createComment(el.id);
  el.before(anchor);return [el,anchor]
 });
 let page=null,origin=home,filming=false;
 function placeCapture(){
  const enabled=!!page&&filming;
  if(enabled&&strip.parentNode!==page.querySelector('.dialogHead')){
   page.querySelector('.dialogHead .x').before(strip);
   $('deskStop').before(urge,quick)
  }
  if(!enabled&&strip.contains(quick)){
   for(const [el,anchor] of anchors)if([strip,urge,quick].includes(el))anchor.after(el)
  }
  strip.hidden=!enabled
 }
 function capture(status='',live=false){
  filming=!!status;
  if($('pageRecStatus').textContent!==status)$('pageRecStatus').textContent=status;
  strip.classList.toggle('taking',live);
  home.title=filming?'实时记录 · '+status:'实时记录';
  if(filming)home.setAttribute('aria-label',home.title);
  else home.removeAttribute('aria-label');
  placeCapture()
 }
 function select(name){
  for(const b of actions){
   if(name===b.dataset.route)b.setAttribute('aria-current','page');
   else b.removeAttribute('aria-current')
  }
  more.classList.toggle('current',!!extras.querySelector('[aria-current]'))
 }
 function fold(hidden){
  menu();document.body.classList.toggle('folded',hidden);
  rail.inert=hidden;
  toggle.setAttribute('aria-expanded',String(!hidden));
  const caption=hidden?'展开侧边栏':'收起侧边栏';
  toggle.title=caption+'  Ctrl+B';toggle.setAttribute('aria-label',caption);
  try{sessionStorage.setItem('isle-nav',hidden?'folded':'open')}catch{}
 }
 let hidden=false;
 try{hidden=sessionStorage.getItem('isle-nav')==='folded'}catch{}
 fold(hidden);
 toggle.onclick=()=>fold(!rail.inert);
 function menu(show=false){more.setAttribute('aria-expanded',String(show))}
 const isOpen=()=>more.getAttribute('aria-expanded')==='true';
 more.onclick=()=>menu(!isOpen());
 compact.addEventListener('change',()=>menu());
 document.addEventListener('pointerdown',e=>{if(isOpen()&&!rail.contains(e.target))menu()},true);
 document.addEventListener('focusin',e=>{if(isOpen()&&!rail.contains(e.target))menu()},true);
 window.addEventListener('keydown',e=>{
  if(e.ctrlKey&&!e.metaKey&&!e.altKey&&!e.shiftKey&&e.key.toLowerCase()==='b'&&
     !e.repeat&&!e.target.closest?.('input,textarea,select,[contenteditable=true]')&&
     ![...document.querySelectorAll('dialog[open]')].some(d=>d!==page)){
   e.preventDefault();fold(!rail.inert);toggle.focus({preventScroll:true});return
  }
  if(e.key==='Escape'&&isOpen()){
   e.preventDefault();e.stopImmediatePropagation();menu();more.focus()
  }
 },true);
 function restore(d,focus){
  if(page!==d)return;
  page=null;menu();select('home');strip.hidden=true;
  for(const [el,anchor] of anchors)anchor.after(el);
  d.classList.remove('appPage');
  if(focus&&!document.querySelector('dialog[open]')){
   const target=origin?.isConnected&&origin.getClientRects().length?origin:rail.inert?toggle:home;
   target.focus({preventScroll:true})
  }
 }
 function present(d){
  if(page&&!page.open)restore(page,false);
  const primary=pages.includes(d.id)&&!document.querySelector('dialog[open]');
  if(primary){
   origin=document.activeElement;page=d;
   d.classList.add('appPage');
   d.prepend(rail,toggle);d.querySelector('.dialogHead').after(banner);d.append(toast);
   select(d.id);placeCapture()
  }
  if(!primary&&page)for(const media of page.querySelectorAll('video,audio'))media.pause();
  try{
   d.showModal();
   d.querySelector('.dialogBody')?.scrollTo(0,0);
   if(primary)d.querySelector('.dialogHead .x')?.focus({preventScroll:true})
  }catch(e){if(primary)restore(d,false);throw e}
 }
 function leaveStudy(){
  return page?.id!=='study'||!guardStudy()||confirm('离开个人训练会清空本轮临时核对。已保存的标定和录像不受影响。确定离开吗？')
 }
 for(const id of pages){
  const d=$(id);
  d.addEventListener('close',()=>{if(!d.open)restore(d,true)});
  if(id==='study'){
   d.addEventListener('cancel',e=>{if(!leaveStudy())e.preventDefault()});
   d.addEventListener('click',e=>{
    if(e.target.closest('[data-dismiss]')&&!leaveStudy()){e.preventDefault();e.stopImmediatePropagation()}
   },true)
  }
 }
 rail.addEventListener('click',e=>{
  const b=e.target.closest('button');
  if(!b||b===more)return;
  menu();
  const route=b.dataset.route;
  if(!route)return;
  function prevent(){e.preventDefault();e.stopImmediatePropagation()}
  if(route==='archive'&&!canWatch()){prevent();announce('请先结束本场录像，等保存完成后再打开回看。');return}
  if(b.hasAttribute('aria-current')){
   prevent();
   if(!page)window.scrollTo(0,0);
   else page.querySelector('.dialogBody')?.scrollTo(0,0);
   return
  }
  if(page?.id==='study'&&['study','evolution'].includes(route))return;
  if(page){
   if(!leaveStudy()){prevent();return}
   const d=page;d.close();restore(d,false)
  }
  if(route==='home'){
   window.scrollTo(0,0);home.focus({preventScroll:true})
  }else b.focus({preventScroll:true})
 },true);
 function studyRoute(curve){
  $('studyTitle').textContent=curve?'进化曲线':'个人训练';
  $('study').classList.toggle('evolutionOpen',curve);
  $('study').querySelector('.dialogHead .x').setAttribute('aria-label',curve?'关闭进化曲线':'关闭个人训练');
  if(page===$('study'))select(curve?'evolution':'study')
 }
 const search=$('helpSearch'),topics=[...document.querySelectorAll('.helpTopic')];
 function findHelp(){
  const q=search.value.trim().toLowerCase();
  let found=0;
  for(const item of topics){
   const matches=!q||item.textContent.toLowerCase().includes(q);
   item.hidden=!matches;item.open=!!q&&matches;
   if(matches)found++
  }
  document.querySelector('.helpStart').hidden=!!q;
  $('lineSources').hidden=!!q;
  $('helpEmpty').hidden=found>0;
  $('help').querySelector('.dialogBody').scrollTop=0
 }
 search.oninput=findHelp;
 $('help').addEventListener('close',()=>{
  if($('help').open)return;
  search.value='';$('lineSources').open=false;findHelp()
 });
 function date(){
  const now=new Date();
  $('deskDate').textContent=now.toLocaleDateString('zh-CN',{month:'long',day:'numeric',weekday:'long'});
  $('deskDate').dateTime=[now.getFullYear(),String(now.getMonth()+1).padStart(2,'0'),String(now.getDate()).padStart(2,'0')].join('-')
 }
 date();
 function extra(){
  const options=[['inspectChoice','inspectSound','回听'],['examplesChoice','useExamples','清嗓样本'],['photoChoice','collectPhotos','留图']];
  const enabled=options.filter(([id])=>!$(id).hidden),on=enabled.filter(([,id])=>$(id).checked);
  $('extraSummary').textContent=(on.length?'已开 · ':'')+(on.length?on:enabled).map(([, ,label])=>label).join('、');
  $('extraTools').hidden=!enabled.length;
  $('extraTools').classList.toggle('configured',!!on.length)
 }
 $('extraTools').addEventListener('change',extra);
 $('photoPermission').addEventListener('close',extra);
 function setup(mode){
  document.body.dataset.capture=mode;
  $('scopeTitle').textContent=mode==='idle'?'识别范围':'识别状态';
  extra()
 }
 function task(data){
  const [title,detail,label,route]=nextTask(data);
  $('nextTitle').textContent=title;$('nextDetail').textContent=detail;$('nextLabel').textContent=label;
  $('nextAction').dataset.next=route;$('deskNext').hidden=false
 }
 return {present,studyRoute,setup,task,date,capture}
}
