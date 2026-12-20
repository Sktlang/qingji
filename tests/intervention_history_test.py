"""Timestamps and feedback remain local and cannot be mistaken for movement."""
from types import SimpleNamespace
from unittest.mock import patch
import tempfile
import time
import unittest

from probe import api
from recording_local import RecordingError, WEBM
import support_local as s
from support_test import uid, sample_run, book
from opportunity_trial_test import archive
from anticipation_test import archive as movement_archive


class Interventions(unittest.TestCase):
    def test_quick_help_does_not_invent_a_preexisting_urge_or_a_movement(self):
        self.setup_record()
        run,line=sample_run()
        book=self.oldbook
        book['spans']=[[0,60000]]
        run.update(urges=[('tap',11300)],clicks=[11300])
        runs={self.old:run}
        s.handle(self.study,self.state,'supportReview',
                 dict(self.review,answer='useful',outcome=None),13900)
        s.annotate_runs(self.state,runs)
        self.assertFalse(s.opportunity_rows(self.state,runs,{self.old:line},[])[0])
        g,=s.report(self.state,runs,{})['groups']
        self.assertEqual((g['helped'],g['decisive'],g['counts']['useful']),(1,1,1))
        self.assertEqual((g['answeredSessions'],g['promptedTaps'],g['taps']),(1,1,0))
        for i,later in enumerate(s.FOLLOW_UP,1):
            s.handle(self.study,self.state,'supportReview',
                     dict(self.review,answer='useful',revision=i,outcome=later),13900+i)
            self.assertEqual(s.report(self.state,runs,{})['groups'],[g])
            self.assertFalse(s.opportunity_rows(self.state,runs,{self.old:line},[])[0])

    def test_personal_trial_boundary_and_no_success_from_empty_takes(self):
        state={'support':{}}
        runs={}
        for i in range(3):
            b=state['support'][i]=book()
            b['spans']=[[0,2400000]]
            runs[i]=dict(session=i,active=False,parts=[dict(start=0,end=2400000)])
            for j in range(14):
                t=12000+j*125000
                answer='useful' if j<7 else 'noUrge' if j<10 else None
                b['prompts'][j]=dict(at=t,decision=t-50,answer=answer,disturbed=j==1)
        def score():
            return s.report(state,runs,{})['groups'][0]
        g=score()
        self.assertEqual((g['helped'],g['decisive'],g['delivered'],g['disturbed']),(21,30,42,3))
        self.assertEqual(g['helpful'],.7)
        self.assertTrue(g['utilityMet'])
        self.assertEqual([s['at'] for s in g['bySession']],[2,1,0])
        b['prompts'][2]['disturbed']=True
        self.assertTrue(score()['utilityMet'])
        b['prompts'][3]['disturbed']=True
        self.assertFalse(score()['utilityMet'])
        b['prompts'][3]['disturbed']=False
        b['prompts'][0]['answer']='late'
        self.assertFalse(score()['utilityMet'])
        b['prompts'][0]['answer']='useful'
        b['prompts'][14]=dict(at=2300000,decision=2299950,answer='unsure')
        self.assertFalse(score()['utilityMet'])
        b['prompts'].pop(14)
        state['support'][0]['prompts'].update({k+20:p for k,p in b['prompts'].items()})
        b['prompts'].clear()
        g=score()
        self.assertEqual((g['sessions'],g['answeredSessions'],g['decisive']),(3,2,30))
        self.assertFalse(g['utilityMet'])
        self.assertEqual(g['status'],'collecting')

    def setup_record(self):
        self.old,self.current,self.key=uid(),uid(),uid()
        self.oldbook=book()
        self.record=dict(at=10500,decision=10450,key=self.key,revision=0,answer=None)
        self.oldbook['prompts'][self.key]=self.record
        self.state=dict(support={self.old:self.oldbook})
        self.review=dict(id=self.old,key=self.key,revision=0,answer='helped',adjusted='yes',outcome='none')
        def check(rid,stamp):
            if rid!=self.current or stamp<19000:
                raise RecordingError('Out of bounds')
        self.study=SimpleNamespace(diary=SimpleNamespace(recordings=SimpleNamespace(active=self.current,check_link=check)))

    def test_noticed_is_help_without_independent_confirmation(self):
        state=dict(support={});runs={}
        for i in range(3):
            rid=uid()
            b=state['support'][rid]=book()
            b['spans']=[[0,2400000]]
            taps=[]
            for j in range(10):
                t=30000+125000*j
                k=uid()
                b['prompts'][k]=dict(key=k,at=t,decision=t-70,answer='noticed',adjusted='yes',outcome='none')
                taps.append((uid(),t+1200))
            runs[rid]=dict(session=i,active=False,parts=[dict(start=0,end=2400000)],urges=taps)
        g,=s.report(state,runs,{})['groups']
        self.assertTrue(g['utilityMet'])
        self.assertEqual((g['helped'],g['promptedTaps'],g['taps'],g['linked']),(30,30,0,0))
        self.assertIsNone(g['tapCoverage'])
        self.assertEqual(g['status'],'check')
        for b in state['support'].values():
            for r in b['prompts'].values():
                r.update(outcome='happened',adjusted='no')
        self.assertEqual(s.report(state,runs,{})['groups'],[g])

    def test_delayed_receipt_preserves_physical_click_only(self):
        self.setup_record()
        s.handle(self.study,self.state,'supportReview',dict(self.review,respondedAt=14500),22000)
        self.assertNotIn(self.current,self.state['support'])
        self.assertEqual(self.record['updated'],22000)
        self.assertEqual(self.record['responseTimes'],[14500])
        runs={rid:dict(clicks=[]) for rid in (self.old,self.current)}
        s.annotate_runs(self.state,runs)
        self.assertEqual(runs[self.old]['clicks'],[14500])
        self.assertEqual(runs[self.current]['clicks'],[])
        s.handle(self.study,self.state,'supportReview',dict(self.review,revision=1,outcome='lighter'),30500)
        s.annotate_runs(self.state,runs)
        self.assertEqual(self.record['responseTimes'],[14500,30500])
        self.assertEqual(runs[self.current]['clicks'],[30500])
        self.assertNotIn(22000,runs[self.old]['clicks'])

    def test_later_edit_during_capture_masks_only_subsequent_mark(self):
        self.setup_record()
        run,line=sample_run()
        run.update(urges=[('before',26000),('after',32500),('later',44500)],clicks=[26000,32500,44500])
        runs={self.current:run}
        s.handle(self.study,self.state,'supportReview',self.review,31500)
        s.annotate_runs(self.state,runs)
        rows,_=s.opportunity_rows(self.state,runs,{self.current:line},[])
        self.assertEqual([r['source'] for r in rows],['urge:before','urge:later'])
        self.assertEqual(self.state['support'][self.current]['interactions'],[31500])
        self.assertEqual(s.report(self.state,runs,{})['history'],[])

    def test_invalid_or_backdated_times_rejected_before_writing(self):
        self.setup_record()
        for t in (10499,23001,None,False,14500.5):
            with self.assertRaises(ValueError):
                s.handle(self.study,self.state,'supportReview',dict(self.review,respondedAt=t),22000)
        self.assertEqual((self.record['revision'],self.record['answer']),(0,None))
        s.handle(self.study,self.state,'supportReview',dict(self.review,respondedAt=20500),22000)
        self.assertEqual(self.state['support'][self.current]['interactions'],[20500])
        with self.assertRaises(ValueError):
            s.handle(self.study,self.state,'supportReview',dict(self.review,revision=1,respondedAt=19500),22000)

    def test_legacy_edit_time_kept_after_next_review(self):
        self.setup_record()
        self.record['updated']=13500
        s.handle(self.study,self.state,'supportReview',self.review,41000)
        self.assertEqual(self.record['responseTimes'],[13500,41000])


class EncryptedGuards(unittest.TestCase):
    def setUp(self):
        directory=tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.d=api.Diary(directory.name)
        self.addCleanup(self.d.recordings.release)
        self.now=int(time.time()*1000)

    def test_seal_rejects_bad_times_and_guards_are_not_labels(self):
        d=self.d
        rid=uid()
        t=self.now-46000
        d.handle('recordStart',dict(id=rid,approved=True,stamp=t,config='normal-1001',audio=False))
        d.recordings.chunk(rid,0,0,t,t+25000,WEBM+b'encrypted-fixture')
        end=dict(id=rid,part=0,end=t+25000,reason='stop')
        for bad in ({'alerts':[t+25001]},{'alerts':[t-1]},{'notices':[t+200,t]},
                    {'replies':[t,t]},{'answer':['helped']},{'alerts':[True]},
                    {'notices':t},[],{'alerts':list(range(t,t+4097))}):
            with self.assertRaises(RecordingError):
                d.handle('recordSeal',dict(end,guards=bad))
        guards=dict(notices=[t+7000],alerts=[t+15500],replies=[t+17500])
        d.handle('recordSeal',dict(end,guards=guards))
        d.handle('recordFinish',dict(id=rid,end=end['end'],failed=False))
        detail=d.handle('recordDetail',dict(id=rid))
        self.assertEqual(detail['parts'][0]['guards'],guards)
        self.assertEqual(detail['cues'],[])
        for sentinel in (b'alerts',b'notices',b'replies',str(t+15500).encode()):
            self.assertNotIn(sentinel,d.recordings.path(rid).read_bytes())
        runs={rid:dict(parts=detail['parts'],clicks=[],active=False,session=t)}
        s.annotate_runs({},runs)
        self.assertEqual(runs[rid]['clicks'],guards['replies'])
        self.assertEqual(runs[rid]['delivered'],guards['alerts'])
        self.assertEqual(runs[rid]['notices'],guards['notices'])
        report=s.report({},runs,{})
        self.assertFalse(report['groups'] or report['history'])

    def test_clear_does_not_recreate_before_prompt_evidence_from_old_recordings(self):
        d=self.d
        rid,times=movement_archive(d,self.now-180000)
        old,marks=archive(d,self.now-120000)
        before=d.handle('learnState',{})
        self.assertEqual(before['fusion']['totals']['opportunity'],[2,2,1])
        with patch('learning_local.tick',return_value=self.now-85000):
            d.handle('learnReset',dict(confirmed=True))
        # Rebuild caches as a subsequent full local rescan would.
        plan=d.handle('learnPlan',{})
        for job in plan['jobs']:
            source=times if job['id']==rid else marks
            start=source[0]-5000
            events=[] if job['id']==old else [dict(stamp=t,at=t+200,label='eyes',base=True,x=[.1]*12) for t in source]
            flow={k:[] for k in ('face','pose','sound','classes')}
            flow['face']=[[t,512]+[10]*13 for t in range(start,start+28500,50)]
            d.handle('learnPart',dict(epoch=plan['epoch'],id=job['id'],part=0,tag=job['tag'],
                data=dict(frames=570,usable=570,sound=False,events=events,gaps=[],flow=flow)))
        replay=d.handle('learnState',{})
        self.assertEqual(replay['fusion']['totals']['opportunity'],[0,0,0])
        self.assertGreaterEqual(replay['support']['omitted']['reset'],2)
        row=next(r for r in replay['queue'] if r['id']==rid)
        labeled=d.handle('learnReview',dict(key=row['key'],epoch=plan['epoch'],kind='yes',labels=['eyes'],anchor=row['stamp']))
        self.assertEqual(labeled['fusion']['totals']['ahead'],[0,0,0])
        self.assertEqual(labeled['fusion']['totals']['eyes'],[1,0,1])
        archive(d,self.now-50000)
        self.assertEqual(d.handle('learnState',{})['fusion']['totals']['opportunity'],[2,2,1])


if __name__=='__main__':
    unittest.main()
