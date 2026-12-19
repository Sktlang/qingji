// Frequency engine. Counts are prompts for reflection, never diagnostic scores.
export const groups=['面部','头部','肩部','声音'];
// On-disk ordering is append-only, including the bit positions in sets.
export const kinds=['eyes','nose','nod','shake','shoulder','sniff','throat','cough','lookUp','mouth'];
// Gaze and lip detectors already require a sustained return to neutral.
// Keep the older 900 ms guard for detectors that do not have that latch.
export const repeatDelay=label=>label==='lookUp'||label==='mouth'?550:900;
export const maskOf=labels=>labels.reduce((mask,k)=>kinds.includes(k)?mask|1<<kinds.indexOf(k):mask,0);
export const fromMask=mask=>kinds.filter((k,i)=>Number(mask)&(1<<i));
export function pairedCounts(rows){
 const totals=new Map();
 for(const r of rows)for(const [key,n] of Object.entries(r.sets||{})){
  totals.set(key,(totals.get(key)||0)+n)
 }
 return [...totals].map(([key,count])=>({labels:fromMask(key),count})).sort((a,b)=>b.count-a.count)
}
export function pairedSummary(rows){
 const summaries=new Map();
 const entry=labels=>{
  const key=[...labels].sort().join('|');
  if(!summaries.has(key))summaries.set(key,{labels,observed:0,saved:0});
  return summaries.get(key)
 };
 for(const {labels,count} of pairedCounts(rows))entry(labels).observed+=count;
 for(const row of rows)for(const labels of row.savedPairs||[])entry(labels).saved++;
 return [...summaries.values()].sort((a,b)=>b.observed-a.observed||b.saved-a.saved)
}
export function sharedTime(rows){
 let ms=0,available=false,legacy=false;
 for(const row of rows){
  // Only compare the channels when both were enabled. Never infer overlap
  // from the smaller of the two durations reported by older releases.
  if(!/^[a-z]+-1[01]1[01]$/.test(row.config))continue;
  if(Number.isSafeInteger(row.overlap)){available=true;ms+=row.overlap}
  else legacy=true
 }
 return {ms,available,legacy}
}
export const groupIndex=[0,0,1,1,2,3,3,3,0,0];
export const attrs=['学习','写代码','看视频','游戏','聊天','吃饭','运动','休息'];
export const situations=['更专注','有点累','赶时间','有点紧张','放松了','周围变吵'];
export const minute=t=>Math.floor(t/60000)*60000;
const blank=()=>[false,false,false,false];
const uid=()=>crypto.randomUUID().replaceAll('-','');
const build=(t,run,activity,config,situation)=>({id:uid(),run,start:t,end:t,activity,config,situation,revision:1,
 active:[0,0,0,0],overlap:0,counts:Array(kinds.length).fill(0)});
export function bucket(rows,group,index=-1){
 let ms=0,count=0,confirmed=0;
 for(const r of rows){
  if(index>=r.counts.length)continue; // Unsupported in that old version, not zero.
  ms+=r.active[group];
  for(let i=0;i<groupIndex.length;i++)if(groupIndex[i]===group&&(index===-1||index===i)){
   count+=r.counts[i]??0;confirmed+=r.checked?.[i]||0
  }
  if(index===-1){
   for(const [mask,n] of Object.entries(r.sets||{}))count-=repeatIn(mask,group)*n;
   for(const mask of r.checkedSets||[])confirmed-=repeatIn(mask,group)
  }
 }
 return {ms,count,confirmed,rate:ms>0?count*60000/ms:null}
}
function repeatIn(mask,group){
 let total=0;
 for(let i=0;i<kinds.length;i++)if((mask&(1<<i))&&groupIndex[i]===group)total++;
 return Math.max(0,total-1)
}
export function comparison(rows,now){
 // Compare two disjoint three-minute windows. No decisions from missing data.
 const stop=minute(now),center=stop-180000;
 const all=rows.filter(x=>x.start>=center-180000&&x.start<stop);
 if(new Set(all.map(x=>x.config+'-'+x.counts.length)).size>1)return null;
 const a=all.filter(x=>x.start<center),b=all.filter(x=>x.start>=center);
 let max=0,change=null;
 for(let i=0;i<groups.length;i++){
  const before=bucket(a,i),after=bucket(b,i);
  if(Math.min(before.ms,after.ms)<120000||Math.max(before.count,after.count)<4)continue;
  const high=Math.max(before.rate,after.rate),low=Math.min(before.rate,after.rate);
  if(high-low>=1&&high>=low*1.8&&high-low>max){
   max=high-low;change={group:i,before:before.rate,after:after.rate}
  }
 }
 return change
}
export function withChecks(rows,confirmed,savedPairs=[]){
 const ids=new Map(rows.map(b=>[b.id,{...b,checked:Array(kinds.length).fill(0),checkedSets:[]}]));
 for(const item of confirmed){
  const b=ids.get(item.block);
  if(!b)continue;
  const merged=[];
  for(const key of item.originals||[item.original]){
   const i=kinds.indexOf(key);
   if(i>=0&&b.checked[i]<b.counts[i]){b.checked[i]++;merged.push(key)}
  }
  if(merged.length>1)b.checkedSets.push(maskOf(merged))
 }
 for(const item of savedPairs){
  const b=ids.get(item.block);
  if(b&&item.labels?.length>1)(b.savedPairs??=[]).push(item.labels)
 }
 return [...ids.values()].sort((a,b)=>a.start-b.start)
}
export class Rhythm{
 constructor({cfg,save,signal=()=>{},notify=()=>{},time=Date.now()}){
  this.run=uid();this.t0=time;this.config=cfg.sensitivity+'-'+[cfg.face,cfg.body,cfg.sound,cfg.allowCough].map(x=>x?'1':'0').join('');
  this.period=cfg.interval===-1?Infinity:(cfg.interval??10)*60000;
  this.lastAsked=time;this.lastCompare=minute(time);this.save=save;this.signal=signal;this.notify=notify;
  this.ready=blank();this.activity='';this.situation='';this.lastHit={};this.rows=[];this.dirty=new Map();
  this.last=time;this.current=null;this.duration=0;this.count=0;this.lastSave=time;
  this.pending=null;this.fail=false;this.closed=false
 }
 mark(r){
  r.revision++;
  this.dirty.set(r.id,r)
 }
 row(t){
  if(!this.current||minute(t)!==minute(this.current.start)||this.current.activity!==this.activity||this.current.situation!==this.situation||t<this.current.start){
   this.current=build(t,this.run,this.activity,this.config,this.situation);
   this.rows.push(this.current)
  }
  return this.current
 }
 step(t,ready){
  if(this.closed)return;
  const dt=t-this.last;
  // Dropped input, throttled tabs, sleep or a clock change are not observation.
  if(dt>0&&dt<=1100){
   const eligible=ready.map((r,i)=>r&&this.ready[i]);
   if(eligible.some(Boolean)){
    let at=this.last;
    while(at<t){
     const end=Math.min(t,minute(at)+60000),row=this.row(at);
     for(let i=0;i<4;i++)if(eligible[i])row.active[i]+=end-at;
     if(eligible[0]&&eligible[3])row.overlap+=end-at;
     row.end=end;this.duration+=end-at;at=end;this.mark(row)
    }
   }
  }else if(dt>1100||dt<0)this.current=null;
  this.last=t;this.ready=ready
 }
 observe(t,ready){
  if(this.closed)return;
  this.step(t,ready);
  if(t-this.lastSave>=15000){this.lastSave=t;void this.flush()}
  if(this.period&&ready.some(Boolean)){
   const elapsed=t-this.lastAsked;
   if(elapsed>=this.period)this.ask('timer',t);
   else if(minute(t)!==this.lastCompare&&elapsed>=180000){
    this.lastCompare=minute(t);
    const diff=comparison(this.rows,t);
    if(diff)this.ask('change',t,diff)
   }
  }
  if(this.rows.length>160)this.rows=this.rows.filter(r=>r.end>=t-3600000);
 }
 ask(reason,t,diff){
  this.lastAsked=t;this.signal(reason,diff)
 }
 setActivity(name,t=Date.now(),lookback=0,situation='',onlyStatus=false){
  if(this.closed)return;
  this.step(t,this.ready);this.lastAsked=t;
  const text=Array.from(name.trim()).slice(0,24).join('');
  const detail=text&&situations.includes(situation)?situation:'';
  if(lookback>0){
   const cutoff=Math.max(this.t0,minute(t)-lookback*60000);
   for(const r of this.rows){
    if(r.start<cutoff||r.end>t||(onlyStatus&&r.activity!==text))continue;
    if(r.activity!==text||r.situation!==detail){r.activity=text;r.situation=detail;this.mark(r)}
   }
  }
  if(text!==this.activity||detail!==this.situation)this.current=null;
  this.activity=text;this.situation=detail;
  void this.flush()
 }
 pause(t=Date.now()){
  this.step(t,blank());this.current=null;void this.flush()
 }
 hit(event,ready,previous=null){
  const time=event.stamp,i=kinds.indexOf(event.label);
  if(this.closed||i<0||!ready[groupIndex[i]])return null;
  this.step(time,ready);
  if(time-(this.lastHit[event.label]??-Infinity)<repeatDelay(event.label))return null;
  this.lastHit[event.label]=time;
  // A detector callback may land exactly on a minute boundary just before pause.
  // Attribute it to the observed interval that has just finished, not a zero-length one.
  // A group belongs to the first trigger's minute, even across midnight.
  const b=previous?.block||(this.current?.end===time&&this.current.active[groupIndex[i]]>0?this.current:this.row(time));
  const ref=previous||{id:b.id,block:b,index:i,indices:[],removed:false};
  if(previous&&(ref.removed||ref.indices.includes(i)))return null;
  if(previous)this.changeSet(ref,-1);
  else{b.end=time;this.count++}
  ref.indices.push(i);
  b.counts[i]++;this.changeSet(ref,1);this.mark(b);
  return ref
 }
 changeSet(ref,delta){
  if(ref.indices.length<2)return;
  const k=ref.indices.reduce((m,i)=>m|(1<<i),0),b=ref.block;
  b.sets??={};b.sets[k]=(b.sets[k]||0)+delta;
  if(!b.sets[k])delete b.sets[k];
  if(!Object.keys(b.sets).length)delete b.sets
 }
 remove(ref){
  if(!ref||ref.removed)return this.flush();
  ref.removed=true;this.changeSet(ref,-1);
  for(const i of ref.indices)ref.block.counts[i]=Math.max(0,ref.block.counts[i]-1);
  this.count--;this.mark(ref.block);
  return this.flush()
 }
 async flush(final=false){
  if(this.pending&&!final){await this.pending;if(this.fail)return false}
  if(!this.dirty.size)return true;
  const batch=[...this.dirty.values()].slice(0,60).map(b=>({...b,active:b.active.slice(),counts:b.counts.slice(),...(b.sets?{sets:{...b.sets}}:{})}));
  const work=this.save(batch,final).then(()=>{
   for(const b of batch)if(this.dirty.get(b.id)?.revision===b.revision)this.dirty.delete(b.id);
   if(this.fail)this.notify('');
   this.fail=false;return true
  }).catch(()=>{this.fail=true;this.notify('本机写入失败，部分频率尚未保存。请检查磁盘或目录权限。');return false});
  this.pending=work;
  const saved=await work;
  if(work===this.pending)this.pending=null;
  if(saved&&this.dirty.size>=60&&!final)return this.flush();
  return saved
 }
 stop(t=Date.now()){
  this.step(t,blank());this.closed=true;return this.flush(true)
 }
}
