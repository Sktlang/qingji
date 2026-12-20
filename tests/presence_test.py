"""Offline entry/absence/re-entry with simulated landmarks, lake illustration + WAV and no user sensors."""
from browser_test import *
import time

def fixtures(pg):
    pg.evaluate("""async source=>{
      const photo=new Image();photo.src='data:image/png;base64,'+source;await photo.decode();
      const c=document.createElement('canvas');c.width=640;c.height=480;
      const g=c.getContext('2d');window.inRoom=false;window.stalled=false;
      const render=()=>{
       if(stalled)return;
       if(inRoom)g.drawImage(photo,0,0,820,615,0,0,640,480);
       else{g.fillStyle='#303f42';g.fillRect(0,0,640,480)}
      };render();window.redraw=setInterval(render,55);
      const get=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia=async opt=>{
       if(opt.audio)return get(opt);
       gets.push('video');return c.captureStream(20)
      };
      const ui=await import('./companion.mjs');
      const orig=ui.Companion.prototype.presence;
      window.changes=[];
      ui.Companion.prototype.presence=function(here,reason){
        window.watchTest=this;changes.push([here,performance.now()]);return orig.call(this,here,reason)
      }
    }""",data(scene_path()))

def stats(s):
    days=sorted(x.stem for x in s.diary.dayfiles())
    if not days:return []
    return s.diary.handle('trend',{'from':days[0],'to':days[-1]})['blocks']

def inspect(pg):
    return pg.evaluate("""()=>({off:dev.off,active:dev.gate?.active,visible:dev.cameraLive(),frames:dev.frames.length,
      pooled:dev.pool.length,ring:dev.count,trace:dev.trace?.length,valid:dev.ready(),audio:dev.mic?.getTracks()[0].enabled,
      held:dev.held,signals:window.changes?.slice(-4),duration:window.watchTest?.tracker.duration,count:window.watchTest?.tracker.count,
      waiting:dev.gather?.pending?.label,last:dev.lastTime,cameraTime:dev.frameId(),qual:dev.video.getVideoPlaybackQuality().totalVideoFrames})""")

def present(pg):
    pg.evaluate("window.inRoom=true")
    poll(pg,'dev.gate.active')
    assert pg.evaluate("dev.mic.getTracks()[0].enabled")

def away(pg):
    poll(pg,'!dev.gate.active')
    assert pg.evaluate("""!dev.off&&!dev.held&&!dev.audioLive&&!dev.soundReady&&!dev.count&&!dev.frames.length&&!dev.pool.length&&
      !dev.ready().some(Boolean)&&!dev.mic.getTracks()[0].enabled&&dev.ring.every(v=>v===0)&&!dev.recentSound()&&
      (!dev.trace||(!dev.trace.length&&dev.trace.pcm.every(v=>v===0)))&&!dev.gather?.pending"""),inspect(pg)
    expect(pg.locator('#level')).to_be_hidden()
    expect(pg.locator('#traceOn')).to_be_hidden()
    expect(pg.locator('#pairState')).to_be_hidden()
    expect(pg.locator('#companion .askAt')).to_be_hidden()
    expect(pg.locator('#companion .busyAt')).to_be_hidden()
    expect(pg.locator('#companion .viewLast')).to_be_hidden()
    expect(pg.locator('#soundState')).to_have_text('已静音')
    assert pg.evaluate('!document.querySelector("#meter").value')

def run(pg,s):
    pg.locator('#extraTools > summary').click();pg.check('#inspectSound')
    snap(pg,'presence-home')
    press(pg,'start');wait(pg,'companion')
    assert pg.evaluate("gets")==['video','audio']
    pg.wait_for_timeout(5200)
    away(pg)
    assert not stats(s)
    pg.evaluate("inRoom=true")
    pg.wait_for_timeout(450)
    away(pg)
    pg.evaluate('inRoom=false')
    pg.wait_for_timeout(630)
    away(pg)
    assert not stats(s)
    print('PASS no initial activity prompt, no audio or stats with an empty view or a 450ms passerby',flush=True)
    present(pg)
    pg.locator('#companion .choices').get_by_text('学习',exact=True).click()
    poll(pg,'dev.ready().every(Boolean)')
    poll(pg,'watchTest.tracker.count>=1')
    expect(pg.locator('#companion .viewLast')).to_be_visible()
    assert pg.evaluate('dev.frames.length>4&&dev.trace.length>8000')
    snap(pg,'presence-active')
    pg.evaluate("document.querySelector('#companion .editAt').click()")
    expect(pg.locator('#companion .askAt')).to_be_visible()
    t=time.monotonic();pg.evaluate('inRoom=false');away(pg)
    delay=time.monotonic()-t
    assert delay<2,delay
    assert pg.evaluate('watchTest.away&&!watchTest.recent')
    poll(pg,'!watchTest.tracker.pending && !watchTest.tracker.dirty.size')
    before=stats(s)
    assert before and sum(b['counts'][7] for b in before)>0,before
    old=inspect(pg)
    snap(pg,'presence-away')
    press(pg,'mask');expect(pg.locator('#camera')).to_be_visible();away(pg)
    press(pg,'mask');expect(pg.locator('#camera')).to_be_hidden()
    pg.evaluate("""()=>{
      for(let j=0;j<25;j++)dev.audio(new Float32Array(1024).fill(.3));
      inject('eyes');dev.capture({mode:'audio',media:['ignored'],label:'cough'});
      document.querySelector('#companion .choices button').click()
    }""")
    pg.wait_for_timeout(6150)
    away(pg)
    new=inspect(pg)
    assert (new['count'],new['duration'])==(old['count'],old['duration']) and before==stats(s)
    assert pg.evaluate("watchTest.tracker.activity==='学习'&&watchTest.away")
    print('PASS simulated landmarks + YAMNet. Same active ms and events after 6s of off-camera coughs:',old['duration'],old['count'],'pause observed within %.3fs incl. test checks'%delay,flush=True)
    # Long absences can ask about a changed activity, but cannot backfill the interval.
    pg.evaluate('watchTest.awayAt-=61000')
    present(pg)
    expect(pg.locator('#companion .why')).to_contain_text('欢迎回来')
    expect(pg.locator('#companion .askHeader')).to_contain_text('学习')
    assert pg.evaluate("watchTest.tracker.activity===''")
    expect(pg.locator('#companion .retro')).to_be_hidden()
    pg.locator('#companion .choices').get_by_text('休息',exact=True).click()
    poll(pg,'dev.ready().every(Boolean)')
    poll(pg,'watchTest.tracker.duration>'+str(old['duration']+1200))
    # Stop delivering frames while leaving the video and its most recent face on screen.
    pg.evaluate('stalled=true')
    away(pg);pg.wait_for_timeout(800);away(pg)
    expect(pg.locator('#statusText')).to_contain_text('画面中断')
    expect(pg.locator('#companion .duration')).to_contain_text('画面中断')
    assert pg.evaluate('dev.cam.getVideoTracks()[0].readyState==="live"')
    print('PASS camera freeze paused with video track still live',flush=True)
    pg.evaluate('stalled=false');present(pg);poll(pg,'dev.ready()[3]')
    press(pg,'settings');assert pg.evaluate('dev.held&&dev.tracks.every(t=>!t.enabled)')
    pg.evaluate('inRoom=false')
    pg.locator('#prefs .x').click()
    poll(pg,'!dev.held');pg.wait_for_timeout(1900);away(pg)
    press(pg,'manual');wait(pg,'check')
    expect(pg.locator('#listening')).to_be_hidden()
    assert pg.locator('#symptoms [aria-pressed=true]').count()==0
    press(pg,'skip');pg.wait_for_timeout(1100);away(pg)
    press(pg,'start');wait(pg,'modes')
    assert pg.evaluate("dev.tracks.every(t=>t.readyState==='ended')")
    assert not s.diary.read()['items']
    rows=stats(s)
    assert {'学习','休息'}<={r['activity'] for r in rows}
    assert all(not (a['end']>b['start'] and b['end']>a['start']) for i,a in enumerate(rows) for b in rows[i+1:])
    print('PASS activity handoff, no stale samples on manual entry, settings recheck, stopped tracks',flush=True)

def only_sound(pg,s):
    pg.uncheck('#face');pg.uncheck('#body')
    expect(pg.locator('#presenceHint')).to_contain_text('离开后仍会')
    assert not pg.is_checked('#presenceOnly')
    pg.check('#presenceOnly');expect(pg.locator('#toast')).to_be_hidden();snap(pg,'presence-sound')
    press(pg,'start');wait(pg,'mask');away(pg)
    present(pg);poll(pg,'dev.ready()[3]')
    assert pg.evaluate('dev.cfg.presenceOnly&&!dev.frames.length&&!dev.pool.length&&!dev.ready().slice(0,3).some(Boolean)')
    expect(pg.locator('#faceState')).to_have_text('未启用')
    expect(pg.locator('#bodyState')).to_have_text('未启用')
    existing=pg.locator('#companion .autoGroup').text_content()
    pg.evaluate('inject("nose")')
    assert '皱鼻' not in pg.locator('#companion .autoGroup').text_content()
    assert '皱鼻' not in existing
    pg.evaluate('inRoom=false');away(pg);press(pg,'start');wait(pg,'modes')
    print('PASS sound with camera only for presence. Zero saved frames or motion signals.',flush=True)
    for interval in ('-1','0'):
        press(pg,'settings');pg.select_option('#interval',interval);press(pg,'apply')
        press(pg,'start');wait(pg,'mask');present(pg)
        expect(pg.locator('#companion .askAt')).to_be_hidden()
        pg.evaluate('inRoom=false');away(pg)
        pg.evaluate('watchTest.awayAt-=65000');present(pg)
        expect(pg.locator('#companion .askAt')).to_be_hidden()
        pg.evaluate('inRoom=false');away(pg)
        press(pg,'start');wait(pg,'modes')
    print('PASS frequency-change-only and disabled settings never ask on return',flush=True)
    # Cancel the 1.2 second pending group if the person leaves.
    pg.check('#face');pg.uncheck('#inspectSound');press(pg,'single')
    press(pg,'start');wait(pg,'mask');away(pg)
    present(pg)
    pg.evaluate("()=>{inject();if(!dev.gather.pending)throw Error('not pending');inRoom=false}")
    away(pg);pg.wait_for_timeout(1800)
    expect(pg.locator('#check')).to_be_hidden();away(pg)
    press(pg,'start')
    pg.evaluate("""()=>{
      window.gets=[];
      navigator.mediaDevices.getUserMedia=async opt=>{gets.push(opt.video?'video':'audio');throw new DOMException('test denial','NotAllowedError')};
    }""")
    press(pg,'start');expect(pg.locator('#notice')).to_contain_text('无法判断是否在场')
    assert pg.evaluate("gets")==['video'] and pg.evaluate("dev.off&&!dev.mic")
    print('PASS no late single-mode prompt, camera denial never tries microphone',flush=True)

if __name__=='__main__':
    with tempfile.TemporaryDirectory() as folder,sync_playwright() as p:
        errors=[];attempts=[]
        s=serve(folder,lambda *args:attempts.append(True))
        b=launch(p,'--use-file-for-fake-audio-capture='+str(ROOT/'tmp'/'1-19111-A-24.wav'))
        pg=b.new_page(viewport={'width':1190,'height':790})
        try:
            only_local(pg,s,errors);setup(pg);fixtures(pg)
            run(pg,s);only_sound(pg,s)
            assert not errors and not attempts,(errors,attempts)
            print('PASS no page errors, no remote traffic, temporary directory only',flush=True)
        except Exception:
            print(inspect(pg),errors,flush=True);snap(pg,'presence-failure');raise
        finally:b.close();s.shutdown();s.server_close()
