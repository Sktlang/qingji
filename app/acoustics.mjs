// All positions and window boundaries use samples from the same 16 kHz stream.
// No replay inference. Saved decisions are the ones taken during live capture.
export const RATE=16000, LIMIT=6*RATE, WINDOW=15600;
const ms=n=>Math.round(n*1000/RATE);
const db=x=>Math.max(-120,Math.min(0,20*Math.log10(Math.max(1e-6,x))));
export class SoundTrace{
 constructor(){
  this.pcm=new Float32Array(LIMIT);this.reset()
 }
 reset(){
  this.pcm.fill(0);this.length=0;this.windows=[];this.source=null
 }
 add(x){
  if(x.length>=LIMIT){
   this.pcm.set(x.subarray(x.length-LIMIT));this.length=LIMIT;this.windows=[];return
  }
  const at=this.length%LIMIT,n=Math.min(x.length,LIMIT-at);
  this.pcm.set(x.subarray(0,n),at);
  if(n<x.length)this.pcm.set(x.subarray(n),0);
  this.length+=x.length;
  while(this.windows.length&&this.windows[0].end<=this.length-LIMIT)this.windows.shift()
 }
 mark(decision){this.windows.push({...decision,end:this.length})}
 snapshot(sensitivity,limit=LIMIT){
  if(this.length<1280)return null;
  const n=Math.min(LIMIT,this.length,limit),origin=this.length-n,at=origin%LIMIT;
  const samples=new Float32Array(n),first=Math.min(n,LIMIT-at);
  samples.set(this.pcm.subarray(at,at+first));
  if(n>first)samples.set(this.pcm.subarray(0,n-first),first);
  this.source??=crypto.randomUUID().replaceAll('-','');
  return {samples,sensitivity,source:this.source,origin,
   windows:this.windows.filter(w=>w.end>origin).map(w=>({...w,end:w.end-origin}))}
 }
}

// Only four percentages are retained, never the raw amplitude sequence.
export function quarterEnergy(x,a,b){
 const energy=[0,0,0,0];
 for(let i=a;i<b;i++)energy[Math.floor((i-a)*4/(b-a))]+=x[i]*x[i];
 const total=energy.reduce((sum,v)=>sum+v,0);
 if(!Number.isFinite(total)||total<1e-10)return null;
 const bins=energy.map(v=>Math.round(100*v/total));
 bins[energy.indexOf(Math.max(...energy))]+=100-bins.reduce((sum,v)=>sum+v,0);
 return bins
}

// Suggest an audible region, never assign a class. Estimate floor from the
// quietest fifth of 10 ms frames. Join short pauses within the same burst.
export function bursts(x){
 const hop=160,levels=[];
 for(let i=0;i<x.length;i+=hop){
  const end=Math.min(x.length,i+hop);
  let sum=0;for(let j=i;j<end;j++)sum+=x[j]*x[j];
  levels.push(db(Math.sqrt(sum/(end-i))))
 }
 const ordered=levels.slice().sort((a,b)=>a-b);
 const floor=ordered[Math.floor(ordered.length*.2)],top=ordered.at(-1);
 const threshold=Math.max(-75,floor+8,top-35);
 const regions=[];
 for(let idx=0;idx<levels.length;idx++){
  if(levels[idx]<threshold)continue;
  let r=regions.at(-1);
  if(!r||idx-r.end>9){
   r={start:idx,end:idx+1,active:0,peak:levels[idx]};regions.push(r)
  }
  r.end=idx+1;r.active++;r.peak=Math.max(r.peak,levels[idx])
 }
 return regions.filter(r=>r.active>=4).map(r=>({
  start:Math.max(0,r.start*hop-320),end:Math.min(x.length,r.end*hop+320),peak:r.peak
 }))
}

// 32 ms Hann frames, 50% overlap. Power spectrum over non-DC bins from
// 62.5 Hz to Nyquist. This is a spectral peak, not a pitch estimate.
function spectrum(x){
 const n=512,bins=n/2,real=new Float64Array(n),imag=new Float64Array(n);
 const power=new Float64Array(bins+1),window=new Float64Array(n);
 for(let k=0;k<n;k++)window[k]=.5-.5*Math.cos(2*Math.PI*k/n);
 for(let start=-bins;start<x.length;start+=bins){
  imag.fill(0);
  let avg=0;
  const left=Math.max(start,0),right=Math.min(start+n,x.length);
  for(let j=left;j<right;j++)avg+=x[j];
  avg/=right-left;
  for(let j=0;j<n;j++){
   const i=start+j;
   real[j]=(i<0||i>=x.length)?0:(x[i]-avg)*window[j]
  }
  for(let j=1,r=0;j<n;j++){
   let b=n/2;
   while(r&b){r^=b;b>>=1}
   r^=b;
   if(j<r){const tmp=real[j];real[j]=real[r];real[r]=tmp}
  }
  for(let width=2;width<=n;width*=2){
   const half=width/2,c=Math.cos(-2*Math.PI/width),s=Math.sin(-2*Math.PI/width);
   for(let i=0;i<n;i+=width){
    let u=1,v=0;
    for(let k=i;k<i+half;k++){
     const z=k+half,tr=u*real[z]-v*imag[z],ti=u*imag[z]+v*real[z];
     real[z]=real[k]-tr;imag[z]=imag[k]-ti;
     real[k]+=tr;imag[k]+=ti;
     const prev=u;u=u*c-v*s;v=v*c+prev*s
    }
   }
  }
  for(let k=2;k<=bins;k++)power[k]+=(k===bins ? .5 : 1)*(real[k]**2+imag[k]**2)
 }
 const bands=[0,0,0];let best=0,total=0;
 for(let k=2;k<=bins;k++){
  if(power[k]>power[best])best=k;
  total+=power[k];bands[k<16?0:k<64?1:2]+=power[k]
 }
 if(total<1e-6)return {hz:0,bands:[0,0,0]};
 const shares=bands.map(v=>Math.round(v/total*100));
 shares[bands.indexOf(Math.max(...bands))]+=100-shares.reduce((a,b)=>a+b);
 return {hz:Math.round(best*RATE/n),bands:shares}
}

// Each decision describes a whole 975 ms window. Select the window covering
// the most energy of this region, not the highest score elsewhere in the buffer.
export function describe(trace,start,end){
 const {samples,windows,sensitivity}=trace;
 if(!Number.isInteger(start)||!Number.isInteger(end)||start<0||end>samples.length||end-start<640)
  throw RangeError('selection');
 const x=samples.subarray(start,end);
 let sum=0,peak=0;
 for(const v of x){sum+=v*v;peak=Math.max(peak,Math.abs(v))}
 const rms=db(Math.sqrt(sum/x.length));
 const data={duration:ms(x.length),rms:Math.round(rms*10),peak:Math.round(db(peak)*10),
  ...(rms< -75?{hz:0,bands:[0,0,0]}:spectrum(x)),sensitivity};
 let best=null,strength=-1,offset=Infinity;
 for(const w of windows){
  const left=Math.max(start,w.end-WINDOW),right=Math.min(end,w.end);
  if(right<=left)continue;
  let energy=0;for(let i=left;i<right;i++)energy+=samples[i]**2;
  if(!sum)energy=right-left;
  const distance=Math.abs(2*w.end-WINDOW-start-end);
  if(energy>strength||(energy===strength&&distance<offset)){
   best=w;strength=energy;offset=distance
  }
 }
 const coverage=best?Math.round(100*strength/(sum||x.length)):0;
 const empty={scores:[-1,-1,-1],reason:'pending',label:'none'};
 const {scores,reason,label}=best&&coverage>=50?best:empty;
 return {...data,coverage,scores,reason,label}
}
