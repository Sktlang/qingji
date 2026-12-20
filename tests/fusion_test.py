"""Unified network invariants on entirely synthetic measurement sequences."""
import json,os,subprocess,time,unittest,copy,threading
from probe import ROOT
from unittest.mock import patch
import fusion_local as f
import review_service_test as reviews
import dual_test as clips
import dual_local

def series(n=3):
    rows=[]
    for k in range(n):
        for i in range(4):
            a=i//2;v=i%2
            # A visual target depends on the combination of modalities. The
            # other output depends on audio only, with a separate target mask.
            q=([1.,float(v)] + [0.]*12+[1.,.5,.5,.5]+[1.,float(a)]+[0.]*4+[1.]+[0.]*6)
            assert len(q)==f.DIM
            rows.append(dict(id=str(k),session=(k+1)*5000,at=1000*i+5000*(k+1),x=q*f.TICKS,
                labels={'mouth':a^v,'shriek':a,'joint':v},
                base={'mouth':bool(not(a^v)),'shriek':not a,'joint':not v}))
    return rows
def fixture():
    a=series()
    items=[];timelines={};examples={'mouth':[]}
    for k in range(3):
        rows=a[k*4:k*4+4];rid=str(k)
        class Holder:
            def __init__(self,rs):self.rs={r['at']:r['x'] for r in rs}
            def prefix(self,t):return self.rs[t]
        timelines[rid]=Holder(rows)
        for r in rows:
            examples['mouth'].append(dict(id=rid,at=r['at'],session=r['session'],y=r['labels']['mouth'],base=r['base']['mouth']))
            e=dict(kind='shriek',at=r['at'],human='possible' if r['labels']['shriek'] else 'ordinary',
                   base='possible' if r['base']['shriek'] else 'ordinary',together='yes' if r['labels']['joint'] else 'no',
                   viewLocal='possible' if r['base']['joint'] else 'unsure')
            items.append(dict(active=False,id=rid,session=r['session'],items=[e]))
    return {'longs':items,'_timelines':timelines},examples

class Streaming(unittest.TestCase):
    def test_time_masks_limits_and_alignment(self):
        flow={k:[] for k in f.FLOW}
        p=[dict(start=10,end=3010,part=0,reason='split'),dict(start=3050,end=5010,part=1,reason='stop')]
        flow['face']=[[2890,512]+[512]*13,[2901,512]+[6]*13,[3000]]
        flow['sound']=[[2900,512]+[1]*5]
        f.verify(dict(flow=flow,sound=True),p[0])
        by={0:{'flow':flow},1:{'flow':{k:[] for k in f.FLOW}}}
        t=f.Timeline(p,by)
        self.assertEqual(t.prefix(2900)[-30],1.)
        self.assertTrue(f.observed(t.prefix(2900),'joint'))
        self.assertFalse(f.observed(t.prefix(2900),'cough'))
        self.assertFalse(f.observed(t.prefix(3000),'eyes'))
        self.assertFalse(f.observed(t.prefix(3060),'shriek'))
        self.assertTrue(any(t.prefix(3060)))
        self.assertIsNone(t.prefix(9));self.assertIsNone(t.prefix(5011))
        p[0]['reason']='away'
        self.assertFalse(any(f.Timeline(p,by).prefix(3060)))
        for row in [[3001,1],[3100],[2900],[3000],[3002,512]+[9999]*13,[3005,512]+[True]*13]:
            a=copy.deepcopy(flow);a['face'].append(row)
            with self.assertRaises(ValueError):f.verify({'flow':a,'sound':True},p[0])
    def test_common_split_and_no_reuse(self):
        rows=series()
        a,b,k=f.split(rows,0)
        self.assertEqual(len(a),8);self.assertEqual(len(b),4)
        self.assertEqual(set(k),{'mouth','shriek','joint'})
        self.assertFalse(set(r['id'] for r in a)&set(r['id'] for r in b))
        self.assertLess(max(r['session'] for r in a),min(r['session'] for r in b))
        self.assertFalse(f.split(rows,15000)[2])
        self.assertFalse(f.split(rows,0,['nose'])[2])
        rows[-1]['labels'].pop('shriek')
        self.assertFalse(f.split(rows,0,['shriek'])[2])
        self.assertNotIn('shriek',f.split(rows,0)[2])
    def test_one_model_multi_target_and_javascript_parity(self):
        rows=series();a,b,k=f.split(rows,0)
        net,loss=f.fit(a,k)
        self.assertLess(loss[-1],loss[0])
        self.assertEqual(len(net['kernel']),3*f.DIM)
        q=f.quality(net,b,k)
        self.assertEqual(f.aggregate(q),dict(miss=0,fp=0,pos=6,neg=6))
        packed=[r['x'] for r in b]+[[0.]*744,[33.]*744]
        js="""import {predict} from './app/flow.mjs';
        import {readFileSync} from 'node:fs';
        const [net,win]=JSON.parse(readFileSync(0,'utf8'));
        console.log(JSON.stringify(win.map(x=>predict(net,x))))"""
        out=json.loads(subprocess.check_output(['node','--input-type=module','-e',js],
            input=json.dumps([net,packed]).encode(),cwd=ROOT))
        for r,g in zip(f.predict(net,packed),out):
            self.assertEqual(set(r),set(g))
            for key,value in r.items():self.assertAlmostEqual(value,g[key],12)
        self.assertEqual(out[-2:],[{},{}])
        self.assertGreater(abs(out[0]['mouth']-out[2]['mouth']),.7)
        unkn=copy.deepcopy(a)
        for r in unkn:r['labels']['nose']=1
        self.assertEqual(net,f.fit(unkn,k)[0])
    def test_active_proof_history_and_undo(self):
        state={'use':True}
        def run(action='fusionTrain',alter=False):
            summary,examples=fixture()
            if alter:examples['mouth'][0]['y']=1
            changed=f.training(state,summary,examples,action,12000+len(state.get('unified',{}).get('history',[])))
            self.assertNotIn('_timelines',summary)
            return summary['fusion'],changed
        first,changed=run()
        self.assertTrue(changed);self.assertEqual(first['rounds'],1)
        self.assertEqual(first['promoted'],1)
        self.assertEqual(first['n'],12)
        self.assertEqual(first['counts'],[18,18,3])
        self.assertEqual(first['paired'],12)
        self.assertEqual(first['journal'][0]['train'],8)
        self.assertEqual(len(first['net']['enabled']),3)
        self.assertFalse(run()[1])
        saved=copy.deepcopy(state)
        state['use']=False;self.assertIsNone(run('learnState')[0]['net']);state['use']=True
        rolled,_=run('fusionUndo')
        self.assertEqual(rolled['version'],2);self.assertEqual(rolled['rounds'],1)
        self.assertFalse(rolled['net']);self.assertFalse(rolled['undo'])
        state=saved
        revoked,changed=run('learnState',True)
        self.assertTrue(changed);self.assertFalse(revoked['net']);self.assertFalse(revoked['undo'])
        self.assertEqual(revoked['history'][-1]['kind'],'revoked')
    def test_reject_leakage_ambiguity_or_degradation(self):
        s,e=fixture()
        e['mouth'].append(dict(e['mouth'][0],y=1))
        s['longs'][-1]['active']=True
        s['longs'][1]['items'][0]['human']='unsure'
        sample=f.collect(e,s['longs'],s['_timelines'])
        self.assertNotIn('mouth',sample[0]['labels'])
        self.assertNotIn('shriek',sample[1]['labels'])
        self.assertNotIn('joint',sample[-1]['labels'])
        a=dict(pos=4,neg=4,miss=1,fp=0);b=dict(a,miss=0,fp=1);best=dict(a,miss=0)
        self.assertFalse(f.approve({'x':best,'y':b},{'x':a,'y':a},{'x':a,'y':a}))
        self.assertFalse(f.approve({'x':best},{'x':best},{'x':a}))
        self.assertTrue(f.approve({'x':best},{'x':a},{'x':a}))
    def test_concurrent_recheck_and_track_discard(self):
        case=reviews.Review();case.setUp();self.addCleanup(case.doCleanups)
        c=case.f;rid=c.recording(add_voice=False)
        e=c.check()['longs'][0]['items'][0]
        self.assertEqual(len(c.check('learnTrack',id=rid)['marks']),1)
        local,remote=threading.Event(),threading.Event()
        original=f.judge
        def judge(*a):
            local.set();self.assertTrue(remote.wait(3));return original(*a)
        def send(*a):
            remote.set();self.assertTrue(local.wait(3));return clips.packet(motion='none')
        c.cloud.transmit=send
        with patch.object(f,'judge',side_effect=judge):
            self.assertEqual(case.send(e)['status'],'discarded')
        self.assertTrue(local.is_set() and remote.is_set())
        self.assertEqual(c.check('learnTrack',id=rid)['marks'],[])
        self.assertFalse(c.check()['longs'])
    def test_rapid_event_on_boundary_single_copy_only(self):
        parts=[dict(part=0,start=0,end=2000,reason='split'),dict(part=1,start=2000,end=5500,reason='stop')]
        e=dict(burst=True,kind='largeFace',motion='head',start=1900,at=2120,x=[1.0]*12)
        src=dict(info=dict(id='a'*32,audio=False,stamp=0),parts=parts,avLive=[dict(e,start=1930,verdict='possible',version=1)])
        cache={i:dict(events=[],sound=False,bursts=[e] if i else []) for i in (0,1)}
        out=dual_local.assemble(src,cache)
        self.assertEqual(len(out),1)
        self.assertTrue(out[0]['items'][0]['replayed'])
        self.assertEqual(out[0]['items'][0]['motion'],'head')
        self.assertEqual(out[0]['start'],1930)
        parts[0]['reason']='away'
        self.assertFalse(dual_local.assemble(src,cache))

if __name__=='__main__':unittest.main()
