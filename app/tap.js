/* 64 ms mono blocks at 16 kHz. A disabled input never accumulates an archive. */
class LocalTap extends AudioWorkletProcessor {
 constructor(options){
  super();
  this.buf=new Float32Array(1024);
  this.i=0;
  this.guarded=!!options?.processorOptions?.guarded;
  this.until=0;
  this.port.onmessage=({data})=>{
   if(data==='clear'){
    this.i=0;this.buf.fill(0);this.until=0
   }else if(this.guarded&&Number.isFinite(data?.until))this.until=data.until
  };
 }
 process(inputs){
  if(this.guarded&&currentTime>=this.until){
   if(this.i){this.i=0;this.buf.fill(0)}
   return true
  }
  const x=inputs[0]?.[0];
  if(x)for(let n=0;n<x.length;n++){
   this.buf[this.i++]=x[n];
   if(this.i===this.buf.length){
    this.port.postMessage({x:this.buf,t:currentTime-(this.buf.length-x.length)/sampleRate},[this.buf.buffer]);
    this.buf=new Float32Array(1024);this.i=0;
   }
  }
  return true;
 }
}
registerProcessor('local-tap',LocalTap);
