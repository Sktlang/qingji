"""An approved opportunity-only checkpoint in a fourth, action-free take.

Run with py -3.12 -B tests/opportunity_live_test.py. Edge uses a synthetic camera, an empty temporary
diary and loopback only. The sole synthetic measurement is the face landmark
source, shared by live capture and the replay worker. Never inject a decision.
"""
import json
from pathlib import Path
import tempfile
from time import time
from unittest.mock import patch
from urllib.parse import urlsplit

from browser_test import expect, launch, poll, press, serve, sync_playwright, wait
import opportunity_trial_test as trial


# The original fixture peaks at 382/512, above the ordinary blink threshold.
# Use the same 1450 ms sequence at <0.19 for both fitting and inference.
original_stream=trial.face_stream


def weak_face(start,times,**kwargs):
    for row in original_stream(start,times,**kwargs):
        row[2]//=4
        row[3]//=4
        yield row


PATTERN=[r[2:4] for r in weak_face(0,[0,trial.LEAD_MS]) if r[2]]
assert len(PATTERN)*50==trial.LEAD_MS


def seed(diary):
    assert not diary.handle('recordIndex',{})['items'] and not diary.read()['items']
    diary.handle('learnPrefs',dict(auto=False,use=True,minutes=5))
    start=int(time()*1000)-300000
    with patch.object(trial,'face_stream',weak_face):
        for i in range(3):
            trial.archive(diary,start+50000*i)
    q=diary.handle('learnState',{})
    assert not q['queue'] and not q['longs'] and not q['pending']
    assert q['support']['origins']=={'urge':6,'calm':6}
    assert q['fusion']['fit']['opportunity']==[4,4,2]
    assert q['fusion']['hold']['opportunity']==[2,2,1]
    assert q['fusion']['rounds']==0 and not q['fusion']['net']


# Let the production code load the real local vision bundle and models. Only
# replace face detection. The synthetic camera has no actual face, so during
# WebM replay regenerate the input on the recording clock, independently of
# any tap, delivery, feedback or predicted scores.
LANDMARKS="""
export * from './vision_bundle.mjs?original';
import {FaceLandmarker} from './vision_bundle.mjs?original';
const points=Array.from({length:478},()=>({x:.5,y:.42}));
for(const [i,x] of [[33,.3],[133,.4],[263,.7],[362,.6],[61,.4],[291,.6]])points[i].x=x;
FaceLandmarker.prototype.detectForVideo=function(video,t){
  const start=typeof document==='undefined'?replayStart:window.signalStart;
  const [l,r]=pattern[Math.floor((t-start)/50)]||[0,0];
  const scores={eyeLookUpLeft:0,eyeLookUpRight:0,eyeLookDownLeft:0,eyeLookDownRight:0,
    eyeBlinkLeft:l/512,eyeBlinkRight:r/512};
  return {faceLandmarks:[points],faceBlendshapes:[{categories:
    Object.entries(scores).map(([categoryName,score])=>({categoryName,score}))}],
    facialTransformationMatrixes:[{data:[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]}]};
};
"""


def local_browser(browser,server,errors,replay):
    context=browser.new_context(viewport={'width':1240,'height':940},service_workers='block')
    def route(r):
        u=urlsplit(r.request.url)
        if u.scheme not in ('blob','data') and (u.scheme!='http' or u.netloc!=server.host):
            errors.append('Non-loopback browser request')
            return r.abort()
        if u.path=='/vendor/vision/vision_bundle.mjs' and not u.query:
            args='const pattern='+json.dumps(PATTERN)+',replayStart='+str(replay.get('start','Infinity'))+';'
            return r.fulfill(content_type='text/javascript',body=args+LANDMARKS)
        r.continue_()
    context.route('**/*',route)
    context.on('page',lambda p:p.on('pageerror',lambda e:errors.append(e.message)))
    p=context.new_page()
    p.set_default_timeout(15000)
    p.goto(server.url,wait_until='networkidle')
    expect(p.locator('#filmMode')).to_have_attribute('aria-pressed','true')
    return p


def learn(p):
    with p.expect_response('**/api/fusionTrain',timeout=45000) as response:
        press(p,'supportFit')
    assert response.value.ok
    expect(p.locator('#supportFit')).to_be_enabled(timeout=15000)
    expect(p.locator('#learnError')).to_be_hidden()


def train(p,d):
    press(p,'learnOptions')
    press(p,'tabSupport')
    learn(p)
    q=d.handle('learnState',{})
    f=q['fusion']
    log,=f['journal']
    assert (log['fitSessions'],log['train'],log['hold'],log['test'])==(2,8,1,4)
    score=log['byLabel']['opportunity']['result']
    assert (score['hits'],score['miss'],score['fp'],score['unverified'])==(2,0,0,0),score
    assert log['promptReady'] and f['promoted']==1 and f['enabled']==['opportunity']
    assert f['notifyAhead'] and not f['trialOnly'] and f['trialKey']==q['support']['primary']
    expect(p.locator('#supportEvidenceResult')).to_contain_text('2 / 2')
    p.locator('#supportRepeatPanel summary').first.click()
    press(p,'supportRepeat')
    box=p.locator('#supportRepeatResult')
    expect(box).to_contain_text('已有初步结果')
    expect(box).to_contain_text('预感前匹配 2 / 2 次，平稳前触发 0 / 2 次')
    box.locator('summary').click()
    expect(box.locator('li')).to_have_count(1)
    assert d.handle('learnState',{})['fusion']['net']==f['net']
    expect(p.locator('#supportTry')).to_be_hidden()
    p.locator('#study .x').click()
    print('PASS formal opportunity fit, held-out median lead (ms)',score['medianMs'],flush=True)
    return f


def capture(p,f):
    p.uncheck('#body')
    p.uncheck('#sound')
    # Read only. Observe each fresh inference and the unmodified return value
    # before Session forwards it. Do not touch the timing or reminder hooks.
    p.evaluate("""async()=>{
      window.signalStart=Infinity;
      window.trace=[];
      const {Session}=await import('./sensors.mjs');
      const {Flow}=await import('./flow.mjs');
      const open=Session.prototype.open,camera=Flow.prototype.camera;
      Session.prototype.open=function(...args){window.dev=this;return open.apply(this,args)};
      Flow.prototype.camera=function(t,...args){
        const n=this.count,out=camera.call(this,t,...args);
        if(this===dev.flow&&n!==this.count&&Number.isFinite(out.scores.opportunity)){
          trace.push({t,at:Date.now(),score:out.scores.opportunity,kind:out.timing?.kind||'',
            blink:this.rows.face.at(-1)?.[2]});
        }
        return out;
      };
    }""")
    press(p,'start')
    wait(p,'companion')
    p.locator('#companion .choices').get_by_text('学习',exact=True).click()
    poll(p,'dev.detect.faceReady&&dev.canRecord()&&dev.ready()[0]&&trace.length>0')
    assert p.evaluate('dev.trialKey')==f['trialKey']
    assert p.evaluate('dev.flow.net')==f['net']
    assert p.evaluate('dev.notifyAhead&&!dev.trialOnly&&!dev.trial&&dev.tracks.length===1&&dev.tracks[0].kind==="video"')
    press(p,'pin')
    poll(p,'!!documentPictureInPicture.window?.document.getElementById("miniPaper")')
    mini=next(w for w in p.context.pages if w!=p and w.evaluate('!!document.getElementById("miniPaper")'))
    mini.set_viewport_size({'width':374,'height':407})
    # The clock for the independent tap is fixed before any precursor. Give
    # the exposure counter a complete neutral three-second matching interval.
    start=p.evaluate("""()=>{
      signalStart=performance.now()+4000;
      return Date.now()+Math.round(signalStart-performance.now())
    }""")
    p.wait_for_function('ms=>performance.now()>=signalStart+ms',arg=trial.LEAD_MS)
    press(mini,'miniUrge')
    expect(mini.locator('#miniUrge')).to_contain_text('已记预感')
    for page,hint in [(p,'#timingHint'),(mini,'#miniTiming')]:
        expect(page.locator(hint)).to_be_visible()
        expect(page.locator(hint)).to_be_in_viewport()
        expect(page.locator(hint)).to_contain_text('可能有变化')
    for page,bar in [(p,'#promptFeedback'),(mini,'#miniPromptFeedback')]:
        # Playwright checks visibility, stable position and hit testing here.
        # Neither dry run should submit an answer.
        page.locator(bar+' [data-answer=helped]').click(trial=True)
    mini.locator('#miniPromptFeedback [data-answer=helped]').click()
    expect(p.locator('#toast')).to_contain_text('记下')
    expect(p.locator('#promptFeedback')).to_have_count(0)
    expect(mini.locator('#miniPromptFeedback')).to_have_count(0)
    press(mini,'miniBack')
    poll(p,'!documentPictureInPicture.window&&dev.canRecord()&&!dev.held')
    # Wait through the whole input window after the signal vanishes.
    p.wait_for_function('ms=>trace.at(-1).t>signalStart+ms+3000',arg=trial.LEAD_MS)
    press(p,'start')
    expect(p.locator('#start')).to_be_enabled()
    expect(p.locator('#notice')).to_be_hidden()
    assert p.evaluate('dev.tracks.every(t=>t.readyState==="ended")')
    return start,p.evaluate('trace')


def check_capture(d,start,trace):
    records=d.handle('recordIndex',{})['items']
    assert len(records)==4 and records[0]['state']=='saved'
    rid=records[0]['id']
    detail=d.handle('recordDetail',{'id':rid})
    assert len(detail['parts'])==1,[(p['reason'],p['end']-p['start']) for p in detail['parts']]
    part,=detail['parts']
    tap,=detail['notes']
    assert tap['status']=='urge' and not tap['labels']
    assert not detail['cues'] and not detail.get('avLive')
    days=sorted(p.stem for p in d.dayfiles())
    blocks=d.handle('trend',{'from':days[0],'to':days[-1]})['blocks']
    assert any(b['active'][0]>0 for b in blocks) and not any(any(b['counts']) for b in blocks)
    q=d.handle('learnState',{})
    prompt,=[r for r in q['support']['history'] if not r.get('calm')]
    assert prompt['id']==rid and prompt['channel'] in ('main','mini')
    guard=part['guards']
    assert len(guard['alerts'])==1 and abs(guard['alerts'][0]-prompt['at'])<100
    assert guard['replies']==prompt['responseTimes'] and len(guard['replies'])==1,guard
    assert prompt['answer']=='helped' and prompt['revision']==1 and prompt['outcome'] is None
    assert q['support']['groups'][0]['helped']==1
    first=next(v for v in trace if v['score']>=.82)
    alarm,=[v for v in trace if v['kind']]
    assert alarm['kind']=='ahead' and alarm['score']>=.82 and alarm['t']-first['t']>=95
    assert trace[0]['at']<start<=first['at']<alarm['at']<tap['stamp']
    assert 0<first['blink']<100 and trace[-1]['blink']==0 and trace[-1]['score']<.82
    assert abs(prompt['decision']-alarm['at'])<100
    assert abs(tap['stamp']-start-trial.LEAD_MS)<500
    assert prompt['decision']<=prompt['at']<tap['stamp']
    print('PASS live timing (ms)',dict(firstScoreToTap=tap['stamp']-trace[0]['at'],
        firstScoreToDelivery=prompt['at']-trace[0]['at'],
        firstHighToTap=tap['stamp']-first['at'],firstHighToDelivery=prompt['at']-first['at'],
        decisionToTap=tap['stamp']-prompt['decision'],
        decisionToDelivery=prompt['at']-prompt['decision'],deliveryToTap=tap['stamp']-prompt['at'],
        channel=prompt['channel']),flush=True)
    return rid,start-part['start']+1


def check_learning(d,rid,f):
    q=d.handle('learnState',{})
    assert q['processed']==4 and not q['pending'] and not q['queue'] and not q['longs']
    assert q['fusion']['net']==f['net'] and q['fusion']['rounds']==1
    assert q['fusion']['notifyAhead'] and q['support']['primary']==f['trialKey']
    totals=q['fusion']['totals']
    assert totals['opportunity']==[7,6,4],(totals,q['support']['omitted'])
    assert all(v==[0,0,0] for k,v in totals.items() if k!='opportunity')
    assert q['support']['origins']=={'urge':6,'calm':6,'prompt':1}
    g,=q['support']['groups']
    assert (g['delivered'],g['decisive'],g['helped'],g['disturbed'],g['unanswered'])==(1,1,1,0,0)
    assert g['counts']['helped']==1 and g['helpful']==1 and g['sessions']==1
    assert not g['trial'] and g['status']=='collecting' and not g['utilityMet']
    assert (g['taps'],g['linked'],g['unlinked'])==(1,1,0),g
    prompt,=[r for r in q['support']['history'] if not r.get('calm')]
    assert (prompt['revision'],prompt['answer'],prompt['adjusted'],prompt['outcome'])==(2,'helped','yes','none')
    state=d.study.profile()
    summary,_,_=d.study.snapshot(state)
    lines=summary['_timelines']
    rows,_=trial.support.opportunity_rows(state,summary['_runs'],lines,[])
    sample,=[r for r in rows if r['id']==rid]
    assert sample['source']=='prompt:'+prompt['key'] and sample['labels']=={'opportunity':1}
    assert sample['anchor']==prompt['decision'] and sample['at']==prompt['decision']-50
    assert sample['x']==lines[rid].prefix(sample['at'])
    assert any(sample['x'][1::31]),'Replay missed the pre-decision landmark pattern'
    # Python replay runs on a 100 ms grid. The live browser advances with
    # actual decoded frames. They should locate the same single opportunity.
    trace=trial.forecast.replay(f['net'],lines[rid])
    assert not trace['action'] and not trace['onset']
    replayed,=trace['ahead']
    difference=replayed-prompt['decision']
    assert abs(difference)<350,difference
    return difference


def exercise(browser,server,errors):
    d=server.diary
    seed(d)
    replay={}
    p=local_browser(browser,server,errors,replay)
    f=train(p,d)
    start,trace=capture(p,f)
    rid,replay['start']=check_capture(d,start,trace)
    press(p,'learnOptions')
    press(p,'tabSupport')
    p.select_option('#supportFilter','all')
    p.locator('.supportEntry summary').click()
    expect(p.locator('#supportHistory [name=answer]')).to_have_value('helped')
    p.select_option('#supportHistory [name=adjusted]','yes')
    p.select_option('#supportHistory [name=outcome]','none')
    p.locator('#supportHistory button.primary').click()
    expect(p.locator('#supportSaved')).to_contain_text('已更新')
    expect(p.locator('#supportOutcomes')).to_contain_text('1 次后来没抽')
    learn(p)
    difference=check_learning(d,rid,f)
    print('PASS fourth take replay minus live decision (ms)',difference,flush=True)
    p.reload(wait_until='networkidle')
    press(p,'learnOptions')
    press(p,'tabSupport')
    expect(p.locator('#supportOutcomes')).to_contain_text('1 次后来没抽')
    expect(p.locator('#supportMeters')).to_contain_text('1 / 1')
    expect(p.locator('#supportMeters')).not_to_contain_text('100%')
    p.select_option('#supportFilter','all')
    expect(p.locator('.supportEntry summary')).to_contain_text('后来没抽')
    expect(p.locator('.supportEntry summary')).to_contain_text('及时且有帮助')
    return rid,f,difference


def main():
    errors=[]
    def blocked(*args):
        errors.append('Cloud request')
        raise AssertionError('Cloud access disabled')
    with tempfile.TemporaryDirectory() as tmp,sync_playwright() as pw:
        # A private looping Y4M file also works on Edge builds whose default
        # artificial capture track ends before the local models finish loading.
        camera=Path(tmp)/'test.y4m'
        with camera.open('wb') as stream:
            stream.write(b'YUV4MPEG2 W640 H480 F20:1 Ip A1:1 C420jpeg\n')
            for i in range(12):
                stream.write(b'FRAME\n'+bytes([50+i])*307200+bytes([128])*153600)
        folder=Path(tmp)/'diary'
        server=serve(folder,blocked)
        try:
            assert server.diary.file.parent==Path(folder) and not server.native
            browser=launch(pw,'--use-file-for-fake-video-capture='+str(camera),
                '--disable-background-networking','--disable-background-timer-throttling',
                '--disable-renderer-backgrounding','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1')
            try:
                rid,f,difference=exercise(browser,server,errors)
            finally:
                browser.close()
        finally:
            server.shutdown()
            server.server_close()
        assert not errors,errors
        reopened=trial.Diary(folder)
        try:
            assert check_learning(reopened,rid,f)==difference
        finally:
            reopened.recordings.release()
    print('PASS both windows, one useful reminder, no actions, one positive after replay and reload',flush=True)


if __name__=='__main__':
    main()
