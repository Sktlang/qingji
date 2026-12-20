"""Isolated tests for the private progress snapshots and their honest denominators."""
import json,unittest,random
import learning_storage_test as samples
import dual_test as av
import learning_local as ll
import evolution_local as ev

class Curve(unittest.TestCase):
    def prepare(self,f):
        f.setUp();self.addCleanup(f.doCleanups)
        return f

    def test_real_snapshots_only_and_no_stale_metrics(self):
        f=self.prepare(samples.LearningTests())
        first=f.handle('State')
        self.assertFalse(f.d.study.statefile.exists())
        self.assertEqual(len(first['evolution']),14)
        self.assertEqual(first['journey'][0]['kind'],'now')
        self.assertEqual(first['evolution']['eyes']['fit'],[0,0,0])
        ids=[]
        for i in range(3):
            ids.append(f.add(i)[0]);f.markall()
            check=f.handle('State')['evolution']['lookUp']
            self.assertEqual(check['ready'],i==2)
            self.assertEqual(check['hold'],[2,2,1] if i==2 else [0,0,0])
        self.assertEqual(len(f.handle('State')['journey']),12)
        first=f.handle('Train')
        h=first['evolution']['lookUp']
        self.assertEqual(h['points'][-1]['kind'],'passed')
        self.assertEqual(h['points'][-1]['test']['result'],dict(pos=2,neg=2,miss=0,fp=0))
        self.assertFalse(h['points'][-1]['compared'])
        self.assertEqual(h['hold'],[0,0,0])
        self.assertTrue(h['fresh'])
        self.assertEqual(first['journey'][-1]['models'],1)
        blob=f.d.study.statefile.read_bytes()
        for op in ('Train','State','Train'):
            self.assertEqual(f.handle(op)['journey'],first['journey'])
        self.assertEqual(blob,f.d.study.statefile.read_bytes())
        f.add(3);f.markall()
        interim=f.handle('State')
        self.assertEqual(len([p for p in interim['evolution']['lookUp']['points'] if 'test' in p]),1)
        kept=f.handle('Train')
        self.assertEqual(kept['journey'][-1]['kind'],'kept')
        self.assertEqual(kept['evolution']['lookUp']['points'][-1]['compared'],True)
        self.assertEqual(kept['journey'][-1]['version'],1)
        undo=f.handle('Undo')
        self.assertEqual(undo['journey'][-1]['kind'],'rolled')
        self.assertEqual(undo['journey'][-1]['models'],0)
        self.assertEqual(undo['journey'][-1]['version'],2)
        self.assertFalse(undo['evolution']['lookUp']['ready'])
        self.assertEqual(len([p for p in undo['evolution']['lookUp']['points'] if 'test' in p]),2)
        for secret in ids+['"key"','"x"','"sig"','"session"','"id"','"proof"','"stamp"']:
            self.assertNotIn(secret,json.dumps([undo['journey'],undo['evolution']]))
        f.d.handle('recordDelete',dict(id=ids[0],confirmed=True))
        state=f.handle('State')
        self.assertNotIn('timeline',f.d.study.profile())
        self.assertNotIn('overview',f.d.study.profile())
        self.assertEqual(len(state['journey']),1)
        self.assertEqual(state['journey'][0]['kind'],'now')
        self.assertEqual(state['journey'][0]['counts'],[6,6,1])
        f.handle('Reset',confirmed=True)
        self.assertEqual(f.handle('State')['journey'][0]['counts'],[0,0,0])

    def test_legacy_profile_and_correction_revoke(self):
        f=self.prepare(samples.LearningTests())
        for i in range(3):f.add(i);f.markall()
        q=f.handle('Train')
        study=f.d.study
        s=study.profile();del s['overview'],s['timeline']
        study.store(study.statefile,s)
        blob=study.statefile.read_bytes()
        old=f.handle('State')
        self.assertEqual(blob,study.statefile.read_bytes())
        self.assertEqual(old['journey'][0]['models'],1)
        self.assertEqual(old['evolution']['lookUp']['points'][0]['kind'],'now')
        self.assertNotIn('test',old['evolution']['lookUp']['points'][0])
        q=f.handle('Review',key=q['queue'][0]['key'],epoch=0,labels=[],kind='unclear')
        self.assertEqual(q['journey'][-1]['kind'],'revoked')
        self.assertEqual(q['journey'][-1]['models'],0)
        self.assertFalse(q['evolution']['lookUp']['ready'])

    def test_long_validation_and_rollback(self):
        f=self.prepare(av.AV())
        ids=[f.recording(i,add_voice=False,bulk=True) for i in range(3)]
        for r in f.check()['longs']:
            e=r['items'][0]
            f.check('dualReview',key=e['key'],label='ordinary' if e['base']=='possible' else 'possible',together='unsure',epoch=0)
        q=f.check('learnTrain')
        self.assertEqual((q['journey'][-1]['longVersion'],q['journey'][-1]['version']),(1,0))
        self.assertEqual(q['evolution']['largeFace']['points'][-1]['kind'],'passed')
        self.assertEqual(q['evolution']['largeFace']['points'][-1]['test']['hold'],1)
        self.assertEqual(len(q['evolution']['eyes']['points']),1)
        u=f.check('dualUndo')
        self.assertEqual(u['journey'][-1]['kind'],'rolled')
        self.assertEqual(u['journey'][-1]['longVersion'],2)
        self.assertEqual(u['evolution']['largeFace']['points'][-1]['kind'],'rolled')
        f.check('recordDelete',id=ids[0],confirmed=True)
        self.assertNotIn('timeline',f.d.study.profile()['dual'])
        self.assertNotIn('overview',f.d.study.profile())

    def test_no_crossing_or_reuse_even_with_same_instant(self):
        rng=random.Random(53)
        for _ in range(400):
            rows=[]
            for i in range(rng.randint(1,10)):
                rows.extend(samples.row(i,j,rng.randrange(2)) for j in range(rng.randint(1,12)))
            cutoff=rng.randrange(-1,6)*100000
            rng.shuffle(rows)
            fit,test=ev.partition(rows,cutoff)
            self.assertEqual(len(fit)+len(test),len(rows))
            self.assertTrue(not test or min(r['session'] for r in test)>max([cutoff]+[r['session'] for r in fit]))
            possible=[]
            for stamp in sorted(set(r['session'] for r in rows)):
                older=ev.count([r for r in rows if r['session']<stamp])
                newer=ev.count([r for r in rows if r['session']>=stamp])
                if stamp>cutoff and older[2]>=2 and min(older[:2])>=4 and min(newer[:2])>=2:possible.append(stamp)
            self.assertEqual(bool(possible),min(ev.count(test)[:2])>=2)
            if possible:self.assertEqual(min(r['session'] for r in test),max(possible))
        rows=samples.examples()
        for r in rows[-4:]:r['session']=rows[4]['session']
        self.assertEqual(ev.partition(rows)[1],[])
        self.assertEqual(ll.evaluate(rows)[0]['state'],'validation')

    def test_bounded_curve_protects_rare_decisions(self):
        chart=[]
        for i in range(700):
            chart=ev.compact(chart+[dict(kind='label' if i%80 else 'passed',i=i)])
        self.assertEqual(len(chart),96)
        self.assertEqual([p['i'] for p in chart if p['kind']=='passed'],list(range(0,700,80)))
        self.assertEqual(chart[-1]['i'],699)
        s=ll.new_state()
        rows=[samples.row(1,i,i%2) for i in range(1700)]
        g=ev.progress(s,{'lookUp':rows},ev.before_round(s),'learnState',10,False)['lookUp']
        self.assertTrue(g['limited'])
        self.assertEqual(g['points'][0]['counts'],[850,850,1])
        self.assertEqual(g['fit'],[800,800,1])

if __name__=='__main__':unittest.main()
