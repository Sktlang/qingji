"""Exercise a real Edge window visibility transition with file-backed synthetic inputs."""
from browser_test import *

def check_background(p,s):
    opts=['--disable-background-timer-throttling','--disable-renderer-backgrounding',
          '--use-file-for-fake-video-capture='+video_fixture(),
          '--use-file-for-fake-audio-capture='+str(ROOT/'tmp'/'1-19111-A-24.wav')]
    b=launch(p,*opts)
    try:
        errors=[]
        pg=b.new_context(viewport={'width':1140,'height':775}).new_page()
        only_local(pg,s,errors);setup(pg)
        press(pg,'start');wait(pg,'companion')
        pg.locator('#companion .choices').get_by_text('学习',exact=True).click()
        poll(pg,'dev.ready().every(Boolean)')
        press(pg,'pin');pg.wait_for_timeout(600)
        assert pg.evaluate('!!documentPictureInPicture.window')
        session=pg.context.new_cdp_session(pg)
        win=session.send('Browser.getWindowForTarget')['windowId']
        def bounds(state):
            session.send('Browser.setWindowBounds',{'windowId':win,'bounds':{'windowState':state}})
            pg.wait_for_timeout(600)
        def snapshot():
            return pg.evaluate("""()=>[document.visibilityState,dev.off,dev.held,dev.ready(),dev.video.currentTime,
             dev.frames.length,documentPictureInPicture.window?.document.body.innerText]""")
        print('Before',snapshot(),flush=True)
        bounds('minimized')
        print('Minimized',snapshot(),flush=True)
        if not pg.evaluate('document.hidden'):
            other=pg.context.new_page()
            other.bring_to_front()
            pg.wait_for_timeout(800)
            print('Other tab foreground',snapshot(),flush=True)
        samples=[]
        for i in range(5):
            pg.wait_for_timeout(4100)
            samples.append(snapshot())
            print('Background',samples[-1],flush=True)
        bounds('normal');pg.bring_to_front()
        press(pg,'pin')
        pg.wait_for_timeout(600)
        assert pg.evaluate('!dev.off')
        press(pg,'start');pg.wait_for_timeout(800)
        days=sorted(x.stem for x in s.diary.dayfiles())
        rows=s.diary.handle('trend',{'from':days[0],'to':days[-1]})['blocks']
        totals=[sum(r['active'][i] for r in rows) for i in range(4)]
        print('Active ms',totals,flush=True)
        assert not errors and min(totals)>18500
        assert all(not x[1] and not x[2] and all(x[3]) for x in samples)
        if any(x[0]=='hidden' for x in samples):
            print('PASS genuine hidden document with PiP, all four channels',flush=True)
        else:print('PASS all channels with PiP, no real hidden state in headless mode',flush=True)
    except Exception:
        print(errors,pg.locator('body').inner_text()[:850],flush=True)
        raise
    finally:b.close()
if __name__=='__main__':
    with tempfile.TemporaryDirectory() as folder,sync_playwright() as p:
        s=serve(folder,lambda *args:None)
        try:check_background(p,s)
        finally:s.shutdown();s.server_close()
