"""Check the everyday desktop workflow with in-memory fixtures and a disposable diary."""
from probe import ROOT,browser,serve,sync_playwright
from dual_ui_test import video,prepare
from playwright.sync_api import expect
from urllib.parse import urlsplit
from pathlib import Path
import tempfile,uuid,hashlib,sys
def main():
 with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as td,sync_playwright() as play:
  errors=[]
  def blocked(*a):errors.append("cloud");raise RuntimeError("blocked")
  server=serve(td,blocked)
  b=browser(play,'--disable-gpu')
  try:
   d=server.diary
   p=b.new_page(viewport=dict(width=1280,height=800),reduced_motion="reduce")
   p.on("pageerror",lambda e:errors.append(str(e)[:200]))
   p.set_default_timeout(6000)
   def route(r):
    u=urlsplit(r.request.url)
    if u.scheme.startswith('http') and (u.netloc!=server.host or u.path in ['/api/review','/api/greeting','/api/illustrate','/api/dualSend','/api/dualPermit']):
     errors.append('network');r.abort()
    else:r.continue_()
   p.route('**/*',route)
   p.add_init_script("window.devices=0;navigator.mediaDevices.getUserMedia=async()=>{window.devices++;throw Error('blocked')}")
   p.goto(server.url,wait_until='networkidle')
   def until(expression):
    for _ in range(85):
     if p.evaluate(expression):return
     p.wait_for_timeout(65)
    raise AssertionError(expression)
   def loc(sel):return p.locator(sel)
   def click(id):
    if id in ['settings','about','trend','history','lake'] and loc('#railMore').is_visible() and not loc('#'+id).is_visible():loc('#railMore').click()
    loc('#'+id).click()
   def shot(name):
    if '--shots' in sys.argv:
     p.screenshot(path=str(ROOT/'tmp'/('nav-'+name+'.png')),animations='disabled')
   def fit(note):
    p.wait_for_timeout(55)
    result=p.evaluate("""()=>{
     const open=document.querySelector('dialog[open]:last-of-type')||document.querySelector('dialog[open]');
     const body=open||document.querySelector('main');
     const nodes=[document.documentElement,body,...body.querySelectorAll('.dialogBody,#workspace,#controls,.deskIntro,.lessonLeft,.lessonRight,#lessonLabels,#studyFoot,#lesson,#learnJob,#evTime,#filmLayout,.filmLeft,.filmRight,.studyTabs,#evTrend,.evBoard,.navGroup,.helpStart,#days,.evHeader,#home,#deskNext,#modes,#cueBar,#evManual,#lessonActions,#learnNumbers')];
     return [...new Set(nodes)].filter(e=>e.clientWidth&&e.scrollWidth>e.clientWidth+2).map(e=>[e.id||e.className,e.scrollWidth,e.clientWidth])
    }""")
    assert not result,(note,p.viewport_size,result)
   def current(id):
    expect(loc('#workspaceRail [aria-current=page]')).to_have_count(1)
    expect(loc('#'+id)).to_have_attribute('aria-current','page')
    assert p.evaluate("document.querySelectorAll('#workspaceRail').length===1&&!document.querySelectorAll('dialog.appPage:not([open])').length")
   def size(w,h):
    p.set_viewport_size(dict(width=w,height=h));p.wait_for_timeout(80)
   def onscreen(sel):
    return loc(sel).evaluate("""e=>{let r=e.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight+1&&r.left>=0&&r.right<=innerWidth+1&&e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))}""")
   def close(id):
    loc('#'+id+' .dialogHead .x').first.click()
    expect(loc('#'+id)).to_be_hidden()
   def no_calls():
    assert not p.evaluate("window.devices") and not errors,errors
   assert not loc('#extraTools').evaluate('e=>e.open')
   expect(loc('#inspectSound')).to_be_hidden()
   expect(loc('#nextAction')).to_have_attribute('data-next','help')
   for w,h in [(1920,1080),(1440,900),(1280,720),(1190,740),(1100,700),(1051,700),(1024,720),(900,660),(820,685),(751,680),(750,800),(390,844),(340,710)]:
    size(w,h);fit("home");current("deskHome")
    if w>=751:assert onscreen('#start'),(w,h)
    for id in ['movies','learnOptions','tabEvolution','deskHome']:
     expect(loc('#'+id+' span').first).to_be_visible()
    if w in [1440,1280,1024,390]:shot("home-"+str(w))
   click('railMore')
   expect(loc('#lake')).to_be_visible()
   p.keyboard.press('Escape');expect(loc('#lake')).to_be_hidden()
   click("history");current("history");fit("history")
   click("trend");current("trend");fit("trend");shot("trend-small")
   click("lake");current("lake");fit("calendar");shot("calendar-small")
   click("learnOptions");current("learnOptions");fit("train");shot("train-small")
   click("tabEvolution");current("tabEvolution");fit("progress");shot("progress-small")
   click("movies");current("movies");fit("movies");shot("movies-small")
   click("deskHome");current("deskHome")
   size(1280,800)
   for id in ['movies','trend','history','lake','learnOptions','tabEvolution']:
    click(id);current(id);fit(id);shot(id)
   click("settings");expect(loc('#prefsOnline')).to_be_visible();expect(loc('#key')).to_be_hidden()
   loc('#prefsOnline').click();expect(loc('#key')).to_be_visible()
   close('prefs');current('tabEvolution');expect(loc('#paneEvolution')).to_be_visible()
   click("about");expect(loc('.helpTopic')).to_have_count(12);shot("help")
   loc('#helpSearch').fill("标定");assert 0<loc('.helpTopic[open]:visible').count()<12
   loc('#helpSearch').fill("xxxxx-test");expect(loc('#helpEmpty')).to_be_visible()
   close("help");current('tabEvolution')
   p.keyboard.press('Escape');expect(loc('#study')).to_be_hidden()
   current("deskHome")
   click("nextAction");expect(loc('#helpSearch')).to_have_value('');close("help")
   loc('#extraTools > summary').click();loc('#inspectSound').check();loc('#useExamples').check()
   loc('#extraTools > summary').click();expect(loc('#extraSummary')).to_contain_text("已开")
   loc('#sound').uncheck();expect(loc('#extraSummary')).not_to_contain_text("已开")
   loc('#sound').check()
   click('single');expect(loc('#start')).to_contain_text('开始识别')
   click('ongoing');expect(loc('#lead')).to_contain_text('不保存整场录像')
   click('filmMode');no_calls()
   print('PASS 13 screen sizes, navigation and settings layers, help, option summaries, no devices',flush=True)
   d.handle('learnPrefs',dict(auto=False,minutes=5,use=True))
   rid,t=prepare(d,video())
   for ms in [600,980,1800,3850,6050,6450]:
    d.handle('status',dict(key=uuid.uuid4().hex,stamp=t+ms,recording=rid,via='quick',kind='urge' if ms==600 else 'felt',
      labels=[],intensity=0,activity='',moods=[],note=''))
   plan=d.handle('learnPlan',{})
   data=dict(frames=166,usable=116,sound=True,
     audit=dict(faceFound=126,poseOnly=40,shoulders=[True],short=[dict(start=t+4700,end=t+4900)]),
     events=[dict(stamp=t+1800,at=t+1860,label='eyes',base=False,route='squeeze',x=[.1]*12)],
     gaps=[dict(start=t+2500,end=t+3400)])
   d.handle('learnPart',dict(epoch=plan['epoch'],part=0,id=rid,tag=plan['jobs'][0]['tag'],data=data))
   file=d.recordings.path(rid);digest=hashlib.sha256(file.read_bytes()).hexdigest()
   profile=d.study.statefile.read_bytes()
   p.reload(wait_until='networkidle')
   expect(loc('#nextAction')).to_have_attribute('data-next','tap')
   expect(loc('#nextTitle')).to_contain_text('4 组')
   expect(loc('#learnBadge')).to_have_text('6')
   shot('queue')
   click('nextAction');current('learnOptions')
   expect(loc('#learnFilter')).to_have_value('tap')
   expect(loc('#lessonPlay')).to_be_enabled()
   expect(loc('#reviewTaps')).to_be_hidden()
   for w,h in [(1440,900),(1280,720),(1190,720),(1051,690),(1024,720),(830,720),(755,720),(390,844)]:
    size(w,h);fit('lesson')
    if w in [1280,1051,1024,390]:shot("queue-"+str(w))
    print(w,h,"controls",p.evaluate("""()=>[lessonYes,lessonNo,lessonBlur,lessonSkip,setAnchor].map(b=>Math.ceil(b.getBoundingClientRect().bottom)-Math.floor(study.querySelector('.dialogBody').getBoundingClientRect().bottom))"""),flush=True)
   size(1270,800)
   until('!lessonVideo.paused&&lessonAuto.checked&&lessonLoop.checked')
   click('tabEvolution');current("tabEvolution")
   assert p.evaluate('lessonVideo.paused&&lessonVideo.muted')
   expect(loc('#evTime')).to_be_visible()
   expect(loc('#reviewTaps')).to_be_hidden()
   click('evReview');current('learnOptions')
   expect(loc('#learnFilter')).to_have_value('tap')
   click('tabCheck');until('checkVideo.readyState>=2&&!checkVideo.seeking&&!checkPlay.disabled')
   p.evaluate('checkVideo.currentTime=1.91');until('checkVideo.readyState>=2&&!checkVideo.seeking')
   click('checkMark')
   expect(loc('#checkMarks button')).to_have_count(1)
   click('tabEvolution');current('tabEvolution');click('learnOptions');expect(loc('#paneCheck')).to_be_visible()
   expect(loc('#checkMarks button')).to_have_count(1)
   answers=[]
   def dismiss(dlg):
    answers.append(dlg.message);dlg.dismiss()
   p.once('dialog',dismiss);click("history")
   assert len(answers)==1 and "核对" in answers[0];current('learnOptions')
   expect(loc('#checkMarks button')).to_have_count(1)
   p.once('dialog',lambda dlg:dlg.accept());click("history");current('history')
   until('!checkVideo.getAttribute("src")&&!lessonVideo.getAttribute("src")')
   click("movies");current("movies");expect(loc("#filmLayout")).to_be_visible()
   for w,h in [(1280,720),(1051,720),(1024,720),(890,720),(790,720),(390,844),(340,750)]:
    size(w,h);fit("film")
    if w in (1280,790,390):shot('film-'+str(w))
   size(1290,825);click('tabEvolution');current('tabEvolution')
   until('!filmVideo.getAttribute("src")')
   click('evTimeNext');click('evTimeNext');click('evViewClue')
   current('learnOptions');expect(loc('#guessWhy')).to_contain_text('双眼')
   click('deskHome');current('deskHome')
   assert hashlib.sha256(file.read_bytes()).hexdigest()==digest
   assert profile==d.study.statefile.read_bytes()
   no_calls();print('PASS handoff, badge, training, playback, audit guard, no data writes or network')
  except Exception:
   print("Errors",errors)
   p.screenshot(path=str(ROOT/'tmp'/'nav-error.png'))
   raise
  finally:b.close();server.shutdown();server.server_close()
if __name__=='__main__':main()
