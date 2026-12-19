import {createPicker} from './choices.mjs';
import {caption,displayOrder} from './pairing.mjs';
import {uid} from './recorder.mjs';

import {durationText,readDuration,fillDuration,makeTimer} from './duration.mjs';
const $=id=>document.getElementById(id);
export const states={felt:'有抽动',missed:'软件漏记了',urge:'有预感',quiet:'没抽动',ordinary:'普通动作',unsure:'不确定'};
export const timeOf=stamp=>new Date(stamp).toLocaleTimeString('zh-CN',{hour12:false});
export const titleOf=row=>[states[row.status],caption(row.labels||[row.label])].filter(Boolean).join(' · ');
export const detailOf=row=>[durationText(row),row.intensity?'强度 '+row.intensity+'/5':'',row.activity].filter(Boolean).join(' · ');
export function installReports({api,context,toast,notice,flush}){
 const dialog=$('reportBox'),save=$('reportSave'),ago=$('reportAgo');
 const picker=createPicker('state-',()=>{});
 let entry=null,working=false,kind='',quickBusy=false;
 function select(key){
  kind=key;
  for(const b of $('reportKind').children)b.setAttribute('aria-pressed',String(b.dataset.state===key));
  $('reportLabels').hidden=['quiet','urge'].includes(key);
  $('reportLevelField').hidden=['quiet','ordinary'].includes(key)
 }
 for(const [key,text] of Object.entries(states)){
  const b=document.createElement('button');b.textContent=text;b.dataset.state=key;
  b.onclick=()=>select(key);$('reportKind').append(b)
 }
 function stamp(){return entry.stamp-Number(ago.value)*1000}
 function link(){return entry.recording&&stamp()>=entry.start?entry.recording:''}
 function time(){
  if(!entry)return;
  const t=stamp();
  $('reportTime').textContent=new Date(t).toLocaleDateString('zh-CN')+'  '+timeOf(t);
  $('reportHint').textContent=entry.row?'保留原时间，修改只更新这一条记录。':
   entry.via==='replay'?'补记会关联这个画面，自动计数不变。':
   entry.recording&&!link()?'时间早于本场录像，将单独存入日记。':
   entry.recording?(context().recording!==entry.recording?'本次录像已结束，仍可保存。':
    context().present?'已锁定标记时间。录像继续，回看从标记前 10 秒开始。':'录像已暂停。没有画面的时段也能记状态。'):
   '无需开启设备。只存入本机日记，不增加自动计数。'
 }
 function suggest(){
  const b=$('reportSuggest');
  b.hidden=!entry?.detected?.length||Number(ago.value)>0;
  b.textContent=b.hidden?'':'＋ 采用候选 · '+caption(entry.detected)
 }
 ago.onchange=()=>{time();suggest()};
 $('reportSuggest').onclick=()=>{
  if(!entry?.detected?.length)return;
  const {labels,moods}=picker.read();
  const extra=displayOrder.filter(k=>entry.detected.includes(k)&&!labels.includes(k));
  picker.reset({chosen:[...labels,...extra],feelings:moods,detected:entry.detected});
  $('reportSuggest').hidden=true
 };
 function open(options={}){
  if(working||dialog.open)return;
  const row=options.row;
  const snapshot=row?{stamp:row.stamp,recording:row.recording||'',via:row.via,activity:row.activity}:
   options.replay||context();
  if(snapshot.present)flush?.();
  entry={...snapshot,start:snapshot.start||0,key:row?.id||uid(),row,done:options.done};
  $('reportTitle').textContent=row?'修改这条状态':options.replay?'给这一刻补个标记':'记下这一刻';
  ago.value='0';ago.hidden=!!(row||options.replay);
  $('reportLevel').value=String(row?.intensity||0);
  fillDuration($('reportSeconds'),row?.spanMs??snapshot.spanMs);
  $('reportActivity').value=snapshot.activity||'';
  $('reportNote').value=row?.note||'';
  $('reportError').hidden=true;
  picker.reset({chosen:row?.labels||[],feelings:row?.moods||[]});
  select(row?.status||'felt');time();suggest();
  dialog.showModal();dialog.querySelector('.dialogBody').scrollTop=0
 }
 function locked(flag){
  working=flag;save.disabled=flag;
  dialog.querySelector('.dialogBody').inert=flag;
  for(const b of dialog.querySelectorAll('[data-dismiss]'))b.disabled=flag
 }
 dialog.addEventListener('cancel',event=>{if(working)event.preventDefault()});
 dialog.addEventListener('close',()=>{
  entry=null;suggest();picker.reset();$('reportNote').value='';$('reportActivity').value='';$('reportLevel').value='0'
 });
 function error(message){$('reportError').textContent=message;$('reportError').hidden=false}
 save.onclick=async()=>{
  if(!entry||working)return;
  const {labels,moods}=picker.read();
  const payload={
   key:entry.key,stamp:stamp(),recording:link(),via:entry.via,kind,
   labels:$('reportLabels').hidden?[]:labels,moods,
   intensity:$('reportLevelField').hidden?0:Number($('reportLevel').value),
   note:$('reportNote').value,activity:$('reportActivity').value,
   ...(entry.row?{version:entry.row.version||0}:{})
  };
  const done=entry.done;
  locked(true);$('reportError').hidden=true;
  try{
   payload.spanMs=readDuration($('reportSeconds'));
   const result=await api('status',payload);
   dialog.close();
   if(done)await done(result.item);
   else toast('已保存 '+timeOf(result.item.stamp)+' 的状态')
  }catch(e){if(dialog.open)error(e.message);else notice(e.message)}
  finally{locked(false)}
 };
 async function quick(button,kind='felt'){
  if(quickBusy)return;
  const ctx=context();
  if(ctx.present)flush?.();
  quickBusy=true;
  const delay=button.ownerDocument===document?900:1400;
  button.disabled=true;
  try{
   const {item}=await api('status',{key:uid(),stamp:ctx.stamp,recording:ctx.recording,via:'quick',
    kind,labels:[],moods:[],intensity:0,activity:ctx.activity,note:''},true);
   button.textContent=kind==='urge'?'已记预感':'已标记 '+timeOf(item.stamp);
   toast((kind==='urge'?'已记预感 ':'已标记 ')+timeOf(item.stamp)+(ctx.present?'，结束后可回看前 10 秒':'，可在本机记录补填'))
  }catch(e){button.textContent='保存失败';notice(e.message)}
  finally{
   quickBusy=false;
   setTimeout(()=>{button.disabled=false;button.textContent=kind==='urge'?'有预感':'刚才抽动了'},delay)
  }
 }
 $('reportNow').onclick=()=>open();
 $('quickMark').onclick=()=>quick($('quickMark'));
 $('urgeMark').onclick=()=>quick($('urgeMark'),'urge');
 return {open,quick,timer:makeTimer({context,api,flush,notice,toast,uid}),refresh:()=>{if(dialog.open)time()}}
}
