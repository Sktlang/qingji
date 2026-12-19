import {notes,randomIndex,drawRefs,loadPicture,paintCard} from './postcard.mjs';

const $=id=>document.getElementById(id);
const show=(id,yes=true)=>{$(id).hidden=!yes};
const say=(id,value='')=>{$(id).textContent=value;show(id,!!value)};
const button=(title,onClick)=>{const b=document.createElement('button');b.type='button';b.textContent=title;b.onclick=onClick;return b};
const stamp=t=>new Date(t).toLocaleTimeString('zh-CN',{hour12:false});
function image(row){
 const img=document.createElement('img');img.alt='本机照片 '+stamp(row.stamp);img.src=row.image;img.draggable=false;return img
}
function inspectable(row){
 const b=button('',()=>{
  const view=document.createElement('dialog');
  view.className='artZoom';view.setAttribute('aria-label','检查将要发送的照片');
  view.append(image(row),button('返回确认页',()=>view.close()));
  view.onclose=()=>view.remove();document.body.append(view);view.showModal()
 });
 b.setAttribute('aria-label','放大查看 '+stamp(row.stamp)+' 的照片');b.append(image(row));return b
}
function clear(canvas){canvas.width=canvas.width}
export function installStudio({api,openDialog,credentials,wordModel}){
 const studio=$('studio'),picker=$('artPicker'),consent=$('artConsent');
 const canvas=$('adPrint'),input=$('postLine');
 const models={illustrate:'doubao-seedream-5-0-flash-260915',greeting:wordModel};
 const themeIcon={orbit:'◉',cloud:'☁',night:'☾',forest:'♧'};
 let scene=null,rev=0,pending=null,sending=false,busy=false,rendering=false,lastPaint=0;
 function current(obj){return scene===obj&&studio.open}
 function photos(){return scene.ids.map(id=>scene.photos.find(r=>r.id===id)).filter(Boolean)}
 function message(t=''){say('artMsg',t)}
 function error(t=''){say('artError',t)}
 function state(){
  const s=scene,locked=!s||busy||sending;
  for(const id of ['changeLine','aiLine','postLine','freeArt','viewCard','dropCard','badRefs','badCard','toDraft','keptManage'])$(id).disabled=locked;
  $('createArt').disabled=locked||!s.ids.length;
  $('randomRefs').disabled=locked||s.photos.length<2;
  $('manageRefs').disabled=locked||!s.photos.length;
  $('exportCard').disabled=locked||rendering||!s.painted;
  $('keepCard').disabled=locked||rendering||!s.painted||s.showing;
  $('keepCard').textContent=s?.showing?'已收藏':s?.card?'更新收藏':'收藏到日历';
  $('viewCard').textContent=s?.showing?'回到制作':'查看已收藏';
  show('viewCard',!!s?.card);show('dropCard',!!s?.card);
  for(const b of $('artThemes').children)b.disabled=locked;
  for(const b of $('chosenRefs').querySelectorAll('button'))b.disabled=locked;
  for(const b of picker.querySelectorAll('button'))b.disabled=locked;
  $('deleteAllRefs').disabled=locked||!s.photos.length;
  $('pickDone').disabled=locked;
  for(const b of studio.querySelectorAll('[data-dismiss]'))b.disabled=busy;
  if(!s)return;
  show('keptSummary',!!s.showing);show('artTools',!s.showing);
  show('keptManage',s.showing&&s.photos.length>0);
  $('keptPhotoInfo').textContent=s.photos.length?'当天还有 '+s.photos.length+' 张候选照片，删除照片不会删除这张明信片。':'这天没有保留候选照片。';
  $('artSource').textContent=(s.showing?'已收藏 · ':'')+((s.showing?s.card?.kind==='ai':!!s.art)?'AI 插画':s.showing?'本机作品':s.ids.length?'本机拼贴':'本机插画')
 }
 async function paint(){
  const s=scene,n=++lastPaint;
  if(!s)return;
  s.painted=false;rendering=true;state();
  clear(canvas);
  try{
   if(s.showing){
    const img=await loadPicture(s.card.image);
    if(!current(s)||n!==lastPaint)return;
    canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height)
   }else{
    const images=s.art?[]:await Promise.all(photos().map(r=>loadPicture(r.image)));
    const art=s.art?await loadPicture(s.art):null;
    if(!current(s)||n!==lastPaint)return;
    paintCard(canvas,{day:s.day,theme:s.theme,title:s.themes[s.theme].title,line:input.value,images,art,salt:s.salt})
   }
   s.painted=true
  }catch(e){if(current(s)&&n===lastPaint)error(e.message)}
  finally{if(current(s)&&n===lastPaint){rendering=false;state()}}
 }
 function changeText(){
  const pool=notes[scene.theme],prev=input.value;
  const choices=pool.filter(v=>v!==prev);
  input.value=choices[randomIndex(choices.length)];
  $('lineOrigin').textContent='本机寄语 · 可以直接改字'
 }
 function display(){
  const s=scene;
  $('shotTitle').textContent=s.photos.length?'已选 '+s.ids.length+' / '+s.photos.length+' 张':'这天还没有照片';
  const box=$('chosenRefs');box.replaceChildren();
  for(const row of photos()){
   const b=button('',()=>{
    if(!leaveAI())return;
    s.ids=s.ids.filter(id=>id!==row.id);edit()
   });
   b.title='从这次创作移除，不删除原图';
   b.setAttribute('aria-label','从本次选择移除 '+stamp(row.stamp)+' 的照片');
   const x=document.createElement('span');x.textContent='×';b.append(image(row),x);box.append(b)
  }
  $('shotInfo').textContent=!s.photos.length?'不必凑照片，也可以直接做卡片。想用自己的照片，下次开始前勾选“为「今日奇遇」留照片”。':
   !s.ids.length?'可以从下面的主题直接做卡片，或点“挑选或删除”选回照片。':
   '点 × 只移出这次选择。候选照片保留最近 7 天。';
  $('randomRefs').textContent=s.photos.length>3?'换一组':s.ids.length<s.photos.length?'重新抽取':'换顺序';
  show('randomRefs',s.photos.length>=2);show('manageRefs',!!s.photos.length);show('chosenRefs',!!s.ids.length);
  $('createArt').textContent=s.ids.length?'用这 '+s.ids.length+' 张照片生成 AI 插画':'选照片后可生成 AI 插画';
  $('freeArt').hidden=!s.art;
  for(const b of $('artThemes').children)b.setAttribute('aria-pressed',String(s.theme===b.dataset.key));
  state()
 }
 function leaveAI(){
  if(!scene?.art)return true;
  if(!scene.showing&&!confirm('更换主题或照片会放下当前 AI 插画，已收藏的作品不受影响。继续吗？'))return false;
  scene.art=null;return true
 }
 function edit(){
  scene.showing=false;message();error();display();paint()
 }
 $('changeLine').onclick=()=>{changeText();edit()};
 input.oninput=()=>{$('lineOrigin').textContent='自己写的 · 只在本机排版';scene.showing=false;message();error();paint()};
 $('freeArt').onclick=()=>{if(leaveAI())edit()};
 $('viewCard').onclick=()=>{scene.showing=!scene.showing;message();error();paint()};
 $('toDraft').onclick=()=>$('viewCard').click();
 $('randomRefs').onclick=()=>{
  if(!leaveAI())return;
  scene.ids=drawRefs(scene.photos,scene.ids);scene.salt++;edit()
 };
 function themes(){
  $('artThemes').replaceChildren();
  for(const [id,t] of Object.entries(scene.themes)){
   const b=button(t.title,()=>{
    if(id===scene.theme&&!scene.showing)return;
    if(!leaveAI())return;
    const reset=$('lineOrigin').textContent.includes('本机寄语');
    scene.theme=id;if(reset)changeText();edit()
   });
   const dot=document.createElement('i');dot.textContent=themeIcon[id];dot.setAttribute('aria-hidden','true');
   b.dataset.key=id;b.prepend(dot);$('artThemes').append(b)
  }
 }
 function fillPicker(){
  const all=$('allRefs');all.replaceChildren();
  for(const row of scene.photos){
   const cell=document.createElement('div'),active=scene.ids.includes(row.id);
   const choose=button('',()=>{
    if(!active&&scene.ids.length>=3){say('pickProblem','已选 3 张。先取消一张再换上这张。');return}
    if(!leaveAI())return;
    say('pickProblem');
    scene.ids=active?scene.ids.filter(x=>x!==row.id):[...scene.ids,row.id];
    fillPicker();edit()
   });
   choose.className='pickImage';choose.setAttribute('aria-pressed',String(active));
   const time=document.createElement('span');time.textContent=(active?'✓  ':'')+stamp(row.stamp);
   choose.append(image(row),time);
   const remove=button('删除',()=>erase('deletePhoto',row.id));
   remove.className='danger';remove.setAttribute('aria-label','删除 '+stamp(row.stamp)+' 的照片');
   cell.append(choose,remove);all.append(cell)
  }
  state()
 }
 $('manageRefs').onclick=()=>{say('pickProblem');fillPicker();openDialog('artPicker')};
 $('keptManage').onclick=()=>{say('pickProblem');fillPicker();openDialog('artPicker')};
 $('pickDone').onclick=()=>picker.close();
 picker.addEventListener('close',()=>{$('allRefs').replaceChildren();say('pickProblem')});
 async function erase(method,id){
  const s=scene;
  if(!s||busy||sending)return;
  const full=method==='clearPhotos',card=method==='deleteCard';
  if(!confirm(card?'删除这一天收藏的明信片？照片不受影响。':(full?'删除这一天的所有照片？':'删除这张本机照片？')+'已收藏的明信片和日记不受影响。'))return;
  busy=true;state();error();message();say('pickProblem');
  try{
   await api(method,{day:s.day,...(id?{id}:{confirmed:true})});
   if(!current(s))return;
   if(s.broken){busy=false;await open(s.day,true);return}
   if(card){s.card=null;s.showing=false}
   else{
    s.photos=full?[]:s.photos.filter(r=>r.id!==id);
    if(full||s.ids.includes(id)){s.ids=full?[]:s.ids.filter(x=>x!==id);s.art=null}
    if(picker.open){if(!s.photos.length)picker.close();else fillPicker()}
   }
   display();paint();message(card?'当天收藏已删除。':'已删除。已收藏的作品不受影响。')
  }catch(e){if(current(s))say(picker.open?'pickProblem':'artError',e.message)}
  finally{busy=false;state()}
 }
 $('dropCard').onclick=$('badCard').onclick=()=>erase('deleteCard');
 $('deleteAllRefs').onclick=$('badRefs').onclick=()=>erase('clearPhotos');
 $('keepCard').onclick=async()=>{
  const s=scene;
  if(!s?.painted||busy||rendering||s.showing||sending)return;
  if(s.card&&!confirm('用当前作品覆盖这一天的收藏？旧作将无法恢复。'))return;
  busy=true;state();error();
  try{
   const image=canvas.toDataURL('image/jpeg',.94),kind=s.art?'ai':'local';
   const {id}=await api('keepCard',{day:s.day,kind,image,replace:s.card?.id||'',approved:true});
   if(!current(s))return;
   s.card={image,id,kind};s.showing=true;
   message('已加密收藏到这一天。原照片过期后，明信片仍在。')
  }catch(e){error(e.message)}
  finally{busy=false;state()}
 };
 $('exportCard').onclick=()=>{
  if(!scene?.painted||busy||sending||rendering)return;
  if(!confirm('将当前明信片导出为普通图片，可能含人像。清空本机记录不会删除导出文件。继续吗？'))return;
  const a=document.createElement('a');a.href=canvas.toDataURL('image/jpeg',.95);
  a.download='今日奇遇-'+scene.day+'.jpg';a.click();
  message('已请求浏览器保存图片。请检查下载位置。')
 };
 function prompt(method){
  if(pending||sending||busy||!scene)return;
  const s=scene,drawing=method==='illustrate',rows=drawing?photos():[];
  if(drawing&&(!rows.length||rows.length>3))return;
  pending={method,day:s.day,theme:s.theme,ids:rows.map(r=>r.id),s};
  $('artSendWhat').textContent=drawing?'只发送下面 '+rows.length+' 张照片和画面提示词':'只发送主题和写作指令';
  $('sendRefs').replaceChildren(...rows.map(inspectable));show('sendRefs',drawing);
  $('artSendNote').textContent=drawing?'点图放大，逐张确认不含他人或私密信息。不会发送录音、日记、症状标签、次数、寄语或日期。':'不发送任何照片、录音、日记、原寄语、日期或症状数据。生成后可以直接改字。';
  $('promptBox').open=!drawing;
  $('artPrompt').textContent=s.themes[s.theme][drawing?'prompt':'greeting'];
  $('artHost').textContent='https://ark.cn-beijing.volces.com/api/v3/'+(drawing?'images/generations':'chat/completions');
  $('modelType').textContent=(drawing?'生图':'寄语')+'模型 ID 或已开通的接入点';
  $('artModel').value=models[method];$('artKey').value='';
  if(drawing)$('artModel').setAttribute('list','artModels');else $('artModel').removeAttribute('list');
  show('useLocalKey',!!credentials());$('reuseKey').checked=false;$('artKey').disabled=false;
  $('artWarning').textContent='本次请求可能计费，发送后无法撤回。服务商可能按其政策保留内容。'+(drawing?'图片可能与本人有差异。':'');
  say('artFailure');say('artTransmit');show('sendArt');$('sendArt').textContent=drawing?'确认发送并生成 1 张':'确认请求 1 句';
  $('noArt').textContent='留在本机';openDialog('artConsent');$('noArt').focus()
 }
 $('createArt').onclick=()=>prompt('illustrate');
 $('aiLine').onclick=()=>prompt('greeting');
 $('reuseKey').onchange=()=>{$('artKey').value='';$('artKey').disabled=$('reuseKey').checked};
 consent.addEventListener('close',()=>{
  $('sendRefs').replaceChildren();$('artKey').value='';$('artModel').value='';$('reuseKey').checked=false;
  pending=null;say('artTransmit')
 });
 consent.addEventListener('cancel',e=>{if(sending)e.preventDefault()});
 $('sendArt').onclick=async()=>{
  const p=pending;
  if(!p||!current(p.s)||sending||!consent.open)return;
  const model=$('artModel').value.trim(),key=$('reuseKey').checked?credentials():$('artKey').value.trim();
  if(!key||!model){say('artFailure','请填写模型 ID 和本次使用的方舟密钥。没有发送。');return}
  const drawing=p.method==='illustrate';
  const data={approved:true,requestId:crypto.randomUUID(),model,key,theme:p.theme};
  if(drawing){data.day=p.day;data.ids=p.ids}
  pending=null;sending=true;state();models[p.method]=model;
  for(const b of consent.querySelectorAll('input,button'))b.disabled=true;
  $('artKey').value='';say('artFailure');say('artTransmit',drawing?'正在绘制。请保持窗口打开，不会自动重发。':'正在写一张短笺…');
  try{
   const response=await api(p.method,data);
   if(!current(p.s)||!consent.open)return;
   if(drawing){await loadPicture(response.image);p.s.art=response.image}
   else{input.value=response.line;$('lineOrigin').textContent='AI 寄语 · 确认喜欢后再收藏，可以自己改字'}
   consent.close();edit();message(drawing?'插画已生成。喜欢的话，点“收藏到日历”。':'寄语已写好。可以直接编辑，也可以换成本机短句。')
  }catch(e){say('artFailure',e.message);say('artTransmit');show('sendArt',false);$('noArt').textContent='返回制作'}
  finally{
   sending=false;state();
   for(const b of consent.querySelectorAll('input,button'))b.disabled=false;
   $('artKey').value=''
  }
 };
 for(const d of [studio,picker])d.addEventListener('cancel',e=>{if(busy||sending)e.preventDefault()});
 function purge(){
  ++rev;++lastPaint;scene=null;pending=null;rendering=false;busy=false;
  for(const id of ['allRefs','chosenRefs','sendRefs','artThemes'])$(id).replaceChildren();
  input.value=$('artKey').value='';clear(canvas);message();error();
  show('artLayout',false);show('badDay',false);state()
 }
 studio.addEventListener('close',purge);
 window.addEventListener('pagehide',purge);
 async function open(day,reload=false){
  purge();const version=rev;
  $('artDay').textContent=day;show('artLoading');
  if(!reload)openDialog('studio');
  try{
   const data=await api('dayPhotos',{day});
   if(version!==rev||!studio.open)return;
   const keys=Object.keys(data.themes);
   scene={...data,day,ids:drawRefs(data.photos),theme:keys[randomIndex(keys.length)],salt:0,art:null,showing:!!data.card,painted:false};
   show('artLoading',false);show('artLayout');themes();changeText();display();paint()
  }catch(e){
   if(version!==rev||!studio.open)return;
   scene={day,broken:true,photos:[],ids:[]};show('artLoading',false);show('badDay');error(e.message);state()
  }
 }
 return day=>open(day)
}
