// One encrypted preference per local Windows profile. The HTTP port changes
// every launch. Releasing a player mutes its element, never its saved preference.
const prefs={sound:false,auto:true,loop:true},views=new Set();
let loaded,serial=Promise.resolve(),revision=0;
const refresh=()=>{for(const view of views)view()};
export function reviewPlayback({api,key,v,movie,available,pause,play}){
 const btn=document.getElementById(key+'Sound');
 const controls=document.createElement('div');controls.className='reviewPlayback';
 const status=document.createElement('span');status.role='status';
 const box={};let fallback=false,request=0;
 for(const [k,title] of [['auto','自动播放'],['loop','循环本段']]){
  const label=document.createElement('label'),el=document.createElement('input');
  el.type='checkbox';el.id=key+(k==='auto'?'Auto':'Loop');box[k]=el;
  el.onchange=()=>change(k,el.checked);label.append(el,title);controls.append(label)
 }
 controls.append(status);btn.parentElement.after(controls);
 function visible(){return !document.hidden&&v.isConnected&&v.getClientRects().length&&
  ![...document.querySelectorAll('dialog[open]')].some(el=>!el.contains(v))}
 function display(){
  box.auto.checked=prefs.auto;box.loop.checked=prefs.loop;
  v.muted=!visible()||!available()||movie()||!prefs.sound||fallback;
  btn.disabled=!available()||movie();
  btn.setAttribute('aria-pressed',String(!v.muted));
  btn.textContent=!available()?'无原声':movie()?'录像中静音':v.muted?(key==='lesson'?'开声音':'开原声'):'静音';
  btn.title='原声偏好保存在本机，所有人工复核共用。录制时静音。'
 }
 function change(k,value){
  const id=++revision;prefs[k]=value;fallback=false;refresh();
  status.textContent='正在保存…';
  for(const el of document.querySelectorAll('.reviewPlayback span'))if(el!==status)el.textContent='';
  serial=serial.then(async()=>{
   if(id!==revision)return;
   try{await api('playPrefs',{...prefs},true);if(id===revision)status.textContent='本机已保存'}
   catch{if(id===revision)status.textContent='未保存，仅本次有效'}
  });
  if(k==='auto'&&value&&v.paused&&visible())play()
 }
 function cancel(){request++}
 function start(forced=false){
  const id=++request;fallback=false;
  loaded.then(()=>{
   if(id!==request||!visible())return;
   display();if((forced||prefs.auto)&&v.paused)play()
  })
 }
 function repeat(){return prefs.loop&&visible()}
 async function begin(){
  const id=request;
  if(!visible())throw new DOMException('Hidden','AbortError');
  display();
  try{await v.play()}
  catch(e){
   if(e.name!=='NotAllowedError'||id!==request||v.muted||!visible())throw e;
   fallback=true;display();status.textContent='浏览器已静音，点开声音恢复';
   await v.play()
  }
  if(!visible())pause()
 }
 btn.onclick=()=>{if(available()&&!movie())change('sound',v.muted)};
 document.addEventListener('visibilitychange',()=>{if(document.hidden){cancel();pause()}display()});
 views.add(display);display();
 loaded??=api('playPrefs',{}).then(value=>{if(!revision){Object.assign(prefs,value);refresh()}})
  .catch(()=>{status.textContent='设置未读到，默认静音'});
 return {display,cancel,start,repeat,begin}
}
