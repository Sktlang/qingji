// Classic worker: the packaged MediaPipe WASM bootstrap uses importScripts.
let busy=false;
self.onmessage=async({data})=>{
 if(busy)return;
 busy=true;
 try{
  const {processSession}=await import('./learning-replay.mjs');
  const result=await processSession(data,(done,total)=>postMessage({type:'progress',done,total}));
  postMessage({type:'done',result})
 }catch(e){postMessage({type:'error',message:String(e.message||'').slice(0,240)})}
 finally{busy=false}
};
