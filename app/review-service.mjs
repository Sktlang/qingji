// A single in-memory editor. Configuring a service never grants a queue permit.
// Credentials are sent to the loopback gateway only after a confirmation.
const $=id=>document.getElementById(id);
const ark='https://ark.cn-beijing.volces.com/api/v3';
const protocols={responses:['Responses','/responses'],chat:['Chat Completions','/chat/completions'],images:['Images · Seedream','/images/generations']};
const purposes={
 image:{name:'画面复核',formats:['responses','chat'],placeholder:'填写支持多张图片的模型 ID',
  scope:'单次查看 1 至 3 张图片。双路标定另行授权后，发送 32 帧拼图和动作前对照图，不发原声。'},
 audio:{name:'声音复核',formats:['chat'],placeholder:'需支持 input_audio 和 WAV',
  scope:'只在逐次确认时发送你预览的原声，最长 2 秒，可能包含人声。双路标定不会调用声音模型。'},
 greeting:{name:'明信片寄语',formats:['chat','responses'],placeholder:'填写文字模型 ID',
  scope:'每次确认后只发主题与写作指令。你的日记、照片和手写寄语都留在本机。'},
 illustrate:{name:'明信片插画',formats:['images'],placeholder:'需兼容 Seedream 参考图生图格式',
  scope:'每次确认后发 1 至 3 张所选照片和画面提示词。服务需支持 Seedream 参考图格式和 b64_json 返回。'}
};
const ids=Object.keys(purposes);
const blank=()=>({provider:'custom',base:'',key:''});
const initial=()=>({
 shared:blank(),
 tasks:Object.fromEntries(ids.map(id=>[id,{model:'',protocol:purposes[id].formats[0],own:null}]))
});
const connection=(state,id)=>state.tasks[id].own||state.shared;
const settingsFor=(state,id)=>{
 const {model,protocol}=state.tasks[id];
 return {...connection(state,id),model,protocol}
};
export const endpointFor=s=>s.base.replace(/\/+$/,'')+protocols[s.protocol][1];
export function validBase(base){
 if(!/^https:\/\/[A-Za-z0-9.-]+(?::443)?(?:\/[A-Za-z0-9._~-]+)*\/?$/.test(base)||base.includes('..')||/\/\.(\/|$)/.test(base)||base.length>260)return false;
 const host=base.slice(8).split(/[/:]/)[0].split('.');
 return host.length>1&&!/^[0-9]+$/.test(host.at(-1))&&host.every(s=>/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/.test(s))
}
function problem(s,required=true){
 if(!s.base&&(required||s.key))return ['base','请先填写要使用的 API 地址。'];
 if(s.base&&!validBase(s.base))return ['base','请填写公网 HTTPS 基础地址，可含版本路径，不含参数或密码。'];
 if(Object.values(protocols).some(([,suffix])=>s.base.endsWith(suffix)))return ['base','请填写基础地址或与这项用途匹配的完整接口地址。'];
 if(required&&!s.key)return ['key','请填写此服务的 API Key。'];
 if(s.key&&!/^[\x21-\x7e]{1,2048}$/.test(s.key))return ['key','请检查 API Key，不能含空格或非英文符号。'];
 if(required&&!s.model)return ['reviewModel','请填写此用途的模型 ID。'];
 if(s.model&&(!/^[A-Za-z0-9][A-Za-z0-9_.:/@+~-]{0,149}$/.test(s.model)||s.model.includes('://')))return ['reviewModel','请检查模型 ID，不要填入网址。'];
 return null
}
function visual(state){
 const {base,protocol,model,key}=settingsFor(state,'image');
 return {base,protocol,model,key}
}
const probeNote='只发两张随机纯色图，可能计费。';
export function installOnline({api,openDialog,loadLocal,applyLocal,toast,windowPrefs}){
 const dialog=$('prefs'),body=dialog.querySelector('.dialogBody'),provider=$('provider'),base=$('base'),key=$('key');
 const model=$('reviewModel'),protocol=$('reviewProtocol'),independent=$('aiIndependent');
 const picks=[...$('aiUses').querySelectorAll('button')];
 let saved=initial(),draft=null,purpose='image',follow=null,revision=0;
 let queue='',refreshQueue=()=>{},stopQueue,probing=false,saving=false;
 const ready=id=>!problem(settingsFor(saved,id));
 const active=()=>connection(draft,purpose);
 const alert=(value='')=>{$('settingsError').textContent=value;$('settingsError').hidden=!value};
 const note=(text=probeNote,ok=false)=>{
  $('probeStatus').textContent=text;$('probeStatus').classList.toggle('passed',ok)
 };
 function permissions(){
  if(!draft)return;
  const locked=!!queue,shared=!draft.tasks[purpose].own;
  $('aiState').textContent=({opening:'正在开启画面复核',running:'双路标定正在自动发送画面',stopping:'正在停止发送',retry:'已暂停排队，停止授权尚未确认'})[queue]||'双路标定未开启';
  $('aiNote').textContent=locked?'更改共用服务前请先停止发送。已发出的请求仍可能完成。':'应用设置不会上传内容。自动复核需另行开启，单次请求需逐次确认。';
  $('aiStop').hidden=!locked;
  $('aiStop').textContent=queue==='retry'?'重试停止':'停止发送';
  $('aiStop').disabled=['opening','stopping'].includes(queue);
  $('reviewFields').disabled=probing||locked&&purpose==='image';
  for(const field of [base,key,provider])field.disabled=locked&&shared;
  $('forgetKey').disabled=locked&&shared||!active().key;
  $('reviewProbe').disabled=probing||locked;
  $('apply').disabled=probing||saving;
  for(const b of picks)b.disabled=probing;
  independent.disabled=probing;
  $('prefsLocal').disabled=probing;
  $('prefsWindow').disabled=probing
 }
 function status(){
  const target=active();
  const total=picks.filter(b=>{
   const id=b.dataset.purpose,s=settingsFor(draft,id),complete=!problem(s);
   b.dataset.ready=String(complete);
   b.querySelector('small').textContent=(draft.tasks[id].own?'独立':'共用')+' · '+(complete?'已填写':!s.base?'待配置':!s.key?'缺密钥':!s.model?'缺模型':'待检查');
   return complete
  }).length;
  $('aiSummary').textContent=total?'已填写 '+total+' / 4 项':'联网可选';
  $('prefsNote').textContent='仅本次运行有效，彻底退出后清除。';
  key.placeholder=target.key?'已填写，输入可替换':'仅本次运行使用';
  const s=settingsFor(draft,purpose);
  const full=Object.entries(protocols).find(([,f])=>s.base.endsWith(f[1]));
  $('apiPath').textContent=!validBase(s.base)?'公网 HTTPS 基础地址，含版本路径。换地址会清空密钥。':
    full&&!purposes[purpose].formats.includes(full[0])?'接口与本用途不匹配，请检查地址。':'请求地址　'+(full?s.base:endpointFor(s));
  $('aiShared').textContent=(draft.tasks[purpose].own?'此地址和密钥仅用于'+purposes[purpose].name+'。':'共用地址与密钥适用于'+ids.filter(id=>!draft.tasks[id].own).map(id=>purposes[id].name).join('、')+'。')+' 更换地址会清空对应密钥。';
  permissions()
 }
 function select(id){
  purpose=id;
  const use=purposes[id],t=draft.tasks[id],c=active();
  alert();note();
  for(const b of picks)b.setAttribute('aria-pressed',String(id===b.dataset.purpose));
  $('aiUse').textContent=use.name;
  $('aiScope').textContent=use.scope;
  $('scopeRow').hidden=id==='image';independent.checked=!!t.own;
  $('providerName').textContent=t.own?'独立服务':'共用服务';
  provider.value=c.provider;base.value=c.base;base.readOnly=c.provider==='ark';key.value='';
  protocol.replaceChildren(...use.formats.map(f=>new Option(protocols[f][0],f)));
  protocol.value=t.protocol;protocol.disabled=use.formats.length===1;
  model.value=t.model;model.placeholder=use.placeholder;
  $('modelLabel').textContent=use.name+' · 模型 ID';
  if(id==='illustrate'&&c.provider==='ark')model.setAttribute('list','artModels');else model.removeAttribute('list');
  $('aiProbe').hidden=id!=='image';
  status()
 }
 const panes={local:'prefsLocal',online:'prefsOnline',window:'prefsWindow'};
 const notes={local:'识别设置从下一次开始生效。',online:'仅本次运行有效，彻底退出后清除。',window:'关闭方式立即生效，重启后仍会保留。'};
 function switchPane(pane){
  for(const [name,id] of Object.entries(panes)){
   $(name+'Tools').hidden=name!==pane;
   $(id).setAttribute('aria-pressed',String(name===pane))
  }
  $('prefsNote').textContent=notes[pane];
  if(pane!=='online')key.value='';
  body.scrollTop=0;alert()
 }
 function edit(id='',after=null,pane=id?'online':'local'){
  if(dialog.open)return;
  loadLocal();windowPrefs.reset();draft=structuredClone(saved);follow=after?{id,after}:null;
  select(id||'image');switchPane(pane);
  openDialog('prefs');
  $(panes[pane]).focus({preventScroll:true})
 }
 function clearEditor(){
  key.value='';base.value='';model.value='';$('apiPath').textContent='';
  draft=null;follow=null
 }
 for(const [pane,id] of Object.entries(panes))$(id).onclick=()=>switchPane(pane);
 $('settings').onclick=()=>edit();
 $('trayPreferences').onclick=()=>edit('',null,'window');
 $('reviewSettings').onclick=()=>edit('image');
 for(const b of picks)b.onclick=()=>{select(b.dataset.purpose);body.scrollTop=0};
 $('aiStop').onclick=()=>stopQueue?.();
 function preset(id){
  const task=draft.tasks[id],isArk=connection(draft,id).provider==='ark';
  task.protocol=isArk&&id==='image'?'chat':purposes[id].formats[0];
  task.model=!isArk?'':id==='illustrate'?'doubao-seedream-5-0-flash-260915':'doubao-seed-2-2-turbo-261215'
 }
 independent.onchange=()=>{
  draft.tasks[purpose].own=independent.checked?blank():null;
  preset(purpose);select(purpose)
 };
 provider.onchange=()=>{
  const c=active();
  Object.assign(c,{provider:provider.value,base:provider.value==='ark'?ark:'',key:''});
  for(const id of ids)if(connection(draft,id)===c)preset(id);
  select(purpose)
 };
 function change(){alert();note();status()}
 base.oninput=()=>{
  const c=active();
  if(c.base!==base.value.trim()){
   c.base=base.value.trim();c.key=key.value=''
  }
  change()
 };
 // Pasted full URLs are normalized once. The destination is then derived
 // from that base and each purpose's explicitly supported wire format.
 base.onchange=()=>{
  const c=active();
  if(!validBase(c.base))return;
  c.base=c.base.replace(/\/$/,'');
  for(const [id,[,suffix]] of Object.entries(protocols)){
   if(!c.base.endsWith(suffix))continue;
   if(!purposes[purpose].formats.includes(id))break;
   c.base=c.base.slice(0,-suffix.length);
   draft.tasks[purpose].protocol=protocol.value=id;
   break
  }
  base.value=c.base;change()
 };
 key.oninput=()=>{active().key=key.value.trim();change()};
 model.oninput=()=>{draft.tasks[purpose].model=model.value.trim();change()};
 protocol.onchange=()=>{draft.tasks[purpose].protocol=protocol.value;change()};
 $('forgetKey').onclick=()=>{
  const c=active(),prior=draft.tasks[purpose].own?saved.tasks[purpose].own:saved.shared;
  if(prior?.base===c.base&&prior.key){
   prior.key='';revision++;refreshQueue()
  }
  c.key=key.value='';change();key.focus();
  $('prefsNote').textContent='已清除该服务的密钥。取消设置也不会恢复。'
 };
 $('reviewProbe').onclick=async()=>{
  if(probing||queue||purpose!=='image')return;
  const config=visual(draft),error=problem(config);
  if(error){note(error[1]);$(error[0]).focus();return}
  if(!confirm('用 '+config.model+' 测试两张随机纯色图？\n'+endpointFor(config)+'\n不发送个人内容，可能产生费用。'))return;
  const owner=draft;
  probing=true;permissions();refreshQueue();note('正在核对两张图的颜色顺序…');
  try{
   const r=await api('dualProbe',{service:config,approved:true});
   if(draft!==owner)return;
   if(r.status==='done')note('双图识别测试通过，未发送录像。',true);
   else note(({key:'密钥无效或模型未开通。',quota:'接口繁忙或额度不足。',vision:'颜色顺序有误，请检查多图支持。',format:'请核对接口格式和模型。'})[r.reason]||'连接失败，请核对地址与服务状态。')
  }catch{if(draft===owner)note('未通过测试，请核对地址、接口格式和模型权限。')}
  finally{probing=false;permissions();refreshQueue()}
 };
 dialog.addEventListener('close',()=>{if(!dialog.open)clearEditor()});
 dialog.addEventListener('cancel',e=>{if(saving)e.preventDefault()});
 $('apply').onclick=async()=>{
  if(!draft||probing||saving)return;
  for(const id of ids){
   const error=problem(settingsFor(draft,id),id===follow?.id);
   if(error){
    switchPane('online');select(id);alert(error[1]);$(error[0]).focus();return
   }
  }
  if(windowPrefs.changed()){
   const pending=value=>{
    saving=value;
    dialog.querySelector('.prefsNav').inert=body.inert=value;
    for(const b of dialog.querySelectorAll('[data-dismiss]'))b.disabled=value;
    $('apply').disabled=value;
    $('apply').textContent=value?'正在保存…':'应用设置'
   };
   pending(true);alert();
   try{await windowPrefs.save()}
   catch(e){switchPane('window');alert(e.message);return}
   finally{pending(false)}
   if(!draft||!dialog.open)return
  }
  const resume=follow?.after;
  saved=draft;revision++;clearEditor();applyLocal();refreshQueue();dialog.close();
  if(resume)resume();
  else toast('本次设置已更新')
 };
 function read(id){
  if(!ready(id))return null;
  const s=settingsFor(saved,id);
  return {revision,config:Object.freeze(s),endpoint:endpointFor(s),description:protocols[s.protocol][0]+' · '+s.model}
 }
 function bindQueue(changed,stop){
  refreshQueue=changed;stopQueue=stop;
  return {
   name:()=>saved.tasks.image.model||'画面复核',
   address:()=>endpointFor(visual(saved)),
   service:()=>visual(saved),
   check:()=>problem(visual(saved))?.[1]||'',
   testing:()=>probing,
   edit:()=>edit('image'),
   state(value){
    if(queue!==value){queue=value;permissions()}
    const r=read('image');
    const label=r?r.description+'　'+r.endpoint:'画面复核 · 未配置';
    if($('reviewName').textContent!==label)$('reviewName').textContent=label
   }
  }
 }
 return {edit,read,bindQueue,current:r=>!!r&&r.revision===revision,
  expired(){follow=null},
  clear(){saved=initial();revision++;clearEditor()}
 }
}
