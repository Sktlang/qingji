"""Continuously check visual anchors through the two desktop start/stop transitions."""
import json
import tempfile
import wave
from collections import Counter
from pathlib import Path

from recording_test import expect, launch, local, poll, press, rows, serve, sync_playwright, video_fixture
from stage_stability_test import MEASURE, OUTPUT


def check_transition(pg, server):
    pg.route('**/api/flash', lambda r: r.fulfill(json={'shown': False}))
    expect(pg.locator('#homePaper p')).to_be_visible()
    pg.select_option('#homePaper .jokeRate', '0')
    pg.evaluate("""async () => {
        await document.fonts.ready;
        const media = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
        const gate = new Promise(resolve => window.releaseMedia = resolve);
        navigator.mediaDevices.getUserMedia = async options => {await gate;return media(options)};
        window.inRoom = false;
        const measure = """ + MEASURE + """;
        const samples = [];
        let id;
        function sample(t) {
            const m = measure();
            // The idle pet animation is intentional. Its drawing origin, text,
            // and controls must stay fixed in the viewport even during a scroll.
            const phase = stage.classList.contains('starting') ? 'loading'
                : stage.classList.contains('away') ? 'waiting'
                : document.querySelector('#companion .askAt')?.getClientRects().length ? 'choices'
                : document.body.classList.contains('recordActive') ? 'recording'
                : window.ended ? 'stopped' : window.started ? 'switching' : 'idle';
            samples.push({t,phase,scrollY,x:m.x,y:m.y-scrollY,w:m.w,h:m.h,viewH:m.viewH,
                petX:m.petX,petY:m.petY-scrollY,paperY:m.paperY-scrollY,
                textY:m.textY-scrollY,buttonsY:m.buttonsY-scrollY});
            id = requestAnimationFrame(sample);
        }
        window.enoughFrames = (phase, count) => samples.filter(s=>s.phase===phase).length>=count;
        window.stopSampling = () => {cancelAnimationFrame(id);return samples};
        id = requestAnimationFrame(sample);
    }""")

    def see(phase, n=5):
        pg.wait_for_function("([phase,n])=>enoughFrames(phase,n)", arg=[phase, n])

    see('idle')
    pg.evaluate('window.started=true')
    press(pg, 'start')
    see('loading')
    pg.evaluate('releaseMedia()')
    pg.wait_for_selector('#companion')
    see('waiting')
    pg.evaluate('inRoom=true')
    see('choices')
    pg.locator('#companion .choices').get_by_text('学习', exact=True).click()
    poll(pg, "recBar.classList.contains('taking')&&dev.ready()[0]")
    see('recording', 30)
    press(pg, 'start')
    expect(pg.locator('#start')).to_be_enabled()
    expect(pg.locator('#modes')).to_be_visible()
    pg.evaluate('window.ended=true')
    see('stopped', 20)
    data = pg.evaluate('stopSampling()')
    assert len(rows(server)) == 1 and rows(server)[0]['state'] == 'saved'
    return data


def main():
    OUTPUT.mkdir(exist_ok=True, parents=True)
    report = {}
    with sync_playwright() as p:
        for w, h, motion in [(1280, 720, 'no-preference'), (1440, 900, 'reduce')]:
            errors = []
            with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
                mic = Path(tmp) / 'silence.wav'
                with wave.open(str(mic), 'wb') as wav:
                    wav.setparams((1, 2, 48000, 0, 'NONE', 'not compressed'))
                    wav.writeframes(bytes(48000 * 2))
                server = serve(tmp, lambda *args: errors.append('Unexpected remote request'))
                try:
                    browser = launch(p, '--disable-gpu', '--disable-background-networking',
                                     '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
                                     '--use-file-for-fake-video-capture=' + video_fixture(),
                                     '--use-file-for-fake-audio-capture=' + str(mic))
                    try:
                        pg = browser.new_page(viewport=dict(width=w, height=h), reduced_motion=motion)
                        pg.on('response', lambda r: errors.append((r.status, r.url)) if r.status >= 400 else None)
                        local(pg, server, errors)
                        data = check_transition(pg, server)
                        assert not errors, errors
                    finally:
                        browser.close()
                finally:
                    server.shutdown()
                    server.server_close()
            deltas = {k: round(max(f[k] for f in data)-min(f[k] for f in data), 2)
                      for k in data[0] if k not in ('t', 'phase')}
            label = f'{w}x{h} {motion}'
            report[label] = dict(deltas=deltas, samples=data)
            (OUTPUT / 'frames.json').write_text(json.dumps(report, indent=2), encoding='utf8')
            print(label, len(data), 'frames', dict(Counter(f['phase'] for f in data)), deltas, flush=True)
            assert min(data[0]['viewH'], data[0]['h'], data[0]['w']) > 0
            assert max(deltas.values()) <= 0.5, (label, deltas)
    print('PASS continuous desktop start/stop with normal and reduced motion')


if __name__ == '__main__':
    main()
