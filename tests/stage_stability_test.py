"""Compare the real workbench across recording states using only offline fixtures."""
import argparse
import hashlib
import io
import json
from pathlib import Path
import tempfile
import wave

from PIL import Image
from browser_test import edge, exe, fakes
from recording_test import ROOT, expect, launch, local, poll, press, rows, serve, sync_playwright, video_fixture

SIZES = [(320, 610), (371, 740), (372, 740), (390, 746), (493, 740), (494, 740),
         (750, 710), (751, 800), (865, 675),
         (1024, 650), (1190, 775), (1280, 720), (1440, 900), (1920, 1080)]
SHOTS = {390, 751, 1280, 1440}
OUTPUT = ROOT / 'tmp' / 'ai-settings-release' / 'home'

# The pet canvas uses object-fit:contain and a bottom origin. Its internal
# 200 x 152 drawing includes transparent padding below the face. Measure
# both the layout rectangle and the rendered drawing origin, not animation
# poses (which are supposed to move slightly).
MEASURE = """() => {
 const box=e=>e.getBoundingClientRect(), r=box(stage), c=petDeck.querySelector('canvas'), b=box(c);
 const line=homePaper.querySelector('.saying'),text=document.createRange();
 text.selectNodeContents(line);
 const ink=box(text),buttons=box(homePaper.querySelector('.paperButtons'));
 const h=Math.min(b.height,b.width*c.height/c.width);
 const clipped=[],blocked=[];
 const nodes=stage.querySelectorAll('#stageView,#stageBottom,#homePaper,.saying,.paperButtons,.stageHead,#petDeck,#timingHint,#presenceBanner,.promptFeedback,button,select,#stageMsg,.promptQuestion,.promptAnswers');
 for(const e of [stage,...nodes]){
  const a=box(e),label=e.id||e.className||e.textContent;
  if(!a.width||!a.height||getComputedStyle(e).visibility==='hidden')continue;
  if(a.left<r.left-1||a.right>r.right+1||a.top<r.top-1||a.bottom>r.bottom+1||
     e.scrollWidth>e.clientWidth+1||e.scrollHeight>e.clientHeight+1)clipped.push(label);
  const x=a.left+a.width/2,y=a.top+a.height/2;
  if(e.matches('button,select,#timingHint')&&y>0&&y<innerHeight&&!e.contains(document.elementFromPoint(x,y)))blocked.push(label);
 }
 if(document.documentElement.scrollWidth>innerWidth+1)clipped.push('page');
 const round=x=>Math.round(x*100)/100;
 return {x:round(r.left), y:round(r.top+scrollY), w:round(r.width), h:round(r.height),
         petX:round(b.left+b.width/2),petY:round(b.bottom-h*(1-60/152)+scrollY),
         petW:round(b.width),petH:round(b.height),petTop:round(b.top+scrollY),
         sceneH:round(box(scene).height),viewH:round(box(stageView).height),
         paperY:round(box(homePaper).top+scrollY),textX:round(ink.left),textY:round(ink.top+scrollY),
         textW:round(ink.width),textH:round(ink.height),buttonsY:round(buttons.top+scrollY),
         buttonsH:round(buttons.height),clipped,blocked};
}"""


def artwork(png, row):
    # Compare the actual lake and pet pixels, excluding changing device
    # badges and buttons. Reduced motion keeps the idle pose deterministic.
    x, y = round(row['x']), round(row['y'])
    box = (x+4, y+66, x+round(row['w'])-4, y+round(row['viewH'])-4)
    with Image.open(io.BytesIO(png)) as image:
        art = image.convert('RGB').crop(box)
        # Guard against a false pass if both frames show an empty sky.
        cx, cy = round(row['petX'])-box[0], round(row['petY'])-box[1]
        face = art.crop((cx-10, cy-6, cx+10, cy+6))
        assert sum(n for n, rgb in face.getcolors() if min(rgb)>210) > 50, (box, cx, cy)
        return hashlib.sha256(art.tobytes()).hexdigest()


def exercise(page, server, label, screenshots):
    measurements = {w: {} for w, _ in SIZES}
    page.route('**/api/flash', lambda r: r.fulfill(json={'shown': False}))
    # Hold only permission resolution to make the normally brief loading
    # state measurable. The browser still supplies actual fake A/V tracks.
    page.evaluate("""async()=>{
      const get=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      const ready=new Promise(resolve=>window.allow=resolve);
      navigator.mediaDevices.getUserMedia=async opts=>{await ready;return get(opts)};
      window.inRoom=false;
      const {cards}=await import('./paper.mjs');
      const longest=cards.fun.reduce((a,b)=>a.length>=b.length?a:b);
      for(let i=0;i<2*cards.fun.length&&homePaper.querySelector('p').textContent!==longest;i++)
        homePaper.querySelector('button').click();
      if(homePaper.querySelector('p').textContent!==longest)throw Error('missing long paper');
    }""")
    page.select_option('#homePaper .jokeRate', '0')

    def sample(state):
        for w, h in SIZES:
            page.set_viewport_size(dict(width=w, height=h))
            if state == 'hint':
                page.evaluate("""()=>{
                  dev.notifyAhead=true;
                  try{dev.hooks.timing({kind:'ahead',t:performance.now()})}finally{dev.notifyAhead=false}
                }""")
                expect(page.locator('#timingHint')).to_be_visible()
            page.evaluate("()=>{scrollTo(0,0);return new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))}")
            row = measurements[w][state] = page.evaluate(MEASURE)
            if w in SHOTS:
                path = OUTPUT / f'{label}-{w}-{state}.png' if screenshots else None
                # Full-page capture resizes the layout viewport when a
                # classic scrollbar appears. Measure the displayed pixels.
                row['pixels'] = artwork(page.screenshot(path=path), row)
        page.set_viewport_size(dict(width=1280, height=720))

    sample('idle')
    press(page, 'start')
    poll(page, "stage.classList.contains('starting')")
    sample('loading')
    page.evaluate('allow()')
    page.wait_for_selector('#companion')
    poll(page, "stage.classList.contains('away')")
    sample('waiting')
    page.evaluate('inRoom=true')
    page.wait_for_selector('#companion .choices button:visible')
    sample('activity')
    page.locator('#companion .choices').get_by_text('学习', exact=True).click()
    poll(page, "recBar.classList.contains('taking')&&dev.ready()[0]")
    sample('present')
    sample('hint')
    # Exercise the production feedback UI with a synthetic callback only.
    # No training, receipt or clinical annotation is fabricated.
    page.evaluate("""async()=>{
      const {createPromptFeedback}=await import('./prompt-feedback.mjs');
      window.feedback=createPromptFeedback(()=>null);
      feedback.show(answer=>window.answer=answer);
    }""")
    page.wait_for_selector('#promptFeedback')
    sample('feedback')
    page.locator('#promptFeedback .promptLater').click()
    assert page.evaluate('window.answer===undefined')
    page.evaluate('inRoom=false')
    page.wait_for_selector('#presenceBanner')
    sample('away')
    page.evaluate('inRoom=true')
    poll(page, "dev.gate.active&&recBar.classList.contains('taking')")
    sample('restored')
    press(page, 'start')
    expect(page.locator('#start')).to_be_enabled()
    expect(page.locator('#modes')).to_be_visible()
    sample('stopped')
    assert len(rows(server)) == 1 and rows(server)[0]['state'] == 'saved'
    return measurements


def verify(results, label):
    OUTPUT.mkdir(exist_ok=True, parents=True)
    (OUTPUT / f'{label}.json').write_text(json.dumps(results, ensure_ascii=False, indent=2), encoding='utf8')
    problems = []
    for w, states in results.items():
        ranges = {k: round(max(row[k] for row in states.values()) - min(row[k] for row in states.values()), 2)
                  for k in ('x','y','w','h','petX','petY','petW','petH','petTop','sceneH','viewH',
                            'paperY','textX','textY','textW','textH','buttonsY','buttonsH')}
        print(w, 'height', ranges['h'], 'pet', ranges['petY'], 'text', ranges['textY'],
              'buttons', ranges['buttonsY'], flush=True)
        if max(ranges.values()) > 1:
            problems.append((w, ranges))
        for name, row in states.items():
            if row['clipped'] or row['blocked'] or not row['petH']:
                problems.append((w, name, row['clipped'], row['blocked']))
            if w in SHOTS and row['pixels'] != states['idle']['pixels']:
                problems.append((w, name, 'artwork changed'))
    assert not problems, problems
    print('PASS: identical illustration pixels across', len(SHOTS), 'window sizes and', len(states), 'states')


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--classic', action='store_true', help='Use non-overlay scrollbars like desktop Windows')
    parser.add_argument('--screenshots', action='store_true')
    parser.add_argument('--cpu', action='store_true', help='CPU is always used')
    args = parser.parse_args()
    OUTPUT.mkdir(exist_ok=True, parents=True)
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp, sync_playwright() as p:
        # Silence avoids a cough animation appearing during the pixel checks.
        mic = Path(tmp) / 'silence.wav'
        with wave.open(str(mic), 'wb') as wav:
            wav.setparams((1, 2, 48000, 0, 'NONE', 'not compressed'))
            wav.writeframes(bytes(48000 * 2))
        errors = []
        server = serve(tmp, lambda *a: errors.append('unexpected remote request'))
        try:
            flags = ['--disable-gpu', '--disable-background-timer-throttling',
                     '--disable-renderer-backgrounding', '--disable-background-networking',
                     '--use-file-for-fake-video-capture='+video_fixture(),
                     '--use-file-for-fake-audio-capture='+str(mic)]
            if args.classic:
                browser = p.chromium.launch(executable_path=str(edge if edge.exists() else exe), headless=True,
                                            ignore_default_args=['--hide-scrollbars'],
                                            args=[*fakes, *flags, '--disable-features=OverlayScrollbar'])
            else:
                browser = launch(p, *flags)
            try:
                pg = browser.new_page(viewport=dict(width=1280, height=720), reduced_motion='reduce')
                pg.on('response', lambda r: errors.append((r.status, r.url)) if r.status >= 400 else None)
                local(pg, server, errors)
                assert not errors, errors
                page_ready = pg.locator('#homePaper p')
                expect(page_ready).to_be_visible()
                label = 'classic' if args.classic else 'after'
                results = exercise(pg, server, label, args.screenshots)
                assert not errors, errors
                verify(results, label)
            finally:
                browser.close()
        finally:
            server.shutdown()
            server.server_close()


if __name__ == '__main__':
    main()
