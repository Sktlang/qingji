"""Isolated browser, fake capture and a synthesized urge-like pattern.

Exercises the actual on-device profile, reminders, post-reminder records,
delayed edits, non-outcome supervision, versioned statistics and wipe.
"""
from time import time
import uuid
from recording_test import run,press,poll,wait,expect,rows,ROOT,widths
from anticipation_test import archive
from dual_ui_test import video


def exercise(page,server):
    d=server.diary
    out=ROOT/'tmp'/'forecast-1219'
    out.mkdir(exist_ok=True, parents=True)
    d.handle('learnPrefs',dict(auto=False,use=True,minutes=5))
    rid,times=archive(d,int(time()*1000)-46000,video(29),first_ms=6000)
    # No located action and no subsequent movement. These labels belong
    # solely to an internal experience reported at the time.
    for i,t in enumerate(times):
        if i%2:
            d.handle('status',dict(key=uuid.uuid4().hex,stamp=t-200,recording=rid,via='quick',
                     kind='urge',labels=[],intensity=0,activity='',moods=[],note=''))
        else:d.handle('supportCalm',dict(id=rid,epoch=1,key=uuid.uuid4().hex,at=t-200))
    base=d.handle('fusionTrain',{})
    assert base['support']['candidate'] and base['fusion']['totals']['opportunity']==[2,2,1],base['support']
    assert not base['fusion']['net']
    press(page,'learnOptions');press(page,'tabSupport')
    expect(page.locator('#supportTry')).to_be_enabled()
    expect(page.locator('#supportHeading')).to_contain_text('来得及')
    page.set_viewport_size({'width':1420,'height':980})
    page.screenshot(path=out/'support-desktop.png')
    widths(page,'#study,#study .dialogBody,#paneSupport,.supportSteps,.supportMeters,.supportLine,.studyTabs')
    page.once('dialog',lambda dlg:dlg.accept())
    press(page,'supportTry')
    expect(page.locator('#supportTry')).to_contain_text('结束试用')
    page.locator('#study .x').click()
    page.uncheck('#body');page.uncheck('#sound')
    press(page,'start')
    wait(page,'companion')
    page.locator('#companion .choices').get_by_text('学习',exact=True).click()
    poll(page,'dev.canRecord()&&dev.ready()[0]&&dev.trialOnly&&dev.flow.net?.enabled.includes("opportunity")')
    assert page.evaluate('!dev.personal&&dev.notifyAhead')
    page.wait_for_timeout(3600)
    # Do not inject a clock signal into a stalled fake camera.
    def fresh_capture(p):
        p.wait_for_function("""t=>dev.prev>t&&performance.now()-dev.prev<100&&
            dev.cameraLive()&&!dev.gate.uncertain&&dev.canRecord()&&dev.ready()[0]&&
            recBar.classList.contains('taking')""",arg=p.evaluate('dev.prev'))
    fresh_capture(page)
    # Direct timing injection only if the fake neutral device has not
    # already triggered. This test targets the delivery path, not accuracy.
    if not page.locator('#promptFeedback').count() and not d.study.profile().get('support',{}).get(rows(server)[0]['id'],{}).get('prompts'):
        page.evaluate('dev.hooks.timing({kind:"ahead",t:performance.now()})')
    wait(page,'promptFeedback')
    page.screenshot(path=out/'support-feedback.png')
    page.locator('#promptFeedback [data-answer=useful]').click()
    expect(page.locator('#toast')).to_contain_text('记下')
    fresh_capture(page)
    press(page,'calmMark')
    expect(page.locator('#toast')).to_contain_text('没有预感')
    press(page,'start')
    expect(page.locator('#start')).to_be_enabled()
    data=d.handle('learnState',{})
    history=data['support']['history']
    received=[p for p in history if not p.get('calm')]
    assert len(received)==1 and received[0]['answer']=='useful',history
    assert received[0]['adjusted']=='yes' and received[0]['outcome'] is None
    assert data['support']['groups'][0]['helpful']==1
    assert data['support']['groups'][0]['milliseconds']>2000,data['support']['groups']
    press(page,'learnOptions');press(page,'tabSupport')
    page.select_option('#supportFilter','all')
    page.locator('.supportEntry summary').first.click()
    expect(page.locator('#supportHistory [name=adjusted]')).to_have_value('yes')
    expect(page.locator('#supportHistory [name=outcome]')).to_have_value('')
    page.select_option('#supportHistory [name=outcome]','none')
    page.locator('#supportHistory button.primary').click()
    expect(page.locator('#supportSaved')).to_contain_text('已更新')
    expect(page.locator('#supportHistory')).to_contain_text('后来没抽')
    expect(page.locator('#supportOutcomes')).to_contain_text('1 次调整，其中 1 次后来没抽')
    expect(page.locator('#supportMeters')).to_contain_text('1 / 1')
    expect(page.locator('#supportMeters')).not_to_contain_text('100%')
    page.locator('.supportEntry summary').first.click()
    widths(page,'#study,#paneSupport,.supportForm,.supportEntry,.supportLine,.supportMeters')
    page.set_viewport_size({'width':390,'height':844})
    page.locator('#supportJournal').scroll_into_view_if_needed()
    expect(page.locator('#toast')).to_be_hidden()
    page.screenshot(path=out/'support-narrow.png')
    page.set_viewport_size({'width':1320,'height':1050})
    page.locator('#study .dialogBody').evaluate('(el)=>el.scrollTop=0')
    page.screenshot(path=out/'support-experience.png')
    page.select_option('#supportHistory [name=answer]','noticed')
    page.locator('#supportHistory [name=disturbed]').check()
    page.locator('#supportHistory button.primary').click()
    expect(page.locator('#supportHistory')).to_contain_text('提醒后才注意到')
    expect(page.locator('#supportOutcomes')).to_contain_text('1 次调整，其中 1 次后来没抽')
    expect(page.locator('#supportMeters')).to_contain_text('1 次明确打扰')
    expect(page.locator('#supportMeters')).to_contain_text('1 / 1')
    page.locator('#supportRules > summary').click()
    expect(page.locator('#supportCriteria')).to_contain_text('单独排查漏提醒')
    expect(page.locator('#supportCriteria')).to_contain_text('1 次经提醒才注意到')
    page.locator('#supportSessionList > summary').click()
    expect(page.locator('#supportSessionList ol')).to_contain_text('及时有帮助 1 / 1 条明确反馈')
    expect(page.locator('#supportSessionList ol')).to_contain_text('打扰 1 次')
    widths(page,'#supportCriteria,#paneSupport,#supportRules')
    updated=d.handle('learnState',{})
    group=updated['support']['groups'][0]
    assert (group['helped'],group['disturbed'],group['counts']['noticed'])==(1,1,1),group
    assert not updated['support']['origins'].get('prompt')
    page.locator('#supportRules > summary').click()
    page.locator('.supportEntry summary').first.click()
    page.get_by_role('button',name='撤销反馈',exact=True).click()
    expect(page.locator('#supportSaved')).to_contain_text('已撤销')
    expect(page.locator('#supportMeters')).to_contain_text('等待明确反馈')
    page.select_option('#supportFilter','pending')
    page.locator('.supportEntry summary').first.click()
    page.select_option('#supportHistory [name=answer]','bothered')
    page.locator('#supportHistory button.primary').click()
    expect(page.locator('#supportMeters')).to_contain_text('1 次明确打扰')
    press(page,'supportTry')
    expect(page.locator('#supportTry')).to_contain_text('试用候选提醒')
    assert not d.handle('learnState',{})['fusion']['net']
    page.locator('#supportRepeatPanel summary').first.click()
    press(page,'supportRepeat')
    expect(page.locator('#supportRepeatResult')).to_contain_text('足够的早期样本')
    page.locator('#supportReplay summary').click()
    press(page,'supportExperiment')
    expect(page.locator('#supportReplayResult')).to_contain_text('足够')
    print('PASS sealed simulated urge/calm fit, opt-in, real prompt once, successful adjustment without event, edit/undo, exposure, breakpoints, experiment',flush=True)

if __name__=='__main__':run(exercise)
