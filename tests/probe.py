from pathlib import Path
import os,sys,threading,tempfile,json,time,base64,subprocess
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
import assistant_local as api
exe=next(Path(os.environ['LOCALAPPDATA'],"ms-playwright").glob("chromium_headless_shell-*/**/chrome-headless-shell.exe"))
def serve(folder,transmit=api.post_model):
 server=api.LocalServer(folder,transmit)
 t=threading.Thread(target=server.serve_forever,daemon=True);t.start()
 return server
def browser(p,*flags):
 return p.chromium.launch(executable_path=str(exe),headless=True,args=['--enable-unsafe-swiftshader','--disable-background-timer-throttling',*flags])
def data(path):return base64.b64encode(path.read_bytes()).decode()
if __name__=='__main__':
 with tempfile.TemporaryDirectory() as folder, sync_playwright() as p:
  s=serve(folder);b=browser(p);page=b.new_page()
  page.on('pageerror',lambda e:print('exception',e,flush=True))
  page.on('console',lambda msg:print(msg.type,msg.text[:345],flush=True) if msg.type=='error' else None)
  page.goto(s.url)
  print("LOAD",page.evaluate("""async()=>{
   window.ml=await import('./sensors.mjs');window.lib=await import('./detector.mjs');
   window.models=await ml.getModels({face:true,body:true,sound:true});return Object.keys(models)}"""),flush=True)
  from scenery import scene_path
  for name in [scene_path().name]:
   print(name,page.evaluate("""async src=>{
    const im=new Image();im.src="data:image/png;base64,"+src;await im.decode();
    const c=document.createElement('canvas');c.width=640;c.height=Math.round(im.height*640/im.width);
    c.getContext('2d').drawImage(im,0,0,c.width,c.height);
    const t=performance.now(),f=models.face.detectForVideo(c,t),p=models.pose.detectForVideo(c,t);
    return [lib.faceValues(f),lib.shoulderValues(p,c.width/c.height),performance.now()-t]
   }""",data(ROOT/'tmp'/name)),flush=True)
  for wav in (ROOT/'tmp').glob('*.wav'):
   audio=subprocess.check_output(['ffmpeg','-loglevel','error','-i',str(wav),'-f','f32le','-ar','16000','-ac','1','-'])
   print(wav.name,page.evaluate("""async b=>{
    const a=new Float32Array(Uint8Array.from(atob(b),x=>x.charCodeAt(0)).buffer);
    let peak={},d=new lib.Detector({}),events=[];
    for(let i=0;i+15600<a.length;i+=6144){
     const x=a.slice(i,i+15600),scores=ml.scoreAudio(models.audio,x);
     for(const [k,v] of Object.entries(scores))peak[k]=Math.max(v,peak[k]||0);
     let c=d.audio(i/16,scores,Math.sqrt(x.reduce((s,v)=>s+v*v,0)/x.length));
     if(c)events.push(c.label);
    }
    return [Object.entries(peak).sort((a,b)=>b[1]-a[1]).slice(0,6),events];
   }""",base64.b64encode(audio).decode()),flush=True)
  b.close();s.shutdown();s.server_close()
