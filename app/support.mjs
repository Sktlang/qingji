// The trial is scored against the user's experience, not against the
// occurrence of a movement after the intervention.
import {drawSkiff} from './cue-art.mjs';
const $=id=>document.getElementById(id);
const text=(id,value)=>$(id).textContent=value;
const fmt=t=>new Date(t).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
const pct=x=>x==null?'—':(100*x).toFixed(1).replace(/\.0$/,'')+'%';
const label=g=>(g.trial?'试用':'正式 v'+g.version)+' · '+g.model.slice(0,6);
const names={useful:'及时且有帮助，事前感受未说明',helped:'有预感，及时且有帮助',noticed:'提醒后才注意到，及时且有帮助',timely:'有预感，及时，帮助未定',noHelp:'有预感，及时但没帮助',late:'提醒晚了',noUrge:'没预感，不需要这次提醒',bothered:'被打扰了',unsure:'说不清'};
const results={none:'后来没抽',lighter:'后来减轻了',same:'跟平常一样',happened:'后来仍然抽了',unsure:'说不清'};
const adjustments={yes:'做了调整',no:'没有调整',unsure:'说不清'};
const channels={main:'主窗口',mini:'小窗',desktop:'桌面',audio:'提示音'};
const unresolved=p=>!p.answer||p.answer==='unsure'||p.answer==='timely';
export function smallRate(a,b,limit){
 return b?(b<limit?a+' / '+b:pct(a/b)):'—'
}
// No outcome count can change a usefulness score or a training label.
export function afterAdjustment(history,version){
 const a=history.filter(r=>!r.calm&&r.model===version&&r.adjusted==='yes');
 const n=key=>a.filter(r=>r.outcome===key).length;
 const none=n('none'),lighter=n('lighter'),other=n('same')+n('happened');
 return {total:a.length,none,lighter,other,unknown:a.length-none-lighter-other}
}
function make(tag,value='',cls=''){
 const el=document.createElement(tag);
 el.textContent=value;
 if(cls)el.className=cls;
 return el
}
function button(value,action){
 const b=make('button',value);b.type='button';b.onclick=action;return b
}

export function prioritize(data){
 const lists=[[],[],[]],seen=new Set();
 function add(index,route,r,at){
  if(r.active||seen.has(r.key))return;
  seen.add(r.key);lists[index].push({route,key:r.key,at,id:r.id})
 }
 for(const r of data.queue||[]){
  if(['yes','human'].includes(r.review)&&r.anchor==null&&r.correct?.some(k=>!['shriek','otherSound','cough','sniff','throat'].includes(k)))add(0,'clips',r,r.stamp);
  else if(!r.review&&r.cloud?.anchor!=null)add(1,'clips',r,r.cloud.anchor);
  else if(!r.review&&r.cloud?.verdict==='ordinary')add(2,'clips',r,r.stamp)
 }
 for(const r of data.longs||[]){
  const e=r.items.find(e=>e.kind==='largeFace');
  if(!e)continue;
  if(e.human==='possible'&&e.humanAnchor==null)add(0,'long',r,e.start);
  else if(!e.human&&e.cloud?.anchor!=null)add(1,'long',r,e.cloud.anchor);
  else if(!e.human&&(e.cloud?.verdict==='ordinary'||e.local==='ordinary'||e.base==='ordinary'))add(2,'long',r,e.start)
 }
 // Interleave recordings, so the first few reviews do not all come from
 // one long take. Never turn the model's suggestion into a human label.
 return lists.map(list=>{
  const sessions=new Map();
  for(const p of list.sort((a,b)=>a.at-b.at)){
   if(!sessions.has(p.id))sessions.set(p.id,[]);
   sessions.get(p.id).push(p)
  }
  return [...sessions.values()].flatMap(s=>s.map((p,i)=>({...p,i}))).sort((a,b)=>a.i-b.i||a.at-b.at)
 })
}

export function installSupport({api,error,refresh,changed,stopTrial,run,jump}){
 let state=null,active='',page=0,filter='pending',saving=false,dirty=false,resultKey='',attempt=0;
 let tasks=[[],[],[]],offsets=[0,0,0],source='';
 const host=$('paneSupport');
 const art=host.querySelector('.skyArt'),skiff=make('canvas');
 skiff.width=400;skiff.height=304;art.append(skiff);drawSkiff(skiff,.27,true);
 function meter(title,value,info,progress){
  const box=make('div'),track=make('span','','supportGauge'),bar=make('i');
  if(progress!=null)bar.style.width=Math.min(100,Math.max(0,progress*100))+'%';
  track.append(bar);track.setAttribute('aria-hidden','true');
  box.append(make('span',title),make('strong',value),track,make('small',info));
  return box
 }
 function score(){
  const p=state.support,goal=p.goal,g=p.groups.find(g=>g.model===active);
  const selected=g?.status||'collecting',n=g?.delivered||0,days=g?.sessions||0;
  const time=g?.milliseconds||0,h=time/3600000,taps=g?.taps||0;
  const past=!!active&&active!==p.chosen;
  text('supportStatus',(past?'历史记录':g?.trial?'试用记录':p.primary?'个人模型':'个人试用')+'  /  '+(g?.utilityMet?'帮助达到试用目标':selected==='improve'?'帮助未达试用目标':'积累反馈'));
  text('supportHeading',g?.utilityMet&&selected!=='useful'?'提醒有帮助，漏提醒另看':({collecting:n?'记下当时有没有帮到你':'在你来得及调整时提醒',check:'这些提醒有帮助，还需核对漏提醒',improve:'看看哪些提醒需要调整',useful:'这版提醒达到了试用目标'})[selected]);
  const clear=g?.decisive||0;
  text('supportSummary',n?'送达 '+n+' 次，其中 '+clear+' 次有明确反馈，'+g.helped+' 次及时且有帮助。后续有没有抽动不改分。':'只要你来得及调整、觉得有帮助，这次就算有效。记不清事前的感受，可以直接选「及时帮我调整了」。');
  text('supportDuration',days+' 场已结束 · 可提醒约 '+(time<60000?Math.floor(time/1000)+' 秒':h<1?Math.floor(time/60000)+' 分钟':h.toFixed(1)+' 小时'));
  const after=afterAdjustment(p.history,active);
  $('supportOutcomes').hidden=!after.total;
  text('supportOutcomes','你记录了 '+after.total+' 次调整，其中 '+after.none+' 次后来没抽，'+after.lighter+' 次减轻，'+after.other+' 次照常或仍然抽了，'+after.unknown+' 次结果未定。这些是你的观察，不改变评分。');
  const burden=g?.botherPerHour;
  $('supportMeters').replaceChildren(
   meter('及时且有帮助',smallRate(g?.helped,clear,goal.answers),clear?(clear<goal.answers?'还需 '+(goal.answers-clear)+' 条明确反馈':g.helped+' / '+clear+' 条明确反馈'):'等待明确反馈',clear>=goal.answers?g?.helpful:null),
   meter('明确反馈覆盖',smallRate(clear,n,goal.answers),n?(n<goal.answers?'明确反馈 / 送达次数':clear+' / '+n+' 次已送达'):'还没有送达记录',n>=goal.answers?g?.coverage:null),
   meter('每小时被打扰',burden==null||h<.5?'—':burden.toFixed(1)+' 次',g?(g.disturbed+' 次明确打扰'+(h<.5?'，未满半小时':'')):'目标每小时 ≤ '+goal.botherPerHour+' 次',null),
   meter('按键前收到提醒',smallRate(g?.linked,taps,goal.taps),taps?(taps<goal.taps?'还需 '+(goal.taps-taps)+' 次主动预感':g.linked+' / '+taps+' 次，'+g.unlinked+' 次未匹配'):'单独参考，不影响帮助评分',taps>=goal.taps?g?.tapCoverage:null)
  );
  const checks=[
   ['sessions',(g?.answeredSessions||0)+' / '+goal.sessions+' 场有明确反馈'],['time',h.toFixed(2)+' / '+goal.hours+' 小时'],
   ['answers',clear+' / '+goal.answers+' 条明确反馈'],['coverage','反馈覆盖 ≥ '+pct(goal.coverage)],
   ['helpful','及时有帮助 ≥ '+pct(goal.helpful)],['bother','每小时打扰 ≤ '+goal.botherPerHour+' 次'],
   ['taps',taps+' / '+goal.taps+' 次主动预感'],['linked','标记前覆盖 ≥ '+pct(goal.tapCoverage)]
  ];
  const criteria=$('supportCriteria');
  const chip=([k,s])=>make('span',(g?.goals[k]?'✓  ':'○  ')+s,g?.goals[k]?'passed':'');
  criteria.replaceChildren(make('b','帮助是否达标 · 同一版本，场次结束后统计'),...checks.slice(0,6).map(chip),
   make('b','单独排查漏提醒 · 不影响帮助评分'),...checks.slice(6).map(chip));
  const noResponse=g?.unanswered||0,maybe=(g?.counts.unsure||0)+(g?.counts.timely||0);
  if(n)$('supportCriteria').append(make('p',noResponse+' 次未回复，'+maybe+' 次还说不清，'+g.counts.late+' 次偏晚，'+g.counts.noHelp+' 次及时但没帮助，'+g.counts.noUrge+' 次没预感且不需要提醒。'),
   make('p','所有送达中有 '+g.helped+' / '+n+' 次确认有帮助。其中 '+g.counts.helped+' 次事前已有预感，'+g.counts.noticed+' 次经提醒才注意到，'+g.counts.useful+' 次没有说明事前感受。后两类不用于训练预感。'+
     (g.promptedTaps?'紧随这两类提醒的 '+g.promptedTaps+' 次预感标记已另列，不参与漏提醒统计。':'')))
  const sessions=$('supportSessionList');
  sessions.hidden=!g?.bySession?.length;
  const list=sessions.querySelector('ol');
  list.replaceChildren();
  for(const s of g?.bySession||[]){
   const time=s.milliseconds<60000?'不足 1 分钟':(s.milliseconds/60000).toFixed(1)+' 分钟';
   list.append(make('li',fmt(s.at)+' · '+time+' · 送达 '+s.delivered+' 次 · '+(s.decisive?
    '及时有帮助 '+s.helped+' / '+s.decisive+' 条明确反馈':'没有明确反馈')+' · 打扰 '+s.disturbed+' 次'))
  }
 }
 function entry(p){
  const row=make('details','','supportEntry');
  const head=make('summary');
  head.append(make('time',fmt(p.at)),make('b',p.calm?'此刻平稳':names[p.answer]||'还没反馈'),
   make('span',p.calm?'对照':[(channels[p.channel]||''),adjustments[p.adjusted],results[p.outcome],p.disturbed&&p.answer!=='bothered'?'有打扰':''].filter(Boolean).join(' · ')));
  row.append(head);
  if(p.calm){
   row.append(button('撤销这条平稳标记',()=>save('supportRemoveCalm',{id:p.id,key:p.key},'已撤销平稳标记。')));
   return row
  }
  const edit=make('div','','supportForm');
  const values={};
  function field(k,label,options){
   const el=make('label',label),sel=make('select');
   sel.name=k;sel.add(new Option('暂不确定',''));
   for(const [v,title] of Object.entries(options))sel.add(new Option(title,v));
   sel.value=p[k]||'';sel.onchange=()=>{dirty=true};el.append(sel);edit.append(el);values[k]=sel
  }
  field('answer','收到提醒时',names);
  field('adjusted','我有没有调整',adjustments);
  field('outcome','后来怎么样',results);
  const disturbed=make('input'),burden=make('label','','supportBother');
  disturbed.type='checkbox';disturbed.name='disturbed';disturbed.checked=!!p.disturbed&&p.answer!=='bothered';
  disturbed.onchange=()=>{dirty=true};
  burden.append(disturbed,make('span','这次也打扰到了我（可以和有帮助一起选）'));edit.append(burden);
  function submit(wipe){
   const payload={id:p.id,key:p.key,revision:p.revision};
   for(const k of Object.keys(values))payload[k]=wipe?null:values[k].value||null;
   payload.disturbed=!wipe&&disturbed.checked;
   return save('supportReview',payload,wipe?'已撤销反馈，送达记录保留。':'反馈已更新。后续有没有抽动不改变这次评分。')
  }
  const controls=make('div','','supportFormActions');
  const ok=button('保存反馈',()=>submit(false));ok.className='primary';
  controls.append(ok,button('撤销反馈',()=>submit(true)));
  edit.append(controls);row.append(edit);
  return row
 }
 async function save(method,payload,message){
  if(saving)return;
  saving=true;$('supportJournal').inert=true;error();
  try{
   await api(method,payload);dirty=false;
   text('supportSaved',message);
   await refresh();changed()
  }catch(e){error('记录没有更新。请重新打开本页核对。'+e.message)}
  finally{saving=false;$('supportJournal').inert=false}
 }
 function journal(){
  const rows=state.support.history.filter(p=>p.calm||p.model===active);
  $('supportJournal').hidden=!rows.length;
  const count=rows.filter(p=>!p.calm&&unresolved(p)).length;
  if(!rows.some(p=>!p.calm)&&rows.length&&filter==='pending'){
   filter='calm';$('supportFilter').value=filter
  }else if(filter==='calm'&&count&&!dirty&&page===0&&$('supportHistory').childElementCount===0){
   filter='pending';$('supportFilter').value=filter
  }
  const visible=rows.filter(p=>filter==='calm'?p.calm:!p.calm&&(filter==='all'||unresolved(p)));
  const pages=Math.ceil(visible.length/5);
  page=Math.min(page,Math.max(0,pages-1));
  text('supportCount',count+' 条待补记');
  $('supportHistory').replaceChildren(...visible.slice(page*5,page*5+5).map(entry));
  if(!visible.length)$('supportHistory').append(make('p',filter==='pending'?'没有待补的反馈。可以切到「全部提醒」改判。':'没有这类记录。','fine'));
  $('supportPage').parentElement.hidden=pages<2;
  text('supportPage',(page+1)+' / '+pages);
  $('supportPrev').disabled=!page;$('supportNext').disabled=page+1>=pages
 }
 function practice(){
  const s=state.support,f=state.fusion;
  const last=f.journal.find(r=>r.byLabel?.opportunity);
  const timing=last?.byLabel.opportunity.result;
  text('supportEvidenceResult',timing?'最近第 '+last.number+' 轮 · 匹配 '+timing.hits+' / '+timing.pos+' 次主动预感，平稳时触发 '+timing.fp+' / '+timing.neg+' 次':'还没有独立场次的预感验证结果');
  text('supportEvidenceStats',timing?
    ((timing.medianMs!=null?'比按键早 '+(timing.medianMs/1000).toFixed(2)+' 秒（中位数）。':'')+
     '另有 '+timing.unverified+' 次触发未核实。'+(last.promptReady?'这一轮通过离线提醒检查。':'这一轮没有获得自动提醒资格。')+
     (timing.eligibleMs!=null?'有效输入约 '+(timing.eligibleMs/60000).toFixed(1)+' 分钟。':'')+'单轮结果不能证明以后都准。') :
    '先在至少两场积累有预感和平稳各 4 例，再在后续新场中分别主动标记至少 2 例。提醒后的回答可以帮助训练，不能给模型自己的提醒打验证分。');
  const [pos,neg,sessions]=f.totals.opportunity||[0,0,0];
  const [a,b,n]=f.fit.opportunity||[0,0,0],r=f.hold.opportunity||[0,0,0];
  const hold=a>=4&&b>=4&&n>=2;
  const pending=Object.values(s.omitted||{}).reduce((a,b)=>a+b,0);
  $('supportSamples').replaceChildren(...[[pos,'有预感'],[neg,'无预感'],[sessions,'可训练场次']].map(([count,k])=>{
   const x=make('span');x.append(make('b',count+' '),k);return x
  }));
  const need=hold?r:[a,b,n],min=hold?2:4;
  const missing=[need[0]<min?(min-need[0])+' 个预感':'',need[1]<min?(min-need[1])+' 个平稳':'',need[2]<(hold?1:2)?((hold?1:2)-need[2])+' 场录像':''].filter(Boolean);
  const skipped=s.omitted?.reset||0;
  const extra=(pending>skipped?'另有 '+(pending-skipped)+' 条尚未入训，可能尚未封存、时间重叠或输入不足。':'')+
   (skipped?'清空训练前的 '+skipped+' 条标记缺少完整提醒记录，仅供回看。':'');
  text('supportMissing',(f.enabled.includes('opportunity')?(s.primary?'提醒时机已通过离线验证。':'已完成一次离线比较，自动提醒仍需验证。'):f.ready.includes('opportunity')?'可以开始独立验证。':missing.length?(hold?'另留新场次验证，还需':'正式训练还需')+missing.join('、')+'。':'等待全部已启用输出满足验证条件。')+extra);
  const opt=s.opted,trial=$('supportTry');
  trial.hidden=!s.candidate&&!opt;
  trial.disabled=!state.use&&!opt;
  trial.textContent=opt?'结束试用，恢复迭代':'试用候选提醒';
  trial.setAttribute('aria-pressed',String(opt));
  $('supportFit').hidden=opt||!state.files;
  const target=s.source==='opportunity'?'预感信号':s.source==='ahead'?'动作前变化':'';
  text('supportTrialInfo',opt?(state.use?'下次全程录像试用固定的'+target+'候选，提前提醒每两分钟最多一次。结束试用后继续训练。':'个人模型已停用，试用暂停。'):s.candidate?
   target+'候选尚未达到自动提醒条件，可能误报或漏报。仅在试用时的全程录像中提前提醒，每两分钟最多一次。'+(s.source==='ahead'?'本次候选只根据动作前变化提醒。':''):
   s.primary?'开启个人模型和提醒后，下一场录像会记录'+target+'提醒的反馈。':'提示要等候选模型就绪。先积累感受标记和对照，不必等动作发生。');
  const descriptions=['已确认动作，补起点','核对 AI 建议的起点','核对可能的普通动作'];
  const list=$('supportTasks');list.replaceChildren();
  for(let i=0;i<3;i++){
   const rows=tasks[i],box=make('div'),target=rows[offsets[i]%rows.length];
   const item=button('',()=>jump(target.route,target.key));
   item.append(make('span',descriptions[i]),make('b',rows.length+' 组'+(rows.length?'  ›':'')));
   item.disabled=!rows.length;item.dataset.task=String(i);
   box.append(item);
   if(rows.length>1){
    const next=button('换一组',()=>{offsets[i]++;practice()});
    next.title='当前片段 '+fmt(target.at)+'，点击切换';box.append(next)
   }
   if(target)box.append(make('small',fmt(target.at)));
   list.append(box)
  }
  if(!tasks.some(r=>r.length))list.append(button('查看模型已有的标定',()=>jump('model')))
 }
 function render(force=false){
  if(!state?.support||host.hidden)return;
  const s=state.support,versions=$('supportVersion');
  const groups=[...s.groups];
  if(s.chosen&&!groups.some(g=>g.model===s.chosen))groups.unshift({model:s.chosen,trial:s.opted,version:state.fusion.version});
  if(!groups.some(g=>g.model===active))active=s.chosen||groups[0]?.model||'';
  versions.replaceChildren(...groups.map(g=>new Option((g.model===s.chosen?'当前 · ':'')+label(g),g.model)));
  versions.hidden=!groups.length;versions.value=active;
  score();practice();
  if(force||!dirty&&!$('supportHistory').querySelector('details[open]')||saving)journal()
 }
 $('supportVersion').onchange=e=>{active=e.target.value;dirty=false;page=0;render(true)};
 $('supportFilter').onchange=e=>{filter=e.target.value;dirty=false;page=0;journal()};
 $('supportPrev').onclick=()=>{page--;dirty=false;journal()};
 $('supportNext').onclick=()=>{page++;dirty=false;journal()};
 $('supportSettings').onclick=()=>jump('model');
 $('supportFit').onclick=()=>run();
 $('supportTry').onclick=async()=>{
  const s=state.support,start=!s.opted;
  if(start&&!confirm('试用这个尚未达到自动提醒条件的候选模型？下一次全程录像时每两分钟最多提前提醒一次，可能误报或漏报。试用新候选期间，动作识别可能暂时使用基础规则。反馈和试用时长加密保存在本机，不会发送到云端。可随时结束试用。'))return;
  const btn=$('supportTry');btn.disabled=true;error();
  try{
   await api('supportTrial',{key:start?s.candidate:''});
   active=start?s.candidate:'';
   if(!start)stopTrial();
   await refresh();if(!start)changed()
  }catch(e){error('试用设置未保存，请刷新后重试。'+e.message)}
  finally{btn.disabled=false}
 };
 function showRepeat(e){
  const box=$('supportRepeatResult');box.replaceChildren();
  const info=t=>box.append(make('p',t));
  const skipped=(e.skippedExposed?'整场排除 '+e.skippedExposed+' 场有提前提醒或可提醒记录的录像。':'')+
    (e.incomplete?'有 '+e.incomplete+' 场特征不完整，待复查。':'')+
    (e.unreadable?'有 '+e.unreadable+' 场暂时无法读取。':'');
  if(!e.result){
   info(e.status==='training'?'还没有足够的早期样本。先从至少 2 场积累预感和平稳各 4 条，目前分别有 '+e.fit[0]+' 和 '+e.fit[1]+' 条。':
    '早期训练样本已够。后续录像暂缺成对的预感和平稳记录，现有 '+e.test[0]+' 条预感、'+e.test[1]+' 条平稳。');
   if(skipped)info(skipped);
   return
  }
  const r=e.result;
  const title={collecting:'已有初步结果，还需要更多场次或标记',below:'这次未达到跨场复测目标',repeated:'按键前的信号达到跨场复测目标',incomplete:'部分录像还未完成复查，结果暂不定级'};
  box.append(make('strong',title[e.status]));
  info('用最早 '+e.fit[2]+' 场有感受样本的录像拟合一次。再回放后面 '+e.replaySessions+' 场，预感前匹配 '+r.hits+' / '+r.pos+' 次，平稳前触发 '+r.fp+' / '+r.neg+' 次。'+
    (r.medianMs==null?'':'提前量中位数 '+(r.medianMs/1000).toFixed(2)+' 秒。'));
  info('有 '+e.balanced+' 场两类标记各至少 2 条，其中 '+e.better+' 场预感前触发比例更高。有效输入约 '+(r.eligibleMs/60000).toFixed(1)+' 分钟，另有 '+r.unverified+' 次触发未核实。'+skipped);
  const details=make('details'),list=make('ol','','repeatRows');
  details.append(make('summary','逐场查看'));
  for(const s of e.sessions){
   const rate=(a,b)=>b?a+' / '+b:'无标记';
   list.append(make('li','预感前 '+rate(s.hits,s.pos)+'，平稳前 '+rate(s.fp,s.neg)+'，未核实 '+s.unverified+' 次'))
  }
  details.append(list);box.append(details)
 }
 let checkAttempt=0;
 $('supportRepeat').onclick=async()=>{
  const id=++checkAttempt,button=$('supportRepeat');
  button.disabled=true;text('supportRepeatResult','正在本机按场次复测…');
  try{
   const result=await api('learnExperiment',{target:'opportunity'});
   if(id===checkAttempt)showRepeat(result)
  }catch{if(id===checkAttempt)text('supportRepeatResult','复测未完成。请确认本机服务和录像复查状态，当前模型没有变化。')}
  finally{button.disabled=false}
 };
 $('supportExperiment').onclick=async()=>{
  const id=++attempt,btn=$('supportExperiment');btn.disabled=true;
  text('supportReplayResult','正在本机按时间回放…');
  try{
   const e=await api('learnExperiment',{});
   if(id!==attempt)return;
   if(e.status!=='ok'){text('supportReplayResult','暂时没有足够的动作起点和普通对照。请在不同场次继续标定。');return}
   const r=e.result;
   text('supportReplayResult',(e.mode==='session'?'较新整场留出':'同场前后段探索，不能代替跨场验证')+' · 验证中有 '+e.aiTest+' 个 AI 辅助窗口。提前匹配 '+r.hits+' / '+r.pos+' 个起点，触发 '+r.triggers+' 次，其中 '+r.fp+' 次落在普通对照，'+r.unverified+' 次未核实。拟合 '+e.fitMs+' 毫秒，回放 '+e.replayMs+' 毫秒。只衡量动作前信号，不能评价提醒对你的帮助。')
  }catch{if(id===attempt)text('supportReplayResult','这次没有完成回放，模型没有变化。')}
  finally{btn.disabled=false}
 };
 function update(data){
  state=data;
  if(!data.support)return;
  const key=[data.epoch,data.files,data.processed,data.fusion.version,data.fusion.evidenceRevision,data.fusion.n,data.lead?.manual,data.lead?.timed,data.support.history.length].join('/');
  if(resultKey!==key){
   ++attempt;++checkAttempt;resultKey=key;
   text('supportReplayResult','');text('supportRepeatResult','')
  }
  const sign=String(data.epoch);
  if(sign!==source){source=sign;dirty=false;active='';page=0;$('supportHistory').replaceChildren();text('supportSaved','')}
  if(!host.hidden){tasks=prioritize(state);render()}
 }
 return {update,priority:()=>!!(state?.support?.history.length||state?.support?.candidate||state?.support?.primary||state?.early?.taps||state?.lead?.timed||state?.longs?.some(r=>r.items.some(e=>e.human==='possible'&&e.humanAnchor==null))),
  open(data){state=data;tasks=prioritize(data);if(!dirty)render(true);else render()}}
}
