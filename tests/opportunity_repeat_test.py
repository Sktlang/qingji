"""Independent replay never relies on a subsequent action or disables alerts."""
import tempfile
import time
import unittest
from unittest.mock import patch

from opportunity_trial_test import Diary, archive, uid, f, forecast, support
from support_test import book


class Repeat(unittest.TestCase):
    def setUp(self):
        folder=tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.d=Diary(folder.name)
        self.addCleanup(self.d.recordings.release)
        self.start=int(time.time()*1000)-1500000

    def add(self,n,**kwargs):
        return archive(self.d,self.start+50000*n,**kwargs)[0]

    def check(self):
        return self.d.handle('learnExperiment',dict(target='opportunity'))

    def test_no_decision_with_sparse_independent_marks(self):
        self.assertEqual(self.check()['status'],'training')
        self.add(0)
        self.assertEqual(self.check()['fit'],[2,2,1])
        self.add(1)
        self.assertEqual(self.check()['status'],'testing')
        self.add(2)
        original=self.d.study.statefile.read_bytes()
        first=self.check()
        self.assertEqual(first['status'],'collecting')
        self.assertEqual(first['fit'],[4,4,2])
        self.assertEqual(first['test'],[2,2,1])
        self.assertEqual((first['result']['hits'],first['result']['fp'],first['result']['medianMs']),(2,0,1100))
        self.assertEqual(first,self.check())
        self.assertEqual(original,self.d.study.statefile.read_bytes())
        self.assertFalse(self.d.study.profile().get('unified',{}).get('active'))

    def test_fixed_prefix_repeats_on_later_sessions_without_events(self):
        first={self.add(n) for n in (1,0)}
        for n in range(11,1,-1):
            self.add(n)
        observed=[]
        def save_fit(rows,outputs):
            observed.append({r['id'] for r in rows})
            return original(rows,outputs)
        original=f.fit
        with patch.object(f,'fit',side_effect=save_fit):
            r=self.check()
        self.assertEqual(observed,[first])
        self.assertEqual(r['status'],'repeated')
        self.assertEqual(r['test'],[20,20,10])
        self.assertEqual((r['balanced'],r['better']),(10,10))
        self.assertEqual(r['outputs'],['opportunity'])
        self.assertEqual(r['result']['hits'],20)
        self.assertTrue(all(s['hits']==2 and s['fp']==0 for s in r['sessions']))

    def test_a_held_out_session_cannot_choose_an_easier_cut(self):
        self.add(0);self.add(1)
        for i in range(2,12):self.add(i,reverse=True)
        r=self.check()
        self.assertEqual((r['status'],r['result']['hits'],r['result']['fp']),('below',0,20))
        self.assertEqual((r['balanced'],r['better']),(10,0))

    def test_explicit_exposure_excludes_session_even_when_no_delivery(self):
        self.add(0);self.add(1);self.add(2)
        exposed=self.add(3,reverse=True)
        other=self.add(4,extra=True,mark=False)
        state=self.d.study.profile()
        state['support'][exposed].update(dict(model=book()['model'],trial=True,version=1))
        self.d.study.store(self.d.study.statefile,state)
        r=self.check()
        self.assertEqual(r['test'],[2,2,1])
        self.assertEqual((r['replaySessions'],r['skippedExposed']),(2,1))
        self.assertGreaterEqual(r['result']['unverified'],3)
        self.assertEqual(r['sessions'][1]['pos'],0)
        self.assertNotIn(other,str(r))

    def test_pending_later_cache_blocks_complete_evidence(self):
        for i in range(3):self.add(i)
        last=self.add(3)
        self.d.study.cached.clear()
        self.d.study.path(last,0).unlink()
        r=self.check()
        self.assertEqual(r['status'],'incomplete')
        self.assertEqual(r['incomplete'],1)
        self.assertEqual(r['result']['hits'],2)

    def test_all_thresholds_and_no_single_session_win(self):
        total=dict(pos=20,neg=20,hits=14,fp=2)
        rows=[dict(pos=5,neg=5,hits=4,fp=0)]*3
        self.assertEqual(forecast.repeatability(total,rows)['status'],'repeated')
        self.assertEqual(forecast.repeatability(total,rows[:2])['status'],'collecting')
        self.assertEqual(forecast.repeatability(dict(total,pos=19),rows)['status'],'collecting')
        self.assertEqual(forecast.repeatability(dict(total,hits=13),rows)['status'],'below')
        self.assertEqual(forecast.repeatability(dict(total,fp=3),rows)['status'],'below')
        self.assertEqual(forecast.repeatability(total,rows[:2]+[dict(rows[0],fp=4)])['status'],'below')


if __name__=='__main__':unittest.main()
