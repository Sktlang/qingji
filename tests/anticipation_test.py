"""End-to-end offline checks of pre-event windows, true time labels, learning
and isolated validation. Sources are generated channels and solid JPEGs.
"""
import copy, json, threading, unittest, uuid, time, subprocess
from probe import ROOT
import dual_test
from unittest.mock import patch
from recording_local import WEBM
import anticipation_local as pre
import fusion_local as f
import review_service as service
import dual_local as dual

# Chosen before fitting. Only the precursor channels change before t=0.
# The historical long precursor is retained as an out-of-window regression.
LEAD_MS=1450
EARLY_MS=3300

def packet(**obj):
    return dict(status='completed',output=[dict(type='message',content=[dict(type='output_text',
        text=json.dumps(obj))])])

def offsets(lo,hi,n=32):
    return [int((hi-lo)*(i+.5)/n) for i in range(n)]

def archive(d,start,webm=None,control=True,only=False,*,lead_ms=LEAD_MS,first_ms=5000):
    rid=uuid.uuid4().hex
    duration=29000;end=start+duration
    with patch('recording_local.now',return_value=start):
        d.handle('recordStart',dict(id=rid,approved=True,stamp=start,config='normal-1011' if webm else 'normal-1001',audio=bool(webm)))
    d.recordings.chunk(rid,0,0,start,end,webm or WEBM+b'fixture')
    d.handle('recordSeal',dict(id=rid,part=0,end=end,reason='stop'))
    d.handle('recordFinish',dict(id=rid,end=end,failed=False))
    events=[];flow={k:[] for k in f.FLOW}
    for i in range(4):
        at=start+first_ms+6400*i
        events.append(dict(stamp=at,at=at+200,label='eyes',base=not bool(i%2),x=[.1]*12))
    for t in range(start,end,50):
        row=[0]*13
        for i,e in enumerate(events):
            delta=t-e['stamp']
            if i%2 or not control:
                if -lead_ms<=delta<0:
                    row[0]=290+(((delta+lead_ms)//50)%5)*23
                    row[1]=310
                if 0<=delta<=450:
                    row[3]=510;row[4]=440;row[5]=370
        flow['face'].append([t,512]+row)
    task=next(j for j in d.handle('learnPlan',{})['jobs'] if j['id']==rid)
    d.handle('learnPart',dict(epoch=d.study.profile()['epoch'],id=rid,part=0,tag=task['tag'],data=dict(
        frames=580,usable=580,sound=bool(webm),events=events,gaps=[],flow=flow)))
    return rid,[e['stamp'] for e in events]

class Anticipation(unittest.TestCase):
    def setUp(self):
        a=self.a=dual_test.AV();a.setUp()
        self.addCleanup(a.doCleanups);self.d=a.d;self.cloud=a.cloud
        self.permit=self.cloud.toggle(dict(enable=True,approved=True,extended=True,context=True,service=dual_test.review_fixture()))['permit']
        self.img=dual_test.jpeg()
        self.stamp=a.t
    def read(self):return self.a.check()
    def add(self,i=0,manual=False,*,lead_ms=LEAD_MS):
        rid,stamps=archive(self.d,self.stamp+i*50000,lead_ms=lead_ms)
        rows=sorted([r for r in self.read()['queue'] if r['id']==rid],key=lambda r:r['stamp'])
        if manual:
            for i,(q,t) in enumerate(zip(rows,stamps)):
                self.a.check('learnReview',key=q['key'],kind='yes' if i%2 else 'ordinary',labels=['eyes'] if i%2 else [],anchor=t,epoch=0)
        return rid,rows
    def request(self,row):
        return dict(key=row['key'],epoch=0,retry=False,permit=self.permit,images=[self.img]*2,offsets=offsets(row['lo'],row['hi']))
    def save(self):
        for j in self.read()['leadJobs']:
            self.assertLessEqual(j['hi'],j['anchor']-500)
            self.assertGreaterEqual(j['lo'],j['anchor']-4000)
            self.a.check('leadSave',key=j['key'],image=self.img,offsets=offsets(j['lo'],j['hi'],16),epoch=0)
            raw=pre.path(self.d.study,j['key']).read_bytes()
            self.assertNotIn(self.img[30:100].encode(),raw)
    def send(self,rid):
        rows=sorted([r for r in self.read()['shortCloud'] if r['id']==rid],key=lambda r:r['start'])
        self.assertEqual(len(rows),4)
        for i,row in enumerate(rows):
            req=self.request(row)
            def mock(host,path,key,body):
                self.assertEqual((host,path,key,body['model']),(dual_test.TEST_HOST,'/v1/responses',dual_test.review_fixture()['key'],dual_test.TEST_MODEL))
                blob=json.dumps(body,ensure_ascii=False)
                self.assertNotIn(key,blob)
                self.assertNotIn(rid,blob)
                self.assertNotIn(str(self.a.t),blob)
                self.assertNotIn('input_audio',blob)
                self.assertIn('onset',blob)
                self.assertEqual(len(body['input'][0]['content']),3)
                return packet(verdict='possible',motion='eyes',evidence='abrupt',onset=15,endFrame=20) if i%2 else packet(
                    verdict='ordinary',motion='none',evidence='pose',onset=0,endFrame=0)
            self.cloud.transmit=mock
            answer=self.cloud.send(req)
            self.assertEqual(answer['status'],'done' if i%2 else 'discarded')
            if i%2:
                self.assertEqual(answer['anchor'],row['lo']+req['offsets'][14])
                self.assertEqual(answer['duration'],req['offsets'][19]-req['offsets'][14])
            else:self.assertNotIn('anchor',answer)
            with self.assertRaises(ValueError):self.cloud.send(req)
    def test_weak_local_fit_pre_images_comparison_and_purge(self):
        rid,rows=self.add()
        self.send(rid)
        q=self.read()
        self.assertEqual(q['lead']['timed'],2)
        self.assertEqual(q['discarded'],2)
        self.assertEqual({r['key'] for r in q['queue']},{r['key'] for r in rows[1::2]})
        self.assertEqual(len(q['shortCloud']),2)
        self.assertEqual(q['fusion']['weak']['ahead'],[2,2,1])
        self.assertEqual(q['fusion']['n'],0)
        self.save()
        q=self.read()
        self.assertEqual(q['lead']['photos'],4)
        self.assertEqual(len(q['comparisons']),1)
        key=q['comparisons'][0]['key']
        def compare(host,path,secret,body):
            content=body['input'][0]['content']
            self.assertEqual(len(content),4)
            self.assertIn('cues',content[0]['text'])
            self.assertNotIn(rid,str(body));self.assertNotIn('input_audio',str(body))
            return packet(cues=['eyes','gaze'])
        self.cloud.transmit=compare
        got=self.cloud.patterns(dict(epoch=0,key=key,permit=self.permit,retry=False))
        self.assertEqual(got,dict(status='done',cues=['eyes','gaze']))
        q=self.a.check('fusionTrain')
        self.assertEqual(q['lead']['cues'],{'eyes':1,'gaze':1})
        self.assertTrue({'eyes','ahead','onset','action'}<=set(q['fusion']['shadow']['keys']))
        self.assertIsNone(q['fusion']['net'])
        self.assertNotIn('net',q['fusion']['shadow'])
        self.assertEqual(q['fusion']['rounds'],0)
        self.assertNotIn('data:image',str(q))
        item=rows[-1];old=self.read()['lead']['photos']
        q=self.a.check('learnReview',epoch=0,key=item['key'],kind='yes',anchor=item['stamp']-220,labels=['nose'])
        self.assertEqual(q['lead']['photos'],old-1)
        self.assertFalse(q['comparisons'])
        self.assertFalse(q['fusion']['shadow'])
        self.assertEqual(q['fusion']['totals']['nose'],[1,0,1])
        self.assertEqual(q['fusion']['weak']['eyes'],[1,2,1])
        self.assertFalse(self.d.study.profile().get('patterns'))
        self.save()
        self.a.check('recordDelete',id=rid,confirmed=True)
        self.assertFalse(list(self.d.study.root.glob('*-lead-*')))
        self.assertEqual(self.read()['lead']['photos'],0)
        self.assertNotIn(rid,str(self.d.study.profile()))
    def test_protect_notes_and_human_edits_while_waiting_for_an_ordinary_verdict(self):
        rid,rows=self.add()
        def mark(t):
            self.d.handle('status',dict(key=uuid.uuid4().hex,stamp=t,recording=rid,via='quick',kind='felt',
                labels=[],intensity=0,activity='',moods=[],note=''))
        mark(rows[0]['stamp'])
        first=sorted(self.read()['shortCloud'],key=lambda r:r['stamp'])
        def ordinary(*args):
            return packet(verdict='ordinary',motion='none',evidence='pose',onset=0,endFrame=0)
        self.cloud.transmit=ordinary
        self.assertEqual(self.cloud.send(self.request(first[0]))['status'],'done')
        self.assertEqual(self.cloud.send(self.request(first[2]))['status'],'discarded')
        self.assertFalse(any(r['key']==rows[2]['key'] for r in self.read()['queue']))
        mark(rows[2]['stamp'])
        self.assertTrue(any(r['key']==rows[2]['key'] and 'tap' in r['reason'] for r in self.read()['queue']))
        def update(*args):
            self.a.check('learnReview',key=rows[1]['key'],kind='yes',anchor=rows[1]['stamp'],labels=['eyes'],epoch=0)
            return ordinary()
        self.cloud.transmit=update
        self.assertEqual(self.cloud.send(self.request(first[1]))['status'],'done')
        q=self.read()
        self.assertEqual(next(x for x in q['queue'] if x['key']==rows[1]['key'])['review'],'yes')
        self.assertEqual(q['discarded'],1)
    def test_one_pass_timed_outputs_strict_holdout_and_edit_revoke(self):
        ids=[self.add(i,True) for i in range(3)]
        q=self.read()
        for key in ['ahead','action','onset','eyes']:
            self.assertIn(key,q['fusion']['ready'])
            self.assertEqual(q['fusion']['totals'][key],[6,6,3])
        captured=[]
        original=f.fit
        def fit(rows,keys):
            captured.extend(rows)
            return original(rows,keys)
        with patch.object(f,'fit',side_effect=fit):q=self.a.check('fusionTrain')
        self.assertTrue(captured)
        self.assertFalse(any(r['id']==ids[-1][0] for r in captured))
        self.assertEqual(q['fusion']['rounds'],1)
        history=q['fusion']['journal'][0]
        self.assertEqual(history['byLabel']['ahead']['result']['hits'],2,history)
        self.assertEqual(history['byLabel']['ahead']['result']['fp'],0)
        self.assertIn(history['byLabel']['ahead']['result']['medianMs'],range(500,1501))
        self.assertEqual(q['fusion']['promoted'],1,history)
        net=q['fusion']['net']
        self.assertTrue({'eyes','ahead','onset','action'}<=set(net['enabled']))
        # The extra intervention head shares the same checkpoint, but these
        # synthetic onset labels cannot authorize an intervention prompt.
        schema=('lookUp','mouth','eyes','nose','nod','shake','shoulder','throat','cough','sniff',
                'largeFace','shriek','joint','ahead','onset','action','opportunity')
        self.assertEqual(f.OUTPUTS,schema)
        self.assertEqual(len(net['bias']),len(schema))
        self.assertTrue(all(len(column)==len(schema) for column in net['projection']))
        self.assertNotIn('opportunity',net['enabled'])
        item=ids[0][1][-1]
        q=self.a.check('learnReview',key=item['key'],kind='unclear',labels=[],epoch=0)
        self.assertFalse(q['fusion']['net'])
    def test_continuous_replay_never_counts_a_premature_signal_as_a_hit(self):
        # A premature alarm is consumed by the refractory gate. Restarting at
        # each scoring window would produce two spurious in-window successes.
        for i in range(3):self.add(i,True,lead_ms=EARLY_MS)
        trained=self.a.check('fusionTrain')['fusion']
        result=trained['journal'][0]['byLabel']['ahead']['result']
        self.assertEqual((result['pos'],result['neg']),(2,2))
        self.assertEqual((result['triggers'],result['unverified']),(2,2))
        self.assertEqual((result['hits'],result['miss'],result['fp']),(0,2,0))
        self.assertIsNone(result['medianMs'])
        self.assertEqual(trained['promoted'],0)
        self.assertIsNone(trained['net'])
    def test_training_only_ai_no_future_no_label_leakage(self):
        rid,_=self.add(0);self.send(rid)
        ids=[self.add(i,True) for i in (1,2,3)]
        future,_=self.add(4);self.send(future)
        cases=[];orig=f.fit
        def inspect(rows,keys):
            cases.extend(rows)
            return orig(rows,keys)
        with patch.object(f,'fit',side_effect=inspect):q=self.a.check('fusionTrain')
        self.assertIn(rid,{r['id'] for r in cases})
        self.assertFalse({ids[-1][0],future}&{r['id'] for r in cases})
        for r in cases:
            if 'ahead' in r['labels']:
                self.assertLessEqual(r['at'],r['anchor']-500)
                self.assertFalse(any(r['x'][4::31]))
        self.assertEqual(q['fusion']['journal'][0]['byLabel']['ahead']['result']['pos'],2)
        self.assertTrue(q['fusion']['journal'][0]['weak'])
    def test_trained_stream_advances_from_lead_to_visible_action(self):
        for i in range(3):self.add(i,True)
        q=self.a.check('fusionTrain')
        net=q['fusion']['net']
        self.assertIsNotNone(net)
        js="""import {Flow} from './app/flow.mjs';
        import {readFileSync} from 'node:fs';
        const {net,leadMs}=JSON.parse(readFileSync(0,'utf8'));
        const runs=[true,false].map(moving=>{
          const flow=new Flow({face:true},net);
          const hints=[];let action=false,early=false;
          for(let t=0;t<7400;t+=50){
            const x=Array(13).fill(0),d=t-5000;
            if(moving&&d>=-leadMs&&d<0){x[0]=290+Math.floor((d+leadMs)/50)%5*23;x[1]=310}
            if(moving&&d>=0&&d<=450){x[3]=510;x[4]=440;x[5]=370}
            flow.sample(t-1,true);
            flow.push('face',t,[1,...x.map(a=>a/512)]);
            const {scores,timing}=flow.camera(t);
            if(d<0&&scores.action>=.82)early=true;
            if(d>=0&&d<=450&&scores.action>=.82&&scores.eyes>=.82)action=true;
            if(timing)hints.push([timing.kind,d]);
          }
          return {hints,action,early}
        });
        console.log(JSON.stringify(runs))"""
        action,control=json.loads(subprocess.check_output(['node','--input-type=module','-e',js],
            input=json.dumps(dict(net=net,leadMs=LEAD_MS)).encode(),cwd=ROOT))
        self.assertEqual([kind for kind,_ in action['hints']],['ahead','onset'])
        self.assertLessEqual(action['hints'][0][1],-500)
        self.assertGreaterEqual(action['hints'][0][1],-1500)
        self.assertIn(action['hints'][1][1],range(0,401))
        self.assertTrue(action['action'])
        self.assertFalse(action['early'])
        self.assertEqual(control,dict(hints=[],action=False,early=False))
    def test_never_bind_full_prior_run_or_next_run_as_event_evidence(self):
        parts=[dict(start=0,end=6000,part=0,reason='away'),dict(start=6200,end=11000,part=1,reason='stop')]
        data={i:dict(flow=dict(face=[[t,512]+[200+i]*13 for t in range(p['start'],p['end'],50)]))
               for i,p in enumerate(parts)}
        line=f.Timeline(parts,data)
        t=dict(id='a',session=1,key='a:1',at=6500,y=1,labels=['eyes'],manual=True,
               active=False,explicit=True,clean=True,source='short')
        self.assertTrue(f.observed(line.prefix(5500),'ahead'))
        rows,_=f.timed_rows([t],{'a':line})
        self.assertEqual([r['tag'] for r in rows],['onset','action'])
        self.assertTrue(all(r['at']>=6200 for r in f.expand_training(rows,{'a':line},f.OUTPUTS)))
        rows,_=f.timed_rows([dict(t,at=6100)],{'a':line})
        self.assertFalse(rows)
        _,rows=f.timed_rows([dict(t,at=8100,manual=False,duration=90)],{'a':line})
        self.assertEqual(next(r['at'] for r in rows if r['tag']=='action'),8145)
    def test_no_fabricated_time_and_no_legacy_permission(self):
        rid,rows=self.add()
        row=self.read()['shortCloud'][0]
        req=self.request(row)
        with self.assertRaises(ValueError):self.cloud.send(dict(req,offsets=[100]*32))
        old=self.cloud.toggle(dict(enable=True,approved=True,service=dual_test.review_fixture()))['permit']
        with self.assertRaises(ValueError):self.cloud.send(dict(req,permit=old))
        self.assertFalse(self.a.calls)
        self.permit=self.cloud.toggle(dict(enable=True,approved=True,extended=True,service=dual_test.review_fixture()))['permit']
        self.cloud.transmit=lambda *a:packet(verdict='possible',motion='nod',evidence='abrupt',onset=1,endFrame=6)
        answer=self.cloud.send(dict(req,permit=self.permit))
        self.assertNotIn('anchor',answer)
        q=self.read()
        self.assertEqual(q['fusion']['weak']['nod'],[1,0,1])
        self.assertEqual(q['fusion']['weak']['ahead'],[0,0,0])
        self.assertFalse(q['leadJobs'])
        for onset,end in [(7,6),(-1,0),(True,3),(33,0),(1,73)]:
            with self.assertRaises(ValueError):
                service.parse(self.cloud.service,packet(verdict='possible',motion='eyes',evidence='abrupt',onset=onset,endFrame=end))
        for cues in [['eyes','eyes'],['diagnosis'],['eyes','gaze','head','mouth'],'alert']:
            with self.assertRaises(ValueError):service.parse_pattern(self.cloud.service,packet(cues=cues))
    def test_two_positives_without_control_never_boost_training(self):
        rid,rows=self.add()
        for r in rows[1::2]:
            self.a.check('learnReview',epoch=0,key=r['key'],kind='yes',anchor=r['stamp'],labels=['eyes'])
        self.save()
        q=self.read();self.assertEqual(len(q['comparisons']),1)
        key=q['comparisons'][0]['key']
        def compare(host,path,secret,body):
            content=body['input'][0]['content']
            self.assertEqual(len(content),3)
            self.assertIn('缺少对照',content[0]['text'])
            return packet(cues=['eyes'])
        self.cloud.transmit=compare
        self.cloud.patterns(dict(epoch=0,key=key,permit=self.permit,retry=False))
        q=self.read()
        self.assertEqual(q['lead']['exploratory'],{'eyes':1})
        self.assertEqual(q['lead']['cues'],{})
        self.assertFalse(any('comparison' in r for r in pre.snapshot(self.d.study,self.d.study.profile(),True)[2]))
        self.assertEqual(self.a.check('leadView',epoch=0,index=0,section='comparison',slot=0)['size'],2)
        with self.assertRaises(ValueError):self.a.check('leadView',epoch=0,index=0,section='comparison',slot=2)
        self.a.check('learnReset',confirmed=True)
        self.assertFalse(list(self.d.study.root.glob('*-lead-*')))
        with self.assertRaises(ValueError):self.a.check('leadView',epoch=0,index=0,section='photo',slot=0)
    def test_older_sheets_remain_reachable_behind_decoding_failures(self):
        rid='f'*32
        targets=[dict(id=rid,session=0,key='sample'+str(i),y=0,labels=[],active=False,
                      at=6000+5000*i,explicit=True,manual=True,clean=True) for i in range(72)]
        source=dict(parts=[dict(part=0,start=0,end=400000,bytes=10,reason='stop')],ends=[400000])
        summary=dict(_runs={rid:source})
        with patch.object(pre,'raw_targets',return_value=targets):
            jobs,_,_=pre.manifest(self.d.study,{},summary,[])
        self.assertEqual(summary['lead']['waiting'],72)
        self.assertEqual({row['key'] for row in summary['leadJobs']},set(jobs))
        self.assertEqual(summary['leadJobs'][0]['anchor'],6000)

    def test_pause_and_causality(self):
        rid='e'*32;anchor=6000
        source=dict(parts=[dict(part=0,start=0,end=4700,bytes=10,reason='away'),
            dict(part=1,start=4800,end=9900,bytes=10,reason='stop')],ends=[4700,9900])
        item=dict(id=rid,session=0,key='sample',y=1,labels=['eyes'],active=False,at=anchor,explicit=True,
                  source='short',manual=True,clean=True)
        self.assertIsNone(pre.pre_span(item,source))
        source['parts'][0]['reason']='split'
        self.assertEqual(pre.pre_span(item,source)['first'],0)
        x=[[i,512]+[i%700]*13 for i in range(0,9900,100)]
        def rows(flow):
            ps=[dict(part=0,start=0,end=9900,reason='stop')]
            timeline=f.Timeline(ps,{0:dict(flow=dict(face=flow))})
            samples,_=f.timed_rows([item],{rid:timeline})
            return {r['tag']:r['x'] for r in samples}
        a=rows(x);b=rows([v if v[0]<anchor-490 else [v[0],512]+[1300]*13 for v in x])
        self.assertEqual(a['ahead'],b['ahead'])
        self.assertNotEqual(a['onset'],b['onset'])
        self.assertNotEqual(a['action'],b['action'])
        self.assertNotIn('ahead',rows([v if v[0]!=3900 else [3900] for v in x]))

if __name__=='__main__':unittest.main()
