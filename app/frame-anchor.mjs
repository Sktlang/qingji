import {videoSamples} from './clip.mjs';

// Retain only presentation timestamps. A missing index prevents calibration
// without preventing playback or retaining the raw bytes of a second movie.
export async function frameIndex(blob){
 try{
  const rows=videoSamples(new Uint8Array(await blob.arrayBuffer()));
  const times=rows.map(row=>row.ms);
  if(times.every((t,i)=>Number.isSafeInteger(t)&&t>=0&&(!i||t>times[i-1])))return times
 }catch{/* A playable container may still lack a readable VP8 timeline. */}
 return []
}

function lower(times,t){
 let a=0,b=times.length;
 while(a<b){const m=(a+b)>>1;if(times[m]<t)a=m+1;else b=m}
 return a
}

// The browser's playhead can be between frames, even when paused. Chromium
// may not issue another presentation callback after a paused seek. Reading
// an already decoded frame is synchronous and does not advance the player.
function decoded(v){
 if(typeof VideoFrame!=='function')return null;
 let frame;
 try{
  frame=new VideoFrame(v);
  return Number.isFinite(frame.timestamp)?Math.round(frame.timestamp/1000):null
 }catch{return null}
 finally{frame?.close()}
}

export function watchFrames(v,times,origin,parts,slider=null){
 let painted=null,request=null,closed=false,epoch=0,drag=null;
 const fail=reason=>({stamp:null,reason});
 function next(){
  if(closed||!v.requestVideoFrameCallback)return;
  const ticket=epoch;
  request=v.requestVideoFrameCallback((_,meta)=>{
   if(closed||ticket!==epoch)return;
   painted=Number.isFinite(meta.mediaTime)?Math.round(meta.mediaTime*1000):null;
   next()
  })
 }
 function invalidate(){
  epoch++;painted=null;
  if(request!==null)v.cancelVideoFrameCallback?.(request);
  request=null;next()
 }
 // A slow pointer drag may have completed several seeks before the user
 // actually releases the slider. Do not capture any intermediate frame.
 const begin=e=>{drag=e.pointerId};
 const finish=e=>{if(e.pointerId===drag)drag=null};
 const clear=()=>{drag=null};
 const doc=slider?.ownerDocument;
 slider?.addEventListener('pointerdown',begin);
 doc?.addEventListener('pointerup',finish,true);
 doc?.addEventListener('pointercancel',finish,true);
 doc?.defaultView?.addEventListener('blur',clear);
 v.addEventListener('seeking',invalidate);
 next();
 function release(){
  closed=true;invalidate();v.removeEventListener('seeking',invalidate);
  slider?.removeEventListener('pointerdown',begin);
  doc?.removeEventListener('pointerup',finish,true);
  doc?.removeEventListener('pointercancel',finish,true);
  doc?.defaultView?.removeEventListener('blur',clear)
 }
 function read(lo,hi,step=0){
  if(closed||v.error)return fail('画面不可用，请重新打开片段。');
  if(drag!==null)return fail('请先松开进度条，等画面停稳后再标记。');
  if(v.seeking)return fail('正在定位画面，请等画面停稳后再标记。');
  if(v.readyState<2||!v.videoWidth||!v.videoHeight||!Number.isFinite(v.currentTime))
   return fail('还没有可见画面，请等待视频载入。');
  if(!times.length)return fail('无法核对视频帧时间，仍可回看和标记动作类型。');
  const current=origin+Math.round(v.currentTime*1000);
  const part=parts.find(p=>p.start<=current&&current<p.end);
  if(!part)return fail('当前位置在录像空隙中，请移动到有画面的地方。');
  const ms=v.paused||painted===null?decoded(v)??painted:painted;
  if(ms===null)return fail('还未确认显示帧，请播放片刻，暂停后再试。');
  const i=lower(times,ms);
  if(times[i]!==ms)return fail('显示帧与录像时间不一致，请重新定位。');
  const shown=origin+ms;
  if(shown<part.start||shown>=part.end||current-shown>250||shown-current>100)
   return fail('画面与进度不同步，请换到清晰连续的画面。');
  const index=i+Math.sign(step),stamp=origin+times[index];
  if(!Number.isSafeInteger(stamp)||stamp<lo||stamp>=hi||
     !parts.some(p=>p.start<=stamp&&stamp<p.end))
   return fail(step?'已到可查看的画面边界。':'这帧在可标记范围外，请向片段内移动一帧。');
  const gap=index?times[index]-times[index-1]:null;
  if(!step&&gap>250)return fail('前一帧相隔过久，无法确定起点。请核对连续画面。');
  return {stamp,gap,reason:''}
 }
 // At the -10 s review boundary Chromium may still display the preceding
 // inaccessible frame. Seek into the first actual frame inside the range.
 function first(lo,hi){
  const stamp=origin+times[lower(times,lo-origin)];
  return stamp<hi&&stamp-lo<250?stamp:lo
 }
 // Edge can present the preceding frame when seeking within a few ms of
 // a WebM frame boundary. Aim just inside its span, never across a split
 // or beyond the next PTS. Only read() can supply the eventual label.
 function seekPoint(stamp,hi){
  const i=lower(times,stamp-origin),part=parts.find(p=>p.start<=stamp&&stamp<p.end);
  if(!part||times[i]!==stamp-origin)return stamp;
  const until=Math.min(hi,part.end,i+1<times.length?origin+times[i+1]:Infinity);
  return stamp+Math.min(8,Math.max(0,until-stamp)/2)
 }
 return {read,release,first,seekPoint}
}
