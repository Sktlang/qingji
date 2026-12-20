"""Exercise the actual camera/audio/recording pipeline solely with test devices."""
from background_test import *
from combined_test import signal, trigger
import json,uuid
from urllib.parse import urlsplit

def local(pg,s,errors):
    pg.set_default_timeout(14000)
    pg.on('pageerror',lambda e:errors.append(e.message))
    def route(r):
        req=urlsplit(r.request.url)
        if req.scheme in ('http','https') and req.netloc!=s.host:
            errors.append('Unexpected remote request');r.abort()
        else:r.continue_()
    pg.route('**/*',route)
    pg.goto(s.url,wait_until='networkidle')
    expect(pg.locator('#filmMode')).to_have_attribute('aria-pressed','true')
    setup(pg)
    assert pg.evaluate('!gets.length')
    expect(pg.locator('#notice')).to_be_hidden()

def okay(pg):
    assert not pg.locator('#notice').is_visible(),pg.locator('#notice').inner_text()

def rows(s):
    return s.diary.handle('recordIndex',{})['items']

def detail(s,r):
    return s.diary.handle('recordDetail',{'id':r['id']})

def inspect(s,row,skip_tail=False):
    record=detail(s,row)
    assert record['parts'] and row['parts']==len(record['parts']),row
    duration=size=0
    for p in record['parts']:
        blob=s.diary.handle('recordRead',{'id':row['id'],'part':p['part']})
        assert len(blob)==p['bytes'] and blob[:4]==b'\x1a\x45\xdf\xa3'
        result=subprocess.run(['ffprobe','-hide_banner','-loglevel','error','-show_entries',
           'stream=codec_name,width,height:packet=pts_time,stream_index','-of','json','pipe:0'],input=blob,capture_output=True)
        assert not result.returncode,result.stderr
        values=json.loads(result.stdout)
        streams=values['streams']
        codecs={track['codec_name']:track for track in streams}
        assert 'vp8' in codecs and codecs['vp8']['width']==640,streams
        assert set(codecs)==({'vp8','opus'} if row['audio'] else {'vp8'}),streams
        packets=values['packets']
        ends=[max(float(pkt['pts_time']) for pkt in packets if pkt['stream_index']==streams.index(codecs[c])) for c in ['vp8','opus'] if c in codecs]
        seconds=(p['end']-p['start'])/1000
        print('Part',p['part'],p['reason'],p['pieces'],'chunks, wall',seconds,'encoded video/audio',ends,flush=True)
        for end in ends:
            assert abs(end-seconds)<(2 if skip_tail else .75),(seconds,ends)
        if len(ends)==2:assert abs(ends[0]-ends[1])<.5
        if not skip_tail:
            decoded=subprocess.run(['ffmpeg','-hide_banner','-loglevel','error','-i','pipe:0','-fps_mode:v','passthrough','-enc_time_base:v','1:1000','-f','null','-'],input=blob,capture_output=True)
            assert not decoded.returncode and not decoded.stderr,decoded.stderr
        duration+=p['end']-p['start'];size+=len(blob)
    assert duration==row['duration'] and size==row['bytes']
    return record

def accessible(pg,css):
    problems=pg.evaluate("""css=>[document.documentElement,...document.querySelectorAll(css)].filter(n=>n.clientWidth>0&&n.scrollWidth>n.clientWidth+2).map(n=>[n.id,n.className,n.scrollWidth,n.clientWidth])""",css)
    assert not problems,(pg.viewport_size,problems)

def widths(pg,selector):
    for width in [320,390,520,750,751,930,1190]:
        pg.set_viewport_size({'width':width,'height':820})
        accessible(pg,selector)
    pg.set_viewport_size({'width':1190,'height':920})

def check_short(pg,ms,audio=True):
    dialogs=[]
    pg.once('dialog',lambda d:(dialogs.append(d.message),d.accept()))
    with pg.expect_download(timeout=7000) as pending:
        press(pg,'clipExport')
    assert len(dialogs)==1 and '未加密' in dialogs[0]
    d=pending.value
    assert d.suggested_filename.endswith('.webm') and not d.failure()
    b=d.path().read_bytes()
    values=json.loads(subprocess.run(['ffprobe','-v','error','-show_entries',
       'stream=codec_name:packet=pts_time,stream_index,flags:format=duration','-of','json','pipe:0'],input=b,capture_output=True,check=True).stdout)
    codecs=[t['codec_name'] for t in values['streams']]
    assert set(codecs)==({'vp8','opus'} if audio else {'vp8'}),codecs
    seconds=float(values['format']['duration'])
    assert ms/1000-1.51<seconds<=ms/1000+.01,(ms,seconds)
    for i,codec in enumerate(codecs):
        packets=[p for p in values['packets'] if p['stream_index']==i]
        assert packets[0]['flags'].startswith('K')
        times=[float(p['pts_time']) for p in packets]
        assert 0<=times[0]<.16 and seconds-.45<times[-1]<=seconds+.1,(times[0],times[-1],seconds)
        assert all(0<b-a<.40 for a,b in zip(times,times[1:])),times
    # Chromium cameras have variable presentation intervals. Preserve the
    # actual WebM millisecond clock in the null muxer. Its inferred average
    # frame rate can otherwise round adjacent source timestamps to one tick.
    proc=subprocess.run(['ffmpeg','-hide_banner','-loglevel','error','-i','pipe:0',
        '-fps_mode:v','passthrough','-enc_time_base:v','1:1000','-f','null','-'],input=b,capture_output=True)
    assert not proc.returncode and not proc.stderr,proc.stderr
    print('PASS independently playable WebM, duration',seconds,'codecs',codecs,flush=True)

def profile(pg,s):
    assert not rows(s)
    widths(pg,'main,#controls,#home,#modes,#reportTools')
    snap(pg,'test-record-home')
    press(pg,'movies');wait(pg,'filmEmpty')
    expect(pg.locator('#filmEmpty')).to_contain_text('还没有录像')
    pg.locator('#archive .x').click()
    press(pg,'reportNow')
    pg.locator('[data-state=quiet]').click()
    expect(pg.locator('#reportLabels')).to_be_hidden()
    widths(pg,'#reportBox,#reportBox .dialogBody,#reportKind')
    pg.fill('#reportNote','没有抽动，刚吃完饭。')
    press(pg,'reportSave')
    expect(pg.locator('#reportBox')).to_be_hidden()
    assert not pg.evaluate('gets') and not rows(s)
    offline=s.diary.read()['items'][0]
    assert offline['status']=='quiet' and not offline['labels'] and 'recording' not in offline
    press(pg,'history')
    pg.locator('#entries .editRow').first.click()
    pg.locator('[data-state=urge]').click()
    pg.select_option('#reportLevel','3');pg.fill('#reportNote','有预感还没有动作')
    press(pg,'reportSave')
    expect(pg.locator('#entries')).to_contain_text('有预感还没有动作')
    assert s.diary.read()['items'][0]['intensity']==3
    pg.locator('#records .x').click()
    print('PASS status without sensors, saved, reopened and edited.',flush=True)
    pg.uncheck('#body')
    press(pg,'start');wait(pg,'companion')
    pg.locator('#companion .choices').get_by_text('学习',exact=True).click()
    poll(pg,'dev.ready()[0]&&dev.ready()[3]')
    assert pg.evaluate("gets.join(',')")== 'video,audio'
    signal(pg);trigger(pg)
    poll(pg,"recBar.classList.contains('taking')")
    press(pg,'quickMark')
    expect(pg.locator('#quickMark')).to_contain_text('已标记')
    snap(pg,'test-record-live')
    stamp=int(time.time()*1000)
    press(pg,'reportNow')
    expect(pg.locator('#reportSuggest')).to_contain_text('皱鼻')
    press(pg,'reportSuggest')
    assert pg.locator('#state-symptoms [aria-pressed=true]').count()==3
    pg.locator('#state-moods [data-feeling=有点痒]').click()
    pg.locator('#state-moods [data-feeling=有预感]').click()
    pg.select_option('#reportLevel','2')
    pg.select_option('#reportAgo','2')
    pg.fill('#reportNote','刚才鼻子有点痒，眨眼和清嗓几乎在一起。')
    assert pg.input_value('#reportActivity')=='学习'
    before=rows(s)[0]
    pg.wait_for_timeout(2750)
    assert rows(s)[0]['duration']>before['duration'] and pg.evaluate('dev.canRecord()&&!dev.held')
    snap(pg,'test-record-status')
    press(pg,'reportSave')
    expect(pg.locator('#reportBox')).to_be_hidden()
    latest=s.diary.read()['items'][0]
    assert abs(latest['stamp']-stamp+2000)<900 and latest['labels']==['eyes','nose','throat'],latest
    assert len(latest['moods'])==2 and latest['recording']==before['id'] and latest['intensity']==2
    assert pg.evaluate('dev.ready()[0]&&dev.ready()[3]')
    pg.evaluate("dev.hooks.lowSound({reason:'score',scores:[109,148,-1]},Date.now())")
    pg.wait_for_timeout(850)
    pg.evaluate('pose.present=false');poll(pg,'!dev.gate.active')
    expect(pg.locator('#recStatus')).to_contain_text('录像暂停')
    pg.wait_for_timeout(680)
    first=rows(s)[0]
    pg.wait_for_timeout(2400)
    assert rows(s)[0]['bytes']==first['bytes'] and not pg.evaluate("dev.mic.getAudioTracks()[0].enabled")
    press(pg,'reportNow');pg.locator('[data-state=unsure]').click();press(pg,'reportSave')
    expect(pg.locator('#reportBox')).to_be_hidden()
    pg.evaluate('pose.present=true');poll(pg,'dev.gate.active')
    pg.wait_for_timeout(2400)
    press(pg,'settings');expect(pg.locator('#recStatus')).to_contain_text('录像中')
    assert pg.evaluate('!dev.held&&dev.tracks.every(t=>t.enabled)')
    press(pg,'apply');poll(pg,'dev.gate.active')
    for action,dialog in [('lake','calendar'),('trend','trends'),('history','records')]:
        press(pg,action);wait(pg,dialog)
        assert pg.evaluate('dev.canRecord()&&!dev.held')
        pg.locator('#'+dialog+' .x').first.click()
    pg.evaluate('inject()');wait(pg,'companion')
    pg.locator('#companion .viewLast').click()
    wait(pg,'check')
    assert pg.evaluate('dev.held&&dev.tracks.every(t=>!t.enabled)')
    press(pg,'skip');poll(pg,'dev.gate.active')
    pg.wait_for_timeout(2800);okay(pg)
    press(pg,'start');expect(pg.locator('#start')).to_be_enabled()
    okay(pg)
    main=rows(s)[0];assert main['state']=='saved' and main['parts']==3,main
    rec=inspect(s,main)
    assert len(rec['notes'])==3 and [p['reason'] for p in rec['parts']]==['away','hold','stop']
    for item in rec['notes']+rec['cues']:
        end=item.get('trigger',item['stamp'])
        assert item['clip']=={'start':end-10000,'end':end} and end>=item['stamp']
    assert any(set(c['labels'])=={'eyes','nose','throat'} for c in rec['cues']),rec['cues']
    assert any(c['kind']=='weak' and c['labels']==['throat'] for c in rec['cues'])
    assert pg.evaluate('dev.tracks.every(t=>t.readyState==="ended")')
    print('PASS no duplicate devices, continuous reporting, simultaneous cues, silence while away, resumed, all media decoded.',flush=True)
    pg.reload(wait_until='networkidle')
    press(pg,'movies');wait(pg,'filmLayout')
    poll(pg,'filmVideo.readyState>=2')
    assert pg.evaluate('Number.isFinite(filmVideo.duration)&&filmVideo.duration>4&&filmVideo.videoWidth===640&&filmVideo.seekable.length>0'),pg.evaluate('filmVideo.duration')
    expect(pg.locator('#filmSummary')).to_contain_text('我的标记 3')
    expect(pg.locator('#filmMarks')).to_contain_text('无画面')
    pg.select_option('#filmRate','0.5')
    pg.locator('#filmMarks [data-key="'+latest['id']+'"]').click()
    poll(pg,'!filmVideo.paused&&filmVideo.readyState>1')
    pg.evaluate('filmVideo.pause()')
    t=pg.evaluate('filmVideo.currentTime')
    want=max(0,(latest['stamp']-rec['parts'][0]['start'])/1000-10)
    assert abs(t-want)<.6,(t,want)
    assert pg.evaluate('filmVideo.playbackRate')==.5
    widths(pg,'#archive,#archive .dialogBody,.filmRight,.filmLeft,.filmShelf,.filmTools,#filmMarks,.filmPosition,#filmTrack,#clipBox')
    snap(pg,'test-record-replay')
    check_short(pg,latest['stamp']-rec['parts'][0]['start'])
    pg.locator('#filmMarks .mine').filter(has_text='无画面').locator('button[data-key]').click()
    expect(pg.locator('#filmError')).to_contain_text('没有保存画面')
    expect(pg.locator('#clipBox')).to_be_hidden()
    pg.select_option('#filmPart','1');poll(pg,'filmVideo.readyState>=2&&filmPart.value==="1"')
    pg.evaluate('filmVideo.currentTime=1.25');poll(pg,'!filmVideo.seeking&&filmVideo.currentTime>1')
    press(pg,'markHere');pg.locator('[data-state=missed]').click()
    pg.locator('#state-symptoms [data-label=throat]').click()
    pg.fill('#reportNote','回听标注')
    press(pg,'reportSave')
    expect(pg.locator('#filmMarks')).to_contain_text('回听标注')
    note=s.diary.read()['items'][0]
    assert note['via']=='replay' and note['status']=='missed' and note['labels']==['throat']
    assert abs(note['stamp']-rec['parts'][1]['start']-1250)<180,note
    pg.select_option('#filmRate','2')
    pg.locator('#filmMarks [data-key="'+note['id']+'"]').click()
    expect(pg.locator('#clipRange')).to_contain_text('已到标记处')
    assert pg.evaluate('filmPart.value==="1"&&filmVideo.paused&&Math.abs(filmVideo.currentTime-1.25)<.2')
    check_short(pg,note['stamp']-rec['parts'][1]['start'])
    pg.locator('#filmMarks article').filter(has_text='回听标注').locator('.plain').click()
    pg.locator('[data-state=ordinary]').click();press(pg,'reportSave')
    expect(pg.locator('#filmMarks')).to_contain_text('普通动作')
    pg.select_option('#filmFilter','weak')
    expect(pg.locator('#filmMarks')).to_contain_text('低分线索')
    pg.locator('#archive .x').click()
    poll(pg,'!filmVideo.src')
    assert len(detail(s,main)['notes'])==4
    for action,dialog,container in [('history','records','entries'),('lake','calendar','dayNotes')]:
        press(pg,action);wait(pg,dialog)
        pg.locator('#'+container+' article').filter(has_text='回听标注').locator('.openClip').click()
        wait(pg,'clipBox')
        expect(pg.locator('#clipRange')).to_contain_text('已到标记处')
        assert pg.evaluate('filmPart.value==="1"&&filmVideo.paused&&Math.abs(filmVideo.currentTime-1.25)<.2')
        pg.locator('#archive .x').click()
        pg.locator('#'+dialog+' .x').first.click()
    print('PASS direct replay from diary and calendar including capped post-return pre-roll.',flush=True)
    print('PASS finite duration, 10s lead-in bounded by recording start, 0.5x, annotation sync, edit, reload and 7 responsive widths.',flush=True)
    pg.on('dialog',lambda d:d.accept())
    press(pg,'movies');wait(pg,'filmLayout');press(pg,'filmDelete')
    expect(pg.locator('#filmEmpty')).to_contain_text('还没有录像')
    assert not rows(s) and len(s.diary.read()['items'])==5
    pg.locator('#archive .x').click()
    press(pg,'history')
    pg.locator('#entries .openClip').first.click()
    expect(pg.locator('#filmEmpty')).to_contain_text('已删除或移动')
    pg.locator('#archive .x').click();pg.locator('#records .x').click()
    print('PASS recording deletion preserved diary.',flush=True)

def long_take(pg,s):
    press(pg,'start');wait(pg,'companion');poll(pg,'dev.ready().every(Boolean)')
    pg.locator('#companion .choices').get_by_text('写代码',exact=True).click()
    latest=rows(s)[0]
    for i in range(13):
        pg.wait_for_timeout(10000)
        r=rows(s)[0]
        print('elapsed',r['duration'],'parts',r['parts'],'bytes',r['bytes'],flush=True)
        assert r['duration']>latest['duration']+6500 and r['state']=='active',r
        latest=r
        if i==5:
            press(pg,'quickMark')
            pg.evaluate("inject('nose')")
    press(pg,'start');expect(pg.locator('#start')).to_be_enabled();okay(pg)
    row=rows(s)[0];rec=inspect(s,row)
    assert row['state']=='saved' and row['parts']==3 and row['duration']>=130000,row
    gaps=[b['start']-a['end'] for a,b in zip(rec['parts'],rec['parts'][1:])]
    assert all(0<=g<200 for g in gaps),gaps
    press(pg,'movies')
    poll(pg,'filmVideo.readyState>=2&&Number.isFinite(filmVideo.duration)')
    pg.evaluate('filmVideo.currentTime=filmVideo.duration-1.8;filmVideo.play()')
    poll(pg,'filmPart.value==="1"&&filmVideo.readyState>=2&&!filmVideo.paused')
    assert pg.evaluate('filmVideo.currentTime<3')
    quick=rec['notes'][0]
    auto=next(c for c in rec['cues'] if 'nose' in c['labels'])
    pg.select_option('#filmRate','2')
    for m in [quick,auto]:
        marker=m['clip']['end']
        assert 0<marker-rec['parts'][1]['start']<9800,marker-rec['parts'][1]['start']
        pg.locator('#filmMarks [data-key="'+m.get('key',m['id'])+'"]').click()
        poll(pg,'filmPart.value==="0"&&!filmVideo.paused&&filmVideo.readyState>=2&&!filmVideo.seeking')
        expect(pg.locator('#clipRange')).to_contain_text('10 秒')
        t=pg.evaluate('filmVideo.currentTime')
        assert abs(t-(marker-rec['parts'][0]['start']-10000)/1000)<.8,t
        expect(pg.locator('#clipRange')).to_contain_text('已到标记处',timeout=11500)
        assert pg.evaluate('filmPart.value==="1"&&filmVideo.paused')
        t=pg.evaluate('filmVideo.currentTime')
        assert abs(t-(marker-rec['parts'][1]['start'])/1000)<.18,t
        check_short(pg,10000)
        press(pg,'clipContinue')
        poll(pg,'filmPart.value==="1"&&!filmVideo.paused&&clipBox.hidden')
    print('PASS 10s pre-roll for automatic and manual markers straddling a part boundary, stop on mark and continue.',flush=True)
    print('PASS 130s continuous recording and automatic playback across 60s boundaries. Gaps (ms)',gaps,flush=True)
    pg.locator('#archive .x').click()
    press(pg,'learnOptions');wait(pg,'study')
    expect(pg.locator('#learnRun')).to_have_text('立即检查',timeout=180000)
    data=s.diary.handle('learnState',{})
    assert data['processed']==3 and not data['waiting']
    wanted=next(c for c in data['queue'] if 'tap' in c['reason'] and c['part']==1)
    pending=[c for c in data['queue'] if not c['review']]
    pg.select_option('#learnSelect',str(pending.index(wanted)))
    poll(pg,'lessonVideo.readyState>=2&&!lessonVideo.seeking&&!lessonEarlier.disabled')
    press(pg,'lessonEarlier');poll(pg,'!lessonVideo.seeking')
    expect(pg.locator('#learnError')).to_be_hidden()
    expect(pg.locator('#lessonClock')).to_have_text('-10.00 秒')
    press(pg,'setAnchor')
    expect(pg.locator('#lessonHint')).to_contain_text('已对准')
    pg.locator('#lessonLabels [data-label=lookUp]').click()
    press(pg,'lessonYes')
    expect(pg.locator('#learnResponse')).to_contain_text('已')
    changed=next(g for g in s.diary.handle('learnState',{})['queue'] if g['key']==wanted['key'])
    # The -10 s cursor is a requested boundary, rarely an actual frame.
    # Verify the *exact* first video PTS on or after it, independently of
    # the browser index. A fixed 30 ms tolerance rejects valid 20 fps video.
    part0=rec['parts'][0]
    raw=s.diary.handle('recordRead',dict(id=row['id'],part=0))
    packets=json.loads(subprocess.run(['ffprobe','-v','error','-select_streams','v:0',
        '-show_entries','packet=pts_time','-of','json','pipe:0'],input=raw,
        capture_output=True,check=True).stdout)['packets']
    boundary=wanted['stamp']-10000
    stamps=[part0['start']+round(float(pkt['pts_time'])*1000) for pkt in packets]
    first=next(stamp for stamp in stamps if stamp>=boundary)
    assert first-boundary<250 and changed['anchor']==first,(boundary,first,changed['anchor'])
    assert changed['anchor']<part0['end']
    print('PASS cross-part lesson playback and correction before recording split with 10.00s lead-in',flush=True)
    pg.locator('#study .x').click()

def crash(pg,s):
    pg.uncheck('#sound')
    press(pg,'start');wait(pg,'companion')
    poll(pg,'dev.gate.active')
    pg.wait_for_timeout(5600)
    assert pg.evaluate('gets.join(",")')=='video'
    data=rows(s)[0]
    assert not data['audio'] and data['bytes']>0
    pg.close(run_before_unload=False)
    time.sleep(1)
    db=api.Diary(s.diary.file.parent)
    info=db.handle('recordIndex',{})['items'][0]
    assert info['state']=='interrupted',info
    inspect(s,info,True)
    print('PASS interrupted silent video, prior encrypted fragments readable.',flush=True)

def silent(pg,s):
    pg.uncheck('#sound')
    press(pg,'start');wait(pg,'companion');poll(pg,'dev.gate.active')
    # A driver pause may split the initial segment on first VP8 startup.
    # Require 10 real seconds in the current part, never bridge a gap.
    for i in range(45):
        pg.wait_for_timeout(400)
        assert not pg.evaluate('dev.off')
        row=rows(s)[0]
        if row['parts'] and detail(s,row)['parts'][-1]['end']-detail(s,row)['parts'][-1]['start']>=10000:break
    else:raise AssertionError('No ten-second continuous silent take')
    press(pg,'quickMark');expect(pg.locator('#quickMark')).to_contain_text('已标记')
    assert pg.evaluate('gets.join(",")')=='video'
    press(pg,'start');expect(pg.locator('#start')).to_be_enabled()
    okay(pg)
    main=rows(s)[0]
    assert main['state']=='saved' and not main['audio']
    record=inspect(s,main)
    assert len(record['notes'])==1
    press(pg,'movies');wait(pg,'filmLayout')
    pg.locator('#filmMarks .mine button[data-key]').first.click()
    expect(pg.locator('#clipRange')).to_contain_text('10 秒')
    poll(pg,'!filmVideo.paused&&filmVideo.readyState>=2')
    check_short(pg,10000,audio=False)
    pg.locator('#archive .x').click()
    print('PASS silent session and pre-roll export without microphone.',flush=True)

def run(mode):
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder,sync_playwright() as p:
        attempts=[];errors=[]
        s=serve(folder,lambda *a:attempts.append(True))
        b=launch(p,'--disable-background-timer-throttling','--disable-renderer-backgrounding',
                 '--use-file-for-fake-video-capture='+video_fixture(),
                 '--use-file-for-fake-audio-capture='+str(ROOT/'tmp'/'1-19111-A-24.wav'))
        pg=b.new_page(viewport={'width':1190,'height':920})
        try:
            local(pg,s,errors)
            mode(pg,s)
            assert not errors and not attempts,(errors,attempts)
        except Exception:
            if not pg.is_closed():
                print('Errors',errors,pg.locator('body').inner_text()[:1200],flush=True)
                snap(pg,'fail-record')
            raise
        finally:b.close();s.shutdown();s.server_close()
if __name__=='__main__':
    if '--long' in sys.argv:run(long_take)
    elif '--silent' in sys.argv:run(silent)
    else:run(profile);run(crash)
