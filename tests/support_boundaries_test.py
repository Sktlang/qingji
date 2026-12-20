"""Regression tests for intervention-aware learning, isolated synthetic inputs."""
import copy
import unittest
from types import SimpleNamespace
from support_test import sample_run,book,uid
import support_local as s
import forecast_local as forecast
import fusion_local as f
import anticipation_local as early

class Boundaries(unittest.TestCase):
    def setUp(self):
        self.rid=uid()
        self.key=uid()
        self.run,self.line=sample_run()
        self.book=book()
        self.state={'support':{self.rid:self.book},'use':True}
        self.lines={self.rid:self.line}
        self.runs={self.rid:self.run}
        self.record=dict(key=self.key,answer='helped',at=15100,decision=15000,revision=0)
        self.book['prompts'][self.key]=self.record

    def rows(self):
        s.annotate_runs(self.state,self.runs)
        return s.opportunity_rows(self.state,self.runs,self.lines,[])[0]

    def score(self):
        return s.report(self.state,self.runs,{})['groups'][0]

    def test_help_with_new_awareness_is_not_claimed_as_prior_urge(self):
        self.record.update(answer='noticed',adjusted='yes',outcome='none',disturbed=True)
        self.book['spans']=[[0,60000]]
        self.assertEqual(self.rows(),[])
        g=self.score()
        self.assertEqual((g['helped'],g['disturbed'],g['helpedPerDelivery']),(1,1,1))
        for after in s.FOLLOW_UP:
            self.record.update(outcome=after)
            self.assertEqual(g,self.score())
            self.assertFalse(self.rows())

    def test_contradictory_reply_and_late_prompt_not_counted_as_coverage(self):
        self.book['spans']=[[0,60000]]
        self.run.update(urges=[(uid(),15300)],clicks=[15300])
        for answer in ('late','noUrge','bothered'):
            self.record['answer']=answer
            self.assertEqual(self.score()['linked'],0)
            self.assertFalse(any(r['source'].startswith('urge:') for r in self.rows()))
        self.record.update(answer='helped')
        self.assertEqual(self.score()['linked'],1)

    def test_tap_during_adjustment_cannot_validate_a_prompt(self):
        self.run.update(urges=[(uid(),15200)],clicks=[15200])
        self.record.update(answer=None)
        self.assertEqual(self.rows(),[])
        self.assertEqual(self.score()['delivered'],1)

    def test_click_survives_later_outcome_edit(self):
        answer=dict(id=self.rid,key=self.key,answer='helped',revision=0,adjusted='yes',outcome='none')
        s.handle(None,self.state,'supportReview',answer,27500)
        s.handle(None,self.state,'supportReview',dict(answer,revision=1,outcome='happened'),95000)
        self.run.update(urges=[(uid(),28300)],clicks=[28300])
        self.assertEqual([r['source'] for r in self.rows()],['prompt:'+self.key])
        self.assertEqual(self.record['responseTimes'],[27500,95000])
        self.assertEqual(self.record['updated'],95000)

    def test_full_jitter_guard_with_or_without_audio(self):
        self.book['prompts']={}
        for audio,click in [(False,12400),(True,11000)]:
            self.run.update(audio=audio,urges=[(uid(),15450)],clicks=[click,15450])
            self.assertEqual(self.rows(),[])
            self.run.update(clicks=[15450])
            self.assertEqual(len(self.rows()),1)

    def test_unclear_window_even_without_other_motion_is_masked(self):
        event=dict(id=self.rid,key=uid(),stamp=14500,anchor=None,active=False,
                   review='unclear',proposals=['eyes'],correct=[],reason=[])
        labels=early.raw_targets(self.state,dict(_runs=self.runs,longs=[]),[event])
        self.assertEqual(labels,[])
        self.assertEqual(self.rows(),[])

    def test_training_proof_covers_jitter_and_excludes_later_events(self):
        rows=self.rows()
        proof=f.signature(rows,self.lines)
        values=self.line.runs[0][3][0].series['face'][1]
        values[(16800//50)*14+1]=1100
        self.assertEqual(f.signature(self.rows(),self.lines),proof)
        streams=f.replay_proof(rows,self.lines)
        # Earliest expanded frame is 14950 - 300 - 2300 = 12350.
        values[(12350//50)*14+1]=1100
        self.assertNotEqual(proof,f.signature(self.rows(),self.lines))
        self.assertNotEqual(streams,f.replay_proof(rows,self.lines))

    def test_legacy_cutoff_supersedes_older_checkpoints(self):
        self.state.update(cutoffs={'x':400},dual={'cutoffs':{'other':550}},unified=f.new())
        summary=dict(longs=[])
        f.training(self.state,summary,{},'learnState',1)
        self.assertEqual(self.state['unified']['through'],550)
        rows=[dict(session=t,id=str(t),labels={'eyes':y%2}) for t in (100,200,300,400,500) for y in range(4)]
        self.assertFalse(f.split(rows,550)[2])
        rows.extend(dict(session=600,id='6',labels={'eyes':y%2}) for y in range(4))
        self.assertEqual(f.split(rows,550)[2],['eyes'])

    def test_legacy_active_can_recognize_not_prompt(self):
        self.state['unified']=u=f.new()
        u['active']=dict(proof={},net={'enabled':['eyes','ahead']},promptReady=True)
        summary=dict(longs=[])
        f.training(self.state,summary,{},'learnState',0)
        self.assertEqual(summary['fusion']['net']['enabled'],['eyes','ahead'])
        self.assertFalse(summary['fusion']['notifyAhead'])
        self.assertEqual(s.available(self.state),('','',''))
        u['active'].update(policy=forecast.POLICY,promptReady=False)
        key=s.available(self.state)[1]
        self.assertTrue(key)
        self.assertFalse(s.available(self.state)[2])
        self.state['supportTrial']=key
        self.assertEqual(s.available(self.state)[2],key)
        u['active']['promptReady']=True
        self.assertNotEqual(s.available(self.state)[0],key)

    def test_prompt_responses_may_fit_but_cannot_validate(self):
        def data(session,source):
            return [dict(id=str(session),session=session,source=source+str(y),labels={'opportunity':y%2}) for y in range(4)]
        rows=data(1,'prompt:')+data(2,'prompt:')+data(3,'prompt:')
        self.assertFalse(f.split(rows,0)[2])
        rows+=data(4,'urge:')+data(4,'prompt:')
        tr,hold,keys=f.split(rows,0)
        self.assertEqual(keys,['opportunity'])
        self.assertEqual(len(tr),12)
        self.assertEqual(len(hold),4)
        self.assertTrue(all(r['session']<4 for r in tr))
        self.assertTrue(all(not r['source'].startswith('prompt:') for r in hold))

    def test_ambiguous_and_clustered_augmented_labels(self):
        def item(t):
            return dict(id=self.rid,key=uid(),stamp=t,anchor=t,active=False,
                        review='yes',proposals=['eyes'],correct=['eyes'],reason=[])
        targets=early.raw_targets({},dict(_runs=self.runs,longs=[]),[item(10000),item(10550)])
        rows,_=f.timed_rows(targets,self.lines)
        samples=f.expand_training(rows,self.lines,['onset','ahead','action'])
        self.assertEqual([r['labels']['onset'] for r in samples if r['at']==10200 and 'onset' in r['labels']],[1])
        a=dict(id=self.rid,at=14300,labels={'eyes':0,'mouth':1})
        b=dict(a,labels={'eyes':1})
        samples=f.expand_training([a,b],self.lines,['mouth','eyes'])
        self.assertEqual([r['labels'] for r in samples],[{'mouth':1}])

    def test_unverified_triggers_do_not_authorize_rollout(self):
        r=dict(hits=2,pos=2,neg=2,miss=0,fp=0,unverified=12,policy=forecast.POLICY,replayMs=120000,eligibleMs=120000)
        self.assertFalse(f.prompt_ready({'opportunity':r,'ahead':dict(r,unverified=0)}))
        self.assertTrue(f.prompt_ready({'ahead':dict(r,unverified=0)}))
        self.assertFalse(f.prompt_ready({'opportunity':dict(r,unverified=0,fp=1)}))

if __name__=='__main__':unittest.main()
