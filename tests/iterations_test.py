"""Use only synthetic labels and fresh temporary encrypted profiles."""
import unittest
import learning_storage_test as samples
import evolution_local as ev
import assistant_local as api

class LedgerTests(unittest.TestCase):
    def test_exact_rounds_after_restart_pruning_undo_and_delete(self):
        f=samples.LearningTests();f.setUp();self.addCleanup(f.doCleanups)
        self.assertEqual(f.handle('Train')['iterations']['rounds'],0)
        self.assertFalse(f.d.study.statefile.exists())
        ids=[]
        for n in range(3):
            ids.append(f.add(n)[0]);f.markall()
            q=f.handle('Train')['iterations']
            self.assertEqual(q['rounds'],int(n==2))
        self.assertEqual(q['promoted'],1)
        self.assertFalse(q['legacy'])
        for action in ['State','Train','Train']:
            self.assertEqual(f.handle(action)['iterations'],q)
        f.add(4);f.markall()
        result=f.handle('Train')['iterations']
        self.assertEqual(result['recent'][0]['tracks'],dict(lookUp=False))
        self.assertEqual(result['tracks']['lookUp'],dict(rounds=2,promoted=1))
        self.assertEqual((result['rounds'],result['promoted']),(2,1))
        self.assertEqual(api.Diary(f.tmp.name).handle('learnState',{})['iterations'],result)
        self.assertEqual(f.handle('Undo')['iterations'],result)
        self.assertEqual(f.handle('Train')['iterations'],result)
        f.d.handle('recordDelete',dict(id=ids[0],confirmed=True))
        clean=f.handle('State')['iterations']
        self.assertEqual((clean['rounds'],clean['recent']),(0,[]))
        self.assertTrue(clean['legacy'])
        f.handle('Reset',confirmed=True)
        self.assertFalse(f.handle('State')['iterations']['legacy'])

    def test_batch_across_tracks_not_samples(self):
        state={}
        def chart(kind,recorded=True):
            return dict(recorded=recorded,points=[dict(kind=kind,test=dict(train=8))])
        data=dict(lookUp=chart('passed'),largeFace=chart('kept'),joint=chart('passed'),
                  cough=chart('label'),nose=chart('passed',False))
        for n in range(134):
            q=ev.iterations(state,data,n,True)
        self.assertEqual((q['rounds'],q['promoted']),(134,134))
        self.assertEqual(len(q['recent']),12)
        self.assertEqual(q['recent'][0]['number'],134)
        self.assertEqual(q['tracks']['largeFace'],dict(rounds=134,promoted=0))
        self.assertEqual(set(q['tracks']),{'lookUp','largeFace','joint'})
        self.assertTrue(q['legacy'])
        for k in ['rolled','revoked','label','now']:
            self.assertEqual(ev.iterations(state,{'lookUp':chart(k)},0)['rounds'],134)

    def test_older_build_never_fabricates_count(self):
        self.assertTrue(ev.has_earlier_evaluations(dict(dual=dict(version=1))))
        self.assertTrue(ev.has_earlier_evaluations(dict(cutoffs={'nose':1})))
        self.assertFalse(ev.has_earlier_evaluations(dict(version=0)))
        self.assertTrue(ev.iterations({}, {}, 0, True)['legacy'])

if __name__=='__main__':unittest.main()
