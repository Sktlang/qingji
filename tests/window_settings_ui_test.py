"""Exercise the desktop preference editor offline with independent disposable sessions."""
from tempfile import TemporaryDirectory
from urllib.parse import urlsplit

from playwright.sync_api import expect
from probe import ROOT, browser, serve, sync_playwright
from tray_local import Tray

OUT = ROOT / 'tmp' / 'tray-release' / 'settings'


def run_page(b, folder, enabled, first):
    errors = []
    s = serve(folder, lambda *args: errors.append('unwanted provider request'))
    p = b.new_page(viewport=dict(width=1280, height=720), reduced_motion='reduce')
    try:
        if enabled:
            s.tray = Tray(None, folder, close_mode=s.close_mode)
            s.tray.embedded = True
        p.set_default_timeout(6000)
        p.on('pageerror', lambda e: errors.append(e.message))
        p.add_init_script("navigator.mediaDevices.getUserMedia=async()=>{window.unexpected=true;throw Error('no devices')}")
        def local(route):
            u = urlsplit(route.request.url)
            if u.scheme in ('http','https') and u.netloc != s.host:
                errors.append('unexpected network request')
                route.abort()
            else:
                route.continue_()
        p.route('**/*', local)
        p.goto(s.url, wait_until='networkidle')
        get = lambda k: p.locator('#'+k)
        click = lambda k: get(k).click()
        snap = lambda name: p.screenshot(path=str(OUT / (name+'.png')), animations='disabled')
        if enabled:
            expect(get('trayLine')).to_be_visible()
            expect(get('trayMode')).to_have_text('关闭主窗后在后台运行' if first else '关闭主窗后保存并退出')
            snap('home-tray' if first else 'home-exit')
        else:
            expect(get('trayLine')).to_be_hidden()
        click('settings')
        click('prefsWindow')
        expect(get('closeTray' if first else 'closeExit')).to_be_checked()
        if not enabled:
            expect(get('trayStatus')).to_have_text('系统托盘不可用')
            expect(get('windowWarning')).to_contain_text('请先停止录像')
            snap('fallback')
            assert not errors, errors
            print('PASS clear no-tray fallback without fake park or exit controls')
            return
        expect(get('trayStatus')).to_have_text('系统托盘可用')
        if first:
            for w,h in [(1440,900),(1280,720),(1160,720),(1159,720),(1024,650),(750,610),(500,684),(421,665),(390,740),(320,568)]:
                p.set_viewport_size(dict(width=w,height=h))
                overflow=p.evaluate("""()=>[...document.querySelectorAll('html,#prefs,.prefsNav,#prefs .dialogBody,#prefs .dialogFoot,#windowTools,.closeCard,#trayLine,#trayPreferences,#closeModes')]
                   .filter(e=>e.clientWidth&&e.scrollWidth>e.clientWidth+1).map(e=>[e.id||e.className,e.clientWidth,e.scrollWidth])""")
                assert not overflow,(w,h,overflow)
                expect(get('apply')).to_be_in_viewport(ratio=1)
                expect(get('prefsWindow')).to_be_in_viewport(ratio=1)
                expect(get('closeExit')).to_be_visible()
                expect(get('closeExit')).to_be_in_viewport(ratio=1)
                snap('window-'+str(w))
            p.set_viewport_size(dict(width=1280,height=720))
            click('closeExit')
            click('prefsOnline')
            click('prefsWindow')
            expect(get('closeExit')).to_be_checked()
            click('prefsCancel')
            assert s.close_mode == s.tray.close_mode == 'tray' and not s.window_path.exists()
            click('trayPreferences')
            expect(get('closeTray')).to_be_checked()
            click('closeExit')
            snap('selected-exit')
            p.route('**/api/windowPrefs',lambda route: route.fulfill(status=400,json={'error':'测试写入失败'}))
            click('apply')
            expect(get('settingsError')).to_have_text('测试写入失败')
            assert s.close_mode == s.tray.close_mode == 'tray'
            expect(get('apply')).to_be_enabled()
            p.unroute('**/api/windowPrefs')
            click('apply')
            expect(get('prefs')).to_be_hidden()
            expect(get('trayMode')).to_contain_text('保存并退出')
            assert s.close_mode == s.tray.close_mode == 'exit'
            print('PASS 10 sizes, cancel, failure, retry, native preference and live home text')
        else:
            click('closeTray')
            click('apply')
            expect(get('trayMode')).to_contain_text('后台运行')
            assert s.close_mode == s.tray.close_mode == 'tray'
            print('PASS fresh host and browser recovered exit setting, switch back to tray')
        assert not errors and not p.evaluate('!!window.unexpected'), errors
    finally:
        p.close()
        s.shutdown()
        s.server_close()


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(ignore_cleanup_errors=True) as folder, sync_playwright() as play:
        b = browser(play,'--disable-gpu')
        try:
            run_page(b, folder, True, True)
            run_page(b, folder, True, False)
            run_page(b, folder, False, True)
        finally:
            b.close()


if __name__ == '__main__':
    main()
