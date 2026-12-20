// A single checkpoint throughout the UI. Selectors slice the same evaluation by label.
const $=k=>document.getElementById(k);
const show=(id,content)=>$(id).textContent=content;

// Piecewise cubic Hermite interpolation in screen coordinates. Weighted
// harmonic tangents go flat at a turn or plateau. No moving averages,
// extrapolation or line through an absent observation. Dots are separate.
export function monotonePath(points){
 const path=[];
 let run=[];
 function flush(){
  const n=run.length;
  if(n<2)return;
  path.push('M',run[0].x,run[0].y);
  if(n===2){path.push('L',run[1].x,run[1].y);return}
  const h=[],s=[],m=[];
  for(let i=0;i<n-1;i++){
   h.push(run[i+1].x-run[i].x);
   s.push((run[i+1].y-run[i].y)/h[i])
  }
  m[0]=s[0];m[n-1]=s[n-2];
  for(let i=1;i<n-1;i++){
   const a=s[i-1],b=s[i],w=2*h[i]+h[i-1],v=h[i]+2*h[i-1];
   m[i]=a*b>0?(w+v)/(w/a+v/b):0
  }
  for(let i=1;i<n;i++){
   const a=run[i-1],b=run[i],dx=h[i-1]/3;
   path.push('C',a.x+dx,a.y+dx*m[i-1],b.x-dx,b.y-dx*m[i],b.x,b.y)
  }
 }
 for(const p of points){
  const valid=Number.isFinite(p?.x)&&Number.isFinite(p?.y);
  if(!valid||p.breakBefore||p.x<=run.at(-1)?.x){flush();run=[]}
  if(valid)run.push(p)
 }
 flush();
 return path.join(' ')
}

export function evolve(data){
 const f=data?.fusion;if(!f)return data;
 const journey=[],evolution={},byRound=new Map(f.journal.map(t=>[t.number,t]));
 const point=(p,k)=>{
  const l=byRound.get(p.rounds),test=l?.at===p.at&&['passed','kept'].includes(p.kind)?l:null;
  const enabled=p.enabled.includes(k);
  const result=k?test?.byLabel?.[k]:test;
  const one={...p,counts:k?p.totals?.[k]??[null,null,null]:p.counts,model:k?enabled:p.enabled.length>0,models:p.enabled.length};
  if(result){
   one.compared=test.compared;
   one.test={...result,train:k?test.samples?.[k]??test.train:test.train,hold:test.hold,number:p.rounds,loss:test.loss}
  }
  return one
 };
 const history=f.history.length?f.history:[{counts:f.counts,size:f.n,at:0,enabled:f.enabled,rounds:f.rounds,version:f.version,totals:f.totals,kind:'now'}];
 for(const p of history)journey.push(point(p,null));
 for(const k of Object.keys(f.totals)){
  const points=[];
  for(const p of history){
   const q=point(p,k),tail=points.at(-1);
   if(!tail||q.test||q.model!==tail.model||q.counts.join()!==tail.counts.join()||q.version!==tail.version||
      ['rolled','revoked'].includes(q.kind))points.push(q)
  }
  evolution[k]={points,fit:f.fit[k],hold:f.hold[k],ready:f.ready.includes(k),fresh:f.seen,limited:f.limited}
 }
 return {...data,journey,evolution}
}

// The optimizer stores only these five loss measurements. Use a shared
// vertical scale across rounds and keep missing steps in their own slots.
const steps=[1,20,40,60,80];
const lossValue=x=>Number.isFinite(x)&&x>=0;
const lossText=v=>!lossValue(v)?'—':v>0&&v<.001?String(v):v.toFixed(3);
function journalEntry(r,high,when){
 const el=document.createElement('p'),title=document.createElement('strong'),notes=document.createElement('span');
 const loss=Array.isArray(r.loss)?r.loss:[];
 title.textContent='第 '+r.number+' 轮 · '+(r.kind==='passed'?'启用 v'+r.version:'保留原方案');
 notes.textContent=when(r.at)+' · '+r.fitSessions+' 场训练 / '+r.hold+' 场验证 · '+r.train+' 个训练窗口，'+r.test+' 个验证窗口'+
  (r.fitMs!=null?' · 拟合 '+r.fitMs+' 毫秒，验证 '+r.reviewMs+' 毫秒':'');
 el.append(title,notes);
 const errors=document.createElement('span');
 const result=r.result;
 if(result)errors.textContent='漏记 '+result.miss+'/'+result.pos+'，误报 '+result.fp+'/'+result.neg;
 const metrics=document.createElement('span');
 metrics.className='runLoss';
 metrics.textContent='训练损失 '+(loss.some(lossValue)?Array.from(loss,lossText).join(' → '):'未记录');
 el.append(errors,metrics);
 // A legacy list of unknown length has no reliable step positions.
 if(loss.length!==steps.length||!loss.some(lossValue))return el;
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
 svg.setAttribute('viewBox','0 0 134 48');svg.setAttribute('role','img');
 svg.setAttribute('aria-label',steps.map((step,i)=>'第 '+step+' 步损失 '+(lossValue(loss[i])?loss[i]:'未记录')).join('，'));
 const points=steps.map((step,i)=>lossValue(loss[i])?{x:5+(step-1)*124/79,y:42-36*loss[i]/high}:null);
 const d=monotonePath(points);
 if(d){
  const line=document.createElementNS(svg.namespaceURI,'path');
  line.setAttribute('d',d);svg.append(line)
 }
 points.forEach((p,i)=>{
  if(!p)return;
  const dot=document.createElementNS(svg.namespaceURI,'circle'),label=document.createElementNS(svg.namespaceURI,'title');
  dot.setAttribute('cx',p.x);dot.setAttribute('cy',p.y);dot.setAttribute('r',3);
  label.textContent='第 '+steps[i]+' 步 · '+loss[i];
  dot.append(label);svg.append(dot)
 });
 el.append(svg);return el
}

export function installFlight(name,when){
 let index=null,rows=[],follow=0;
 const buttons=[];
 $('fillFlow').onclick=()=>{if(!$('learnRun').disabled&&$('learnRun').textContent!=='停止本轮')$('learnRun').click()};
 function select(i){
  if(!rows.length)return;
  for(const [j,b] of buttons.entries()){
   b.setAttribute('aria-pressed',String(i===j));
   if(j===follow)b.setAttribute('aria-current','step');else b.removeAttribute('aria-current')
  }
  show('runHeading',rows[i][2]);show('runText',rows[i][3])
 }
 $('runMore').onclick=()=>{
  const show=$('runDetails').hidden;
  $('runDetails').hidden=!show;$('runMore').setAttribute('aria-expanded',String(show))
 };
 for(let i=0;i<5;i++){
  const item=document.createElement('li'),b=document.createElement('button');
  b.type='button';b.append(document.createElement('b'),document.createElement('span'));
  b.onclick=()=>{index=i;select(i)};
  b.setAttribute('aria-controls','runExplain');buttons.push(b);item.append(b);$('runStages').append(item)
 }
 return function update(state,focus){
  const f=state.fusion;if(!f)return;
  const on=f.enabled.length&&state.use;
  const [pos,neg,n]=f.counts,last=f.journal[0];
  const pendingUpgrade=state.oldParts>0;
  $('upgradeNotice').hidden=!pendingUpgrade;
  if(pendingUpgrade){
   show('upgradeHead',state.oldParts+' 段旧录像缺少统一模型的输入');
   show('upgradeNote','只在本机补算特征，不改原片。'+(state.manual?'先补齐，再核对 '+state.manual+' 次快捷标记。':'补齐后再确认动作和普通片段。')+'云端复核另需授权。')
  }
  const stage=!state.processed||pendingUpgrade&&!f.n?0:!f.n?1:f.ready.length?3:on?4:2;
  follow=stage;
  const phase=on?'统一模型 v'+f.version:f.enabled.length?'统一模型已停用':'基础识别';
  show('runAbility',phase);
  show('runState','本机流式识别');
  show('runEvidence',f.pinned?(state.use?'已固定候选 · 在下一场全程录像试用':'试用已暂停 · 个人模型已停用'):on?'已覆盖 '+f.enabled.length+' 项输出 · 下次启动识别载入':f.ready.length?'具备验证条件，等待训练':f.n?'积累个人样本 · 暂无预报':'能发现候选，等待人工标定');
  show('runCount',f.rounds+' 轮');show('runWon','通过 '+f.promoted+' 轮 · '+(last?(last.kind==='passed'?'本轮已更新':'本轮未替换'):f.shadow?.size?'已拟合候选，等待验证':'尚无独立验证'));
  $('runWon').title=last?'最近一轮 '+when(last.at):'';
  show('runActive',f.n+' 个');show('runUse','声画齐全 '+f.paired+' 个 · '+n+' 场');
  show('runPeriod',state.auto?'运行中每 '+state.minutes+' 分钟检查一次':'后台已关，可手动检查');
  rows=[
   ['提取信号',state.processed+' 段已处理','先定位动作和声音的起点','本机提取面部关键点、头肩变化和声音特征。快速大动作、持续超过 2 秒的明显面部变化及尖锐声会触发复核。基础规则只筛选候选。'],
   ['人工标定',pos+' 确认 / '+neg+' 普通','同一片段可以同时有动作和声音','你可以校准起点、标明类型或确认普通行为。声画是否同时出现单独标记。模型的猜测、跳过和冲突标签不充当答案。'],
   ['联合训练','31 通道 × 24 步','一套参数处理对齐的声画特征','每 100 毫秒对齐一次，只取当时已收到的数据。用缺失标识和最近 24 步特征训练共享因果卷积网络。12 个卷积核覆盖 3 步，汇总末步、最近 4 步和全窗，支持 17 项输出。提醒时机、动作前变化、起点的权重分别为普通项的 4、2、1.6 倍。AI 不判断主观预感。'],
   ['独立验证',f.ready.length+' 项就绪','整场留出，比较同一批片段','同一时间边界用于全部输出。每项训练至少两场，确认和普通各 4 例。留出更晚的完整场次各 2 例验证。每轮用新的验证场次。对比基础规则和当前版本，任何一项漏记或误报增加都不替换。'],
   ['启用版本',on?'v'+f.version:'基础识别','通过后整体切换，可回退一版','验证通过后，下一次识别载入同一份权重。未覆盖的动作继续走基础规则。停用立即生效，删除或修改模型依赖的标定会撤销相关版本。']
  ];
  rows.forEach(([a,b],i)=>{buttons[i].firstChild.textContent=a;buttons[i].lastChild.textContent=b});
  select(index??stage);
  show('runScope',(on?'个人识别已覆盖'+f.enabled.map(name).join('、')+'。':'当前用基础规则寻找可疑动作和声音。')+(state.support?.opted?'正在试用固定候选，结束试用后继续迭代。':on&&state.support?.primary?'已通过离线验证，实际帮助见「提醒与预感」。':'预判仍待独立验证。'));
  show('runGoal',f.pinned?'在「提醒与预感」记录是否来得及调整。结束试用后继续迭代。':pendingUpgrade&&!f.n?'先补齐 '+state.oldParts+' 段旧录像的特征，再核对动作和普通样本。':f.ready.length?'可以训练并核对 '+f.ready.map(name).join('、')+'。':focus||'优先标出同一动作的确认和普通片段，保留新场次作验证。');
  show('runVersion','当前版本序号 v'+f.version+'。一次完整拟合和留出验证计一轮。复查、未达到样本条件和回退不增加轮数。');
  const losses=f.journal.flatMap(r=>Array.isArray(r.loss)?r.loss.filter(lossValue):[]);
  const high=Math.max(...losses,0)||1;
  $('runRows').replaceChildren(...f.journal.map(r=>journalEntry(r,high,when)));
  if(!f.journal.length)show('runRows','首次完成独立验证后，这里会显示每一轮的训练损失和验证结果。')
 }
}
