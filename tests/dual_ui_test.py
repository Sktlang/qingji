"""Live local UI, generated VP8+Opus, actual scanner, mocked network; no personal devices."""
from probe import api, ROOT, serve, browser, sync_playwright
from playwright.sync_api import expect
from unittest.mock import patch
from urllib.parse import urlsplit
from dual_test import TEST_HOST,TEST_MODEL,fill_review,signal,packet
from pathlib import Path
import subprocess,time,uuid,hashlib,base64,io,threading,tempfile,json
from PIL import Image

def video(secs=7):
    # No camera, no personal voice, artificial testcard and tone.
    return subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i','testsrc2=size=480x360:rate=20',
        '-f','lavfi','-i','sine=f=820:sample_rate=48000','-af','volume=enable=lt(t\\,1)+gt(t\\,4.6):volume=0',
        '-t',str(secs),'-c:v','libvpx','-threads','2','-deadline','realtime','-cpu-used','7',
        '-g','16','-b:v','400k','-c:a','libopus','-b:a','48k','-ac','1','-f','webm','pipe:1'],
        capture_output=True,check=True).stdout

def prepare(d,webm,audio=True):
    rid=uuid.uuid4().hex
    t=int(time.time()*1000)-150000
    with patch('recording_local.now',return_value=t):
        d.handle('recordStart',dict(id=rid,stamp=t,config='normal-1011' if audio else 'normal-1001',audio=audio,approved=True))
    end=t+7000
    d.recordings.chunk(rid,0,0,t,end,webm)
    d.handle('recordSeal',dict(id=rid,part=0,end=end,reason='stop'))
    d.handle('recordFinish',dict(id=rid,end=end,failed=False))
    return rid,t

def main():
    sent=[];errors=[];webm=video()
    def mock(host,path,key,body):
        assert (host,path,key,body['model'])==(TEST_HOST,'/v1/responses','fixture-secret',TEST_MODEL)
        sent.append((host,path,body))
        return packet(motion='none')
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as temp,sync_playwright() as play:
        server=serve(temp,mock)
        orig=server.cloud.send
        def verify(obj):
            import traceback
            try:return orig(obj)
            except Exception:
                traceback.print_exc()
                if 'image' in obj:print('JPEG head',base64.b64decode(obj['image'][23:])[:32],flush=True)
                raise
        server.cloud.send=verify
        d=server.diary
        d.handle('learnPrefs',dict(auto=False,minutes=5,use=True))
        rid,t=prepare(d,webm)
        before=hashlib.sha256(d.recordings.path(rid).read_bytes()).digest()
        b=browser(play)
        try:
            pg=b.new_page(viewport={'width':1250,'height':1030},accept_downloads=True)
            pg.set_default_timeout(16000)
            pg.on('pageerror',lambda e:errors.append(str(e)[:250]))
            pg.on('console',lambda m:print('Console:',m.text[:200]) if m.type in ('error','warning') and 'WebGL' not in m.text else None)
            pg.on('response',lambda r:print('Status:',r.status,urlsplit(r.url).path) if r.status>=400 else None)
            def intercept(route):
                url=urlsplit(route.request.url)
                if url.scheme in ('https','http') and url.netloc!=server.host:
                    errors.append('browser network');route.abort()
                else:route.continue_()
            pg.route('**/*',intercept)
            pg.add_init_script("window.gets=0;navigator.mediaDevices.getUserMedia=async()=>{window.gets++;throw Error('devices forbidden')}")
            pg.goto(server.url,wait_until='networkidle')
            def click(sel):pg.locator('#'+sel).click()
            def poll(expr):
                until=time.monotonic()+24
                while not pg.evaluate('()=>!!('+expr+')'):
                    if time.monotonic()>=until:raise AssertionError(expr)
                    pg.wait_for_timeout(80)
            click('learnOptions');click('tabDual')
            click('learnRun')
            expect(pg.locator('#learnRun')).not_to_have_text('停止本轮',timeout=85000)
            q=d.handle('learnState',{})
            print('Worker',q['processed'],q['pending'],q['silent'],[(i['kind'],i['end']-i['start']) for r in q['longs'] for i in r['items']],flush=True)
            assert q['processed']==1 and not q['silent'] and len(q['longs'])==1
            r=q['longs'][0]
            assert r['items'][0]['kind']=='shriek' and not r['both'] and r['audio'] and r['decoded']
            assert abs(r['start']-t-1000)<180 and r['items'][0]['end']-r['start']>3000
            poll("!avPlay.disabled&&avVideo.readyState>=2&&!avVideo.seeking")
            assert pg.evaluate("avVideo.muted&&avVideo.videoWidth===480")
            poll('!avVideo.paused && avAuto.checked && avLoop.checked')
            click('avSound')
            poll("!avVideo.muted&&!avVideo.paused&&avVideo.currentTime>.5")
            pg.select_option('#avRate','.5')
            assert pg.evaluate('avVideo.playbackRate===.5')
            click('avPlay')
            print('PASS actual AV worker found continuous high tone, video + sound + speed',flush=True)
            assert not sent
            expect(pg.locator('#avContext')).to_be_checked()
            expect(pg.locator('#avNetwork')).to_contain_text('待发 '+str(1+len(q['shortCloud'])))
            expect(pg.locator('#avCards')).to_contain_text('本机画面')
            pg.uncheck('#avContext')
            expect(pg.locator('#avNetwork')).to_contain_text('待发 '+str(sum(r['items'][0]['kind']!='shriek' for r in q['shortCloud'])))
            assert not sent
            entry=d.study.load(d.study.path(rid,0))
            entry['data']['flow']['face']=[[t+50*i,512]+[140]*13 for i in range(139)]
            entry['data']['signals']['largeFace']=[signal(t+1300+50*i) for i in range(56)]
            entry['data']['signals']['focus']=[signal(t+50*i,26<=i<82) for i in range(139)]
            d.study.store(d.study.path(rid,0),entry)
            pg.locator('#study .x').click()
            click('learnOptions');click('tabDual')
            poll("document.querySelectorAll('.avCard').length===2&&!avPlay.disabled")
            poll("!avVideo.muted && !avVideo.paused")
            assert not sent
            fill_review(pg,'fixture-secret')
            assert not sent and server.cloud.service is None
            pg.once('dialog',lambda modal:modal.accept())
            click('avPermit')
            expect(pg.locator('#avCards')).to_contain_text('意见相反',timeout=20000)
            assert 1<=len(sent)<=1+len(q['shortCloud'])
            host,path,body=sent[0]
            assert host==TEST_HOST and path=='/v1/responses' and body['model']==TEST_MODEL
            assert len(body['input'][0]['content'])==3
            assert body['input'][0]['content'][2]['image_url']!=body['input'][0]['content'][1]['image_url']
            image=body['input'][0]['content'][1]['image_url']
            raw=base64.b64decode(image.split(',')[1])
            im=Image.open(io.BytesIO(raw))
            assert im.size==(1024,768) and im.format=='JPEG' and b'ICC_PROFILE' not in raw
            im.save(ROOT/'tmp/dual-synthetic-sheet.jpg')
            assert not any(x in json.dumps(body) for x in ['input_audio','input_video',rid,'fixture-secret','ordinary test'])
            pg.select_option('#avFilter','different');poll('!avPlay.disabled')
            assert pg.locator('.avTrack').count()==2
            expect(pg.locator('#avDetails')).to_contain_text('重叠')
            expect(pg.locator('#avWave')).to_be_visible()
            click('avVoiceStart');poll('!avVideo.seeking')
            voice_start=pg.evaluate('avVideo.currentTime')
            click('avFaceStart');poll('!avVideo.seeking')
            face_start=pg.evaluate('avVideo.currentTime')
            assert .1<face_start-voice_start<.42
            click('avBackward');poll('!avVideo.seeking')
            assert abs(pg.evaluate('avVideo.currentTime')-face_start+.1)<.035
            click('avForward');poll('!avVideo.seeking')
            pg.locator('#avWave').click();poll('!avVideo.seeking')
            assert pg.evaluate('avVideo.currentTime')>2
            click('avReplay');poll('!avVideo.paused&&avVideo.currentTime>1.55')
            click('avPlay')
            pg.locator('#study').screenshot(path=str(ROOT/'tmp/dual-wide.png'),animations='disabled')
            for w,h in [(1280,780),(880,720),(430,850),(370,844),(1250,1030)]:
                pg.set_viewport_size({'width':w,'height':h})
                pg.wait_for_timeout(85)
                wide=pg.evaluate("""()=>['#study','#study .dialogBody','#paneDual','#avMedia','#avReview','#avGrid'].map(s=>[s,document.querySelector(s)]).filter(([k,e])=>e.scrollWidth>e.clientWidth+2).map(([k,e])=>[k,e.clientWidth,e.scrollWidth])""")
                if w==430:pg.locator('#study').screenshot(path=str(ROOT/'tmp/dual-narrow.png'))
                assert not wide,wide
            print('PASS two chronological JPEG sheets, split judgments, disagreement and responsive layout',flush=True)
            pg.select_option('.avPair select','yes')
            frozen=pg.evaluate('avVideo.currentTime')
            click('tabEvolution')
            assert pg.evaluate('avVideo.paused&&avVideo.muted')
            click('learnOptions')
            expect(pg.locator('#paneDual')).to_be_visible()
            expect(pg.locator('.avPair select')).to_have_value('yes')
            assert abs(pg.evaluate('avVideo.currentTime')-frozen)<.06
            click('tabEvolution');pg.select_option('#evTrack','largeFace');click('evAction')
            expect(pg.locator('#avFilter')).to_have_value('face')
            click('tabEvolution');pg.select_option('#evTrack','joint');click('evAction')
            expect(pg.locator('#avFilter')).to_have_value('voice')
            expect(pg.locator('.avPair select')).to_have_value('yes')
            pg.click('[data-kind=shriek][data-mark=possible]')
            expect(pg.locator('#avTotals')).to_contain_text('确认 1')
            pg.click('[data-kind=largeFace][data-mark=ordinary]')
            expect(pg.locator('#avTotals')).to_contain_text('普通 1')
            q=d.handle('learnState',{})
            r=q['longs'][0]
            assert q['longTotals']['joint']==q['fusion']['totals']['joint']==[1,0,1]
            assert not r['pending'] and r['conflict'] and next(i for i in r['items'] if i['kind']=='shriek')['together']=='yes'
            pg.once('dialog',lambda modal:modal.accept())
            with pg.expect_download() as dl:click('avExport')
            entries=[json.loads(line) for line in Path(dl.value.path()).read_text(encoding='utf8').splitlines()]
            assert sum(x['joint_eligible'] for x in entries)==1
            assert len(entries)==2 and all(x['eligible'] for x in entries) and len({x['group'] for x in entries})==1
            assert rid not in str(entries) and str(t) not in str(entries) and 'image/jpeg' not in str(entries)
            pg.once('dialog',lambda modal:modal.accept())
            with pg.expect_download() as clip:click('avSave')
            saved=clip.value.path()
            check=subprocess.run(['ffprobe','-v','error','-of','json','-show_entries','stream=codec_name:format=duration',str(saved)],capture_output=True,check=True)
            metadata=json.loads(check.stdout)
            assert {x['codec_name'] for x in metadata['streams']}=={'vp8','opus'}
            assert 4.5<float(metadata['format']['duration'])<7.05
            print('PASS exported standalone WebM remuxed with both original streams',flush=True)
            click('avPermit')
            pg.select_option('#avFilter','done')
            pg.click('[data-kind=shriek][data-mark=remove]')
            expect(pg.locator('#avBlank')).to_be_visible()
            pg.locator('#study .x').click()
            poll('avVideo.paused&&!avVideo.src')
            assert 1<=len(sent)<=1+len(q['shortCloud']) and not errors and pg.evaluate('gets===0'),errors
            assert before==hashlib.sha256(d.recordings.path(rid).read_bytes()).digest()
            print('PASS paired human review, export, undo, audio never sent, original encrypted WebM unchanged, no devices opened',flush=True)
        except Exception:
            print('Page errors:',errors,flush=True)
            if not pg.is_closed():
                print(pg.locator('#study').inner_text()[:940],flush=True)
                pg.screenshot(path=str(ROOT/'tmp/dual-fail.png'))
            raise
        finally:b.close();server.shutdown();server.server_close()
if __name__=='__main__':main()
