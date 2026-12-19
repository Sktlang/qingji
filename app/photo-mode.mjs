import {dayKey} from './paper.mjs';
const $=id=>document.getElementById(id);
export function pickFrame(group){
 const visual=group.mode==='image'?group:group.alternate?.mode==='image'?group.alternate:null;
 if(!visual?.media?.length)return null;
 const n=visual.media.length,times=visual.frameTimes;
 let index=Math.floor(n/2);
 if(Number.isFinite(visual.peak)&&times?.length===n){
  for(let i=0;i<n;i++)if(Math.abs(times[i]-visual.peak)<Math.abs(times[index]-visual.peak))index=i
 }
 return visual.media[index]
}
export function createPhotoMode({api,openDialog,notice,idle}){
 const toggle=$('collectPhotos'),permission=$('photoPermission'),status=$('photoInfo');
 let permit='',round=0,pending=false;
 const writes=new Set();
 toggle.checked=false;
 function available(){return $('face').checked||$('body').checked}
 function ui(running=false,present=true){
  $('photoChoice').hidden=running||!available();
  toggle.disabled=running||!available()||pending;
  $('photoLive').hidden=!running||!permit;
  status.textContent=present?'本轮留图已开 · 最多 24 张/天':'未检测到人 · 留图暂停'
 }
 function stop(){
  ++round;
  const previous=permit;permit='';toggle.checked=false;$('photoLive').hidden=true;
  if(previous)api('photoMode',{enabled:false,permit:previous},true).catch(()=>{});
 }
 toggle.onchange=()=>{
  if(!toggle.checked||!available()||!idle()){stop();return}
  toggle.checked=false;openDialog('photoPermission');
  permission.querySelector('.dialogFoot [data-dismiss]').focus();
 };
 $('yesPhotos').onclick=async()=>{
  if(pending||!available()||!idle()||!permission.open)return;
  pending=true;$('yesPhotos').disabled=true;
  const version=++round;
  try{
   const data=await api('photoMode',{enabled:true});
   if(version!==round||!idle()||!permission.open||!available()){
    api('photoMode',{enabled:false,permit:data.permit},true).catch(()=>{});return
   }
   permit=data.permit;toggle.checked=true;
  }catch(e){notice(e.message)}
  finally{
   pending=false;$('yesPhotos').disabled=false;
   if(permission.open)permission.close();
   ui(!idle())
  }
 };
 $('endPhotos').onclick=()=>{stop();notice('本轮已停止留图。已保存的照片可在日历里删除。')};
 function store(e){
  if(!permit||!e||e.photoRef||!available())return;
  const image=pickFrame(e);
  if(!image||Date.now()-e.stamp>=120000)return;
  const id=crypto.randomUUID().replaceAll('-','');
  const ref=e.photoRef={id,day:dayKey(new Date(e.stamp))};
  const write=api('addPhoto',{approved:true,stamp:e.stamp,id,image,permit})
    .then(r=>r.kept)
    .catch(err=>{notice('照片没有保存。'+err.message);return false})
    .finally(()=>writes.delete(write));
  writes.add(write);ref.pending=write;
  return write
 }
 async function remove(e){
  const ref=e?.photoRef;
  if(!ref||!(await ref.pending))return true;
  try{await api('deletePhoto',{day:ref.day,id:ref.id});return true}
  catch{return false}
 }
 return {ui,stop,store,remove,enabled:()=>!!permit&&available()&&toggle.checked,
  changed:()=>{if(!available())stop()},flush:()=>Promise.allSettled([...writes])}
}
