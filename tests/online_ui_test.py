"""One editor for all routes. Isolated local HTTP, mock provider, no live devices."""
from tempfile import TemporaryDirectory
from urllib.parse import urlsplit
from playwright.sync_api import expect
from probe import ROOT,browser,serve,sync_playwright

out=ROOT/'tmp'/'ai-settings-release'/'online'
def main():
    out.mkdir(parents=True,exist_ok=True)
    with TemporaryDirectory(ignore_cleanup_errors=True) as folder,sync_playwright() as play:
        errors=[];calls=[]
        def capture(host,path,key,data):
            calls.append((host,path,key,data))
            return {'output':[{'type':'message','content':[{'type':'output_text','text':'向晚风借来半朵小云。'}]}]}
        s=serve(folder,capture);b=browser(play,'--disable-gpu')
        try:
            p=b.new_page(viewport={'width':1440,'height':900},reduced_motion='reduce')
            p.on('pageerror',lambda e: errors.append(str(e)[:150]))
            p.set_default_timeout(5300)
            def block(r):
                u=urlsplit(r.request.url)
                if u.scheme.startswith('http') and u.netloc!=s.host:errors.append('Network attempt');r.abort()
                else:r.continue_()
            p.route('**/*',block)
            p.add_init_script("window.devices=0;navigator.mediaDevices.getUserMedia=async()=>{window.devices++;throw Error('blocked')}")
            p.goto(s.url,wait_until='networkidle')
            loc=p.locator
            click=lambda i:loc('#'+i).click()
            pick=lambda id:loc('[data-purpose='+id+']').click()
            snap=lambda name:p.screenshot(path=str(out/(name+'.png')),animations='disabled')
            def fit():
                overflow=p.evaluate("""()=>[...document.querySelectorAll('#prefs,#prefs .dialogBody,#prefs .dialogFoot,.aiEditor,#reviewFields,.aiPair,.keyRow,#aiUses,#aiProbe,#apiPath')]
                .filter(e=>e.clientWidth&&e.scrollWidth>e.clientWidth+2).map(e=>[e.id||e.className,e.scrollWidth,e.clientWidth])""")
                assert not overflow,(p.viewport_size,overflow)
                expect(loc('#apply')).to_be_in_viewport(ratio=1)
                expect(loc('#prefs .x')).to_be_in_viewport(ratio=1)
            click('settings');fit();snap('local')
            expect(loc('#key')).to_be_hidden()
            click('prefsOnline')
            expect(loc('[type=password]')).to_have_count(1)
            expect(loc('#reviewModel')).to_have_value('')
            loc('#base').fill('https://bad.example.org?secret=hidden');click('apply')
            expect(loc('#settingsError')).to_contain_text('HTTPS')
            assert 'hidden' not in loc('#apiPath').inner_text()
            loc('#base').fill('https://vision.example.org/v1/responses/')
            loc('#key').fill('demo-cloud-only');loc('#reviewModel').fill('sample/vision')
            expect(loc('#base')).to_have_value('https://vision.example.org/v1')
            expect(loc('#apiPath')).to_contain_text('/v1/responses')
            pick('audio')
            expect(loc('#key')).to_have_value('')
            expect(loc('#key')).to_have_attribute('placeholder','已填写，输入可替换')
            expect(loc('#reviewProtocol')).to_have_value('chat')
            expect(loc('#apiPath')).to_contain_text('/v1/chat/completions')
            loc('#aiIndependent').check()
            expect(loc('#base')).to_have_value('')
            expect(loc('#key')).to_have_value('')
            loc('#base').fill('https://sound.example.net/api/responses')
            click('apply')
            expect(loc('#settingsError')).to_contain_text('匹配')
            loc('#base').fill('https://sound.example.net/api')
            loc('#key').fill('demo-audio-only');loc('#reviewModel').fill('sample-audio')
            pick('greeting');expect(loc('#base')).to_have_value('https://vision.example.org/v1')
            p.select_option('#reviewProtocol','responses');loc('#reviewModel').fill('sample/text')
            pick('illustrate');expect(loc('#apiPath')).to_contain_text('/v1/images/generations')
            loc('#reviewModel').fill('sample-image')
            for w,h in [(1440,900),(1280,720),(1024,768),(768,620),(390,844),(320,568)]:
                p.set_viewport_size(dict(width=w,height=h))
                for use in ('image','audio','greeting','illustrate'):
                    pick(use);fit()
                    if use=='image':
                        print(w,'body hidden height',loc('#prefs .dialogBody').evaluate('e=>e.scrollHeight-e.clientHeight'),flush=True)
                        snap('ai-'+str(w))
                    if use=='audio' and w==1440:snap('audio')
                click('prefsLocal');fit();click('prefsOnline')
            p.set_viewport_size(dict(width=1440,height=900))
            click('apply')
            assert not s.cloud.service and not calls
            click('learnOptions');click('tabDual')
            expect(loc('#reviewName')).to_contain_text('sample/vision')
            click('reviewSettings')
            expect(loc('#reviewModel')).to_have_value('sample/vision')
            loc('#base').fill('https://other.example.net/')
            expect(loc('#key')).to_have_attribute('placeholder','仅本次运行使用')
            click('reviewProbe');expect(loc('#probeStatus')).to_contain_text('API Key')
            pick('audio');expect(loc('#base')).to_have_value('https://sound.example.net/api')
            expect(loc('#key')).to_have_attribute('placeholder','已填写，输入可替换')
            click('prefsCancel')
            assert not calls and not s.cloud.service
            click('lake');click('openStudio');click('aiLine')
            expect(loc('#artHost')).to_contain_text('vision.example.org/v1/responses')
            expect(loc('#artModelName')).to_contain_text('sample/text')
            click('artSettings')
            expect(loc('#aiUse')).to_have_text('明信片寄语')
            click('apply')
            assert not calls
            click('sendArt')
            expect(loc('#postLine')).to_have_value('向晚风借来半朵小云。')
            assert len(calls)==1 and calls[0][:3]==('vision.example.org','/v1/responses','demo-cloud-only')
            body=calls[0][3]
            assert set(body)=={'model','input','store'} and body['model']=='sample/text'
            assert not p.evaluate('devices') and not errors,errors
            assert 'demo-cloud-only' not in p.evaluate('JSON.stringify([sessionStorage,localStorage,document.documentElement.outerHTML])')
            loc('#studio .x').click();loc('#calendar .x').click()
            click('settings');click('prefsOnline');click('forgetKey');click('prefsCancel')
            click('settings');click('prefsOnline')
            expect(loc('#key')).to_have_attribute('placeholder','仅本次运行使用')
            pick('audio');expect(loc('#key')).to_have_attribute('placeholder','已填写，输入可替换')
            click('prefsCancel')
            p.reload(wait_until='networkidle')
            click('settings');click('prefsOnline')
            expect(loc('#base')).to_have_value('');expect(loc('#key')).to_have_value('')
            pick('audio');expect(loc('#aiIndependent')).not_to_be_checked()
            expect(loc('#key')).to_have_attribute('placeholder','仅本次运行使用')
            assert not errors and len(calls)==1,errors
            print('PASS single AI editor, 4 purposes, 6 sizes, shared and independent credentials, endpoint isolation, opt-in mock text, cleanup')
        except Exception:
            if 'p' in locals():p.screenshot(path=str(out/'failure.png'))
            print(errors);raise
        finally:b.close();s.shutdown();s.server_close()

if __name__=='__main__':main()
