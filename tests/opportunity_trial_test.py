"""Synthetic opportunity replay. No browser, device, cloud, or real diary."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import unittest
import uuid
from unittest.mock import patch

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
from assistant_local import Diary
from recording_local import WEBM
import forecast_local as forecast
import fusion_local as f
import support_local as support


# Fixed before fitting, as in anticipation_test.archive. Unlike that fixture,
# there are no motion events, trigger candidates or post-mark action channels.
LEAD_MS=1450
DURATION=29000


def uid():
    return uuid.uuid4().hex


def face_stream(start,times,*,extra=False):
    positives=times[1::2]+([start+35000] if extra else [])
    for t in range(start,start+(39000 if extra else DURATION),50):
        x=[0]*13
        for at in positives:
            delta=t-at
            if -LEAD_MS<=delta<0:
                x[0]=290+((delta+LEAD_MS)//50%5)*23
                x[1]=310
        yield [t,512,*x]


def stream_alerts(net,times):
    # Use the production Flow under Node. It receives raw rows in order,
    # without any labels, window boundaries or mark times.
    js="""import {Flow} from './app/flow.mjs';
    import {readFileSync} from 'node:fs';
    const {net,rows}=JSON.parse(readFileSync(0,'utf8'));
    const session=new Flow({face:true},net),alerts=[];
    for(const [t,...v] of rows){
      session.push('face',t,v.map(n=>n/512));
      const {timing}=session.camera(t);
      if(timing) alerts.push([timing.kind,timing.t]);
    }
    console.log(JSON.stringify(alerts))"""
    data=dict(net=net,rows=list(face_stream(times[0]-5000,times)))
    return json.loads(subprocess.check_output(['node','--input-type=module','-e',js],
        input=json.dumps(data).encode(),cwd=ROOT,timeout=15))


def archive(d,start,*,mark=True,reverse=False,extra=False):
    rid=uid()
    end=start+(39000 if extra else DURATION)
    with patch('recording_local.now',return_value=start):
        d.handle('recordStart',dict(id=rid,approved=True,stamp=start,config='normal-1001',audio=False))
    d.recordings.chunk(rid,0,0,start,end,WEBM+b'synthetic opportunity')
    d.handle('recordSeal',dict(id=rid,part=0,end=end,reason='stop'))
    d.handle('recordFinish',dict(id=rid,end=end,failed=False))
    times=[start+5000+6400*i for i in range(4)]
    flow={k:[] for k in f.FLOW}
    flow['face']=list(face_stream(start,times,extra=extra))
    plan=d.handle('learnPlan',{})
    job=next(j for j in plan['jobs'] if j['id']==rid)
    frames=len(flow['face'])
    d.handle('learnPart',dict(epoch=plan['epoch'],id=rid,part=0,tag=job['tag'],
        data=dict(frames=frames,usable=frames,sound=False,events=[],gaps=[],flow=flow)))
    if mark:
        for i,t in enumerate(times):
            if bool(i%2)!=reverse:
                d.handle('status',dict(key=uid(),stamp=t,recording=rid,via='quick',kind='urge',
                    labels=[],intensity=0,activity='',moods=[],note=''))
            else:
                with patch('learning_local.tick',return_value=t):
                    d.handle('supportCalm',dict(id=rid,epoch=plan['epoch'],key=uid(),at=t))
    return rid,times


class OpportunityTrial(unittest.TestCase):
    def setUp(self):
        folder=tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.d=Diary(folder.name)
        self.addCleanup(self.d.recordings.release)
        self.start=int(time.time()*1000)-150000

    def add(self,i,**kwargs):
        return archive(self.d,self.start+50000*i,**kwargs)

    def read(self):
        return self.d.handle('learnState',{})

    def samples(self):
        state=self.d.study.profile()
        summary,_,_=self.d.study.snapshot(state)
        runs,lines=summary['_runs'],summary['_timelines']
        rows,_=support.opportunity_rows(state,runs,lines,[])
        return rows,lines

    def test_two_sessions_fit_newest_session_replays_without_an_action(self):
        # Deliberately create the newest take first. File creation order,
        # UUID order and annotation order are not the evaluation clock.
        takes=[self.add(i) for i in (2,0,1)]
        takes.sort(key=lambda take:take[1][0])
        latest,marks=takes[-1]
        q=self.read()
        self.assertFalse(q['queue'])
        self.assertFalse(q['longs'])
        self.assertEqual(q['support']['origins'],{'urge':6,'calm':6})
        self.assertEqual(q['fusion']['totals']['opportunity'],[6,6,3])
        self.assertEqual(q['fusion']['ready'],['opportunity'])
        self.assertEqual(q['fusion']['fit']['opportunity'],[4,4,2])
        self.assertEqual(q['fusion']['hold']['opportunity'],[2,2,1])
        rows,lines=self.samples()
        self.assertEqual(len(rows),12)
        real_marks={rid:set(times) for rid,times in takes}
        captured=[]
        original=f.fit
        def track(training,keys):
            captured.extend(training)
            return original(training,keys)
        with patch.object(f,'fit',side_effect=track):
            result=self.d.handle('fusionTrain',{})['fusion']
        self.assertEqual({r['id'] for r in captured},{rid for rid,_ in takes[:-1]})
        self.assertEqual(result['rounds'],1)
        log=result['journal'][0]
        self.assertEqual((log['train'],log['test'],log['fitSessions'],log['hold']),(8,4,2,1))
        self.assertEqual(log['keys'],['opportunity'])
        self.assertEqual(log['weak'],0)
        self.assertTrue(log['promptReady'])
        self.assertTrue(result['notifyAhead'])
        self.assertFalse(result['trialOnly'])
        self.assertLess(log['loss'][-1],log['loss'][0])
        score=log['byLabel']['opportunity']['result']
        self.assertEqual(score['source'],'opportunity')
        self.assertEqual((score['pos'],score['neg'],score['hits'],score['fp'],score['miss']),(2,2,2,0,0),score)
        self.assertEqual((score['triggers'],score['unverified'],score['replayMs']),(2,0,DURATION))
        self.assertEqual(result['promoted'],1)
        net=result['net']
        self.assertEqual(net['enabled'],['opportunity'])
        # Check the entire held-out stream independently against the original
        # tap clock. Truncating to the training cutoff would change the lead.
        trace=forecast.replay(net,lines[latest],source='opportunity')
        self.assertFalse(trace['action'] or trace['onset'])
        self.assertEqual(len(trace['ahead']),2)
        self.assertEqual(stream_alerts(net,marks),[['ahead',t] for t in trace['ahead']])
        leads=[tap-alarm for tap,alarm in zip(marks[1::2],trace['ahead'])]
        self.assertTrue(all(0<lead<=LEAD_MS for lead in leads),leads)
        self.assertEqual(score['medianMs'],round(sum(leads)/2))
        for r in rows+captured:
            self.assertIn(r['anchor'],real_marks[r['id']])
            self.assertLessEqual(r['at'],r['anchor']-450)
            self.assertEqual(set(r['labels']),{'opportunity'})
            self.assertEqual(r['x'],lines[r['id']].prefix(r['at']))
        self.assertTrue(all(r['at']==r['anchor']-450 for r in rows))
        for rid,times in takes[:-1]:
            for t in times:
                self.assertAlmostEqual(sum(r['mass'] for r in captured
                    if (r['id'],r['anchor'])==(rid,t)),1)
        # No new sessions means no second vote from this holdout.
        self.assertEqual(self.d.handle('fusionTrain',{})['fusion']['rounds'],1)

    def test_counterexample_in_unseen_session_prevents_promotion(self):
        # The same numerical streams with opposite final-session labels
        # should fail. This rules out promoting merely because fitting worked.
        self.add(0)
        self.add(1)
        self.add(2,reverse=True)
        result=self.d.handle('fusionTrain',{})['fusion']
        self.assertEqual((result['rounds'],result['promoted']),(1,0))
        self.assertIsNone(result['net'])
        log=result['journal'][0]
        self.assertLess(log['loss'][-1],log['loss'][0])
        score=log['byLabel']['opportunity']['result']
        self.assertEqual((score['pos'],score['neg'],score['hits'],score['fp'],score['miss']),(2,2,0,2,2))
        self.assertIsNone(score['medianMs'])
        self.assertFalse(result['notifyAhead'])

    def test_unverified_trigger_limits_rollout_without_becoming_false_positive(self):
        self.add(0)
        self.add(1)
        self.add(2,extra=True)
        state=self.d.handle('fusionTrain',{})
        result=state['fusion']
        log=result['journal'][0]
        score=log['byLabel']['opportunity']['result']
        self.assertEqual((score['hits'],score['miss'],score['fp'],score['unverified']),(2,0,0,1))
        self.assertEqual(result['promoted'],1)
        self.assertFalse(log['promptReady'])
        self.assertFalse(result['notifyAhead'])
        self.assertFalse(state['support']['primary'])
        key=state['support']['candidate']
        self.assertTrue(key)
        self.d.handle('supportTrial',dict(key=key))
        trial=self.read()['fusion']
        self.assertTrue(trial['notifyAhead'] and trial['pinned'])
        self.assertEqual(trial['net'],result['net'])
        self.d.handle('supportTrial',dict(key=''))
        self.assertFalse(self.read()['fusion']['notifyAhead'])

    def opt_in(self):
        self.add(0)
        q=self.d.handle('fusionTrain',{})
        key=q['support']['candidate']
        self.assertTrue(key)
        self.assertIsNone(q['fusion']['net'])
        self.d.handle('supportTrial',dict(key=key))
        trial=self.read()['fusion']
        self.assertTrue(trial['trialOnly'] and trial['notifyAhead'])
        self.assertEqual(trial['trialKey'],key)
        return key,trial['net']

    def test_opted_in_checkpoint_stays_frozen_until_release(self):
        key,net=self.opt_in()
        self.add(1)
        self.add(2)
        with patch.object(f,'fit',side_effect=AssertionError('an opted-in trial was refitted')):
            q=self.d.handle('fusionTrain',{})
        self.assertEqual(q['fusion']['rounds'],0)
        self.assertEqual(q['support']['chosen'],key)
        self.assertEqual(q['fusion']['net'],net)
        self.d.handle('supportTrial',dict(key=''))
        self.assertIsNone(self.read()['fusion']['net'])
        self.assertEqual(self.d.handle('fusionTrain',{})['fusion']['promoted'],1)

    def test_helped_without_subsequent_tic_is_positive_at_decision(self):
        key,net=self.opt_in()
        rid,times=self.add(1,mark=False)
        decision=times[1]
        delivered=decision+180
        event=uid()
        with patch('learning_local.tick',return_value=delivered):
            self.d.handle('supportDelivery',dict(id=rid,key=event,model=key,epoch=0,
                decision=decision,at=delivered,channel='mini'))
        self.assertEqual(self.read()['fusion']['totals']['opportunity'],[2,2,1])
        review=dict(id=rid,key=event,revision=0,answer='helped',outcome='none',adjusted='yes')
        self.d.handle('supportReview',review)
        q=self.read()
        self.assertEqual(q['support']['groups'][0]['helped'],1)
        self.assertEqual(q['support']['groups'][0]['status'],'collecting')
        self.assertEqual(q['fusion']['totals']['opportunity'],[3,2,2])
        self.assertEqual(q['fusion']['totals']['action'],[0,0,0])
        self.assertEqual(q['fusion']['net'],net)
        rows,lines=self.samples()
        prompt,=[r for r in rows if r['id']==rid]
        self.assertEqual(prompt['labels'],{'opportunity':1})
        self.assertEqual((prompt['anchor'],prompt['at']),(decision,decision-50))
        expanded=f.expand_training([prompt],lines,['opportunity'])
        self.assertTrue(expanded and all(r['at']<=decision-50 for r in expanded))
        self.d.handle('supportReview',dict(review,revision=1,outcome='happened',adjusted='no'))
        self.assertEqual(f.signature(self.samples()[0]),f.signature(rows))


if __name__=='__main__':unittest.main()
