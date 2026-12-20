"""Exercise native document PiP in an isolated Windows desktop or headless Edge.

No user profile, camera, microphone, network service or system notification is used.
"""
import argparse
from contextlib import contextmanager
import json
from pathlib import Path
import secrets
import subprocess
import tempfile
import time
from urllib.parse import urlsplit
import wave

from browser_test import ROOT, api, edge, expect, fakes, launch, poll, press, serve, setup, sync_playwright, video_fixture
from recording_test import rows

OUTPUT = ROOT / 'tmp' / 'tray-release' / 'mini'


@contextmanager
def native(play, folder, flags):
    # Like window_test.py, but create no tray, system overlay or native
    # host. No SwitchDesktop. Only the test browser owns this desktop.
    import ctypes
    import win32api
    import win32event
    import win32process

    user = ctypes.WinDLL('user32', use_last_error=True)
    handle = ctypes.c_void_p
    user.CreateDesktopW.restype = handle
    user.CreateDesktopW.argtypes = [ctypes.c_wchar_p, handle, handle, ctypes.c_uint, ctypes.c_uint, handle]
    user.CloseDesktop.argtypes = [handle]
    name = 'QingJiMini' + secrets.token_hex(8)
    desktop = user.CreateDesktopW(name, None, None, 0, 0x01ff, None)
    if not desktop:
        raise OSError('test desktop unavailable')
    info = win32process.STARTUPINFO()
    info.lpDesktop = name
    profile = Path(folder) / 'edge'
    command = [str(edge), '--app=about:blank', '--user-data-dir='+str(profile), *fakes, *flags,
               '--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1']
    proc = browser = None
    try:
        proc, thread, _, _ = win32process.CreateProcess(str(edge), subprocess.list2cmdline(command),
                                                    None, None, False, 0, None, None, info)
        thread.Close()
        portfile = profile / 'DevToolsActivePort'
        end = time.monotonic() + 18
        while not portfile.exists() or portfile.stat().st_size < 6:
            if time.monotonic() >= end or win32event.WaitForSingleObject(proc, 0) == 0:
                raise RuntimeError('Test browser unavailable')
            time.sleep(.1)
        browser = play.chromium.connect_over_cdp('http://127.0.0.1:' + portfile.read_text().splitlines()[0])
        context = browser.contexts[0]
        yield context.pages[0] if context.pages else context.wait_for_event('page')
    finally:
        if browser:
            try:
                browser.new_browser_cdp_session().send('Browser.close')
            except Exception:
                pass
        if proc:
            if win32event.WaitForSingleObject(proc, 6000) != 0:
                win32api.TerminateProcess(proc, 0)
            proc.Close()
        user.CloseDesktop(desktop)


@contextmanager
def headless(play, folder, flags):
    browser = launch(play, *flags)
    try:
        yield browser.new_page(no_viewport=True)
    finally:
        browser.close()


MEASURE = """() => {
 const active=e=>e.offsetWidth&&e.offsetHeight&&getComputedStyle(e).visibility!=='hidden';
 const buttons=[...document.querySelectorAll('button,input,select')].filter(active);
 const visible=[...document.querySelectorAll('button,select,.miniHead,.miniStatus,.choices,.typeAt,.busyAt,.miniTools,.miniQuickRow,.promptAnswers,.promptQuestion,.saying,#miniTiming,#miniFeedback,#miniCalmStatus,.autoGroup')].filter(active);
 const name=e=>e.id||e.className||e.innerText;
 const clipped=visible.filter(e=>e.scrollWidth>e.clientWidth+1||e.scrollHeight>e.clientHeight+1||e.getBoundingClientRect().right>innerWidth+1).map(name);
 const pane=document.getElementById('miniPanel'),bounds=pane.getBoundingClientRect();
 const blocked=[...buttons,...document.querySelectorAll('#miniTiming:not([hidden]),#miniFeedback:not([hidden]),#miniCalmStatus')].filter(active).filter(e=>{
   const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
   return r.y<0||r.bottom>innerHeight+1||!e.contains(document.elementFromPoint(x,y))||
      pane.contains(e)&&(r.top<bounds.top-1||r.bottom>bounds.bottom+1)
 }).map(name);
 return {inner:[innerWidth,innerHeight],outer:[outerWidth,outerHeight],screen:[screen.availWidth,screen.availHeight],
         scroll:[document.documentElement.scrollWidth,document.documentElement.scrollHeight],
         panel:[pane.clientHeight,pane.scrollHeight],clipped,blocked};
}"""


def exercise(page, server, label):
    results = {}

    def snap(pip, name, *, scroll=False):
        pip.wait_for_timeout(360)
        results[name] = pip.evaluate(MEASURE)
        print(name, results[name], flush=True)
        pip.screenshot(path=str(OUTPUT / f'{label}-{name}.png'))
        (OUTPUT / f'{label}.json').write_text(json.dumps(results, indent=2, ensure_ascii=False), encoding='utf8')
        data = results[name]
        assert not data['clipped'] and data['scroll'][0] <= data['inner'][0]+1, data
        if not scroll:
            assert not data['blocked'] and data['panel'][1] <= data['panel'][0]+1, data
        return data

    def pin():
        press(page, 'pin')
        poll(page, '!!documentPictureInPicture.window?.document.getElementById("miniPet")')
        return next(p for p in page.context.pages if p != page and p.locator('#miniPet').count())

    press(page, 'start')
    page.locator('#companion .choices').get_by_text('学习', exact=True).click()
    poll(page, "dev.canRecord()&&dev.ready().every(Boolean)&&recBar.classList.contains('taking')")
    pip = pin()
    initial = snap(pip, 'idle')
    assert 238 <= initial['inner'][0] <= 300 and 166 <= initial['inner'][1] <= 196
    expect(pip.locator('#miniPaper')).to_be_hidden()
    press(pip, 'miniPet')
    assert pip.evaluate("""async()=>{
      const c=miniPet.querySelector('canvas'),a=c.toDataURL();
      await new Promise(r=>setTimeout(r,340));return a!==c.toDataURL()
    }""")
    press(pip, 'miniUrge')
    expect(pip.locator('#miniUrge')).to_have_text('已记预感')
    press(pip, 'miniCalm')
    expect(pip.locator('#miniCalm')).to_have_text('已记平稳')
    press(pip, 'miniQuick')
    expect(pip.locator('#miniQuick')).to_contain_text('已标记')
    press(pip, 'miniTimeEvent')
    expect(page.locator('#timeEvent')).to_have_attribute('aria-pressed', 'true')
    snap(pip, 'marked')
    press(pip, 'miniTimeEvent')
    expect(pip.locator('#miniFeedback')).to_contain_text('已记')
    snap(pip, 'timed')
    expect(pip.locator('#miniFeedback')).to_be_hidden()
    press(pip, 'miniExpand')
    expect(pip.locator('#miniPaper')).to_be_visible()
    pip.locator('#miniPaper').get_by_text('诗词', exact=True).click()
    assert pip.locator('#miniPaper .saying').text_content() == page.locator('#homePaper .saying').text_content()
    snap(pip, 'paper')
    press(pip, 'miniExpand')
    expect(pip.locator('#miniPaper')).to_be_hidden()
    pip.locator('.editAt').click()
    snap(pip, 'activity')
    pip.locator('.choices').get_by_text('自填', exact=True).click()
    pip.locator('.typeAt input').fill('一个非常长的活动标记用来检验完整显示以及左右边界')
    snap(pip, 'custom')
    pip.locator('.typeAt button').click()
    expect(page.locator('#companion .busyAt b')).to_contain_text('一个非常长')
    snap(pip, 'long-status')
    pip.locator('.editAt').click()
    pip.locator('.choices').get_by_text('状态变了', exact=True).click()
    snap(pip, 'situation')
    pip.locator('.situations').get_by_text('返回', exact=True).click()
    pip.locator('.choices').get_by_text('休息', exact=True).click()
    compact = snap(pip, 'answered')
    assert abs(compact['inner'][0]-initial['inner'][0]) <= 3 and abs(compact['inner'][1]-initial['inner'][1]) <= 3
    # No model trained here. Exercise only the production visual path.
    page.evaluate("""async()=>{
      dev.notifyAhead=true;
      try{dev.hooks.timing({kind:'ahead',t:performance.now()})}finally{dev.notifyAhead=false}
      const {createPromptFeedback}=await import('/prompt-feedback.mjs');
      window.replies=[];
      const feedback=createPromptFeedback(()=>documentPictureInPicture.window);
      window.askFeedback=()=>feedback.show(answer=>replies.push(answer));
      askFeedback()
    }""")
    expect(pip.locator('#miniTiming')).to_be_visible()
    snap(pip, 'hint')
    assert page.evaluate("""async()=>{const {hintVisible}=await import('./prompt-feedback.mjs');
        return hintVisible(documentPictureInPicture.window.document.getElementById('miniTiming'))}""")
    useful = pip.locator('#miniPromptFeedback [data-answer=useful]')
    later = pip.locator('#miniPromptFeedback .promptLater')

    def short_feedback(name):
        expect(useful).to_be_visible(timeout=5600)
        expect(useful).to_have_text('及时帮我调整了')
        expect(later).to_be_visible()
        expect(later).to_have_text('稍后补记')
        expect(pip.locator('#miniExpand')).to_have_text('更多反馈')
        expect(pip.locator('#miniPromptFeedback .promptAnswers')).to_be_hidden()
        snap(pip, name)

    short_feedback('feedback-short')
    press(pip, 'miniExpand')
    expect(pip.locator('#miniPromptFeedback [data-answer]:visible')).to_have_count(9)
    snap(pip, 'feedback')
    pip.locator('#miniPromptFeedback [data-answer=helped]').click()
    expect(page.locator('#promptFeedback')).to_have_count(0)
    assert page.evaluate("replies.join(',')==='helped'")
    snap(pip, 'replied')
    page.evaluate('askFeedback()')
    short_feedback('feedback-quick')
    # Another warning can arrive during the optional reply period. Show
    # both in the compact panel while retaining all recording controls.
    page.evaluate("""()=>{dev.notifyAhead=true;
        try{dev.hooks.timing({kind:'ahead',t:performance.now()})}finally{dev.notifyAhead=false}
    }""")
    expect(pip.locator('#miniTiming')).to_contain_text('可能有变化')
    short_feedback('feedback-with-hint')
    assert page.evaluate("""async()=>{const {hintVisible}=await import('./prompt-feedback.mjs');
      return hintVisible(documentPictureInPicture.window.document.getElementById('miniTiming'))}""")
    useful.click()
    expect(page.locator('#promptFeedback')).to_have_count(0)
    assert page.evaluate("replies.join(',')==='helped,useful'")
    page.evaluate('askFeedback()')
    short_feedback('feedback-later')
    later.click()
    expect(page.locator('#promptFeedback')).to_have_count(0)
    assert page.evaluate("replies.join(',')==='helped,useful'")
    press(pip, 'miniMute')
    expect(pip.locator('#miniMute')).to_have_text('恢复提醒')
    press(pip, 'miniMute')
    # resizeTo in a PiP requires a user gesture. These calls emulate
    # dragging the window edge without touching the actual desktop.
    pip.evaluate('resizeTo(370,300)')
    resized = snap(pip, 'resized')
    pip.locator('.editAt').click()
    expect(pip.locator('.askAt')).to_be_visible()
    pip.wait_for_timeout(480)
    pip.locator('.choices').get_by_text('学习', exact=True).click()
    restored = snap(pip, 'resize-restored')
    assert all(abs(a-b)<=3 for a,b in zip(resized['inner'], restored['inner'])), (resized,restored)
    press(pip, 'miniExpand')
    snap(pip, 'resized-paper')
    press(pip, 'miniExpand')
    pip.evaluate('resizeTo(160,220)')
    snap(pip, 'narrow')
    pip.evaluate('resizeTo(140,105)')
    snap(pip, 'minimum', scroll=True)
    pip.evaluate("""async()=>{
        const active=Array.from(document.querySelectorAll('button')).filter(b=>b.offsetHeight>0);
        for(const b of active){
            b.scrollIntoView({block:'center'});
            const r=b.getBoundingClientRect();
            if(!b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)))throw Error(b.id||b.textContent)
        }
    }""")
    pip.evaluate('resizeTo(302,221)')
    press(pip, 'miniBack')
    poll(page, '!documentPictureInPicture.window')
    pip = pin()
    snap(pip, 'reopen')
    press(pip, 'miniStop')
    expect(page.locator('#modes')).to_be_visible()
    expect(page.locator('#start')).to_be_enabled()
    assert len(rows(server)) == 1 and rows(server)[0]['state'] == 'saved'
    assert len(server.diary.read()['items']) == 3
    assert len(server.diary.study.profile()['support'][rows(server)[0]['id']]['calm']) == 1


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--native', action='store_true')
    parser.add_argument('--bundled', action='store_true', help='Use the full release Chromium runtime')
    parser.add_argument('--cpu', action='store_true', help='CPU is always used')
    options = parser.parse_args()
    OUTPUT.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp, sync_playwright() as play:
        mic = Path(tmp) / 'silence.wav'
        with wave.open(str(mic), 'wb') as audio:
            audio.setparams((1, 2, 48000, 0, 'NONE', 'not compressed'))
            audio.writeframes(bytes(48000 * 2))
        flags = [*api.WINDOW_ARGS, *api.OFFLINE_ARGS,
                 '--use-file-for-fake-video-capture='+video_fixture(), '--use-file-for-fake-audio-capture='+str(mic)]
        errors = []
        server = serve(Path(tmp) / 'archive', lambda *args: errors.append('unexpected remote API'))

        def route(r):
            req = urlsplit(r.request.url)
            if req.scheme in ('http', 'https') and req.netloc != server.host:
                errors.append('unexpected remote request')
                r.abort()
            elif req.path == '/api/flash':
                r.fulfill(json={'shown': False})
            else:
                r.continue_()

        try:
            with (native if options.native else headless)(play, tmp, flags) as page:
                page.set_default_timeout(14000)
                page.context.route('**/*', route)
                page.on('pageerror', lambda e: errors.append(e.message))
                page.goto(server.url, wait_until='networkidle')
                expect(page.locator('#filmMode')).to_have_attribute('aria-pressed', 'true')
                setup(page)
                exercise(page, server, 'native' if options.native else 'headless')
                assert not errors, errors
        finally:
            server.shutdown()
            server.server_close()


if __name__ == '__main__':
    main()
