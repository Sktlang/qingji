"""Run headed Edge in a private, never activated Windows test desktop.

Only file-backed synthetic camera and microphone streams are used. The browser
profile and the application diary are both temporary and local to this test.
Use --tray --recording for the default close action, then add --close-exit
to switch modes through Settings and close the native host during capture.
"""
from background_test import *
from ctypes import WinDLL, c_uint, c_void_p, c_wchar_p
from unittest.mock import patch
import secrets, wave
import win32process,win32event,win32api,win32gui,win32con,ctypes

def choose_close_mode(pg,s,close_exit):
    t=s.tray
    assert t.ready.wait(8) and t.embedded,(t.problem,t.child,t.hwnd)
    assert s.close_mode==t.close_mode=='tray'
    wait(pg,'trayMode')
    expect(pg.locator('#trayMode')).to_have_text('关闭主窗后在后台运行')
    if close_exit:
        press(pg,'settings');press(pg,'prefsWindow')
        expect(pg.locator('#trayStatus')).to_have_text('系统托盘可用')
        expect(pg.locator('#closeTray')).to_be_checked()
        pg.check('#closeExit')
        assert s.close_mode==t.close_mode=='tray'
        press(pg,'apply')
        expect(pg.locator('#prefs')).to_be_hidden()
        expect(pg.locator('#trayMode')).to_have_text('关闭主窗后保存并退出')
        assert s.close_mode==t.close_mode=='exit'
    print('Close preference',pg.locator('#trayMode').inner_text(),flush=True)

def recording_row(s,state):
    rows=s.diary.handle('recordIndex',{})['items']
    assert len(rows)==1 and rows[0]['state']==state,rows
    return rows[0]

def close_while_recording(s,rid):
    # Hold the real final write in flight. A second WM_CLOSE must reach the
    # native host without starting a new quit, even on a very fast machine.
    t=s.tray
    pending=threading.Event();release=threading.Event()
    handle=s.diary.handle
    finish=t.finish
    events=[]
    def observe(action,obj):
        if action!='recordFinish':return handle(action,obj)
        events.append(('finish',obj['id'],obj['failed']))
        pending.set()
        if not release.wait(10):raise TimeoutError('test did not release recorder')
        row=handle(action,obj)
        events.append(('committed',row['id'],row['state']))
        return row
    def acknowledge(seq):
        events.append(('ack',seq,t.stop_event.is_set()))
        return finish(seq)
    assert not t.exiting and not t.stop_event.is_set() and t.seq==0
    assert t.state=='recording' and s.diary.recordings.active==rid
    with patch.object(s.diary,'handle',observe),patch.object(t,'finish',acknowledge):
        try:
            assert t.post(t.hwnd,win32con.WM_CLOSE,0,0)
            assert pending.wait(10),(t.state,t.message,t.problem,events)
            assert t.exiting and t.message=='quit' and t.seq==1
            assert t.hwnd and win32gui.IsWindowVisible(t.hwnd)
            sent,result=win32gui.SendMessageTimeout(t.hwnd,win32con.WM_CLOSE,0,0,win32con.SMTO_ABORTIFHUNG,3000)
            assert sent and result==0,(sent,result)
            assert t.seq==1 and t.exiting and not t.hidden and not t.stop_event.is_set()
            assert events==[('finish',rid,False)],events
            assert recording_row(s,'active')['id']==rid
        finally:
            release.set()
        assert t.stop_event.wait(10),(t.state,t.message,t.problem,events)
    assert t.seq==1 and events==[('finish',rid,False),('committed',rid,'saved'),('ack',1,False)],events
    print('PASS WM_CLOSE x2 during live recording and pending save, one quit, one recordFinish, saved before acknowledgement',flush=True)

def run_test(p,s,folder):
    close_exit='--close-exit' in sys.argv
    if close_exit and not {'--tray','--recording'}.issubset(sys.argv):
        raise ValueError('--close-exit requires --tray --recording')
    user=WinDLL('user32',use_last_error=True)
    new=user.CreateDesktopW
    new.restype=c_void_p
    new.argtypes=[c_wchar_p,c_void_p,c_void_p,c_uint,c_uint,c_void_p]
    close=user.CloseDesktop
    close.argtypes=[c_void_p]
    name='TestQingJi'+secrets.token_hex(8)
    desktop=new(name,None,None,0,0x01ff,None)
    if not desktop:raise OSError('test desktop unavailable')
    info=win32process.STARTUPINFO()
    info.lpDesktop=name
    profile=Path(folder)/'edge'
    # A fresh checkout should not need an external audio sample, or use a
    # recording supplied by the user, to test the lifecycle of an audio track.
    mic=Path(folder)/'mock-mic.wav'
    with wave.open(str(mic),'wb') as audio:
        audio.setparams((1,2,48000,0,'NONE','not compressed'))
        audio.writeframes(bytes(48000*2))
    cmd=[str(edge),'--app='+s.url,'--user-data-dir='+str(profile),*api.WINDOW_ARGS,*fakes,
         '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
         '--proxy-server=http://127.0.0.1:1','--proxy-bypass-list=127.0.0.1',
         '--remote-debugging-port=0','--remote-debugging-address=127.0.0.1',
         '--use-file-for-fake-video-capture='+video_fixture(),
         '--use-file-for-fake-audio-capture='+str(mic)]
    proc=b=None
    try:
        proc,thread,pid,_=win32process.CreateProcess(str(edge),subprocess.list2cmdline(cmd),None,None,False,0,None,None,info)
        s.window=api.WindowState(pid,desktop)
        s.native=True
        if '--tray' in sys.argv:
            from tray_local import Tray,WM_TRAY,CMD_EXIT,CMD_STOP
            s.tray=Tray(s.window,folder,close_mode=s.close_mode)
            # No Explorer shell runs on this private desktop. Stub only shell registration.
            icons=[]
            def notify(action,balloon=False):
                icons.append((action,balloon,s.tray.state))
                return True
            s.tray._notify=notify
            s.tray.start()
        thread.Close()
        filename=profile/'DevToolsActivePort'
        for i in range(150):
            if filename.is_file() and filename.stat().st_size>6:break
            if win32event.WaitForSingleObject(proc,0)==0:raise RuntimeError('test browser not available')
            time.sleep(.1)
        port=int(filename.read_text().splitlines()[0])
        b=p.chromium.connect_over_cdp('http://127.0.0.1:'+str(port),timeout=16000)
        ctx=b.contexts[0]
        for i in range(120):
            pg=next((pg for pg in ctx.pages if pg.url.startswith('http://'+s.host)),None)
            if pg:break
            if ctx.pages:ctx.pages[0].wait_for_timeout(100)
            else:time.sleep(.1)
        if not pg:raise RuntimeError('window not found')
        pg.set_default_timeout(12000)
        errors=[]
        pg.on('pageerror',lambda e:errors.append(e.message))
        wait(pg,'start');setup(pg)
        if '--tray' in sys.argv:choose_close_mode(pg,s,close_exit)
        if '--recording' not in sys.argv:press(pg,'ongoing')
        if '--examples' in sys.argv:pg.locator('#extraTools > summary').click();pg.check('#useExamples')
        if '--art' in sys.argv:
            press(pg,'collectPhotos');press(pg,'yesPhotos')
            poll(pg,'document.querySelector("#collectPhotos").checked')
        press(pg,'start');wait(pg,'companion')
        pg.locator('#companion .choices').get_by_text('学习',exact=True).click()
        poll(pg,'dev.ready().every(Boolean)')
        if '--tray' in sys.argv:
            t=s.tray
            poll(pg,'!document.getElementById("trayLine").hidden')
            pg.wait_for_timeout(1400)
            print('Frame',t.trim,win32gui.GetClientRect(t.hwnd),win32gui.GetWindowRect(t.child),pg.evaluate('[outerWidth,outerHeight,innerWidth,innerHeight,devicePixelRatio]'),icons,t.problem,flush=True)
            assert win32gui.GetParent(t.child)==t.hwnd
            press(pg,'pin')
            poll(pg,'!!documentPictureInPicture.window')
            user.ShowWindowAsync(c_void_p(t.hwnd),6)
            pg.wait_for_timeout(650)
            pg.evaluate('documentPictureInPicture.window.close()')
            pg.wait_for_timeout(3000)
            assert not t.minimized() and pg.evaluate('!dev.off&&dev.canRecord()')
            if '--recording' in sys.argv:
                before=recording_row(s,'active')
                assert before['bytes'] and before['audio'] and t.state=='recording'
            if close_exit:press(pg,'trayPark')
            else:assert t.post(t.hwnd,win32con.WM_CLOSE,0,0)
            pg.wait_for_timeout(1300)
            assert t.hidden and not win32gui.IsWindowVisible(t.hwnd)
            stamp=pg.evaluate('dev.video.currentTime')
            if '--recording' in sys.argv:parked=recording_row(s,'active')
            pg.wait_for_timeout(5800)
            assert pg.evaluate('!dev.off&&dev.ready().every(Boolean)&&dev.video.currentTime')>stamp+4
            assert t.hidden and not win32gui.IsWindowVisible(t.hwnd) and any(i[1] for i in icons)
            if '--recording' in sys.argv:
                later=recording_row(s,'active')
                assert later['duration']>=parked['duration']+3000 and later['bytes']>parked['bytes'],(parked,later)
            assert t.post(t.hwnd,WM_TRAY,1,0x202)
            pg.wait_for_timeout(950)
            assert win32gui.IsWindowVisible(t.hwnd) and not t.hidden
            assert pg.evaluate('!dev.off&&dev.canRecord()') and not t.exiting and t.seq==0
            if '--recording' in sys.argv:
                restored=recording_row(s,'active')
                assert all(r['id']==before['id'] and r['parts']==before['parts'] for r in (parked,later,restored))
                print('PASS', 'trayPark' if close_exit else 'WM_CLOSE','hidden recording growth',
                      later['duration']-parked['duration'],'ms',later['bytes']-parked['bytes'],'bytes, same recording and part after restore',flush=True)
            if close_exit:
                expect(pg.locator('#trayMode')).to_have_text('关闭主窗后保存并退出')
                close_while_recording(s,before['id'])
            else:
                press(pg,'trayPark')
                pg.wait_for_timeout(900)
                assert t.hidden
                assert t.post(t.hwnd,win32con.WM_COMMAND,CMD_STOP,0)
                poll(pg,'dev.off&&!document.getElementById("start").disabled')
                if '--recording' in sys.argv:
                    row=recording_row(s,'saved')
                    assert row['id']==before['id'] and row['duration']>10000,row
                t.restore()
                pg.wait_for_timeout(1300)
                assert win32gui.IsWindowVisible(t.hwnd) and not t.hidden
                print('PASS tray native host, real PiP return, X, background frames, restore, stop and save',icons,flush=True)
                assert t.post(t.hwnd,win32con.WM_COMMAND,CMD_EXIT,0)
                assert t.stop_event.wait(10),(t.state,t.message,t.problem)
            t.thread.join(4)
            assert not errors and not t.problem,(errors,t.problem)
            assert not t.thread.is_alive() and t.hwnd is None and icons[-1][0]==2,icons
            if '--recording' in sys.argv:
                from recording_test import inspect
                row=recording_row(s,'saved')
                assert row['id']==before['id'] and row['duration']>10000 and row['bytes']>later['bytes'],row
                assert s.diary.recordings.active is None and s.diary.recordings.lease is None
                parts=inspect(s,row)['parts']
                assert len(parts)==before['parts'] and parts[-1]['reason']=='stop',parts
                print('PASS saved, read back and decoded video and audio',row['duration'],'ms',row['bytes'],'bytes',flush=True)
            print('PASS full exit after ack',flush=True)
            return
        # Some Edge builds apply --window-size and the opener title to PiP
        # too. Bind to the original HWND before that second window exists.
        sess=ctx.new_cdp_session(pg)
        win=sess.send('Browser.getWindowForTarget')['windowId']
        windows=[]
        @ctypes.WINFUNCTYPE(ctypes.c_int,c_void_p,c_void_p)
        def owned(hwnd,_):
            if (win32gui.IsWindowVisible(hwnd) and win32process.GetWindowThreadProcessId(hwnd)[1]==pid
                    and '抽动觉察助手' in win32gui.GetWindowText(hwnd)):windows.append(hwnd)
            return True
        user.EnumDesktopWindows(c_void_p(desktop),owned,None)
        def area(hwnd):
            x,y,w,h=win32gui.GetWindowRect(hwnd)
            return (w-x)*(h-y)
        windows.sort(key=area,reverse=True)
        print('Test window sizes',[(area(w),win32process.GetWindowThreadProcessId(w)[1]==pid) for w in windows],flush=True)
        assert len(windows)==1 and area(windows[0])>180000,windows
        main=windows[0]
        press(pg,'pin');pg.wait_for_timeout(900)
        assert pg.evaluate('!!documentPictureInPicture.window')
        def bounds(state):
            assert win32gui.IsWindow(main) and win32process.GetWindowThreadProcessId(main)[1]==pid
            assert user.ShowWindowAsync(c_void_p(main),6 if state=='minimized' else 9)
            end=time.monotonic()+4
            while True:
                pg.wait_for_timeout(100)
                actual=sess.send('Browser.getWindowBounds',{'windowId':win})['bounds']
                expected=state=='minimized'
                if (bool(win32gui.IsIconic(main))==expected and s.window.minimized()==expected
                        and (actual['windowState']=='minimized')==expected):break
                assert time.monotonic()<end,(state,actual,win32gui.IsIconic(main),s.window.minimized())
            print('Main window',state,actual,flush=True)
        def snapshot():
            return pg.evaluate("""()=>[document.visibilityState,dev.off,dev.held,dev.ready(),
              dev.video.currentTime,dev.frames.length,documentPictureInPicture.window?.document.body.innerText]""")
        print('Ready',snapshot(),flush=True)
        if '--recording' in sys.argv:
            assert '录像中' in snapshot()[-1]
            pg.evaluate("documentPictureInPicture.window.document.querySelector('#miniQuick').click()")
            poll(pg,"documentPictureInPicture.window.document.querySelector('#miniQuick').textContent.includes('已标记')")
            assert s.diary.read()['items'][0]['via']=='quick'
        if '--art' in sys.argv:assert '留图已开' in snapshot()[-1]
        bounds('minimized')
        if '--recording' in sys.argv:
            pg.evaluate('inject("lookUp");inject("mouth")')
            poll(pg,"!!documentPictureInPicture.window&&!documentPictureInPicture.window.document.getElementById('miniCue').hidden")
            assert s.overlay is None
            print('PASS minimized with PiP shows local cue directly inside the pinned window',flush=True)
        samples=[]
        for i in range(5):
            pg.wait_for_timeout(4400)
            assert win32gui.IsIconic(main) and s.window.minimized()
            samples.append(snapshot())
            print('Minimized',samples[-1],flush=True)
        pg.evaluate("""()=>{documentPictureInPicture.window.document.querySelector('.editAt').click()}""")
        pg.wait_for_timeout(450)
        small=next((w for w in ctx.pages if w!=pg and w.locator('#miniStop').count()),None)
        if small:small.screenshot(path=str(ROOT/'tmp'/'mini.png'))
        pg.evaluate("""()=>{[...documentPictureInPicture.window.document.querySelectorAll('.choices button')].find(b=>b.textContent==='休息').click()}""")
        pg.wait_for_timeout(1900)
        print('Updated from mini window',snapshot(),flush=True)
        pg.evaluate('dev.video.pause()')
        poll(pg,'!dev.gate.active')
        pg.wait_for_timeout(1200)
        paused=snapshot()
        assert '已暂停' in paused[-1] and not any(paused[3]) and not paused[5],paused
        assert pg.evaluate('!dev.mic.getAudioTracks()[0].enabled&&!dev.count')
        assert pg.evaluate("documentPictureInPicture.window.document.querySelector('.askAt').hidden")
        if '--examples' in sys.argv:
            assert pg.evaluate("documentPictureInPicture.window.document.querySelector('#miniTeach').disabled")
            assert pg.evaluate('dev.trace.pcm.every(v=>!v)&&!dev.trace.windows.length')
        pg.evaluate('dev.video.play()')
        poll(pg,'dev.gate.active&&dev.ready().every(Boolean)')
        print('PASS camera interrupted and restored while minimized; PiP status matched pause',flush=True)
        if '--examples' in sys.argv:
            pg.evaluate("documentPictureInPicture.window.document.querySelector('#miniTeach').click()")
            poll(pg,"dev.held&&document.getElementById('teacher').hidden===false")
            assert pg.evaluate("dev.tracks.every(t=>!t.enabled)&&documentPictureInPicture.window.document.querySelector('#miniTeach').disabled")
            bounds('normal')
            press(pg,'finishTeaching');poll(pg,'dev.gate.active&&dev.ready().every(Boolean)')
            assert not s.diary.examples.exists()
            bounds('minimized')
            print('PASS PiP mark from minimized window, paused-label workflow, release without save',flush=True)
        pg.evaluate('documentPictureInPicture.window.close()')
        pg.wait_for_timeout(3900)
        assert pg.evaluate('!dev.off && !dev.held && dev.canRecord() && !documentPictureInPicture.window')
        assert not s.window.minimized()
        print('PASS returned from minimized PiP without interrupting recognition',flush=True)
        press(pg,'start')
        poll(pg,'dev.off')
        stopped=pg.evaluate('dev.off && dev.tracks.every(t=>t.readyState==="ended")')
        print('Explicit stop released capture',stopped,flush=True)
        bounds('normal')
        days=sorted(x.stem for x in s.diary.dayfiles())
        rows=s.diary.handle('trend',{'from':days[0],'to':days[-1]})['blocks']
        totals=[sum(r['active'][i] for r in rows) for i in range(4)]
        print('Active ms',totals,'errors',errors,flush=True)
        assert not errors and min(totals)>20000 and {'学习','休息'}<={r['activity'] for r in rows}
        assert all(not x[1] and not x[2] and all(x[3]) for x in samples)
        assert stopped
        if '--recording' in sys.argv:
            poll(pg,"!document.getElementById('start').disabled")
            stored=s.diary.handle('recordIndex',{})['items'][0]
            assert stored['state']=='saved' and stored['duration']>=21000 and stored['parts']>=2,stored
            assert len(s.diary.handle('recordDetail',{'id':stored['id']})['notes'])==1
            # A separate repeating cough fixture must not trigger a second
            # overlay during the isolated dismissal timing assertion.
            press(pg,'cueOptions')
            pg.select_option('#cueTargets','eyesMouth')
            pg.locator('#cuePrefs .primary').click()
        press(pg,'start');wait(pg,'companion');poll(pg,'dev.ready().every(Boolean)')
        bounds('minimized')
        if '--recording' in sys.argv:
            pg.wait_for_timeout(650)
            pg.evaluate('inject("lookUp");inject("mouth")')
            for i in range(30):
                pg.wait_for_timeout(35)
                if s.overlay and s.overlay.hwnd and win32gui.IsWindowVisible(s.overlay.hwnd):break
            print('Desktop dispatch',s.cue_sequence,getattr(s.overlay,'reason',''),pg.evaluate('[document.hidden,document.hasFocus(),liveCue.hidden,dev.ready(),document.getElementById("cueDesktop").checked,document.getElementById("cueSummary").innerText]'),flush=True)
            assert s.overlay and s.overlay.hwnd and not s.overlay.problem
            hw=s.overlay.hwnd
            style=win32gui.GetWindowLong(hw,-20)
            assert style & 0x80800a8==0x80800a8 and win32gui.IsWindowVisible(hw),hex(style)
            assert win32gui.IsIconic(main) and not win32gui.GetWindowText(hw)
            flash=s.cue_sequence
            pg.wait_for_timeout(2000)
            assert flash==s.cue_sequence,(flash,s.cue_sequence)
            assert not win32gui.IsWindowVisible(hw) and win32gui.IsIconic(main)
            print('PASS Windows layered cue visible and then dismissed, topmost, click-through, no activation, no title',flush=True)
            if '--soak-recording' in sys.argv:
                # More than five minutes without PiP, with native minimization.
                # Keep the app in the background without any interaction.
                began=time.monotonic()
                for n in range(7):
                    pg.wait_for_timeout(55000)
                    row=s.diary.handle('recordIndex',{})['items'][0]
                    elapsed=time.monotonic()-began
                    print('Background soak',round(elapsed,2),row['duration'],row['bytes'],row['parts'],flush=True)
                    assert row['state']=='active' and row['duration']>=elapsed*1000-2500
                    assert win32gui.IsIconic(windows[0]) and not errors
                review=s.diary.handle('learnState',{})
                print('Automatic worker active during minimized take',review['processed'],'sealed parts done,',
                      review['waiting'],'not sealed',flush=True)
                assert review['processed']>0 and review['waiting']>0 and not review['models']
            else:pg.wait_for_timeout(12100)
            print('Minimized recording without PiP',snapshot(),flush=True)
            assert win32gui.IsIconic(main) and s.window.minimized()
            assert pg.evaluate('!dev.off && dev.ready().every(Boolean) && !documentPictureInPicture.window')
            bounds('normal')
            press(pg,'start')
            poll(pg,"!document.getElementById('start').disabled")
            latest=s.diary.handle('recordIndex',{})['items'][0]
            print('Without PiP',latest,flush=True)
            assert latest['duration']>13900 and latest['state']=='saved'
            if '--soak-recording' in sys.argv:
                from recording_test import inspect
                details=inspect(s,latest)
                assert latest['parts']==7 and latest['duration']>=385000
                assert all(row['reason']=='split' for row in details['parts'][:-1])
                assert all(0<=b['start']-a['end']<200 for a,b in zip(details['parts'],details['parts'][1:]))
                print('PASS 385+ seconds minimized without PiP, 7 independently decoded parts.',flush=True)
            assert not errors,errors
            print('PASS minimized recording with and without companion; one-click self-report, pause, resume, stop.',flush=True)
            return
        pg.wait_for_timeout(1800)
        print('Minimized without PiP',snapshot(),flush=True)
        assert pg.evaluate('dev.off && dev.tracks.every(t=>t.readyState==="ended")')
        bounds('normal')
        print('PASS minimized Windows app with real PiP and file-backed devices',flush=True)
    finally:
        if s.tray:s.tray.close()
        if b:
            try:b.new_browser_cdp_session().send('Browser.close')
            except Exception:pass
        if proc:
            if win32event.WaitForSingleObject(proc,6000)!=0:win32api.TerminateProcess(proc,0)
            proc.Close()
        if s.overlay:s.overlay.close()
        close(desktop)

if __name__=='__main__':
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder,sync_playwright() as p:
        s=serve(folder,lambda *args:None)
        try:run_test(p,s,folder)
        finally:s.shutdown();s.server_close()
