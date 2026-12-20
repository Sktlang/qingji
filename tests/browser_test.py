"""Exercise the app in Edge/Chromium. No real sensor or external network is needed."""
from probe import *
from scenery import geometry,scene_path,video_fixture
import datetime as dt
from playwright.sync_api import expect
from urllib.parse import urlsplit

fakes=['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream']
edge=Path(os.environ['ProgramFiles(x86)'])/'Microsoft/Edge/Application/msedge.exe'
if '--bundled' in sys.argv:
    sys.path.insert(0,str(ROOT/'tools'))
    from release_full import DIST
    edge=DIST/'Runtime/chrome.exe'
    assert edge.is_file(),edge
def launch(p,*opts):
    if '--bundled' in sys.argv:opts=(*opts,*api.OFFLINE_ARGS)
    if '--cpu' in sys.argv:opts=(*opts,'--disable-gpu')
    return p.chromium.launch(executable_path=str(edge if edge.exists() and '--chromium' not in sys.argv else exe),
                             headless=True,args=[*fakes,*opts])
def only_local(page,server,errors):
    page.set_default_timeout(9500)
    page.on('pageerror',lambda e:errors.append(e.message))
    def route(r):
        u=urlsplit(r.request.url)
        if u.scheme in ('http','https') and u.netloc!=server.host:
            errors.append('Unexpected remote resource');r.abort()
        else:r.continue_()
    page.route('**/*',route)
    page.goto(server.url,wait_until='networkidle')
    # These suites exercise the pre-existing, non-recording mode.
    if page.locator('#filmMode').get_attribute('aria-pressed')=='true':
        page.locator('#ongoing').click()
    expect(page.locator('#notice')).to_be_hidden()
def more_options(page):
    if not page.locator('#extraTools').evaluate('(e)=>e.open'):
        page.locator('#extraTools > summary').click()
def press(page,k):
    if k=='collectPhotos':more_options(page)
    if k in ('lake','settings','trend','history','about') and page.locator('#railMore').is_visible() and not page.locator('#'+k).is_visible():
        page.locator('#railMore').click()
    page.locator('#'+k).click()
def poll(page,expression):
    for _ in range(95):
        if page.evaluate(expression):return
        page.wait_for_timeout(100)
    raise AssertionError(expression)
def wait(page,k):page.locator('#'+k).wait_for(state='visible')
def snap(page,name):page.screenshot(path=str(ROOT/'tmp'/(name+'.png')),full_page=True,animations='disabled')
def setup(page):
    geometry(page)
    page.evaluate("""async()=>{
        window.ml=await import('./sensors.mjs');
        const orig=ml.Session.prototype.open;
        ml.Session.prototype.open=function(){window.dev=this;return orig.call(this)};
        window.gets=[];
        const media=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
        navigator.mediaDevices.getUserMedia=cfg=>{gets.push(cfg.video?'video':'audio');return media(cfg)};
        window.inject=(label='eyes')=>{const canv=document.createElement('canvas');canv.width=320;canv.height=240;
          const g=canv.getContext('2d');
          const pics=['#65b6a6','#0c9386','#51a187'].map((fill,i)=>{
            g.fillStyle=fill;g.fillRect(0,0,320,240);g.fillStyle='white';g.beginPath();g.arc(114+i*33,98+i*15,24,0,2*Math.PI);g.fill();
            return canv.toDataURL('image/jpeg',.77)});
          dev.capture({label,reason:'用于测试的图形',mode:'image',media:pics,offsets:[0,315,487]})};
        }""")
def camera_and_diary(p,server,attempts,errors):
    b=launch(p,'--use-file-for-fake-video-capture='+video_fixture())
    page=b.new_page(viewport={'width':1160,'height':775})
    try:
        only_local(page,server,errors);setup(page)
        assert page.evaluate('gets.length')==0
        assert page.locator('#moods button').count()==6
        for id in ('homePaper','lakePaper'):
            if id=='lakePaper':
                press(page,'lake');expect(page.locator('#jot')).to_be_enabled()
            original=page.locator('#'+id+' p').inner_text()
            page.locator('#'+id+' button').last.click()
            assert page.locator('#'+id+' p').inner_text()!=original
            page.locator('#'+id+' button').first.click()
            if id=='lakePaper':page.locator('#calendar .x').click()
        press(page,'manual');page.fill('#note','skip-sentinel');press(page,'skip')
        assert not server.diary.read()['items'] and page.evaluate('gets.length')==0
        press(page,'manual');page.locator('#symptoms [data-label=sniff]').click();page.fill('#note','<demo> feelings kept local')
        page.locator('#moods button').first.click();press(page,'save');wait(page,'home')
        press(page,'lake');wait(page,'dayNotes article')
        assert '<demo>' in page.locator('#dayNotes').inner_text()
        assert page.locator('#dayNotes demo').count()==0
        page.locator('#days [aria-current]').focus();page.keyboard.press('ArrowLeft')
        press(page,'jot');page.fill('#memoText','晚霞好漂亮');press(page,'keepMemo')
        expect(page.locator('#dayNotes')).to_contain_text('晚霞好漂亮')
        page.locator('[data-seal=fly]').click()
        expect(page.locator('[data-seal=fly]')).to_have_attribute('aria-pressed','true')
        page.locator('#calendar .x').click()
        page.reload(wait_until='networkidle');setup(page);press(page,'lake')
        page.locator('#days [aria-current]').focus();page.keyboard.press('ArrowLeft')
        expect(page.locator('[data-seal=fly]')).to_have_attribute('aria-pressed','true')
        page.locator('[data-seal=fly]').click();expect(page.locator('[data-seal=fly]')).to_have_attribute('aria-pressed','false')
        page.on('dialog',lambda d:d.accept())
        page.locator('#dayNotes article button').click();expect(page.locator('#dayNotes article')).to_have_count(0)
        press(page,'today');page.locator('#days [aria-current]').focus();page.keyboard.press('ArrowRight')
        expect(page.locator('#jot')).to_be_disabled();expect(page.locator('[data-seal=fly]')).to_be_disabled()
        page.locator('#calendar .x').click()
        press(page,'history');wait(page,'entries article');press(page,'clearAll')
        expect(page.locator('#entries article')).to_have_count(0);page.locator('#records .x').click()
        assert not server.diary.file.exists() and not attempts
        print('PASS paper, calendar, future dates, skip, save, reload, remove, clear, no hardware',flush=True)
        press(page,'single');press(page,'settings');page.locator('#allowCough').uncheck();press(page,'apply')
        assert '咳嗽' not in page.locator('#soundTypes').inner_text()
        press(page,'start');wait(page,'mask');poll(page,'dev.frames.length>4 && dev.audioLive')
        assert page.evaluate("gets")==['video','audio']
        expect(page.locator('#camera')).to_be_hidden()
        assert page.evaluate('dev.tracks.every(t=>t.enabled) && dev.frames.length<=32')
        snap(page,'liveHidden');press(page,'mask');expect(page.locator('#camera')).to_be_visible();press(page,'mask')
        press(page,'lake');assert page.evaluate('dev.held && dev.tracks.every(t=>!t.enabled) && !dev.frames.length')
        page.locator('#calendar .x').click();poll(page,'!dev.held&&dev.gate.active')
        page.evaluate('inject()');wait(page,'check')
        assert page.evaluate('dev.held && dev.tracks.every(t=>!t.enabled) && dev.ring.every(v=>!v)')
        assert not page.locator('#sample img').count()
        snap(page,'locked');press(page,'reveal');expect(page.locator('#sample img')).to_have_count(3)
        page.locator('#sample img').first.click();page.locator('.enlarge button').click()
        press(page,'falseHit');wait(page,'home')
        poll(page,'dev.gate.active')
        assert not server.diary.file.exists() and not attempts and not page.locator('#sample img').count()
        page.evaluate('inject()');expect(page.locator('#check')).to_be_hidden()
        page.evaluate("inject('nose')");page.fill('#note','not-in-request-3322')
        press(page,'askCloud');wait(page,'prefs');page.select_option('#provider','ark');page.fill('#key','dummy-demo');press(page,'apply');wait(page,'consent')
        assert not attempts;expect(page.locator('#reviewMedia img')).to_have_count(3)
        snap(page,'ask');press(page,'cancelCloud');assert not attempts
        press(page,'askCloud');press(page,'sendOnce');wait(page,'aiResult')
        assert len(attempts)==1 and 'not-in-request-3322' not in json.dumps(attempts)
        assert '眨眼' in page.locator('#aiResult').inner_text()
        press(page,'skip');wait(page,'home');assert not server.diary.file.exists()
        poll(page,'dev.gate.active')
        page.evaluate("inject('nose')");press(page,'askCloud');wait(page,'consent')
        page.evaluate("""()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});
          document.dispatchEvent(new Event('visibilitychange'))}""")
        expect(page.locator('#consent')).to_be_hidden();expect(page.locator('#askCloud')).to_be_hidden()
        # Keep the simulated window hidden through the 300 ms tray/PiP grace period.
        poll(page,"dev.tracks.every(t=>t.readyState==='ended') && !dev.frames.length && !dev.video.srcObject")
        page.evaluate("()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'))}")
        press(page,'skip');wait(page,'start')
        assert len(attempts)==1
        print('PASS masked capture, paused devices, misreport, per-event confirmation, no feeling text sent, hidden cleanup',flush=True)
    except Exception:
        snap(page,'qa_failure');print(page.locator('body').inner_text()[:1400],errors,flush=True);raise
    finally:b.close()

def audio_case(p,server,attempts,errors):
    audio=ROOT/'tmp'/'1-19111-A-24.wav'
    b=launch(p,'--use-file-for-fake-audio-capture='+str(audio))
    try:
        page=b.new_page(viewport={'width':1080,'height':760});only_local(page,server,errors);setup(page)
        press(page,'single');page.uncheck('#face');page.uncheck('#body')
        press(page,'start')
        wait(page,'check')
        print('Audio capture',page.locator('#symptoms [aria-pressed=true]').first.inner_text(),page.locator('#sampleNote').inner_text(),flush=True)
        assert page.evaluate("gets")==['audio'] and page.locator('#sample audio').count()==1
        assert page.evaluate("document.querySelector('#sample audio').paused")
        snap(page,'audio')
        press(page,'askCloud')
        page.select_option('#provider','custom');page.fill('#base','https://example.com/v1')
        page.fill('#reviewModel','dummy-audio');page.fill('#key','local-only')
        press(page,'apply');wait(page,'consent');before=len(attempts)
        assert page.locator('#reviewMedia audio').count()==1
        press(page,'sendOnce');wait(page,'aiResult');assert len(attempts)==before+1
        assert attempts[-1][0]=='example.com'
        assert '咳嗽' in page.locator('#aiResult').inner_text()
        press(page,'save');wait(page,'home')
        wait(page,'soundState');press(page,'start');expect(page.locator('#soundState')).to_be_hidden()
        assert page.evaluate("dev.tracks.every(t=>t.readyState==='ended')")
        assert set(server.diary.read()['items'][0])=={'id','stamp','label','mood','note','day'}
        print('PASS microphone via public WAV, real audio model, optional feelings, audio-only custom review stub, storage fields',flush=True)
    except Exception:
        print(page.locator('body').inner_text()[:750],errors,flush=True);snap(page,'audio_failure');raise
    finally:b.close()

def vision_case(p,server,errors):
    b=launch(p)
    try:
        page=b.new_page();only_local(page,server,errors);setup(page)
        # Illustration and simulated landmarks. Never read actual camera hardware.
        page.evaluate("""async source=>{
         const img=new Image();img.src='data:image/png;base64,'+source;await img.decode();
         const canvas=document.createElement('canvas');canvas.width=640;canvas.height=480;
         const g=canvas.getContext('2d');
         const render=()=>g.drawImage(img,0,0,820,615,0,0,640,480);
         render();window.redraw=setInterval(render,60);
         navigator.mediaDevices.getUserMedia=async opt=>{
           if(opt.audio)throw new DOMException('test denied','NotAllowedError');
           return canvas.captureStream(18)
         }
        }""",data(scene_path()))
        press(page,'start');wait(page,'mask')
        expect(page.locator('#notice')).to_contain_text('麦克风')
        expect(page.locator('#faceState')).to_have_text('识别中',timeout=12000)
        expect(page.locator('#bodyState')).to_have_text('识别中',timeout=12000)
        assert page.evaluate('dev.detect.faceReady&&dev.detect.bodyReady')
        print('PASS hidden static vision, face + shoulders, microphone denial fallback. Frames in buffer:',page.evaluate('dev.frames.length'),flush=True)
        page.keyboard.press('Escape');expect(page.locator('#mask')).to_be_hidden()
        page.evaluate("()=>{clearInterval(redraw);navigator.mediaDevices.getUserMedia=async()=>{throw new DOMException('test denied','NotAllowedError')}}")
        press(page,'start');expect(page.locator('#notice')).to_contain_text('权限未获允许')
        press(page,'manual');wait(page,'check');press(page,'skip')
        print('PASS device permission denial and manual fallback',flush=True)
    except Exception:
        print(page.locator('body').inner_text()[:750],errors,flush=True);snap(page,'vision_failure');raise
    finally:b.close()

if __name__=='__main__':
    attempts=[];errors=[]
    def offline(host,path,key,payload):
        attempts.append([host,path,payload]);label='eyes' if 'image_url' in payload['messages'][0]['content'][0] else 'cough'
        return {'choices':[{'message':{'content':json.dumps({'label':label})}}]}
    with tempfile.TemporaryDirectory() as folder,sync_playwright() as p:
        s=serve(folder,offline)
        try:
            camera_and_diary(p,s,attempts,errors)
            audio_case(p,s,attempts,errors)
            vision_case(p,s,errors)
            assert len(attempts)==2 and not errors,(errors,len(attempts))
            print('All browser tests passed, zero remote page requests, two local mock reviews.',flush=True)
        finally:s.shutdown();s.server_close()

