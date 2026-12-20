"""No real camera, person or cloud. Exercise one session across window changes."""
from recording_test import run,press,wait,poll,rows,detail,expect,snap
from presence_test import present,away


def fresh_capture(p):
    # A visible control after a window change does not establish that
    # the recorder has received a fresh frame.
    previous=p.evaluate('dev.prev')
    p.wait_for_function("""previous=>dev.prev>previous&&performance.now()-dev.prev<100&&
        dev.cameraLive()&&dev.gate.active&&!dev.gate.uncertain&&dev.canRecord()&&
        dev.ready().every(Boolean)&&!timeEvent.disabled&&
        (!dev.cfg.record||recBar.classList.contains('taking'))""",arg=previous)


def exercise(p,s):
    # Keep recording_test's file-backed fake camera running independently
    # of PiP layout/paint. scenery.geometry still controls both landmark
    # streams via inRoom, including complete absence and re-entry.
    p.evaluate('window.inRoom=false')
    p.select_option('#homePaper .jokeRate','15')
    press(p,'start');wait(p,'companion')
    present(p)
    p.locator('#companion .choices').get_by_text('学习',exact=True).click()
    fresh_capture(p)
    before=rows(s)[0]
    assert p.locator('#petDeck canvas').is_visible()
    press(p,'mask');wait(p,'camera')
    assert p.locator('#petDeck canvas').is_visible()
    press(p,'mask')
    fresh_capture(p)
    press(p,'pin')
    poll(p,'!!documentPictureInPicture.window?.document.getElementById("miniPaper")?.querySelector("p")')
    pip=next(w for w in p.context.pages if w!=p and w.evaluate('!!document.getElementById("miniPaper")'))
    assert pip.locator('#miniPet canvas').is_visible()
    expect(pip.locator('#miniCalm')).to_be_visible()
    fresh_capture(p)
    press(pip,'miniCalm')
    expect(pip.locator('#miniCalm')).to_contain_text('已记平稳')
    assert len(s.diary.study.profile()['support'][before['id']]['calm'])==1
    assert pip.evaluate('document.querySelector(".miniTools").scrollWidth<=document.documentElement.clientWidth+1')
    print('PASS PiP calm control records a single local control sample',flush=True)
    assert pip.locator('#miniPaper .jokeRate').input_value()=='15'
    stamp=p.locator('#homePaper .saying').text_content()
    press(pip,'miniTimeEvent')
    expect(p.locator('#timeEvent')).to_have_attribute('aria-pressed','true')
    pip.wait_for_timeout(950);press(pip,'miniBack')
    poll(p,'!documentPictureInPicture.window')
    p.wait_for_timeout(800);press(p,'timeEvent')
    expect(p.locator('#timerResult')).to_contain_text('已记')
    note=s.diary.read()['items'][0]
    assert 1650<=note['spanMs']<=4600 and note['recording']==before['id'] and not note.get('truncated'),note
    assert p.evaluate('!dev.off&&!dev.held&&dev.canRecord()')
    fresh_capture(p)
    press(p,'pin')
    poll(p,'!!documentPictureInPicture.window?.document.getElementById("miniPaper")?.querySelector("p")')
    pip=next(w for w in p.context.pages if w!=p and w.evaluate('!!document.getElementById("miniPaper")'))
    if not pip.locator('#miniPaper').is_visible():
        press(pip,'miniExpand')
    expect(pip.locator('#miniPaper')).to_be_visible()
    pip.select_option('#miniPaper .jokeRate','15')
    stamp=p.locator('#homePaper .saying').text_content()
    assert pip.locator('#miniPaper .saying').text_content()==stamp
    p.wait_for_timeout(15800)
    swapped=p.locator('#homePaper .saying').text_content()
    assert swapped!=stamp and swapped==pip.locator('#miniPaper .saying').text_content()
    pip.select_option('#miniPaper .jokeRate','0')
    assert p.locator('#homePaper .jokeRate').input_value()=='0'
    pip.set_viewport_size({'width':374,'height':407})
    # There is no validated checkpoint in this empty diary. An unsolicited
    # signal must not reach either window. Then exercise only the visual
    # transport with the same opted-in flag used by the model integration test.
    assert p.evaluate("!dev.notifyAhead")
    p.evaluate("dev.hooks.timing({kind:'ahead',t:performance.now()})")
    expect(pip.locator('#miniTiming')).to_be_hidden()
    expect(p.locator('#timingHint')).to_be_hidden()
    p.evaluate("dev.notifyAhead=true;dev.hooks.timing({kind:'ahead',t:performance.now()});dev.notifyAhead=false")
    expect(pip.locator('#miniTiming')).to_contain_text('可能有变化')
    expect(p.locator('#timingHint')).to_contain_text('可能有变化')
    snap(pip,'orbit-mini')
    p.evaluate('documentPictureInPicture.window.close()')
    p.wait_for_timeout(3100)
    assert p.evaluate('!dev.off&&!dev.held&&dev.canRecord()&&!documentPictureInPicture.window')
    current=rows(s)[0]
    assert current['id']==before['id'] and current['parts']==1,[
        (part['reason'],part['end']-part['start']) for part in detail(s,current)['parts']]
    print('PASS timers across real PiP, pet with live preview, random joke rotation, back and close preserve capture')
    press(p,'timeEvent')
    p.wait_for_timeout(550)
    p.evaluate('inRoom=false')
    away(p)
    expect(p.locator('#presenceBanner')).to_contain_text('已离开画面')
    expect(p.locator('#timerResult')).to_contain_text('中断时截止')
    assert p.locator('#timeEvent').is_disabled()
    note=s.diary.read()['items'][0]
    assert note['truncated'] and note['spanMs']>500
    press(p,'pin')
    poll(p,'!!documentPictureInPicture.window?.document.getElementById("miniCalm")')
    pip=next(w for w in p.context.pages if w!=p and w.evaluate('!!document.getElementById("miniCalm")'))
    press(pip,'miniCalm')
    expect(pip.locator('#miniCalmStatus')).to_be_visible()
    expect(pip.locator('#miniCalmStatus')).to_contain_text('已离开画面，未记录平稳')
    expect(pip.locator('#miniCalm')).to_have_text('此刻平稳')
    assert len(s.diary.study.profile()['support'][before['id']]['calm'])==1
    present(p)
    expect(p.locator('#presenceBanner')).to_contain_text('已重新入镜')
    poll(p,"dev.canRecord()&&!dev.gate.uncertain&&recBar.classList.contains('taking')")
    press(pip,'miniCalm')
    expect(pip.locator('#miniCalm')).to_have_text('已记平稳')
    expect(pip.locator('#miniCalmStatus')).to_have_count(0)
    assert len(s.diary.study.profile()['support'][before['id']]['calm'])==2
    print('PASS PiP explains rejected calm marks during absence and records one after recovery')
    p.wait_for_timeout(1950)
    press(p,'start')
    expect(p.locator('#start')).to_be_enabled()
    r=rows(s)[0]
    assert r['state']=='saved' and r['parts']==2,r
    old=detail(s,r)
    assert all(n['spanMs']>0 for n in old['notes'])
    press(p,'history')
    expect(p.locator('#entries')).to_contain_text('中断时截止')
    p.locator('#entries .editRow').first.click()
    expect(p.locator('#reportSeconds')).to_have_value(str(note['spanMs']/1000).rstrip('0').rstrip('.'))
    p.fill('#reportSeconds','0');press(p,'reportSave')
    expect(p.locator('#reportError')).to_be_visible()
    p.fill('#reportSeconds','1.235');press(p,'reportSave')
    expect(p.locator('#entries')).to_contain_text('持续 1.235 秒')
    edited=s.diary.read()['items'][0]
    assert edited['spanMs']==1235 and 'truncated' not in edited
    assert edited['stamp']==note['stamp'] and edited['recording']==note['recording']
    print('PASS away hint, timer truncation, one recording with two parts, duration edit and range validation')
    p.locator('#records .x').click()
    press(p,'ongoing')
    press(p,'start');wait(p,'companion')
    present(p)
    fresh_capture(p)
    expect(p.locator('#petDeck canvas')).to_be_visible()
    press(p,'timeEvent')
    press(p,'pin')
    poll(p,'!!documentPictureInPicture.window?.document.getElementById("miniTimeEvent")')
    pip=next(w for w in p.context.pages if w!=p and w.evaluate('!!document.getElementById("miniTimeEvent")'))
    expect(pip.locator('#miniTimeEvent')).to_have_attribute('aria-pressed','true')
    expect(pip.locator('#miniCalm')).to_have_count(0)
    p.wait_for_timeout(450)
    press(pip,'miniTimeEvent')
    expect(pip.locator('#miniFeedback')).to_contain_text('已记')
    last=s.diary.read()['items'][0]
    assert last['spanMs']>=450 and not last.get('recording') and len(rows(s))==1,last
    p.evaluate("inRoom=false");away(p)
    expect(pip.locator('.miniHead strong')).to_contain_text('已离开画面')
    expect(pip.locator('#miniTimeEvent')).to_be_disabled()
    present(p)
    expect(pip.locator('#miniTimeEvent')).to_be_enabled()
    press(pip,'miniBack')
    poll(p,'!documentPictureInPicture.window')
    assert p.evaluate('!dev.off&&!dev.held&&dev.canRecord()')
    press(p,'start');expect(p.locator('#start')).to_be_enabled()
    assert len(rows(s))==1
    print('PASS non-recording mode keeps the pet and timer, leaves no new video, shows absence and resumes')

if __name__=='__main__':run(exercise)
