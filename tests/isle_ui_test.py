"""Offline browser test. No real images, models, microphone or API calls."""
from probe import ROOT, browser, serve, sync_playwright
from dual_ui_test import video,prepare
from dual_test import signal
from playwright.sync_api import expect
from urllib.parse import urlsplit
from PIL import Image
import tempfile,uuid,hashlib,base64,io,json,threading

def main():
    calls=[];errors=[]
    start=threading.Event();go=threading.Event()
    def mock(host,path,key,body):
        assert host=='vision.example.net' and path=='/v1/chat/completions'
        assert key=='synthetic-not-a-key' and body['model']=='my-lab/ocular'
        content=body['messages'][0]['content']
        assert len(content)==3 and not any(k in str(body) for k in ['input_audio','input_video','human','synthetic-not-a-key'])
        images=[Image.open(io.BytesIO(base64.b64decode(item['image_url']['url'].split(',')[1]))) for item in content[1:]]
        if images[0].size==(128,128):
            calls.append('probe')
            colors=[]
            start.set();assert go.wait(8)
            for image in images:
                assert len(image.getcolors())==1
                r,g,b=image.getpixel((3,4))
                colors.append('BLUE' if b>200 else 'YELLOW' if r>180 and g>180 else 'RED' if r>180 else 'GREEN')
            reply=','.join(colors)
        else:
            assert all(i.size==(1024,768) for i in images)
            calls.append('images')
            reply=json.dumps(dict(motion='head',verdict='possible',evidence='abrupt'))
        return {'choices':[{'message':{'content':reply}}]}
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as td,sync_playwright() as play:
        s=serve(td,mock);b=browser(play,'--disable-gpu')
        try:
            d=s.diary
            d.handle('learnPrefs',dict(auto=False,use=True,minutes=5))
            rid,t=prepare(d,video())
            for ms in [70,83,107,910,2110,3920,6000,6910]:
                d.handle('status',dict(key=uuid.uuid4().hex,stamp=t+ms,recording=rid,via='quick',kind='urge' if ms<100 else 'felt',
                    labels=[],intensity=0,activity='',moods=[],note=''))
            plan=d.handle('learnPlan',{})
            flow={'face':[[t+i*50,512]+[90]*13 for i in range(140)],'pose':[],'sound':[],'classes':[]}
            burst=dict(kind='largeFace',motion='mouth',burst=True,start=t+3000,at=t+3320,x=[1.2]*12)
            data=dict(frames=140,usable=140,sound=True,events=[],gaps=[],flow=flow,bursts=[burst],
                      signals=dict(largeFace=[],focus=[],shriek=[]))
            d.handle('learnPart',dict(epoch=plan['epoch'],part=0,id=rid,tag=plan['jobs'][0]['tag'],data=data))
            digest=hashlib.sha256(d.recordings.path(rid).read_bytes()).hexdigest()
            p=b.new_page(viewport=dict(width=1330,height=865),reduced_motion='reduce')
            p.on('pageerror',lambda e:errors.append(str(e)[:210]))
            p.set_default_timeout(6200)
            def intercept(r):
                u=urlsplit(r.request.url)
                if u.scheme.startswith('http') and u.netloc!=s.host:errors.append('browser network');r.abort()
                else:r.continue_()
            p.route('**/*',intercept)
            p.add_init_script("window.devices=0;navigator.mediaDevices.getUserMedia=async()=>{window.devices++;throw Error('blocked')}")
            p.goto(s.url,wait_until='networkidle')
            loc=p.locator
            def click(k):loc('#'+k).click()
            def snap(k):p.screenshot(path=str(ROOT/'tmp'/('star-'+k+'.png')),animations='disabled')
            def pack():return p.evaluate("()=>[...document.querySelectorAll('.dialogBody,#study,#workspace,#deskField,#deskNext,#archive,#stage,#filmTrack,#avCards,#cueBar,#workbench .deskIntro')].filter(el=>el.clientWidth&&el.scrollWidth>el.clientWidth+3).map(el=>[el.id,el.clientWidth,el.scrollWidth])")
            def panel():
                expect(loc('#timePeek')).to_be_visible()
                assert p.evaluate("()=>{let b=timePeek.getBoundingClientRect();return b.left>=4&&b.right<=innerWidth-4&&b.top>=3&&b.bottom<=innerHeight-3}")
            click('petDeck');snap('home');click('railToggle')
            expect(loc('#workspaceRail')).to_be_hidden()
            p.reload(wait_until='networkidle');expect(loc('#workspaceRail')).to_be_hidden()
            p.keyboard.press('Control+b');expect(loc('#workspaceRail')).to_be_visible()
            click('movies');expect(loc('#laneAV .timePin')).to_have_count(1)
            pin=loc('#laneMine .pinCluster').first
            pin.hover();panel()
            expect(loc('#timePeek')).to_contain_text('3 处相邻')
            assert p.evaluate('filmVideo.paused')
            snap('cluster');p.keyboard.press('Escape')
            expect(loc('#timePeek')).to_be_hidden();expect(loc('#archive')).to_be_visible()
            p.mouse.move(4,4)
            other=loc('#laneAV .timePin').first
            other.focus();panel();expect(loc('#timePeek')).to_contain_text('快速大动作')
            other.press('ArrowDown');assert p.evaluate("document.activeElement.closest('.timePeek')!==null")
            p.keyboard.press('Escape');expect(loc('#timePeek')).to_be_hidden()
            for w,h in [(1330,865),(960,690),(768,950),(390,844),(340,780)]:
                p.set_viewport_size({'width':w,'height':h})
                click('railToggle');expect(loc('#workspaceRail')).to_be_hidden()
                assert not pack(),pack()
                print('Timeline hover',w,flush=True)
                loc('#laneMine .timePin').last.hover()
                panel();p.keyboard.press('Escape')
                if w==1330:snap('folded')
                p.keyboard.press('Control+b');expect(loc('#workspaceRail')).to_be_visible()
            p.set_viewport_size({'width':1370,'height':900})
            pin.hover();panel();loc('#timePeek .peekActions button').first.click()
            expect(loc('#clipBox')).to_be_visible()
            assert not calls and not errors,errors
            print('PASS virtual pet, collapsible rail, retained setting, jump, grouped markers, focus, no autoplay, narrow edges',flush=True)
            click('learnOptions');click('tabDual')
            expect(loc('#avCards')).to_contain_text('快速大动作')
            click('avPermit')
            expect(loc('#prefs')).to_be_visible()
            expect(loc('#avError')).to_contain_text('API 地址')
            expect(loc('#avPermit')).to_have_attribute('aria-pressed','false')
            click('prefsCancel')
            click('reviewSettings')
            p.select_option('#provider','custom')
            p.select_option('#reviewProtocol','chat')
            loc('#base').fill('https://old.example.net/v1')
            loc('#key').fill('placeholder')
            loc('#base').fill('https://vision.example.net/v1')
            expect(loc('#key')).to_have_value('')
            loc('#reviewModel').fill('my-lab/ocular')
            click('reviewProbe')
            expect(loc('#probeStatus')).to_contain_text('API Key')
            expect(loc('#avPermit')).to_have_attribute('aria-pressed','false')
            expect(loc('#prefs')).to_be_visible()
            assert not calls and not s.cloud.service
            snap('api')
            loc('#key').fill('synthetic-not-a-key')
            p.once('dialog',lambda d:d.accept());click('reviewProbe')
            assert start.wait(6),calls
            expect(loc('#avPermit')).to_be_disabled()
            expect(loc('#base')).to_be_disabled()
            go.set()
            expect(loc('#probeStatus')).to_contain_text('测试通过')
            click('apply')
            expect(loc('#prefs')).to_be_hidden()
            expect(loc('#reviewName')).to_contain_text('my-lab/ocular')
            assert calls==['probe']
            p.once('dialog',lambda d:d.dismiss());click('avPermit')
            expect(loc('#prefs')).to_be_hidden()
            expect(loc('#avPermit')).to_have_attribute('aria-pressed','false')
            assert calls==['probe']
            p.once('dialog',lambda d:d.accept());click('avPermit')
            expect(loc('#avCards')).to_contain_text('动作类型不同',timeout=14500)
            assert calls[0]=='probe' and calls[1:] and set(calls[1:])=={'images'},calls
            expect(loc('#key')).to_have_value('')
            expect(loc('#avCards')).to_contain_text('本机同步复核')
            expect(loc('#avCards')).to_contain_text('头部')
            p.select_option('#avCards .avType select','nose')
            loc('[data-kind=largeFace][data-mark=possible]').click()
            expect(loc('#avTotals')).to_contain_text('确认 1')
            click('reviewSettings')
            expect(loc('#base')).to_be_disabled()
            expect(loc('#key')).to_be_disabled()
            expect(loc('#aiState')).to_contain_text('正在自动发送')
            click('aiStop')
            expect(loc('#base')).to_be_enabled()
            expect(loc('#aiState')).to_contain_text('未开启')
            click('prefsCancel')
            expect(loc('#avPermit')).to_have_text('开启本次复核')
            assert s.cloud.service is None
            state=d.handle('learnState',{})
            assert 'synthetic-not-a-key' not in str(d.study.profile())
            assert 'synthetic-not-a-key' not in p.evaluate('JSON.stringify([localStorage,sessionStorage])')
            assert state['longs'][0]['items'][0]['humanMotion']=='nose'
            assert state['fusion']['totals']['largeFace']==[1,0,1] and state['fusion']['totals']['action']==[1,0,1]
            assert state['fusion']['totals']['nose']==[1,0,1]
            assert state['fusion']['rounds']==0
            assert not errors and not p.evaluate('devices'),errors
            assert digest==hashlib.sha256(d.recordings.path(rid).read_bytes()).hexdigest()
            print('PASS opt-in, custom Chat Completions probe and review, disagreement, correction, key purge, no clip/audio transmission')
        except Exception:
            print(errors,calls)
            if 'p' in locals():p.screenshot(path=str(ROOT/'tmp'/'star-error.png'))
            raise
        finally:
            go.set();b.close();s.shutdown();s.server_close()

if __name__=='__main__':main()
