"""Train locally, then run a real browser session with artificial landmark values.

Only the landmark source and camera are fakes. The saved checkpoint, sensor
pipeline, prediction clock, UI, recording and picture-in-picture are live.
"""
from time import time
from recording_test import run,press,poll,rows,wait,expect,snap
from anticipation_test import archive,LEAD_MS
from dual_ui_test import video


def exercise(p,s):
    d=s.diary
    d.handle('learnPrefs',dict(auto=False,minutes=5,use=True))
    start=int(time()*1000)-600000
    footage=video(29)
    for i in range(3):
        rid,stamps=archive(d,start+i*60000,footage,first_ms=6000)
        state=d.handle('learnState',{})
        q=sorted([r for r in state['queue'] if r['id']==rid],key=lambda r:r['stamp'])
        for index,(row,t) in enumerate(zip(q,stamps)):
            d.handle('learnReview',dict(key=row['key'],kind='yes' if index%2 else 'ordinary',
                labels=['eyes'] if index%2 else [],anchor=t,epoch=state['epoch']))
    trained=d.handle('fusionTrain',{})['fusion']
    assert trained['promoted']==1 and {'ahead','onset','action','eyes'}<=set(trained['enabled'])
    press(p,'learnOptions');press(p,'tabModel')
    expect(p.locator('#leadNumbers')).to_be_visible()
    p.locator('#study .x').click()
    p.uncheck('#body');p.uncheck('#sound')
    p.evaluate("""leadMs=>{
      window.events=[];window.t0=Infinity;window.seenAction=false;
      window.actionTooSoon=false;
      const pts=Array.from({length:478},()=>({x:.5,y:.42}));
      for(const [i,x] of [[33,.3],[133,.4],[263,.7],[362,.6],[61,.4],[291,.6]])pts[i].x=x;
      function landmark(v,t){
        const d=t-t0,lead=d>=-leadMs&&d<0,act=d>=0&&d<480;
        const m={eyeLookUpLeft:0,eyeLookUpRight:0,eyeLookDownLeft:0,eyeLookDownRight:0,
          eyeBlinkLeft:lead?(290+Math.floor((d+leadMs)/50)%5*23)/512:0,
          eyeBlinkRight:lead?310/512:0,eyeSquintLeft:act?510/512:0,
          noseSneerLeft:act?440/512:0,mouthUpperUpLeft:act?370/512:0};
        return {faceLandmarks:[pts],faceBlendshapes:[{categories:Object.entries(m).map(([categoryName,score])=>({categoryName,score}))}],
          facialTransformationMatrixes:[{data:[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]}]}
      }
      const begin=ml.Session.prototype.open;
      ml.Session.prototype.open=function(){
        const on=this.hooks.on,timing=this.hooks.timing;
        this.hooks.on=(...args)=>{
          this.models={face:{detectForVideo:landmark}};
          const camera=this.flow.camera.bind(this.flow);
          this.flow.camera=(t,...a)=>{
            const out=camera(t,...a),d=t-t0;
            if(d<0&&out.scores.action>=.82)actionTooSoon=true;
            if(d>=0&&d<480&&out.scores.action>=.82&&out.scores.eyes>=.82)seenAction=true;
            return out
          };
          return on(...args)
        };
        this.hooks.timing=signal=>{events.push([signal.kind,Math.round(signal.t-t0)]);timing(signal)};
        return begin.call(this)
      }
    }""",LEAD_MS)
    press(p,'start');wait(p,'companion')
    p.locator('#companion .choices').get_by_text('学习',exact=True).click()
    poll(p,'dev.detect.faceReady&&dev.ready()[0]&&dev.flow.net?.enabled.includes("ahead")')
    press(p,'pin')
    poll(p,'!!documentPictureInPicture.window?.document.getElementById("miniPaper")')
    mini=next(w for w in p.context.pages if w!=p and w.evaluate('!!document.getElementById("miniPaper")'))
    mini.set_viewport_size({'width':374,'height':407})
    p.wait_for_timeout(2400)
    assert p.evaluate('!events.length')
    p.evaluate('t0=performance.now()+4600')
    try:
        poll(p,'events.some(e=>e[0]==="ahead")')
        expect(mini.locator('#miniTiming')).to_contain_text('可能有变化')
        expect(p.locator('#timingHint')).to_contain_text('可能有变化')
        snap(mini,'orbit-validated')
        poll(p,'events.some(e=>e[0]==="onset")&&seenAction')
        events=p.evaluate('events')
        assert events[0][0]=='ahead' and -1500<=events[0][1]<=-500,events
        assert 0<=next(t for k,t in events if k=='onset')<=480,events
        assert not p.evaluate('actionTooSoon')
        print('PASS loaded one approved checkpoint into the next session, neutral then early hint, onset, action, eyes',events,flush=True)
    finally:
        print('Simulated stream',p.evaluate('({events,seenAction,actionTooSoon,enabled:dev.flow.net?.enabled})'),flush=True)
    press(mini,'miniBack');poll(p,'!documentPictureInPicture.window')
    assert p.evaluate('!dev.held&&dev.canRecord()')
    press(p,'start');expect(p.locator('#start')).to_be_enabled()
    assert len(rows(s))==4

if __name__=='__main__':run(exercise)
