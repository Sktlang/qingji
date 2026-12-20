// Only the main window's close preference survives a restart. The native
// host reads it before showing the title bar. PiP keeps its own close action.
const $=id=>document.getElementById(id);
export function installWindowSettings(api){
 const group=$('closeModes'),status=$('trayStatus'),warning=$('windowWarning');
 let mode='',broken=false,reading=false,edited=false,availability='waiting',saving=false;
 const selected=()=>group.querySelector('input:checked')?.value;
 function render(){
  group.disabled=reading||saving||!mode;
  const active=availability==='active';
  status.dataset.state=availability;
  status.textContent=active?'系统托盘可用':availability==='waiting'?'正在连接托盘':'系统托盘不可用';
  const notes=[];
  if(!mode&&!reading)notes.push('暂时无法读取关闭方式，请重新打开设置。');
  if(broken)notes.push('上次的设置无法读取，本次关窗会退出。请重新选择并应用设置。');
  if(availability==='off')notes.push('此窗口无法收至托盘。请先停止录像再关闭窗口，保存的选择会在托盘可用时生效。');
  warning.hidden=!notes.length;
  warning.textContent=notes.join(' ');
  $('windowTools').classList.toggle('noTray',availability==='off');
  $('trayMode').textContent=mode==='exit'?'关闭主窗后保存并退出':mode==='tray'?'关闭主窗后在后台运行':'窗口与后台';
 }
 function reset(){
  edited=false;
  $('closeTray').checked=mode==='tray';
  $('closeExit').checked=mode==='exit';
  if(!mode&&!reading)read()
 }
 async function read(){
  reading=true;render();
  try{
   const reply=await api('windowPrefs');
   if(['tray','exit'].includes(reply.closeMode)){
    mode=reply.closeMode;broken=!!reply.warning;reset()
   }
  }catch{}finally{reading=false;render()}
 }
 group.addEventListener('change',()=>{edited=true});
 group.addEventListener('click',e=>{if(e.target.matches('input'))edited=true});
 read();
 return {
  reset,
  reflect({enabled,waiting}){
   const value=enabled?'active':waiting?'waiting':'off';
   if(value!==availability){availability=value;render()}
  },
  changed:()=>!!mode&&edited&&(broken||selected()!==mode),
  async save(){
   const next=selected();
   saving=true;render();
   try{
    const reply=await api('windowPrefs',{closeMode:next});
    if(reply.closeMode!==next||reply.warning)throw Error('未能确认关闭方式，请重新应用设置。');
    mode=next;broken=false;edited=false
   }finally{saving=false;render()}
  }
 }
}
