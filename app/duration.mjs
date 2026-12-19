import {names} from './detector.mjs';
export function observedText(row){
 if(!row.spans||Array.isArray(row.spans))return durationText(row);
 return Object.entries(row.spans).map(([k,ms])=>(row.labels?.length>1?(names[k]||k)+' ':'')+'约 '+spanLabel(ms)).join(' · ')
}
// All event intervals are integer milliseconds. An absent end is unknown,
// even when a recording, detector delay or sound clip has its own length.
export function spanLabel(ms){
 if(!Number.isInteger(ms)||ms<1)return '';
 if(ms<60000)return (ms/1000).toFixed(3).replace(/0+$/,'').replace(/\.$/,'')+' 秒';
 const m=Math.floor(ms/60000),s=Number(((ms%60000)/1000).toFixed(3));
 return (m>=60?Math.floor(m/60)+' 小时 ':'')+(m%60?m%60+' 分 ':'')+(s?s+' 秒':'').trim()
}
export function durationText(row){
 const ms=row.spanMs??(row.type==='av'?row.end-row.stamp:0);
 return ms>0?((row.type==='av'||row.autoSpan?'观察到约 ':'持续 ')+spanLabel(ms)+(row.truncated?'（中断时截止）':'')):''
}
export function fillDuration(input,ms){
 input.value=ms?String(ms/1000):''
}
export function readDuration(input){
 if(input.validity.badInput||!input.checkValidity())throw Error('持续时间请填 0.001 到 86400 秒，或留空。');
 return input.value?Math.round(input.valueAsNumber*1000):null
}
export function makeTimer({context,flush,notice,toast,api,uid}){
 const main=document.getElementById('timeEvent'),result=document.getElementById('timerResult');
 let current=null,mini=null,timer=0,resultTimer=0,ready=false;
 const delta=()=>Math.max(1,Math.round(performance.now()-current.when));
 function update(){
  const ms=current?delta():0;
  for(const el of [main,mini]){
   if(!el)continue;
   el.title=ms?'结束计时，按开始时刻保存到日记':'计时一次动作，结束后自动保存';
   el.setAttribute('aria-pressed',String(!!ms));el.disabled=!ready&&!current;
   el.textContent=ms?'结束 '+(ms<60000?(ms/1000).toFixed(1)+' 秒':Math.floor(ms/60000)+':'+String(Math.floor(ms/1000)%60).padStart(2,'0')):'开始计时'
  }
  if(ms>=86400000)finish(true)
 }
 function feedback(message){
  clearTimeout(resultTimer);result.hidden=false;result.textContent=message;
  const note=mini?.ownerDocument.getElementById('miniFeedback');
  if(note){note.hidden=false;note.textContent=message}
  resultTimer=setTimeout(()=>{result.hidden=true;if(note)note.hidden=true},3600)
 }
 async function finish(truncated=false){
  if(!current)return;
  const {ctx,key}=current,spanMs=Math.min(86400000,delta());
  clearInterval(timer);current=null;update();flush?.();
  const body={key,stamp:ctx.stamp,recording:ctx.recording,via:'quick',kind:'felt',
    labels:[],moods:[],intensity:0,activity:ctx.activity,note:'',spanMs,truncated};
  try{
   await api('status',body,true);
   const msg='已记 '+spanLabel(spanMs)+(truncated?' · 中断时截止':'');
   feedback(msg);toast(msg)
  }catch(e){
   feedback('时长未保存 · '+spanLabel(spanMs));notice('时长未能保存。'+e.message)
  }
 }
 function toggle(){
  if(current){finish();return}
  if(!ready)return;
  const ctx=context();
  current={ctx,key:uid(),when:performance.now()};
  flush?.();update();timer=setInterval(update,100)
 }
 main.onclick=toggle;
 return {attach(el){mini=el;if(el)el.onclick=toggle;update()},
  enable(on){ready=on;if(!on&&current)finish(true);update()},
  finish,active:()=>!!current}
}
