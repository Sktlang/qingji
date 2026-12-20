"""Only synthetic time series and temporary encrypted archives. No devices."""
import copy, json, random, threading, time, unittest, uuid
from bisect import bisect_right
from unittest.mock import patch
import learning_storage_test as storage
import fusion_local as f
import dual_local as dual
from recording_local import WEBM

class Archive(unittest.TestCase):
    def setUp(self):
        self.a=storage.LearningTests()
        self.a.setUp()
        self.addCleanup(self.a.doCleanups)
        self.d=self.a.d
    def build(self):
        for j in range(1,4):
            rid,obj=self.a.add(j)
            data=obj['data']
            flow={k:[] for k in f.FLOW}
            for i,e in enumerate(data['events']):
                for offset in range(-2300,1,100):
                    t=e['at']+offset
                    if t<self.a.t+j*65000:continue
                    flow['face'].append([t,512]+[512*(i%2)]*13)
            data['flow']=flow
            self.a.handle('Part',**obj)
        self.a.markall()
        self.assertEqual(self.a.handle('State')['fusion']['ready'],['lookUp','action'])
        return rid
    def test_compact_cache_eviction_and_rewrite(self):
        rid=self.build()
        s=self.d.study
        before=self.a.handle('State')
        with patch.object(s,'load',wraps=s.load) as read:
            again=self.a.handle('State')
            self.assertEqual(before['fusion'],again['fusion'])
            self.assertTrue(all(a.args[0]==s.statefile for a in read.call_args_list))
        path=s.path(rid,0)
        self.assertIn(path,s.cached)
        payload=s.load(path)
        payload['data']['flow']['face'].clear()
        s.store(path,payload)
        self.assertNotIn(path,s.cached)
        self.assertEqual(self.a.handle('State')['fusion']['n'],20)
        self.d.handle('recordDelete',dict(id=rid,confirmed=True))
        self.assertNotIn(path,s.cached)
        self.d.handle('learnReset',dict(confirmed=True))
        self.assertFalse(s.cached)
        self.assertEqual(s.cached_bytes,0)
    def test_fit_does_not_hold_diary_lock_and_rechecks_labels(self):
        self.build()
        self.assertEqual(self.a.handle('State')['fusion']['n'],30)
        original=f.fit
        entered,release=threading.Event(),threading.Event()
        def slow(rows,keys):
            entered.set()
            if not release.wait(7):raise TimeoutError('fit held recording lock')
            return original(rows,keys)
        from concurrent.futures import ThreadPoolExecutor
        with patch.object(f,'fit',side_effect=slow),ThreadPoolExecutor(2) as pool:
            work=pool.submit(self.d.handle,'fusionTrain',{})
            try:
                self.assertTrue(entered.wait(4))
                q=pool.submit(self.a.handle,'State').result(timeout=2)
                first=q['queue'][0]
                # A change to an otherwise still-eligible sample must not
                # overwrite a newer manual decision after the fit finishes.
                self.a.handle('Review',epoch=0,key=first['key'],kind='remove',labels=[])
            finally:release.set()
            q=work.result(timeout=7)
            self.assertEqual(q['fusion']['n'],27)
            self.assertEqual(q['fusion']['rounds'],0)
            self.assertIsNone(q['fusion']['net'])
        self.a.markall()
        q=self.d.handle('fusionTrain',{})
        self.assertEqual(q['fusion']['rounds'],1)
        self.assertEqual(q['fusion']['promoted'],1)
        self.assertEqual(self.d.handle('fusionTrain',{})['fusion']['rounds'],1)
    def test_recheck_when_labels_still_eligible(self):
        self.build()
        old=f.fit
        def toggle(*args):
            self.d.handle('learnPrefs',dict(auto=False,minutes=5,use=False))
            return old(*args)
        with patch.object(f,'fit',side_effect=toggle):
            q=self.d.handle('fusionTrain',{})
        self.assertFalse(q['use'])
        self.assertEqual(q['fusion']['rounds'],0)
        self.assertTrue(q['fusion']['ready'])
    def test_compaction_matches_reference_with_gaps(self):
        rng=random.Random(527)
        parts=[];streams={};merged={k:[] for k in f.FLOW}
        for i in range(25):
            p=dict(part=i,start=1000+i*510,end=1500+i*510,reason='split')
            parts.append(p)
            d=streams[i]={'flow':{k:[] for k in f.FLOW}}
            for k,(n,_) in f.FLOW.items():
                if rng.random()<.3:continue
                for t in range(p['start'],p['end'],rng.randint(25,110)):
                    row=[t] if rng.random()<.25 else [t,512]+[rng.randint(-1500,1500) for _ in range(n-1)]
                    d['flow'][k].append(row);merged[k].append(row)
        tm=f.Timeline(parts,streams)
        for t in range(1000,parts[-1]['end']+1,23):
            expect=[]
            for tick in range(t-2300,t+1,100):
                for k,(n,life) in f.FLOW.items():
                    rows=merged[k];i=bisect_right(rows,[tick,9999])-1
                    expect.extend([v/512 for v in rows[i][1:]] if i>=0 and tick-rows[i][0]<=life and len(rows[i])>1 else [0.]*n)
            self.assertEqual(tm.prefix(t),expect)
        rows=[[j,1.,.5,.3,1.,.2,.3] if j%500 else [j] for j in range(1000,15500,40)]
        packed=dual.Focus(rows)
        self.assertEqual(list(packed.between(4000,9060)),[x for x in rows if 4000<=x[0]<=9060])
    def test_legacy_upgrade_preserves_marked_onsets(self):
        rid,obj=self.a.add(1)
        self.a.markall()
        old=self.a.handle('State')
        self.assertEqual((old['oldParts'],old['fusion']['n']),(1,0))
        self.assertEqual(len(self.a.handle('Plan',upgrade=True)['jobs']),1)
        flow={k:[] for k in f.FLOW}
        flow['face']=[[e['at'],512]+[10]*13 for e in obj['data']['events']]
        obj['data'].update(events=[],flow=flow)
        self.a.handle('Part',**obj)
        new=self.a.handle('State')
        self.assertEqual([r['key'] for r in old['queue']],[r['key'] for r in new['queue']])
        self.assertEqual(new['fusion']['totals']['lookUp'],[2,2,1])
        self.assertEqual((new['oldParts'],new['fusion']['rounds']),(0,0))
    def test_capacity_uses_eviction_not_unbounded_memory(self):
        s=self.d.study;s.cache_limit=9000
        self.build()
        self.assertLessEqual(s.cached_bytes,s.cache_limit)
        self.assertLess(len(s.cached),3)
        self.assertEqual(self.a.handle('State')['fusion']['n'],30)

if __name__=='__main__':unittest.main()
