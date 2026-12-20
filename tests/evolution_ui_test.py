"""End-to-end curve check with generated labels only. No external calls."""
from probe import ROOT,browser,serve,sync_playwright
import learning_storage_test as samples
from playwright.sync_api import expect
from urllib.parse import urlsplit
import time,tempfile

def varied(state):
 """Display-only synthetic history. Round 5 has no result for lookUp."""
 f=state['fusion']
 f.update(rounds=12,promoted=2,version=2,processed=32,enabled=['lookUp'],journal=[],history=[],
          counts=[186,159,14],n=345,paired=221,seen=True)
 f['totals']['lookUp']=f['counts']
 f['fit']['lookUp']=f['counts']
 state.update(use=True,processed=32,auto=False)
 for i,(miss,fp) in enumerate(zip([10,8,3,4,5,5,8,10,4,2,2,4],[3,4,5,1,6,4,3,2,3,5,4,2]),1):
  at=1796011200000+i*9000000
  v=1+int(i>=9)
  counts=[16*i-6,13*i+3,i+2]
  kind='passed' if i in (1,9) else 'kept'
  result=dict(pos=20,neg=20,miss=miss,fp=fp)
  table=dict(result=result,previous=dict(result,miss=6),baseline=dict(result,miss=8,fp=5))
  f['history'].append(dict(rounds=i,version=v,kind=kind,at=at,enabled=['lookUp'],counts=counts,
                           totals=dict(f['totals'],lookUp=counts)))
  f['journal'].insert(0,dict(number=i,version=v,kind=kind,at=at,compared=i>1,train=60+i*10,
      test=40,fitSessions=i+1,hold=1,byLabel={} if i==5 else {'lookUp':table},
      loss=[.75123,.522,None if i==12 else .243,.211,.16944],**table))
 return state

def main():
 out=ROOT/'tmp'/'ai-settings-release'/'curves'
 out.mkdir(exist_ok=True,parents=True)
 with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as td,sync_playwright() as play:
  def add(n):
   rid,task=f.add(n)
   face=[]
   for j,e in enumerate(task['data']['events']):
    for lag in range(2300,-1,-100):
     if e['at']-lag<f.t+n*65000:continue
     face.append([e['at']-lag,512,512 if j%2 else 20]+[0]*12)
   task['data']['flow']=dict(face=face,pose=[],sound=[],classes=[])
   f.handle('Part',**task)
  errors=[]
  def blocked(*args):raise ValueError("unexpected cloud")
  server=serve(td,blocked);b=browser(play,'--disable-gpu')
  try:
   f=samples.LearningTests()
   f.d=server.diary;f.t=int(time.time()*1000)-1600000
   p=b.new_page(viewport={'width':1280,'height':900})
   p.on("pageerror",lambda e:errors.append(str(e)[:130]))
   p.set_default_timeout(6000)
   def intercept(r):
    u=urlsplit(r.request.url)
    if u.scheme.startswith("http") and u.netloc!=server.host:errors.append("network");r.abort()
    elif 'cloud' in u.path.lower() and 'status' not in u.path.lower():errors.append('unexpected cloud');r.abort()
    else:r.continue_()
   p.route('**/*',intercept)
   p.add_init_script("window.devices=0;navigator.mediaDevices.getUserMedia=async()=>{window.devices++;throw Error('blocked')}")
   p.goto(server.url,wait_until='networkidle')
   def click(id):p.locator('#'+id).click()
   def close():p.locator('#study .x').click()
   def start():
    click('learnOptions');click('tabEvolution')
    expect(p.locator('#evSvg')).to_be_visible()
   def shot(tag):
    if tag in ('samples','first','decisions','zero','gaps','narrow'):
     p.locator('#study .dialogBody').evaluate('(e)=>e.scrollTop=0')
    p.locator('#study').screenshot(path=str(out/(tag+'.png')),animations='disabled')
   def fit():
    problem=p.evaluate("""()=>[study,study.querySelector('.dialogBody'),paneEvolution,...paneEvolution.querySelectorAll('*:not(svg *)')].filter(e=>e.clientWidth&&e.scrollWidth>e.clientWidth+2).map(e=>[e.id||e.className,e.scrollWidth,e.clientWidth])""")
    assert not problem,problem
   start()
   expect(p.locator('#evPhase')).to_have_text('等待首次标定')
   assert p.locator('#evSvg path').count()==0
   expect(p.locator('#evTrack option')).to_have_count(18)
   for k,label in [('all','统一模型 · 总览'),('opportunity','提醒时机'),('ahead','动作前变化'),('onset','动作起点'),('action','动作发生')]:
    expect(p.locator('#evTrack option[value='+k+']')).to_contain_text(label)
   p.select_option('#evTrack','opportunity')
   expect(p.locator('#evNext')).to_contain_text('提醒后没抽动也可以有效')
   expect(p.locator('#evAction')).to_have_text('看提醒与预感')
   p.select_option('#evTrack','all')
   shot('zero');fit()
   expect(p.locator('#runCount')).to_have_text('0 轮')
   click('runMore');fit()
   p.locator('#runStages button').nth(2).click()
   expect(p.locator('#runText')).to_contain_text('因果卷积')
   shot('route');click('runMore')
   p.select_option('#evTrack','lookUp')
   expect(p.locator('#evNext')).to_contain_text('4 个确认')
   click('evTests')
   expect(p.locator('#evValueA')).to_have_text('—')
   assert p.locator('#evSvg circle').count()==0
   p.select_option('#evTrack','all');click('evSamples');close()
   for i in range(3):add(i);f.markall()
   assert f.handle('State')['fusion']['ready']==['lookUp','action']
   start()
   # Same six visual actions are labelled as both "lookUp" and "action".
   expect(p.locator('#evValueA')).to_have_text('12')
   expect(p.locator('#evPhase')).to_have_text('可以开始验证')
   click('evAction')
   expect(p.locator('#evPhase')).to_have_text('可以验证')
   expect(p.locator('#evValueA')).to_have_text('6')
   click('evAction')
   expect(p.locator('#evPhase')).to_have_text('已通过验证')
   click('evTests')
   expect(p.locator('#evPicked')).to_contain_text('另留 1 场验证')
   expect(p.locator('#evAxis')).to_contain_text('1 / 1')
   shot('first')
   close()
   for i in range(3,6):add(i);f.markall();f.d.handle('fusionTrain',{})
   file=f.d.study.statefile
   profile=file.read_bytes()
   start()
   expect(p.locator('#evAxis')).to_contain_text('4 / 4')
   assert p.locator('#evSvg path').count()==2
   assert all('C' in el.get_attribute('d') for el in p.locator('#evSvg path').all())
   expect(p.locator('#evPicked')).to_contain_text('保留原方案')
   expect(p.locator('#evPicked')).to_contain_text('原个人模型')
   click('evBack')
   expect(p.locator('#evAxis')).to_contain_text('3 / 4')
   p.locator('#evRange').press('Home')
   expect(p.locator('#evPicked')).to_contain_text('验证通过')
   click('evLast');shot('decisions')
   expect(p.locator('#runCount')).to_have_text('4 轮')
   click('runMore');p.locator('#runJournal summary').click()
   assert p.locator('#runRows p').count()==4
   assert p.locator('#runRows svg path').count()==4
   assert p.locator('#runRows svg circle').count()==20
   p.locator('#runRows').scroll_into_view_if_needed();shot('loss')
   click('runMore')
   click('evSamples')
   p.select_option('#evTrack','all')
   expect(p.locator('#evValueA')).to_have_text('24')
   shot('samples');fit()
   p.locator('#evCanvas').hover(position={'x':35,'y':80})
   expect(p.locator('.evTooltip')).to_be_visible()
   expect(p.locator('.evTooltip')).to_contain_text('记录 1 ')
   expect(p.locator('.evTipA b')).to_have_text('0')
   expect(p.locator('.evTipB b')).to_have_text('3')
   expect(p.locator('#evAxis')).to_contain_text('28 / 28')
   shot('preview')
   p.locator('#evTrack').hover()
   expect(p.locator('.evTooltip')).not_to_be_visible()
   p.locator('#evCanvas').click(position={'x':35,'y':80})
   expect(p.locator('#evAxis')).to_contain_text('1 / 28')
   click('evLast');click('evTests')
   expect(p.locator('#evValueA')).to_have_text('0%')
   p.locator('#evRoster summary').click()
   expect(p.locator('#evRosterRows button')).to_have_count(17)
   expect(p.locator('#evRosterRows button').get_by_text('提醒时机',exact=True)).to_have_count(1)
   p.locator('#evRosterRows button').first.click()
   expect(p.locator('#evTrack')).to_have_value('lookUp')
   for width in (1030,820,760,540,390,340):
    p.set_viewport_size({'width':width,'height':790})
    p.wait_for_timeout(130);fit()
    if width==390:shot('narrow')
   p.set_viewport_size({'width':1280,'height':850});click('learnOptions');click('tabModel')
   p.once('dialog',lambda dialog:dialog.accept());click('learnRollback')
   expect(p.locator('#learnRollback')).to_be_disabled()
   click('tabEvolution');click('evSamples')
   expect(p.locator('#evPhase')).to_contain_text('已回退')
   assert file.read_bytes()!=profile
   click('tabModel')
   p.once('dialog',lambda dialog:dialog.accept());click('learnWipe')
   expect(p.locator('#learnAuto')).not_to_be_checked()
   click('tabEvolution')
   expect(p.locator('#evValueA')).to_have_text('0')
   assert p.locator('#evSvg path').count()==0
   close()
   sample=varied(f.handle('State'))
   p.route('**/api/learnState',lambda r:r.fulfill(json=sample))
   p.set_viewport_size({'width':1440,'height':960})
   click('tabEvolution')
   expect(p.locator('#runCount')).to_have_text('12 轮')
   p.select_option('#evTrack','lookUp');click('evTests')
   expect(p.locator('#evAxis')).to_have_text('11 / 11 个点')
   expect(p.locator('#evValueA')).to_have_text('20%')
   expect(p.locator('#evValueB')).to_have_text('10%')
   expect(p.locator('text.evBoundaryLabel.missing')).to_have_text('缺测')
   expect(p.locator('text.evBoundaryLabel.version')).to_have_text('v2')
   for line in p.locator('#evSvg path').all():
    d=line.get_attribute('d')
    assert d.count('M')==3 and d.count('C')==8 and 'NaN' not in d,d
   shot('gaps');fit()
   p.locator('#evRange').press('Home')
   for _ in range(4):p.locator('#evRange').press('ArrowRight')
   expect(p.locator('#evPicked')).to_contain_text('第 6 轮')
   expect(p.locator('#evValueA')).to_have_text('25%')
   for width in (1440,1024,960,750,430,390,340):
    p.set_viewport_size({'width':width,'height':920})
    p.wait_for_function("()=>Math.abs(evCanvas.clientWidth-evSvg.viewBox.baseVal.width)<2")
    box=p.locator('#evCanvas')
    fit()
    for part in (.01,.5,.99):
     x=float(p.locator('#evSvg .evA[data-point="5"]').get_attribute('cx')) if part==.5 else part*box.bounding_box()['width']
     box.hover(position={'x':round(x),'y':60})
     expect(p.locator('.evTooltip')).to_be_visible()
     assert p.locator('.evTooltip').evaluate("""tip=>{
       const t=tip.getBoundingClientRect(),c=tip.parentElement.getBoundingClientRect()
       return t.left>=c.left-1&&t.right<=c.right+1&&t.top>=c.top-1&&t.bottom<=c.bottom+1
     }""")
     expect(p.locator('#evPicked')).to_contain_text('第 6 轮')
     if part==.5:
      expect(p.locator('.evTipA b')).to_have_text('40%')
      expect(p.locator('.evTipB b')).to_have_text('15%')
     if part==.5 and width in (1440,390):shot('gaps-hover-'+str(width))
   p.set_viewport_size({'width':1280,'height':900});click('runMore')
   if not p.locator('#runJournal').evaluate('e=>e.open'):p.locator('#runJournal summary').click()
   first=p.locator('#runRows p').first
   assert first.locator('svg path').get_attribute('d').count('M')==2
   assert first.locator('svg circle').count()==4
   expect(first).to_contain_text('0.522 → — → 0.211')
   p.locator('#runRows').scroll_into_view_if_needed();shot('loss-gap')
   assert not p.evaluate('window.devices') and not errors,errors
   print('PASS: empty, overview + 17 outputs, 28 simulated steps, compare/rollback/reset, narrow screens, no network or devices')
  except Exception:
   print('UI errors:',errors);raise
  finally:
   b.close();server.shutdown();server.server_close()
if __name__=='__main__':main()
