"""Local, inert test of actual main/PiP rendering and simulated audio + native acknowledgements."""
import sys
import tempfile
from urllib.parse import urlsplit

from browser_test import expect, launch, poll
from probe import ROOT, serve, sync_playwright


def verify(page, server, errors):
    def local(route):
        req = urlsplit(route.request.url)
        if req.scheme in ('http', 'https') and req.netloc != server.host:
            errors.append('remote resource')
            route.abort()
        elif req.path == '/main.mjs':
            route.fulfill(status=200, content_type='text/javascript', body='// isolated reminder fixture')
        else:
            route.continue_()

    page.route('**/*', local)
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.add_init_script("""window.devices=0;
        navigator.mediaDevices.getUserMedia=async()=>{window.devices++;throw Error('no capture')}""")
    page.goto(server.url, wait_until='networkidle')
    if not page.locator('link[href="/prompt-feedback.css"]').count():
        page.add_style_tag(url='/prompt-feedback.css')
    page.evaluate("""async()=>{
        const {installReminders}=await import('/reminders.mjs');
        const {Companion}=await import('/companion.mjs');
        const {paper,dayKey}=await import('/paper.mjs');
        window.deliveries=[];window.answers=[];window.flashes=[];window.tones=[];
        window.desktop=false;window.audioMode='success';window.fails=[];
        window.Audio=class {
            constructor(){this.paused=true;this.muted=false}
            pause(){this.paused=true}
            play(){
                tones.push(this.volume);
                this.paused=audioMode==='paused';
                this.muted=audioMode==='muted';
                if(audioMode==='throw')throw Error('fixture');
                if(audioMode==='reject')return Promise.reject(Error('fixture'));
                if(audioMode==='pending')return new Promise(done=>window.finishTone=()=>{this.paused=false;done()});
                return Promise.resolve()
            }
        };
        const api=async (key,data)=>{
            if(key==='flash'){
                flashes.push(data.style);
                if(desktop==='pending')return new Promise(done=>window.finishFlash=()=>done({shown:true}));
                return {shown:desktop}
            }
            return {}
        };
        stage.className='live quiet';statusText.textContent='本机识别';paper(homePaper,dayKey());
        window.rem=installReminders({api,mini:()=>window.watch?.pip,toast:m=>fails.push(m)});
        window.watch=new Companion({record:true,interval:0,sensitivity:'normal'},{
            api,reminders:rem,notice:m=>fails.push(m),quick:()=>window.quickCount++,calm:()=>window.calmCount++,stop:()=>window.stopCount++
        });
        window.quickCount=window.stopCount=window.calmCount=0;
        window.send=(key='ahead')=>rem.timing(key,d=>{deliveries.push(d);return a=>answers.push(a)});
        window.setting=(id,v)=>{
            const x=document.getElementById(id);
            if(typeof v==='boolean')x.checked=v;else x.value=v;
            x.dispatchEvent(new Event('change'))
        };
        window.reset=()=>{rem.clear(true);deliveries.length=answers.length=flashes.length=tones.length=0;desktop=false};
        window.painted=()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true)))));
    }""")
    page.evaluate("setting('cueDesktop',false);setting('cueGap','15');send()")
    poll(page, 'deliveries.length===1')
    assert page.evaluate("deliveries[0].channel==='main'&&Math.abs(Date.now()-deliveries[0].at)<1000")
    assert page.evaluate("""()=>{rem.clear();send();return timingHint.hidden&&deliveries.length===1&&!tones.length&&!flashes.length}""")
    page.evaluate("send('onset');send('action')")
    assert page.evaluate("!timingHint.hidden&&deliveries.length===1")
    page.evaluate("reset();setting('cueGap','0');send();rem.clear();painted()")
    assert page.evaluate('!deliveries.length&&!answers.length')
    page.evaluate("""Object.defineProperty(document,'visibilityState',{configurable:true,value:'hidden'});
                   send();painted()""")
    assert page.evaluate('!deliveries.length')
    page.evaluate("""delete document.visibilityState;stage.classList.remove('quiet');send();painted()""")
    assert page.evaluate("deliveries.length===1&&deliveries[0].channel==='main'")
    page.evaluate("reset();stage.classList.add('quiet')")
    page.evaluate("workspace.hidden=true;send();painted()")
    assert page.evaluate('!deliveries.length')
    page.evaluate("rem.clear();workspace.hidden=false;cuePrefs.showModal();send();painted()")
    assert page.evaluate('!deliveries.length')
    page.evaluate("cuePrefs.close();rem.clear();setting('cueDesktop',true);workspace.hidden=true;send();painted()")
    assert page.evaluate("!deliveries.length&&flashes.at(-1)==='ahead'")
    page.evaluate("desktop=true;send();painted()")
    assert page.evaluate("deliveries.length===1&&deliveries[0].channel==='desktop'")
    page.evaluate("reset();desktop='pending';send();desktop=false;rem.clear();finishFlash();painted()")
    assert page.evaluate('!deliveries.length')
    page.evaluate("reset();desktop='pending';send();desktop=false;send();finishFlash();painted()")
    assert page.evaluate('!deliveries.length')
    page.evaluate("reset();setting('chime',true);setting('cueEnabled',false);audioMode='reject';send();painted()")
    assert page.evaluate('!deliveries.length&&tones.length===1&&timingHint.hidden&&rem.canPrompt()')
    page.evaluate("reset();audioMode='pending';send();rem.clear();finishTone();painted()")
    assert page.evaluate('!deliveries.length')
    for mode in ['paused', 'muted', 'throw']:
        page.evaluate("mode=>{reset();audioMode=mode;send();return painted()}", mode)
        assert page.evaluate('!deliveries.length&&tones.length===1'), mode
    page.evaluate("reset();setting('chime',false);send();painted()")
    assert page.evaluate('!rem.canPrompt()&&!deliveries.length&&!tones.length')
    page.evaluate("setting('chime',true)")
    page.evaluate("reset();audioMode='success';send();send();painted()")
    assert page.evaluate("deliveries.length===1&&deliveries[0].channel==='audio'&&tones.length===1&&timingHint.hidden")
    page.evaluate("reset();audioMode='pending';send();send();send('onset');finishTone();painted()")
    assert page.evaluate("deliveries.length===1&&deliveries[0].channel==='audio'&&tones.length===1")
    page.evaluate("audioMode='success'")
    page.evaluate("reset();workspace.hidden=false;desktop=true;setting('cueEnabled',true);send();painted()")
    assert page.evaluate("deliveries.length===1&&tones.length===1&&flashes.at(-1)==='ahead'")
    page.evaluate("reset();setting('cueGap','15');send();painted()")
    page.evaluate("rem.clear();send();painted()")
    assert page.evaluate("deliveries.length===1&&tones.length===1&&flashes.filter(f=>f==='ahead').length===1&&timingHint.hidden")
    page.evaluate("setting('cueGap','0')")
    page.evaluate("reset();setting('chime',false);setting('cueDesktop',false);setting('cueTargets','sounds');send();painted()")
    assert page.evaluate('!deliveries.length&&timingHint.hidden&&!rem.canPrompt()')
    print('PASS caps, no modal/hidden/interrupted false deliveries, desktop and sound, simultaneous channels', flush=True)

    page.evaluate("setting('cueTargets','actions');reset()")
    page.locator('#pin').click()
    poll(page, '!!watch.pip?.document.getElementById("miniPaper")')
    pip = next(p for p in page.context.pages if p != page and p.locator('#miniTiming').count())
    pip.set_viewport_size({'width': 374, 'height': 394})
    page.evaluate("workspace.hidden=true;send()")
    poll(page, "deliveries.length===1&&deliveries[0].channel==='mini'")
    page.evaluate("workspace.hidden=false")
    expect(pip.locator('#miniPromptFeedback')).to_be_visible(timeout=5500)
    expect(page.locator('#promptFeedback')).to_be_visible()
    for p in (page, pip):
        assert p.evaluate("""()=>{
            const host=document.querySelector('.promptFeedback');
            return host.querySelectorAll('button[data-answer]').length===9&&host.scrollWidth<=host.clientWidth+1
        }""")
    if '--preview' in sys.argv:
        for p, name, selector in [(page, 'main', '#stage'), (pip, 'mini', 'body')]:
            p.locator(selector).screenshot(path=str(ROOT/'tests'/('prompt_feedback_'+name+'.png')))
    for width in [320, 376, 296, 430]:
        pip.set_viewport_size({'width': width, 'height': 394})
        assert pip.evaluate("""()=>{
            const buttons=[miniStop,miniQuick,miniCalm,...document.querySelectorAll('.promptFeedback button')];
            return document.documentElement.scrollWidth<=innerWidth+1&&buttons.every(b=>{
                const r=b.getBoundingClientRect();
                return r.width&&r.top>=0&&r.bottom<=innerHeight+1&&b.scrollWidth<=b.clientWidth+1
            })
        }"""), width
    pip.locator('#miniCalm').click()
    assert page.evaluate('calmCount===1&&!quickCount&&!stopCount&&!answers.length')
    pip.locator('#miniQuick').click()
    assert page.evaluate('quickCount===1&&!stopCount&&!answers.length')
    page.evaluate("window.stale=document.querySelector('#promptFeedback [data-answer=timely]')")
    pip.locator('[data-answer=helped]').click()
    expect(page.locator('#promptFeedback')).to_have_count(0)
    expect(pip.locator('#miniPromptFeedback')).to_have_count(0)
    assert page.evaluate("stale.click();answers.join(',')==='helped'&&deliveries.length===1")
    pip.locator('#miniMute').click()
    page.evaluate('send();painted()')
    assert page.evaluate('!rem.canPrompt()&&timingHint.hidden&&deliveries.length===1')
    pip.locator('#miniMute').click()
    page.evaluate('send()')
    expect(page.locator('#promptFeedback')).to_be_visible(timeout=5500)
    page.locator('.promptLater').click()
    expect(pip.locator('#miniPromptFeedback')).to_have_count(0)
    assert page.evaluate("answers.join(',')==='helped'")
    result = page.evaluate("""async()=>{
        // Run the reply UI's own timers without waiting 30 s per test.
        const {createPromptFeedback}=await import('/prompt-feedback.mjs');
        const timer=setTimeout,waiting=[],record=[];
        let small=null;
        const replies=createPromptFeedback(()=>small);
        const step=ms=>{const t=waiting.shift();if(!t||t.ms!==ms)throw Error('timer order');t.run()};
        const check=ok=>{if(!ok)throw Error('response mismatch')};
        const choice=k=>document.querySelector('#promptFeedback [data-answer='+k+']');
        try{
            window.setTimeout=(run,ms)=>{waiting.push({run,ms});return -waiting.length};
            replies.show(a=>record.push(a));step(2400);
            small=watch.pip;replies.attach(small.document);
            check(!!small.document.getElementById('miniPromptFeedback'));
            choice('timely').focus();step(30000);check(!!choice('timely'));
            choice('timely').blur();step(3000);check(!choice('timely')&&!record.length);
            for(const k of ['timely','noticed','useful','noHelp','late','noUrge','bothered','unsure']){
                replies.show(a=>record.push(a));step(2400);
                choice(k).click();check(!small.document.getElementById('miniPromptFeedback'));
                step(30000)
            }
            replies.show(a=>record.push(a));step(2400);
            const old=choice('helped');
            replies.show(a=>record.push(a));step(30000);step(2400);
            old.click();check(!!choice('helped'));
            replies.clear();check(!choice('helped'));
            return record
        }finally{window.setTimeout=timer;replies.clear()}
    }""")
    assert result == ['timely', 'noticed','useful','noHelp','late', 'noUrge', 'bothered', 'unsure'], result
    page.evaluate("send();rem.clear(true);painted()")
    assert page.evaluate("!devices&&deliveries.length===2&&answers.length===1")
    print('PASS actual PiP, shared feedback, layout, no repeat answer, mute, later and session reset', flush=True)

    # Exercise the real live adapter with an inert, deliberately slow local
    # store. Answers must stay attached to the actual delivery, even when
    # the user taps before the first write has completed.
    page.evaluate("""async()=>{
        const {installSupportLive}=await import('/support-live.mjs');
        const trial={trialKey:'synthetic',trialOnly:true,notifyAhead:false};
        const writes=window.writes=[];
        const api=async(method,data)=>{
            writes.push([method,data]);
            if(method==='supportDelivery')await new Promise(done=>window.finishWrite=done)
        };
        const live=installSupportLive({
            api,movie:()=>({id:'test',current:true}),session:()=>trial,
            learning:{epoch:()=>1,feedbackChanged:()=>{}},reminders:rem,toast:()=>{}
        });
        const notify=()=>live.timing({kind:'ahead',t:performance.now()});
        notify();await painted();
        if(writes.length||!timingHint.hidden)throw Error('silent trial displayed');
        trial.trialOnly=false;notify();await painted();
        if(writes.length||!timingHint.hidden)throw Error('unvalidated timing displayed');
        trial.trialOnly=true;
        trial.notifyAhead=true;
        notify()
    }""")
    expect(pip.locator('#miniPromptFeedback')).to_be_visible(timeout=5500)
    pip.locator('[data-answer=noUrge]').click()
    expect(page.locator('#promptFeedback')).to_have_count(0)
    assert page.evaluate("""writes.length===1&&writes[0][0]==='supportDelivery'&&
        writes[0][1].decision<=writes[0][1].at&&['main','mini'].includes(writes[0][1].channel)""")
    page.evaluate("finishWrite();painted()")
    assert page.evaluate("""writes.length===2&&writes[1][0]==='supportReview'&&
        writes[1][1].key===writes[0][1].key&&writes[1][1].answer==='noUrge'&&
        writes[1][1].adjusted===null&&writes[1][1].outcome===null""")
    page.evaluate("rem.close();send();painted()")
    assert page.evaluate("!devices&&deliveries.length===2&&answers.length===1")
    print('PASS silent trial, opt-in, one delivery linked to one answer after a delayed write', flush=True)


if __name__ == '__main__':
    errors = []
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder, sync_playwright() as play:
        server = serve(folder, lambda *a: errors.append('cloud'))
        b = launch(play, '--disable-background-timer-throttling', '--disable-renderer-backgrounding')
        try:
            verify(b.new_page(viewport={'width': 1240, 'height': 920}), server, errors)
            assert not errors, errors
        finally:
            b.close()
            server.shutdown()
            server.server_close()
