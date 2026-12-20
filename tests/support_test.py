"""No camera, cloud or profile access. Personal trial and training invariants."""
import copy
import json
import tempfile
import time
import unittest
import uuid
from unittest.mock import patch

from probe import api
from anticipation_test import archive
import support_local as s
import forecast_local as forecast
import fusion_local as f


def uid():
    return uuid.uuid4().hex


def sample_run(duration=70000, session=1):
    parts=[dict(start=0, end=duration, reason='stop', bytes=120, part=0)]
    run=dict(session=session, active=False, parts=parts, clicks=[], urges=[], audio=False)
    flow={k:[] for k in f.FLOW}
    flow['face']=[[t,512]+[t//100%10]*13 for t in range(0,duration,50)]
    return run, f.Timeline(parts,{0:dict(flow=flow,sound=False)})


def book(model='f'*32):
    return dict(prompts={},calm={},spans=[],model=model,trial=True,version=0)


class Outcomes(unittest.TestCase):
    def setUp(self):
        self.runinfo,self.line=sample_run()
        self.book=book()
        self.state=dict(support={'r':self.book})
        self.runs={'r':self.runinfo}
        self.key=uid()
        self.record=self.book['prompts'][self.key]=dict(at=15000,decision=14800,answer='helped',channel='main',
                                                        outcome='none',adjusted='yes',updated=18500,key=self.key,revision=1)

    def rows(self):
        s.annotate_runs(self.state,self.runs)
        return s.opportunity_rows(self.state,self.runs,{'r':self.line},[])[0]

    def test_pre_prompt_only_all_outcomes_identical(self):
        rows=self.rows()
        self.assertEqual(rows[0]['labels'],{'opportunity':1})
        self.assertLess(rows[0]['at'],14800)
        original=f.signature(rows)
        for answer in ('helped','timely','noHelp'):
            for outcome in [None,*s.FOLLOW_UP]:
                self.record.update(answer=answer,outcome=outcome,adjusted='no')
                self.assertEqual(f.signature(self.rows()),original)
        windows=f.expand_training(rows,{'r':self.line},['opportunity'])
        self.assertTrue(all(r['at']<self.record['decision'] for r in windows))
        self.assertAlmostEqual(sum(r['mass'] for r in windows),1)
        # Later adjustments, action frames, clicks and outcomes cannot be features.
        for t in range(14800,25000,50):
            chunk=self.line.runs[0][3][0]
            chunk.series['face'][1][(t//50)*14+1]=1280
        self.assertEqual(f.signature(self.rows()),original)
        self.record.update(answer='noUrge')
        self.assertEqual(self.rows()[0]['labels'],{'opportunity':0})

    def test_missed_unknown_and_bother_are_not_negatives(self):
        for a in [None,'unsure','late','bothered']:
            self.record.update(answer=a)
            self.assertEqual(self.rows(),[])
        self.record.update(answer='timely',decision=9000)
        self.assertEqual(self.rows(),[])
        self.record.update(answer='helped',decision=14998)
        self.runinfo['active']=True
        self.assertFalse(self.rows())

    def test_manual_marks_survive_absence_of_a_subsequent_tic(self):
        self.runinfo.update(urges=[('a',8000),('b',8200),('c',16000),('d',22500),('e',44000)],
                            clicks=[8000,8200,16000,22500,44000])
        self.book['calm']={'one':32000,'two':45000}
        rows=self.rows()
        self.assertEqual([r['labels']['opportunity'] for r in rows],[1,1,0])
        self.assertEqual([r['source'].split(':')[0] for r in rows],['urge','prompt','calm'])
        self.assertTrue(all(r['at']<=r['anchor'] for r in rows))
        self.assertEqual(s.opportunity_rows(self.state,self.runs,{'r':self.line},
            [dict(y=1,id='r',at=13500)])[1]['origins'].get('prompt',0),0)

    def test_distinct_user_value_and_offline_targets(self):
        g=s.report(self.state,self.runs,{})['groups'][0]
        self.assertEqual((g['helped'],g['decisive'],g['coverage'],g['status']),(1,1,1,'collecting'))
        self.assertIsNone(g['botherPerHour'])
        self.record.update(outcome='happened',adjusted='no')
        self.assertEqual(s.report(self.state,self.runs,{})['groups'][0],g)
        self.record.update(answer='unsure')
        g=s.report(self.state,self.runs,{})['groups'][0]
        self.assertEqual((g['decisive'],g['coverage']),(0,0))
        self.assertIsNone(g['helpful'])
        self.record.update(answer=None)
        self.assertEqual(s.report(self.state,self.runs,{})['groups'][0]['unanswered'],1)

    def test_own_marks_coverage_and_frozen_version(self):
        state={'support':{}};runs={}
        for i in range(3):
            rid=str(i)
            x=state['support'][rid]=book()
            x['spans']=[[0,2700000],[2500000,3100000]]
            t=[4000+n*12000 for n in range(10)]
            x['prompts']={str(n):dict(key=str(n),at=a,answer='helped' if n<8 else 'noHelp') for n,a in enumerate(t)}
            runs[rid]=dict(session=i,active=False,parts=[dict(start=0,end=2400000)],urges=[(str(n),a+500) for n,a in enumerate(t)])
        x=state['support']['different']=book('9'*32)
        x['prompts']={'x':dict(key='x',at=8000,answer='bothered')}
        runs['different']=dict(session=9,active=False,parts=[dict(start=0,end=80000)])
        g=s.report(state,runs,{})['groups'][1]
        self.assertEqual(g['status'],'useful')
        self.assertEqual(g['milliseconds'],7200000)
        self.assertEqual((g['taps'],g['linked'],g['delivered'],g['helped']),(30,30,30,24))
        runs['0']['urges']=[]
        runs['1']['urges']=[]
        runs['2']['urges']=[]
        self.assertEqual(s.report(state,runs,{})['groups'][1]['status'],'check')
        for i in range(3):runs[str(i)]['urges']=[(str(n),a+7000) for n,a in enumerate(t)]
        g=s.report(state,runs,{})['groups'][1]
        self.assertEqual((g['status'],g['unlinked']),('improve',30))
        for r in state['support'].values():
            for p in r['prompts'].values():p['answer']=None
        g=s.report(state,runs,{})['groups'][1]
        self.assertEqual(g['status'],'collecting')
        self.assertFalse(g['goals']['answers'])

    def test_one_to_one_alignment_intervals_and_clock_gaps(self):
        self.assertEqual(forecast.align([1000,8400],[1300,1400,8900],0,3000),([(1000,1300),(8400,8900)],[]))
        self.assertEqual(s.clipped([[1000,7000],[2000,6500]],[
           dict(start=0,end=2000),dict(start=2400,end=3000,reason='error'),dict(start=4000,end=7500)]),
           [[1000,2000],[4000,7000]])
        self.book['spans']=[[11500,14800],[15000,20000]]
        self.runinfo['urges']=[('a',16000),('b',20001)]
        g=s.report(self.state,self.runs,{})['groups'][0]
        self.assertEqual(g['taps'],0)

    def test_bad_gap_cannot_teach(self):
        self.record['at']=self.record['decision']=2000
        self.assertFalse(self.rows())

    def test_continuous_timing_match_uses_output_specific_window(self):
        obs=[{'id':'x','anchor':t,'labels':{'opportunity':y}} for t,y in [(5000,1),(5100,1),(24000,0)]]
        r=forecast.measure({'x':dict(ahead=[4700,24000,44000])},obs,'opportunity')
        self.assertEqual((r['hits'],r['miss'],r['fp'],r['unverified']),(1,1,1,1))


class Storage(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.d=api.Diary(tmp.name)
        self.addCleanup(self.d.recordings.release)
        self.start=int(time.time()*1000)-50000
        self.rid,times=archive(self.d,self.start)
        self.key=uid()
        sample=dict(enabled=['ahead'],schema='flow-1')
        state=self.d.study.profile()
        u=state['unified']=f.new()
        u['shadow']=dict(proof={},net=sample,size=2,keys=['ahead'],weak=2,policy=forecast.POLICY)
        self.d.study.store(self.d.study.statefile,state)
        self.model=s.model_key(sample,True)
        self.delivery=dict(id=self.rid,key=self.key,model=self.model,epoch=0,
                           at=self.start+10700,decision=self.start+10600,channel='mini')
        self.review=dict(id=self.rid,key=self.key,revision=0,answer='helped',adjusted='yes',outcome='none')

    def check(self):
        return self.d.handle('learnState',{})

    def test_opt_in_deletion_and_undo(self):
        self.assertIsNone(self.check()['fusion']['net'])
        with self.assertRaises(ValueError):self.d.handle('supportDelivery',self.delivery)
        self.d.handle('supportTrial',{'key':self.model})
        trial=self.check()['fusion']
        self.assertTrue(trial['trialOnly'] and trial['notifyAhead'])
        self.d.handle('supportDelivery',self.delivery)
        self.d.handle('supportDelivery',self.delivery)
        initial=self.check()['support']
        self.assertEqual(len(initial['history']),1)
        self.assertIsNone(initial['history'][0]['answer'])
        self.d.handle('supportReview',self.review)
        self.d.handle('supportDelivery',self.delivery)
        with self.assertRaises(ValueError):self.d.handle('supportReview',self.review)
        state=self.check()
        self.assertEqual(state['fusion']['totals']['opportunity'],[1,0,1])
        self.assertEqual(state['support']['groups'][0]['helped'],1)
        self.d.handle('supportReview',dict(self.review,revision=1,answer=None,outcome=None,adjusted=None))
        self.assertEqual(self.check()['fusion']['totals']['opportunity'],[0,0,0])
        self.d.handle('supportCalm',dict(id=self.rid,epoch=0,key=self.key,at=self.start+25500))
        self.assertEqual(self.check()['fusion']['totals']['opportunity'],[0,1,1])
        self.d.handle('supportRemoveCalm',dict(id=self.rid,key=self.key))
        self.assertNotIn(self.key.encode(),self.d.study.statefile.read_bytes())
        self.d.handle('supportTrial',{'key':''})
        self.assertIsNone(self.check()['fusion']['net'])
        self.d.handle('recordDelete',dict(id=self.rid,confirmed=True))
        self.assertFalse(self.check()['support']['history'])
        self.assertFalse(self.d.study.profile().get('support'))

    def test_no_intervened_interval_in_control_or_ahead(self):
        q=self.check()['queue']
        row=min(q,key=lambda r:abs(r['stamp']-self.delivery['at']))
        self.d.handle('learnReview',dict(epoch=0,key=row['key'],kind='ordinary',labels=[],anchor=row['stamp']))
        self.assertEqual(self.check()['fusion']['totals']['ahead'][1],1)
        self.d.handle('supportTrial',{'key':self.model})
        self.d.handle('supportDelivery',self.delivery)
        state=self.check()
        self.assertEqual(state['fusion']['totals']['ahead'][1],0)
        self.assertEqual(state['fusion']['totals']['opportunity'][:2],[0,0])

    def test_heartbeat_deduplicates_and_reset_prevents_resurrection(self):
        self.d.handle('supportTrial',{'key':self.model})
        request=dict(id=self.rid,model=self.model,epoch=0,spans=[[self.start+100,self.start+10100]])
        self.d.handle('supportExposure',request)
        self.d.handle('supportExposure',request)
        self.assertEqual(self.check()['support']['groups'][0]['milliseconds'],10000)
        for bad in (dict(self.delivery,channel='camera'),dict(self.delivery,at=0),
                    dict(self.delivery,epoch=True),dict(self.delivery,model=uid()),
                    dict(self.delivery,decision=self.delivery['at']+1)):
            with self.assertRaises(ValueError):self.d.handle('supportDelivery',bad)
        self.d.handle('learnReset',{'confirmed':True})
        self.assertFalse(self.check()['support']['groups'])
        with self.assertRaises(ValueError):self.d.handle('supportDelivery',self.delivery)

    def test_experiment_is_read_only(self):
        before=self.d.study.statefile.read_bytes()
        self.assertEqual(self.d.handle('learnExperiment',{})['status'],'empty')
        self.assertEqual(before,self.d.study.statefile.read_bytes())


if __name__=='__main__':unittest.main()
