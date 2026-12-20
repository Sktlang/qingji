"""Exercise the calibrated model and encrypted source dependency handling."""
from probe import api
from learning_local import (evaluate,train_snapshot,new_state,score,decision,check_result,
                            assemble,classify,source_tag,DIM,LABELS,early_pairs)
from recording_local import WEBM
import tempfile,time,unittest,uuid,math,copy,json
from unittest.mock import patch

def row(rid,i,y,base=None):
    # Intentionally separable artificial data. No real-world accuracy claim.
    return dict(id=str(rid),session=100000*rid,key=f'{rid}:{i}',x=[(.88 if y else -.7)+.005*(i%3)]*DIM,
                y=y,base=bool(base if base is not None else not y))

def examples(n=3):
    return [row(r,i,i%2) for r in range(1,n+1) for i in range(4)]

class LearningTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.d=api.Diary(self.tmp.name)
        self.addCleanup(self.d.recordings.release)
        self.t=int(time.time()*1000)-600000
    def handle(self,name,**obj):
        return self.d.handle('learn'+name,obj)
    def add(self,n):
        rid=uuid.uuid4().hex
        t=self.t+n*65000
        with patch('recording_local.now',return_value=t):
            self.d.handle('recordStart',dict(id=rid,stamp=t,config='normal-1001',audio=False,approved=True))
        end=t+16000
        self.d.recordings.chunk(rid,0,0,t,end,WEBM+b'fixture')
        self.d.handle('recordSeal',dict(id=rid,part=0,reason='stop',end=end))
        self.d.handle('recordFinish',dict(id=rid,end=end,failed=False))
        signals=[dict(stamp=t+2000+i*3000,at=t+2150+i*3000,label='lookUp',
                  base=not bool(i%2),x=row(n,i,i%2)['x']) for i in range(4)]
        data=dict(frames=350,usable=349,sound=False,events=signals,gaps=[])
        plan=self.handle('Plan')
        task=next(j for j in plan['jobs'] if j['id']==rid)
        obj=dict(epoch=plan['epoch'],id=rid,part=0,tag=task['tag'],data=data)
        self.handle('Part',**obj)
        self.handle('Part',**obj)
        return rid,obj
    def markall(self):
        for item in self.handle('State')['queue']:
            if item['review']:continue
            y='base' not in item['reason']
            self.handle('Review',epoch=0,key=item['key'],kind='yes' if y else 'ordinary',labels=['lookUp'] if y else [])
    def test_synthetic_separable_hard_negative_learns_and_tests_future(self):
        report,model=evaluate(examples())
        self.assertEqual(report['state'],'passed')
        self.assertEqual([report['hold'],report['train'],report['test']],[1,8,4])
        self.assertEqual(report['result'],dict(pos=2,neg=2,miss=0,fp=0))
        self.assertEqual(report['previous'],dict(pos=2,neg=2,miss=2,fp=2))
        rows=examples()
        for r in rows[-4:]:r['x']=[1.35 if r['y'] else -.49]*DIM
        rep,trained=evaluate(rows)
        self.assertEqual(model,trained)
        self.assertEqual(rep['state'],'passed')
        self.assertTrue(decision(model,row(4,2,1)))
        self.assertFalse(decision(model,row(4,3,0)))
        self.assertIsNone(score(model,[-3]*DIM))
        self.assertIsNone(score(model,[]))
    def test_refuses_to_update_from_training_or_perfect_baseline(self):
        self.assertEqual(evaluate(examples(2))[0]['state'],'validation')
        self.assertIsNone(evaluate(examples(),prior_cutoff=300000)[1])
        rows=examples()
        for r in rows:r['base']=bool(r['y'])
        self.assertEqual(evaluate(rows)[0]['state'],'kept')
        for r in rows:r['y']=1
        self.assertEqual(evaluate(rows)[0]['state'],'samples')
        rows=examples()
        for r in rows[-4:]:r['y']=1-r['y']
        self.assertIsNone(evaluate(rows)[1])
    def test_unreviewed_never_used_proof_revoke_delete_and_undo(self):
        ids=[self.add(n)[0] for n in range(3)]
        initial=self.handle('Train')
        self.assertFalse(initial['models'])
        self.assertEqual(len(initial['queue']),12)
        self.assertEqual(initial['totals']['lookUp'],[0,0,0])
        self.markall()
        first=self.handle('Train')
        self.assertEqual(first['totals']['lookUp'],[6,6,3])
        self.assertEqual(first['version'],1)
        self.assertEqual(sum(bool(r['match']) for r in first['queue']),6)
        self.assertEqual(sum(bool(r['normal']) for r in first['queue']),6)
        self.assertFalse(any(r['undecided'] for r in first['queue']))
        self.assertEqual(set(first['models']),{'lookUp'})
        self.assertEqual(len(first['history']),1)
        self.assertEqual(first['reports']['lookUp']['state'],'passed')
        disk=self.d.study.statefile.read_bytes()
        for secret in (b'lookUp',b'models',ids[0].encode()):self.assertNotIn(secret,disk)
        self.assertEqual(self.handle('Train')['history'],first['history'])
        self.assertEqual(api.Diary(self.tmp.name).handle('learnState',{})['models'],first['models'])
        self.add(4);self.markall()
        second=self.handle('Train')
        self.assertEqual(second['reports']['lookUp']['state'],'kept')
        self.assertEqual(second['models'],first['models'])
        self.assertTrue(second['undo'])
        undo=self.handle('Undo')
        self.assertFalse(undo['models'])
        self.assertEqual(undo['reports']['lookUp']['state'],'rolled')
        self.assertFalse(self.handle('Train')['models'])
        self.add(5);self.markall();third=self.handle('Train')
        self.assertTrue(third['models'])
        mark=third['queue'][0]
        removed=self.handle('Review',epoch=0,key=mark['key'],kind='unclear',labels=[])
        self.assertFalse(removed['models'])
        self.assertFalse(removed['undo'])
        self.assertFalse(self.handle('Train')['models']) # require a fresh holdout
        self.add(6);self.markall()
        self.assertTrue(self.handle('Train')['models'])
        self.d.handle('recordDelete',dict(id=ids[0],confirmed=True))
        self.assertFalse(self.handle('State')['models'])
        self.assertFalse(list(self.d.study.root.glob(ids[0]+'*')))
        self.assertFalse(any(r['id']==ids[0] for r in self.handle('State')['queue']))
        self.assertFalse(self.d.read()['items'])
    def test_urge_pairs_require_live_and_uninterrupted_manual_onsets(self):
        parts=[dict(start=1000,end=4100,reason='hold'),dict(start=4200,end=8200,reason='split'),
               dict(start=8210,end=25000,reason='stop')]
        taps=[dict(stamp=t,status='urge',via='quick') for t in (1100,2400,4000,6000,6900,7990,9500)]
        taps.extend([dict(stamp=5200,status='felt',via='quick'),dict(stamp=16800,status='urge',via='replay')])
        self.assertEqual(early_pairs(taps,parts,[1280,2770,4320,7210,8650,19600]),(7,[370,310,660]))
    def test_anchors_deduplicate_and_conflicting_remaps_never_train(self):
        rid,obj=self.add(1)
        rows=sorted(self.handle('State')['queue'],key=lambda r:r['stamp'])
        first=rows[0]['stamp']
        def mark(i,kind,anchor):
            return self.handle('Review',epoch=0,key=rows[i]['key'],kind=kind,
                labels=['lookUp'] if kind=='yes' else [],anchor=anchor)
        with self.assertRaises(ValueError):mark(0,'yes',first+2200)
        with self.assertRaises(ValueError):mark(0,'skip',first)
        q=mark(0,'yes',first+95)
        self.assertEqual(q['early']['anchors'],1)
        self.assertEqual(mark(1,'yes',first+120)['totals']['lookUp'],[1,0,1])
        q=mark(1,'ordinary',first+88)
        self.assertEqual(q['totals']['lookUp'],[0,0,0])
        self.assertEqual(sum(r['review']=='conflict' for r in q['queue']),2)
        self.assertEqual(mark(1,'remove',None)['totals']['lookUp'],[1,0,1])
        self.assertEqual(mark(0,'remove',None)['early']['anchors'],0)
        self.assertEqual(mark(0,'yes',first+510)['totals']['lookUp'],[0,0,0])
    def test_cross_part_calibration_only_with_uninterrupted_media(self):
        rid='e'*32
        parts=[dict(start=1000,end=61000,reason='split',bytes=1024,part=0),
               dict(start=61005,end=73000,reason='stop',bytes=1024,part=1)]
        detail=dict(info=dict(id=rid,stamp=1000),parts=parts,cues=[],notes=[
           dict(stamp=62300,status='felt',via='quick',labels=[])])
        first=dict(stamp=60400,at=60550,label='lookUp',base=False,x=[.6]*DIM)
        def check():
            a=assemble(detail,parts[0],dict(events=[first]))
            b=assemble(detail,parts[1],{})
            state=new_state()
            state['reviews'][b[0]['key']]=dict(kind='yes',labels=['lookUp'],anchor=60400)
            return classify(a+b,state)[1]['lookUp']
        self.assertEqual(check()[0]['key'],rid+':0:60400')
        parts[0]['reason']='hold'
        self.assertFalse(check())
    def test_active_session_not_used_for_fit_or_holdout(self):
        rid,payload=self.add(1)
        part=self.d.handle('recordDetail',dict(id=rid))['parts'][0]
        e=payload['data']['events'][0]
        note=dict(stamp=e['stamp'],status='felt',via='quick',labels=['lookUp'])
        detail=dict(info=dict(id=rid,stamp=part['start'],state='active'),cues=[],notes=[note])
        queue,rows=classify(assemble(detail,part,payload['data']),new_state())
        self.assertTrue(all(r['active'] for r in queue))
        self.assertFalse(rows['lookUp'])
        detail['info']['state']='saved'
        self.assertEqual(len(classify(assemble(detail,part,payload['data']),new_state())[1]['lookUp']),1)
    def test_mixed_actions_only_explicit_negatives(self):
        rid,payload=self.add(0)
        initial=payload['data']['events'][0]
        payload['data']['events'].extend([dict(initial,label='mouth'),dict(initial,label='nod')])
        self.handle('Part',**payload)
        r=next(r for r in self.handle('State')['queue'] if r['stamp']==initial['stamp'])
        data=dict(key=r['key'],kind='yes',epoch=0,labels=['lookUp'])
        with self.assertRaises(ValueError):self.handle('Review',ordinary=['lookUp'],**data)
        with self.assertRaises(ValueError):self.handle('Review',ordinary=['mouth','mouth'],**data)
        masked=self.handle('Review',ordinary=['mouth'],**data)
        for label,total in [('lookUp',[1,0,1]),('mouth',[0,1,1]),('nod',[0,0,0])]:
            self.assertEqual(masked['totals'][label],total)
        self.assertEqual(self.handle('Review',**data)['totals']['mouth'],[0,0,0])
    def test_malformed_payloads_masks_and_reset(self):
        rid,obj=self.add(1)
        for patch in [dict(x=[float('nan')]*12),dict(x=[1]*11),dict(stamp=0),dict(at=self.t),
                      dict(x=[0]*12,media='forbidden'),dict(label='other'),dict(base=1)]:
            bad=copy.deepcopy(obj);bad['data']['events'][0].update(patch)
            with self.assertRaises(ValueError):self.handle('Part',**bad)
        for patch in [dict(epoch=3),dict(id='../x'),dict(tag='x'),dict(part=-1)]:
            with self.assertRaises(ValueError):self.handle('Part',**(obj|patch))
        self.handle('Reset',confirmed=True)
        self.assertFalse(self.handle('State')['auto'])
        self.assertFalse(self.handle('State')['queue'])
        with self.assertRaises(ValueError):self.handle('Part',**obj)
        self.assertTrue(self.d.recordings.path(rid).exists())
        self.d.handle('clear',dict(confirmed=True))
        self.assertFalse(list(self.d.study.root.glob('*')))
    def test_only_human_confirmed_votes_and_noncontradictory_sources(self):
        rid,obj=self.add(1)
        part=self.d.handle('recordDetail',dict(id=rid))['parts'][0]
        t=obj['data']['events'][0]['stamp']
        note=dict(stamp=t,id='1',labels=['lookUp'],via='replay',status='felt')
        detail=dict(info={'id':rid,'stamp':part['start']},cues=[],notes=[note,note])
        def inspect():
            q,e=classify(assemble(detail,part,obj['data']),new_state())
            return q,e['lookUp']
        self.assertEqual(len(inspect()[1]),1)
        detail['notes'].append(dict(note,status='ordinary'))
        self.assertFalse(inspect()[1])
        self.assertIn('conflict',inspect()[0][0]['reason'])
        detail['notes']=[dict(note,status='urge'),dict(note,via='quick',labels=[])]
        self.assertFalse(inspect()[1])
        detail['cues']=[dict(stamp=t,labels=['lookUp'],kind='dismissed')]
        self.assertEqual(inspect()[1][0]['y'],0)
        detail['cues'][0]['kind']='auto'
        self.assertFalse(inspect()[1])
        detail['notes']=[dict(note,status='missed')]
        self.assertEqual(inspect()[1][0]['y'],1)

if __name__=='__main__':unittest.main(verbosity=2)
