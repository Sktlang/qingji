"""End-to-end local test. Synthetic landmark tracks, actual bundled audio model.
Uses public ESC-50 sounds, a fake camera and an isolated Windows diary.
"""
from browser_test import *
import numpy as np
from scipy.io.wavfile import read
from scipy.signal import resample_poly

def fixture():
    sr,y=read(ROOT/'tmp/esc/4-171396-A-24.wav')
    audio=resample_poly(y.astype(np.float32)/32768,16000,sr).astype('<f4')
    end=4352*16
    return base64.b64encode(audio[end-16384:end].tobytes()).decode()

def signal(pg):
    pg.evaluate("""wav=>{
      window.clip=new Float32Array(Uint8Array.from(atob(wav),x=>x.charCodeAt(0)).buffer);
      const models=dev.models,p=dev.tap.port;
      p.onmessage=({data})=>{if(!dev.off&&!dev.held)dev.audio(new Float32Array(data.x.length))};
      window.pose={both:false,nose:false,frames:0,present:true};
      dev.models={...models,pose:models.pose&&{detectForVideo:(...args)=>pose.present?models.pose.detectForVideo(...args):{}},face:{detectForVideo:()=>{
        pose.frames++;
        if(!pose.present)return {faceLandmarks:[]};
        const pts=Array.from({length:478},()=>({x:.5,y:.4}));
        pts[33].x=.34;pts[263].x=.64;
        const src={eyeBlinkLeft:pose.both?.95:.05,eyeBlinkRight:pose.both?.91:.06,noseSneerLeft:pose.nose?.48:.02};
        return {faceLandmarks:[pts],faceBlendshapes:[{categories:Object.entries(src).map(([categoryName,score])=>({categoryName,score}))}],
         facialTransformationMatrixes:[{data:[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]}]};
      }}};
      window.testAudio=()=>{
       dev.ring.fill(0);dev.count=0;dev.since=0;dev.detect.audioLast=-Infinity;
       for(let k=0;k<clip.length;k+=1024)dev.audio(clip.slice(k,k+1024));
       return dev.detect.soundResult
      };
      const capture=dev.capture.bind(dev);
      window.events=[];
      dev.capture=(event,stamp)=>{events.push(event.label);capture(event,stamp)};
    }""",fixture())

def trigger(pg,sound_first=False,with_audio=True):
    # Blink and nose need their resting baseline. Absolute eye-gaze/lip
    # measurements may already be available while that is warming up.
    poll(pg,'dev.ready()[0]&&dev.detect.faceReady&&dev.ready()[3]')
    pg.evaluate("events=[]")
    if sound_first and with_audio:
        result=pg.evaluate("testAudio()")
        assert result['label']=='throat' and result['reason']=='pass',result
    pg.evaluate("()=>{pose.frames=0;pose.both=true;pose.nose=true}")
    poll(pg,'pose.frames>=5')
    pg.evaluate("()=>{pose.both=false;pose.nose=false}")
    poll(pg,"events.includes('eyes')&&events.includes('nose')")
    if not sound_first and with_audio:
        result=pg.evaluate("testAudio()")
        assert result['label']=='throat' and result['reason']=='pass',result
    actual=pg.evaluate("events")
    assert sorted(actual)==(['eyes','nose','throat'] if with_audio else ['eyes','nose']),actual
    return actual

def selected(pg,root='symptoms'):
    return pg.locator('#'+root+' button[aria-pressed=true]').evaluate_all('(bs)=>bs.map(b=>b.dataset.label||b.dataset.feeling)')

def click_item(pg,k,root='symptoms'):
    pg.locator('#'+root+' [data-label="'+k+'"]').click()

def try_combo(pg,server,attempts):
    pg.uncheck('#body')
    press(pg,'start');wait(pg,'companion')
    signal(pg)
    pg.locator('#companion .choices').get_by_text('学习',exact=True).click()
    print('Actual audio classifier plus synthetic landmark triggers',trigger(pg),flush=True)
    expect(pg.locator('#pairState')).to_contain_text('均已就绪')
    expect(pg.locator('#companion .duration')).to_contain_text('1 次候选')
    expect(pg.locator('#companion .autoGroup')).to_contain_text('清嗓声')
    snap(pg,'combo-live')
    pg.locator('#companion .viewLast').click()
    wait(pg,'check')
    assert pg.evaluate('dev.held&&dev.tracks.every(t=>!t.enabled)')
    assert selected(pg)==['eyes','nose','throat']
    expect(pg.locator('#mediaTabs')).to_be_visible()
    expect(pg.locator('#reveal')).to_be_visible()
    press(pg,'viewAudio');expect(pg.locator('#sample audio')).to_have_count(1)
    assert pg.evaluate("document.querySelector('#sample audio').paused")
    for k in ('有点紧','有点痒'):
        pg.locator('#moods [data-feeling="'+k+'"]').click()
    assert selected(pg,'moods')==['有点紧','有点痒']
    snap(pg,'combo-sample')
    for w in (320,390,751,934,1190):
        pg.set_viewport_size({'width':w,'height':790})
        assert pg.evaluate('document.documentElement.scrollWidth<=innerWidth+1'),w
        assert pg.evaluate("document.querySelector('#symptoms').scrollWidth<=document.querySelector('#symptoms').clientWidth+1"),w
        if w==390:snap(pg,'combo-mobile')
    pg.fill('#note','private-test-comment')
    press(pg,'askCloud');wait(pg,'prefs')
    pg.select_option('#provider','ark');pg.fill('#key','local-test-only');press(pg,'apply');wait(pg,'consent')
    assert not attempts
    assert pg.locator('#reviewMedia audio').count()==1 and not pg.locator('#reviewMedia img').count()
    press(pg,'cancelCloud');assert not attempts
    press(pg,'askCloud');press(pg,'sendOnce');wait(pg,'aiResult')
    assert len(attempts)==1
    assert [v['type'] for v in attempts[0]['messages'][0]['content']]==['input_audio','text']
    press(pg,'viewImage');expect(pg.locator('#sample audio')).to_have_count(0)
    expect(pg.locator('#aiResult')).to_be_hidden();press(pg,'reveal')
    press(pg,'askCloud');wait(pg,'consent');assert len(attempts)==1
    assert pg.locator('#reviewMedia img').count()==3 and not pg.locator('#reviewMedia audio').count()
    press(pg,'sendOnce');wait(pg,'aiResult');assert len(attempts)==2
    expect(pg.locator('#aiResult')).to_contain_text('眨眼或挤眼、皱鼻')
    assert selected(pg)==['eyes','nose','throat']
    assert [v['type'] for v in attempts[1]['messages'][0]['content']]==['image_url']*3+['text']
    assert 'private-test-comment' not in json.dumps(attempts)
    click_item(pg,'nose');click_item(pg,'shoulder')
    assert selected(pg)==['eyes','throat','shoulder']
    press(pg,'save');wait(pg,'home')
    items=server.diary.read()['items']
    assert len(items)==1
    note=items[0]
    assert set(note['originals'])=={'eyes','nose','throat'}
    assert set(note['labels'])=={'eyes','shoulder','throat'}
    assert note['moods']==['有点紧','有点痒']
    assert 'media' not in note and 'alternate' not in note and 'soundStats' not in note
    print('PASS automatic trio, editable choices, per-modality consent with isolated stub and one encrypted record',flush=True)
    press(pg,'trend');wait(pg,'pairedTrend')
    expect(pg.locator('#pairList')).to_contain_text('1 组')
    expect(pg.locator('#pairList')).to_contain_text('清嗓声')
    expect(pg.locator('#overlapTime')).to_contain_text('面部和声音同时有效')
    assert pg.locator('#pairList>div').first.locator('b').all_text_contents()==['1 组','0 组']
    assert pg.locator('#pairList>div').last.locator('b').all_text_contents()==['0 组','1 组']
    expect(pg.locator('#pairList>div').last).to_contain_text('耸肩')
    pg.locator('#groups button').first.click()
    expect(pg.locator('#metric')).to_contain_text('1 次候选 · 已确认 1 次')
    pg.select_option('#movement','1')
    expect(pg.locator('#metric')).to_contain_text('1 次候选 · 已确认 0 次')
    pg.select_option('#movement','-1')
    pg.locator('#pairedTrend').scroll_into_view_if_needed()
    pg.locator('#pairedTrend').screenshot(path=str(ROOT/'tmp'/'combo-tally.png'))
    snap(pg,'combo-trends')
    for width in [320,390,1190]:
        pg.set_viewport_size({'width':width,'height':790})
        assert pg.evaluate("document.querySelector('#pairedTrend').scrollWidth<=document.querySelector('#pairedTrend').clientWidth+1")
    pg.locator('#trends .x').click()
    poll(pg,'!dev.held')
    trigger(pg,sound_first=True)
    pg.locator('#companion .viewLast').click();wait(pg,'check')
    assert selected(pg)==['eyes','nose','throat']
    expect(pg.locator('#sample audio')).to_have_count(1)
    press(pg,'falseHit');wait(pg,'home')
    poll(pg,'dev.gate.active')
    expect(pg.locator('#companion .duration')).to_contain_text('1 次候选')
    assert len(server.diary.read()['items'])==1
    trigger(pg,with_audio=False)
    pg.locator('#companion .viewLast').click();wait(pg,'check')
    assert selected(pg)==['eyes','nose']
    expect(pg.locator('#mediaTabs')).to_be_hidden()
    press(pg,'skip');wait(pg,'home')
    press(pg,'start');wait(pg,'modes')
    press(pg,'trend');wait(pg,'pairedTrend')
    expect(pg.locator('#pairList>div')).to_have_count(3)
    pg.locator('#trends .x').click()
    assert len(server.diary.read()['items'])==1
    print('PASS counts per group, partial correction, sound-first, whole-group false alarm, skip, no hallucinated throat',flush=True)
    press(pg,'history');wait(pg,'entries .editRow')
    pg.locator('#entries .editRow').first.click();wait(pg,'editEntry')
    assert selected(pg,'edit-symptoms')==['eyes','throat','shoulder']
    click_item(pg,'shoulder','edit-symptoms');press(pg,'edit-trio')
    pg.fill('#editNote','下课后在整理笔记')
    snap(pg,'combo-edit')
    press(pg,'editSave');expect(pg.locator('#editEntry')).to_be_hidden()
    assert len(server.diary.read()['items'])==1
    expect(pg.locator('#entries')).to_contain_text('皱鼻')
    expect(pg.locator('#entries')).to_contain_text('下课后在整理笔记')
    snap(pg,'combo-notes')
    pg.locator('#records .x').click();press(pg,'lake')
    wait(pg,'dayNotes .editRow');pg.locator('#dayNotes .editRow').click()
    assert selected(pg,'edit-symptoms')==['eyes','nose','throat']
    click_item(pg,'nod','edit-symptoms');press(pg,'editSave')
    expect(pg.locator('#dayNotes')).to_contain_text('点头')
    pg.locator('#calendar .x').click()
    row=server.diary.read()['items'][0]
    assert note['stamp']==row['stamp'] and row['block']==note['block'] and note['id']==row['id']
    assert len(row['labels'])==4
    print('PASS history/calendar edits preserve timestamp, id, detector labels and link',flush=True)

def manual_and_single(pg,server):
    press(pg,'manual');expect(pg.locator('#save')).to_be_disabled()
    press(pg,'trio');assert selected(pg)==['eyes','nose','throat']
    pg.locator('#moods [data-feeling="有点紧"]').click()
    pg.locator('#moods [data-feeling="说不清"]').click()
    assert selected(pg,'moods')==['说不清']
    pg.locator('#moods [data-feeling="有点痒"]').click()
    assert selected(pg,'moods')==['有点痒']
    press(pg,'save');wait(pg,'home')
    assert len(server.diary.read()['items'])==2
    press(pg,'single');press(pg,'start');wait(pg,'mask')
    signal(pg);trigger(pg);wait(pg,'check')
    assert selected(pg)==['eyes','nose','throat']
    assert pg.evaluate("dev.held&&dev.gather.pending===null")
    press(pg,'save');wait(pg,'home')
    assert len(server.diary.read()['items'])==3
    assert 'block' not in server.diary.read()['items'][0]
    press(pg,'start');wait(pg,'modes')
    pg.locator('#extraTools > summary').click();pg.check('#inspectSound');pg.uncheck('#face')
    press(pg,'ongoing');press(pg,'start');wait(pg,'companion')
    poll(pg,'dev.ready()[3]')
    pg.evaluate("""()=>{
       dev.clearBuffers();dev.detect.reset();
       for(let n=0;n<28;n++)dev.audio(Float32Array.from({length:1024},(_,i)=>
         n>=10&&n<16?.2*Math.sin(2*Math.PI*500*i/16000):0));
       document.querySelector('#manual').click()
    }""")
    wait(pg,'listening');press(pg,'trio');pg.check('#keepNumbers')
    click_item(pg,'sniff');expect(pg.locator('#soundType')).to_be_visible()
    pg.select_option('#soundType','sniff');expect(pg.locator('#keepNumbers')).not_to_be_checked()
    pg.select_option('#soundType','throat');pg.check('#keepNumbers');press(pg,'save');wait(pg,'home')
    row=server.diary.read()['items'][0]
    assert row['soundLabel']=='throat' and row['soundStats']['hz']==500 and len(row['labels'])==4
    press(pg,'start');wait(pg,'modes')
    pg.reload(wait_until='networkidle');press(pg,'history')
    expect(pg.locator('#entries article')).to_have_count(4)
    expect(pg.locator('#entries .soundLog')).to_contain_text('清嗓声')
    pg.locator('#entries .editRow').first.click()
    assert pg.locator('#edit-soundType').input_value()=='throat'
    click_item(pg,'throat','edit-symptoms');click_item(pg,'sniff','edit-symptoms')
    expect(pg.locator('#editSave')).to_be_disabled()
    pg.locator('#editEntry .x').click()
    assert server.diary.read()['items'][0]==row
    print('PASS manual shorthand, single-confirm auto grouping, opt-in numeric sound features and reload',flush=True)

def recent_manual(pg,server):
    pg.reload(wait_until='networkidle');setup(pg)
    pg.uncheck('#body');pg.locator('#extraTools > summary').click();pg.check('#inspectSound')
    press(pg,'start');wait(pg,'companion')
    signal(pg);trigger(pg)
    press(pg,'manual');wait(pg,'listening')
    assert selected(pg)==['eyes','nose','throat']
    expect(pg.locator('#askCloud')).to_be_hidden()
    expect(pg.locator('#mediaTabs')).to_be_hidden()
    expect(pg.locator('#reason')).to_contain_text('3 秒')
    expect(pg.locator('#keepNumbers')).not_to_be_checked()
    assert pg.evaluate('dev.held && dev.count===0 && !dev.frames.length')
    pg.check('#keepNumbers')
    click_item(pg,'nose')
    press(pg,'save');wait(pg,'home')
    row=server.diary.read()['items'][0]
    assert set(row['originals'])=={'eyes','nose','throat'} and set(row['labels'])=={'eyes','throat'}
    assert row['soundLabel']=='throat' and 'soundStats' in row
    expect(pg.locator('#companion .viewLast')).to_be_hidden()
    poll(pg,'dev.gate.active')
    expect(pg.locator('#companion .duration')).to_contain_text('1 次候选')
    trigger(pg,with_audio=False)
    press(pg,'manual');wait(pg,'check');assert selected(pg)==['eyes','nose']
    press(pg,'falseHit');wait(pg,'home')
    poll(pg,'dev.gate.active')
    expect(pg.locator('#companion .duration')).to_contain_text('1 次候选')
    assert len(server.diary.read()['items'])==5
    trigger(pg,with_audio=False)
    pg.wait_for_timeout(3150)
    press(pg,'manual');wait(pg,'check')
    assert not selected(pg)
    expect(pg.locator('#falseHit')).to_be_hidden()
    press(pg,'skip');wait(pg,'home')
    trigger(pg,with_audio=False)
    pg.evaluate("pose.present=false")
    expect(pg.locator('#statusText')).to_contain_text('未检测到人')
    expect(pg.locator('#pairState')).to_be_hidden()
    press(pg,'manual');wait(pg,'check')
    assert not selected(pg)
    expect(pg.locator('#falseHit')).to_be_hidden()
    press(pg,'skip');press(pg,'start');wait(pg,'modes')
    pg.uncheck('#inspectSound');press(pg,'single');press(pg,'start');wait(pg,'mask')
    signal(pg);trigger(pg)
    press(pg,'manual');wait(pg,'check');assert selected(pg)==['eyes','nose','throat']
    assert pg.evaluate('dev.gather.pending===null')
    press(pg,'skip');press(pg,'start');wait(pg,'modes')
    print('PASS recent manual picks with and without trace, no double count, stale picks rejected',flush=True)

if __name__=='__main__':
    errors=[];attempts=[]
    def fake(host,path,key,body):
        attempts.append(body)
        labels=['eyes','nose'] if body['messages'][0]['content'][0]['type']=='image_url' else ['throat']
        return {'choices':[{'message':{'content':json.dumps({'labels':labels})}}]}
    with tempfile.TemporaryDirectory() as temp,sync_playwright() as p:
        server=serve(temp,fake)
        b=launch(p,'--use-file-for-fake-video-capture='+video_fixture());pg=b.new_page(viewport={'width':1190,'height':790})
        try:
            only_local(pg,server,errors);setup(pg)
            try_combo(pg,server,attempts);manual_and_single(pg,server);recent_manual(pg,server)
            assert len(attempts)==2 and not errors,errors
        except Exception:
            print(pg.locator('body').inner_text()[:880],errors,flush=True);snap(pg,'combo-failed');raise
        finally:b.close();server.shutdown();server.server_close()
