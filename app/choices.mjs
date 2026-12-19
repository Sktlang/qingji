import {names} from './detector.mjs';
import {displayOrder,preferred,isAudio,visibleLabel,labelsOf,moodsOf,caption} from './pairing.mjs';
const $=id=>document.getElementById(id);
const moodNames=['有预感','有点紧','有点痒','松了口气','没感觉','说不清'];
const exclusive=['没感觉','说不清'];
function button(text,attr,key){
 const b=document.createElement('button');
 b.type='button';b.dataset[attr]=key;b.setAttribute('aria-pressed','false');b.textContent=text;
 return b
}
export function createPicker(prefix,onChange){
 const root=$(prefix+'symptoms'),feel=$(prefix+'moods'),quick=$(prefix+'trio');
 const summary=$(prefix+'picked'),sound=$(prefix+'soundType');
 let labels=[],moods=[],automatic=[],hasSound=false;
 function display(){
  for(const b of root.children){
   const selected=labels.includes(b.dataset.label),auto=automatic.includes(b.dataset.label);
   b.setAttribute('aria-pressed',String(selected));b.classList.toggle('suggested',auto);
   b.title=names[b.dataset.label]+(auto?' · 本机检测到':'')
  }
  for(const b of feel.children)b.setAttribute('aria-pressed',String(moods.includes(b.dataset.feeling)));
  quick.disabled=preferred.every(k=>labels.includes(k));
  summary.textContent=labels.length?'已选 '+labels.length+' 项 · 记为一次':'可多选';
  const choices=labels.filter(isAudio),old=sound.value;
  sound.replaceChildren(...choices.map(k=>new Option(names[k],k)));
  if(choices.includes(old))sound.value=old;
  sound.parentElement.hidden=!hasSound||choices.length<2;
  onChange(labels.length,sound.value)
 }
 function push(key){
  const selected=labels.includes(key);
  labels=selected?labels.filter(k=>k!==key):[...labels,key];
  display()
 }
 for(const k of displayOrder){
  const b=button(visibleLabel(k),'label',k);b.onclick=()=>push(k);
  root.append(b)
 }
 for(const k of moodNames){
  const b=button(k,'feeling',k);
  b.onclick=()=>{
   if(moods.includes(k))moods=moods.filter(m=>m!==k);
   else if(exclusive.includes(k))moods=[k];
   else moods=[...moods.filter(m=>!exclusive.includes(m)),k];
   display()
  };
  feel.append(b)
 }
 quick.onclick=()=>{labels=[...new Set([...labels,...preferred])];display()};
 sound.onchange=()=>onChange(labels.length,sound.value);
 return {
  reset({chosen=[],feelings=[],detected=[],audio=false,category=''}={}){
   labels=[...chosen];moods=[...feelings];automatic=[...detected];hasSound=audio;
   sound.replaceChildren();display();
   if(category&&labels.includes(category)&&isAudio(category)){
    sound.value=category;onChange(labels.length,sound.value)
   }
  },
  read:()=>({labels:labels.slice(),moods:moods.slice(),soundLabel:sound.value}),
  hideSound(){hasSound=false;sound.parentElement.hidden=true}
 }
}

import {readDuration,fillDuration} from './duration.mjs';
export function installEditor({api,openDialog}){
 const dialog=$('editEntry'),save=$('editSave'),warning=$('editError'),note=$('editNote');
 let target=null,updated=null,working=false;
 const select=createPicker('edit-',(size,audio)=>{
  const missing=!!target?.soundStats&&!audio;
  $('editAudioHint').hidden=!missing;
  save.disabled=working||!size||missing
 });
 dialog.addEventListener('cancel',e=>{if(working)e.preventDefault()});
 dialog.addEventListener('close',()=>{
  target=null;updated=null;note.value='';select.reset();warning.textContent='';
  $('editStamp').textContent='';$('editSource').textContent=''
 });
 function lock(value){
  working=value;
  dialog.querySelectorAll('[data-dismiss]').forEach(b=>b.disabled=value);
  dialog.querySelector('.dialogBody').inert=value;
  save.disabled=value
 }
 save.onclick=async()=>{
  if(!target||working)return;
  const {labels,moods,soundLabel}=select.read();
  const body={id:target.id,version:target.version||0,labels,moods,note:note.value};
  if(target.soundStats)body.soundLabel=soundLabel;
  lock(true);warning.hidden=true;
  try{
   body.spanMs=readDuration($('editSeconds'));
   const book=await api('edit',body);
   updated(book);dialog.close()
  }catch(e){warning.textContent=e.message;warning.hidden=false}
  finally{lock(false)}
 };
 return (row,done)=>{
  if(working||dialog.open)return;
  target=row;updated=done;fillDuration($('editSeconds'),row.spanMs);note.value=row.note||'';warning.hidden=true;
  $('editStamp').textContent=(row.day||'')+'  '+new Date(row.stamp).toLocaleTimeString('zh-CN',{hour12:false})+' · 保留原时间';
  const detected=row.originals||[row.original].filter(Boolean);
  $('editSource').textContent=detected.length?'当时自动提示了 '+caption(detected)+'。修改只更新你的选择，原始候选计数不变。':'按记得的情况补选。只改这条记录，不追加自动计数。';
  select.reset({chosen:labelsOf(row),feelings:moodsOf(row),detected,audio:!!row.soundStats,category:row.soundLabel||row.label});
  openDialog('editEntry')
 }
}
