"""Artwork and simulated geometry for device-free tests. Never read photographs."""
from pathlib import Path
import subprocess,os,uuid
from PIL import Image,ImageDraw
ROOT=Path(__file__).resolve().parents[1]

def scene_path():
    path=ROOT/'tmp'/'moon-test.png'
    if not path.exists():
        path.parent.mkdir(parents=True,exist_ok=True)
        im=Image.new('RGB',(820,615),'#233d62')
        d=ImageDraw.Draw(im)
        for i in range(78):
            x=(i*421)%820;y=(i*i*53)%340
            d.ellipse((x,y,x+4,y+4),fill='#fff3ba')
        d.ellipse((290,84,530,324),fill='#ffe2a2')
        d.ellipse((259,39,477,268),fill='#233d62')
        d.polygon([(0,320),(260,252),(540,394),(740,241),(820,303),(820,615),(0,615)],fill='#397492')
        d.polygon([(0,263),(130,323),(510,417),(820,328),(820,615),(0,615)],fill='#1b5265')
        d.rectangle((0,405,820,615),fill='#258997')
        for j in range(12):
            x=343+((j*7)%32)
            d.line((x-j*4,411+j*15,820-x+j*3,411+j*15),fill='#fbe6bb',width=3)
        tmp=path.with_name(uuid.uuid4().hex+'.png')
        im.save(tmp);os.replace(tmp,path)
    return path

def video_fixture():
    path=ROOT/'tmp'/'moon-test.y4m'
    if not path.exists():
        tmp=path.with_name(uuid.uuid4().hex+'.y4m')
        subprocess.run(['ffmpeg','-loglevel','error','-loop','1','-framerate','20',
             '-i',str(scene_path()),'-vf','scale=640:480','-pix_fmt','yuv420p','-frames:v','12',str(tmp)],check=True)
        os.replace(tmp,path)
    return str(path)

def geometry(page):
    # Only tests override readCamera. The production landmark extractors remain unmodified.
    page.evaluate("""async()=>{
      const {Session}=await import('./sensors.mjs'),read=Session.prototype.readCamera;
      const neutral=Array.from({length:478},()=>({x:.50,y:.4}));
      for(const [i,x] of [[33,.33],[263,.67],[133,.45],[362,.55],[61,.42],[291,.58]])neutral[i].x=x;
      neutral[14].y=.412;
      const face={faceLandmarks:[neutral],faceBlendshapes:[{categories:[]}],
        facialTransformationMatrixes:[{data:[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]}]};
      const pose=Array.from({length:33},(_,i)=>({x:i===11?.28:i===12?.72:.50,y:i<11?.33:.66,visibility:.96}));
      Session.prototype.readCamera=function(t){
       if(!this.simGeometry&&this.models.face?.close){
        this.simGeometry=true;
        this.models={...this.models,
          face:{detectForVideo:()=>window.inRoom===false?{}:face},
          pose:this.models.pose&&{detectForVideo:()=>window.inRoom===false?{}:{landmarks:[pose]}}}
       }
       return read.call(this,t)
      }
    }""")
