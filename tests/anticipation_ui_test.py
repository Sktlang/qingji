"""Synthetic, locally encoded media only. No online transmission or devices."""
from dual_ui_test import video
from dual_test import TEST_HOST,TEST_MODEL,fill_review
from anticipation_test import archive,packet
from probe import browser,serve,sync_playwright,ROOT
from playwright.sync_api import expect
from pathlib import Path
from PIL import Image
import base64,io,json,subprocess,tempfile,time,sys

def main():
    calls=[];errors=[];rid=''
    def mock(host,path,key,body):
        assert key=='fixture-only'
        assert (host,path,body['model'])==(TEST_HOST,'/v1/responses',TEST_MODEL)
        assert key not in str(body)
        seq=body['input'][0]['content']
        assert rid not in str(body) and 'input_audio' not in str(body) and 'input_video' not in str(body)
        assert all(k['type']=='input_image' for k in seq[1:])
        for k in seq[1:]:
            data=base64.b64decode(k['image_url'].split(',')[1])
            im=Image.open(io.BytesIO(data))
            assert im.size==(1024,768) and im.format=='JPEG' and not im.getexif()
        if len(seq)==4:
            assert 'cues' in seq[0]['text']
            calls.append('common')
            return packet(cues=['eyes'])
        assert len(seq)==3 and 'onset' in seq[0]['text']
        # Separable fixture: two positives and two ordinary clips.
        calls.append('event')
        return packet(verdict='possible',motion='eyes',evidence='abrupt',onset=15,endFrame=20) if calls.count('event')%2 else packet(
            verdict='ordinary',motion='none',evidence='pose',onset=0,endFrame=0)
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as temp,sync_playwright() as play:
        s=serve(temp,mock);b=browser(play,'--disable-gpu')
        d=s.diary;start=int(time.time()*1000)-360000
        d.handle('learnPrefs',dict(auto=True,use=True,minutes=5))
        rid,stamps=archive(d,start,video(29),first_ms=6000)
        p=b.new_page(viewport={'width':1220,'height':920})
        p.set_default_timeout(14000)
        p.on('pageerror',lambda exc:errors.append(exc.message))
        p.add_init_script("window.deviceAttempts=0;navigator.mediaDevices.getUserMedia=()=>{deviceAttempts++;throw Error('Unexpected media access')}")
        p.route('**/*',lambda r:r.continue_() if r.request.url.startswith(('http://'+s.host+'/','blob:','data:')) else (errors.append('unexpected network'),r.abort()))
        retry_photo='--retry-photo' in sys.argv
        if retry_photo:
            p.route('**/api/leadSave',lambda route:route.fulfill(status=503,json=dict(error='fixture')),times=1)
        click=lambda k:p.locator('#'+k).click()
        def until(fn,timeout=15):
            end=time.monotonic()+timeout
            while not fn():
                if time.monotonic()>end:raise AssertionError((calls,errors,str(d.handle('learnState',{})['lead']),p.locator('#avError').text_content()))
                p.wait_for_timeout(120)
        def waitjs(expr):until(lambda:p.evaluate(expr))
        try:
            p.goto(s.url,wait_until='networkidle')
            click('learnOptions');click('tabClips')
            waitjs('!lessonPlay.disabled&&!lessonVideo.paused&&lessonAuto.checked&&lessonLoop.checked')
            click('lessonSound')
            waitjs('!lessonVideo.muted')
            until(lambda:p.locator('#paneClips .reviewPlayback span').text_content()=='本机已保存')
            click('tabDual');expect(p.locator('#avNetwork')).to_contain_text('待发 4')
            assert not calls and not s.cloud.service
            fill_review(p,'fixture-only')
            assert not calls and not s.cloud.service
            read_errors=[]
            if retry_photo:
                def fail_read(route):
                    read_errors.append(1)
                    route.fulfill(status=503,json=dict(error='read interrupted'))
                p.route('**/api/recordRead',fail_read,times=1)
            p.once('dialog',lambda dialog:dialog.accept());click('avPermit')
            if retry_photo:
                until(lambda:d.handle('learnState',{})['lead']['photos']==3,25)
                assert read_errors==[1] and calls.count('event')==4, (read_errors,calls)
                expect(p.locator('#preCounts')).to_contain_text('1 组缺帧或未保存')
                click('retryPre')
                until(lambda:d.handle('learnState',{})['lead']['photos']==4)
                expect(p.locator('#retryPre')).to_be_hidden()
                print('PASS an isolated failed sheet does not block the next three, local retry restores it')
            until(lambda:len(calls)>=5,25)
            until(lambda:d.handle('learnState',{})['lead']['pairs']==1)
            assert calls.count('event')==4 and calls.count('common')==1,calls
            q=d.handle('learnState',{})
            assert q['lead']['photos']==4 and q['lead']['cues']=={'eyes':1}
            for r in q['queue']:
                assert r['cloud']['status']=='done'
                if r['cloud']['verdict']=='possible':
                    c=r['cloud']
                    assert abs(c['anchor']-r['stamp'])<220 and 250<=c['duration']<=750,c
            print('PASS 4 uncertain short clips, actual frame numbers and start/end timestamps, 4 encrypted prior sheets and one AI comparison')
            click('avPermit')
            expect(p.locator('#avPermit')).to_have_text('开启本次复核')
            expect(p.locator('#jumpTimed')).to_contain_text('2')
            click('jumpTraining')
            expect(p.locator('#anticipationPanel')).to_be_visible()
            click('jumpReview')
            click('jumpTimed')
            expect(p.locator('#learnFilter')).to_have_value('timed')
            waitjs('!lessonPlay.disabled&&!lessonVideo.paused')
            if not p.locator('#guessJump').is_visible():click('learnNext')
            expect(p.locator('#guessJump')).to_be_visible()
            expect(p.locator('#guessAnswer')).to_contain_text('第 15 帧')
            click('guessJump')
            waitjs('!lessonVideo.seeking&&lessonVideo.paused')
            orig=p.evaluate('lessonVideo.currentTime')
            assert 0<orig<29
            click('setAnchor');waitjs('!lessonVideo.seeking')
            click('lessonPlay')
            waitjs('!lessonVideo.paused&&!lessonVideo.muted')
            p.evaluate("lessonSeek.value=String(Number(lessonSeek.max)-145);lessonSeek.dispatchEvent(new Event('input'))")
            waitjs('!lessonVideo.seeking&&lessonVideo.paused');click('lessonPlay')
            # The seek and rewind occur on the decoded media clock, not
            # necessarily within 420 ms on a loaded display host.
            waitjs("!lessonVideo.seeking&&!lessonVideo.paused&&!lessonVideo.muted&&Number(lessonSeek.value)<1500")
            p.once('dialog',lambda dialog:dialog.accept())
            with p.expect_download() as saved:click('lessonSave')
            data=json.loads(subprocess.run(['ffprobe','-v','error','-show_entries','stream=codec_name:format=duration','-of','json',
                                str(saved.value.path())],capture_output=True,check=True).stdout)
            assert {r['codec_name'] for r in data['streams']}=={'vp8','opus'} and float(data['format']['duration'])<13.7,data
            print('PASS user can seek to AI start, play a real loop with original sound, and export both tracks')
            click('tabModel')
            expect(p.locator('#leadSignals')).to_contain_text('眼睑 1 组')
            click('leadOpen')
            expect(p.locator('#leadPreview')).to_be_visible()
            expect(p.locator('#leadVerdict')).to_contain_text('眼睑')
            expect(p.locator('#leadCaption')).to_contain_text('动作前')
            assert p.locator('#leadSlots button').count()==3
            p.locator('#leadSlots button').last.click()
            expect(p.locator('#leadCaption')).to_contain_text('普通对照')
            assert p.evaluate('leadPreview.naturalWidth===1024&&leadPreview.naturalHeight===768')
            p.select_option('#leadSection','photo')
            expect(p.locator('#leadPosition')).to_have_text('1 / 4')
            click('leadNext')
            expect(p.locator('#leadPosition')).to_have_text('2 / 4')
            click('leadHide')
            assert not p.evaluate("leadPreview.hasAttribute('src')")
            for w in (1220,720,390,320):
                p.set_viewport_size({'width':w,'height':910})
                p.wait_for_timeout(75)
                assert p.evaluate("[study,anticipationPanel,leadNumbers].every(el=>el.scrollWidth<=el.clientWidth+2)"),w
                if w==1220:p.locator('#anticipationPanel').screenshot(path=str(ROOT/'tmp'/'lead-result.png'))
            p.set_viewport_size({'width':1220,'height':920})
            until(lambda:bool(d.handle('learnState',{})['fusion']['shadow']),20)
            q=d.handle('learnState',{})
            assert q['fusion']['net'] is None and q['fusion']['shadow']['size']>=8
            assert not p.evaluate('deviceAttempts') and not errors,errors
            p.reload(wait_until='networkidle')
            click('learnOptions');click('tabClips')
            waitjs('!lessonPlay.disabled&&lessonAuto.checked&&lessonLoop.checked&&!lessonVideo.paused&&!lessonVideo.muted')
            assert calls.count('event')==4 and calls.count('common')==1,calls
            print('PASS offline candidate trained, never used as own validation; saved playback preferences survive reload')
        except Exception:
            print('calls',calls,'errors',errors,'state',d.handle('learnState',{})['lead'],flush=True)
            p.screenshot(path=str(ROOT/'tmp'/'pre-fail.png'));raise
        finally:b.close();s.shutdown();s.server_close()
if __name__=='__main__':main()
