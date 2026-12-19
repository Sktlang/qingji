// A single checkpoint throughout the UI. Selectors slice the same evaluation by label.
const $=k=>document.getElementById(k);
const show=(id,content)=>$(id).textContent=content;
export function evolve(data){
 const f=data?.fusion;if(!f)return data;
 const journey=[],evolution={},byRound=new Map(f.journal.map(t=>[t.number,t]));
 const point=(p,k)=>{
  const l=byRound.get(p.rounds),test=l?.at===p.at&&['passed','kept'].includes(p.kind)?l:null;
  const enabled=p.enabled.includes(k);
  let result=k?test?.byLabel[k]:test;
  const one={...p,counts:k?p.totals?.[k]||[0,0,0]:p.counts,model:k?enabled:p.enabled.length>0,models:p.enabled.length};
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
   if(!tail||q.test||q.model!==tail.model||q.counts.join()!==tail.counts.join()||q.version!==tail.version)points.push(q)
  }
  evolution[k]={points,fit:f.fit[k],hold:f.hold[k],ready:f.ready.includes(k),fresh:f.seen,limited:f.limited}
 }
 return {...data,journey,evolution}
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
  show('runState','当前能力 · 本机流式识别');
  show('runEvidence',on?'已覆盖 '+f.enabled.length+' 项输出 · 下次启动识别载入':f.ready.length?'具备验证条件，等待训练':f.n?'积累个人样本 · 暂无预报':'能发现候选，等待人工标定');
  show('runCount',f.rounds+' 轮');show('runWon','通过 '+f.promoted+' 轮 · '+(last?'最近 '+when(last.at):'尚未拟合'));
  show('runActive',f.n+' 个');show('runUse','声画齐全 '+f.paired+' 个 · '+n+' 场');
  show('runPeriod',state.auto?'运行中每 '+state.minutes+' 分钟检查一次':'后台已关，可手动检查');
  rows=[
   ['提取信号',state.processed+' 段已处理','先定位动作和声音的起点','本机提取面部关键点、头肩变化和声音特征。快速大动作、持续超过 2 秒的明显面部变化及尖锐声会触发复核。基础规则只筛选候选。'],
   ['人工标定',pos+' 确认 / '+neg+' 普通','同一片段可以同时有动作和声音','你可以校准起点、标明类型或确认普通行为。声画是否同时出现单独标记。模型的猜测、跳过和冲突标签不充当答案。'],
   ['联合训练','31 通道 × 24 步','一套参数处理对齐的声画特征','每 100 毫秒对齐一次，只取当时已收到的数据。用缺失标识和最近 24 步特征训练共享因果卷积网络。12 个卷积核覆盖 3 步，汇总末步、最近 4 步和全窗，联合学习 16 项输出。预判权重为普通项的 4 倍，起点为 1.6 倍。AI 标签降权，只用人工标定做验证。'],
   ['独立验证',f.ready.length+' 项就绪','整场留出，比较同一批片段','同一时间边界用于全部输出。每项训练至少两场，确认和普通各 4 例。留出更晚的完整场次各 2 例验证。每轮用新的验证场次。对比基础规则和当前版本，任何一项漏记或误报增加都不替换。'],
   ['启用版本',on?'v'+f.version:'基础识别','通过后整体切换，可回退一版','验证通过后，下一次识别载入同一份权重。未覆盖的动作继续走基础规则。停用立即生效，删除或修改模型依赖的标定会撤销相关版本。']
  ];
  rows.forEach(([a,b],i)=>{buttons[i].firstChild.textContent=a;buttons[i].lastChild.textContent=b});
  select(index??stage);
  show('runScope',(on?'个人识别已覆盖'+f.enabled.map(name).join('、')+'。':'当前用基础规则寻找可疑动作和声音。')+(on&&f.enabled.includes('ahead')?'提前变化已通过验证，提示不计入动作次数。':'预判仍待独立验证。'));
  show('runGoal',pendingUpgrade&&!f.n?'先补齐 '+state.oldParts+' 段旧录像的特征，再核对动作和普通样本。':f.ready.length?'可以训练并核对 '+f.ready.map(name).join('、')+'。':focus||'优先标出同一动作的确认和普通片段，保留新场次作验证。');
  show('runVersion','当前版本序号 v'+f.version+'。一次完整拟合和留出验证计一轮。复查、未达到样本条件和回退不增加轮数。');
  $('runRows').replaceChildren(...f.journal.map(r=>{
   const el=document.createElement('p');
   el.textContent='第 '+r.number+' 轮 · '+when(r.at)+' · '+(r.kind==='passed'?'启用 v'+r.version:'保留原方案')+' · '+r.fitSessions+' 场训练 / '+r.hold+' 场验证 · '+r.train+' 个训练窗口，'+r.test+' 个验证窗口 · 训练损失 '+r.loss.map(v=>v.toFixed(3)).join(' → ')+' · 漏记 '+r.result.miss+'/'+r.result.pos+'，误报 '+r.result.fp+'/'+r.result.neg;
   return el
  }))
 }
}
