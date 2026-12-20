"""Only generated VP8+Opus. No network service, real camera or saved user diary."""
from unittest.mock import patch
import tempfile, time, uuid
from dual_test import signal
from dual_ui_test import video
from probe import serve, browser, sync_playwright
from playwright.sync_api import expect


def prepare(d):
    d.handle('learnPrefs',dict(auto=False,use=True,minutes=5))
    start=int(time.time()*1000)-120000
    rid=uuid.uuid4().hex
    media=video(7)
    with patch('recording_local.now',return_value=start):
        d.handle('recordStart',dict(id=rid,stamp=start,config='normal-1011',audio=True,approved=True))
    for i in (0,1):
        a=start+7080*i
        d.recordings.chunk(rid,i,0,a,a+7000,media)
        d.handle('recordSeal',dict(id=rid,part=i,end=a+7000,reason='stop' if i else 'split'))
    d.handle('recordFinish',dict(id=rid,end=start+14080,failed=False))
    plan=d.handle('learnPlan',{})
    for task in plan['jobs']:
        part=task['part']
        a=part['start']
        event=dict(stamp=a+3143,at=a+3293,label='eyes',base=True,x=[.1]*12)
        data=dict(frames=140,usable=140,sound=True,events=[event] if part['part'] else [],gaps=[],
                  signals=dict(largeFace=[signal(a+1700+i*50) for i in range(55)] if part['part'] else [],shriek=[]),
                  flow=dict(face=[[a+i*50,512]+[0]*13 for i in range(140)],pose=[],sound=[],classes=[]))
        d.handle('learnPart',dict(epoch=plan['epoch'],id=rid,part=part['part'],tag=task['tag'],data=data))
    return start


def run():
    errors=[]
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp, sync_playwright() as play:
        s=serve(tmp,lambda *a:errors.append('unexpected cloud request'))
        b=browser(play,'--disable-gpu')
        try:
            s.play_prefs(dict(sound=False,auto=False,loop=False))
            start=prepare(s.diary)
            p=b.new_page(viewport={'width':1260,'height':930})
            p.set_default_timeout(10000)
            p.on('pageerror',lambda e:errors.append(e.message))
            p.add_init_script("navigator.mediaDevices.getUserMedia=async()=>{throw Error('no devices')}")
            p.route('**/*',lambda r:r.continue_() if r.request.url.startswith(('http://'+s.host+'/','blob:','data:')) else (errors.append('network'),r.abort()))
            p.goto(s.url,wait_until='networkidle')
            click=lambda key:p.locator('#'+key).click()
            def wait(key):
                deadline=time.monotonic()+10
                while not p.evaluate(f"{key}Video.readyState>=2&&!{key}Video.seeking&&{key}Video.paused"):
                    if time.monotonic()>deadline:raise AssertionError((key,errors,p.locator('#study').inner_text()[:500]))
                    p.wait_for_timeout(30)
            def stamp(key):
                return p.evaluate("""key=>{
                  const v=document.getElementById(key+'Video'),f=new VideoFrame(v);
                  try{return Math.round(f.timestamp/1000)}finally{f.close()}
                }""",key)
            click('learnOptions');click('tabClips');wait('lesson')
            click('lessonEarlier');wait('lesson')
            assert stamp('lesson')==250,stamp('lesson')
            expect(p.locator('#lessonClock')).to_have_text('-10.00 秒')
            expect(p.locator('#lessonHint')).to_contain_text('边界内首帧晚 27 毫秒')
            click('setAnchor')
            expect(p.locator('#lessonHint')).to_contain_text('已对准')
            expect(p.locator('#lessonClock')).to_have_text('0.00 秒')
            click('revertAnchor');wait('lesson')
            click('lessonEarlier');wait('lesson')
            p.evaluate("""()=>{
                lessonSeek.dispatchEvent(new PointerEvent('pointerdown',{pointerId:2}));
                setAnchor.click();
                document.dispatchEvent(new PointerEvent('pointercancel',{pointerId:2}))
            }""")
            expect(p.locator('#lessonHint')).to_contain_text('请先松开进度条')
            expect(p.locator('#revertAnchor')).to_be_hidden()
            # Check seeking and a real 80 ms inter-part hole, then jump back to a frame in part 0.
            p.evaluate("""()=>{lessonVideo.currentTime=7.04;setAnchor.click()}""")
            wait('lesson')
            expect(p.locator('#revertAnchor')).to_be_hidden()
            expect(p.locator('#setAnchor')).to_be_disabled()
            expect(p.locator('#setAnchor')).to_have_attribute('title','当前位置在录像空隙中，请移动到有画面的地方。')
            p.evaluate('lessonVideo.currentTime=5.373');wait('lesson')
            assert stamp('lesson')==5350
            p.locator('#lessonForward').click(modifiers=['Shift']);wait('lesson')
            assert stamp('lesson')==5400
            p.locator('#lessonBack').click(modifiers=['Shift']);wait('lesson')
            assert stamp('lesson')==5350
            p.evaluate('lessonVideo.currentTime=5.373');wait('lesson')
            click('setAnchor')
            expect(p.locator('#lessonHint')).to_contain_text('前一帧相隔 50 毫秒')
            p.locator('#lessonLabels [data-label=eyes]').click()
            with p.expect_response('**/api/learnReview') as response:click('lessonYes')
            assert response.value.ok
            row=s.diary.handle('learnState',{})['queue'][0]
            assert row['anchor']==start+5350,(row['anchor'],start)
            print('PASS short split seek, gap rejection, shift frame navigation and stored VP8 timestamp',flush=True)
            click('tabDual');wait('av')
            here=p.get_by_role('button',name='标当前帧为起点')
            p.evaluate('avVideo.currentTime=.64');wait('av')
            here.click()
            expect(p.locator('#avReport')).to_contain_text('录像空隙')
            here.evaluate("""b=>{avVideo.currentTime=2.073;b.click()}""")
            expect(p.locator('#avReport')).to_contain_text('正在定位')
            wait('av')
            old=stamp('av')
            p.locator('#avForward').click(modifiers=['Shift']);wait('av')
            assert stamp('av')==old+50
            p.locator('#avBackward').click(modifiers=['Shift']);wait('av')
            assert stamp('av')==old
            p.evaluate('avVideo.currentTime=2.073');wait('av')
            here.click()
            expect(p.locator('#avReport')).to_contain_text('前一帧相隔 50 毫秒')
            with p.expect_response('**/api/dualReview') as response:
                p.locator('[data-mark=possible][data-kind=largeFace]').click()
            assert response.value.ok
            row=s.diary.handle('learnState',{})['longs'][0]
            anchor=row['items'][0]['humanAnchor']
            assert anchor==start+6400+old and old==2030,(anchor-start,old)
            print('PASS long viewer rejected seeking and stored the actual frame after split',flush=True)
            assert not errors,errors
        finally:
            b.close();s.shutdown();s.server_close()


if __name__=='__main__':run()
