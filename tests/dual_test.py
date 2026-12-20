"""Only synthetic data, encrypted in a fresh temporary diary."""
from probe import api
from recording_local import WEBM
from unittest.mock import patch
from PIL import Image
import base64, json, io, uuid, os, time, tempfile, threading, unittest
import dual_local as av

TEST_HOST='vision.example.net'
TEST_MODEL='fixture/multiframe'

def review_fixture(key='no-secret-fixture'):
    return dict(base='https://'+TEST_HOST+'/v1',protocol='responses',model=TEST_MODEL,key=key)

def fill_review(page,key):
    """Enter the mock endpoint explicitly, just as a user would in this session."""
    service=review_fixture(key)
    page.locator('#reviewSettings').click()
    page.select_option('#provider','custom')
    page.select_option('#reviewProtocol',service['protocol'])
    page.locator('#base').fill(service['base'])
    page.locator('#reviewModel').fill(service['model'])
    page.locator('#key').fill(service['key'])
    page.locator('#apply').click()
    page.locator('#prefs').wait_for(state='hidden')

def jpeg():
    buf=io.BytesIO()
    Image.new('RGB',(1024,768),'#7391ab').save(buf,'JPEG',quality=80)
    return 'data:image/jpeg;base64,'+base64.b64encode(buf.getvalue()).decode()

def packet(verdict='ordinary',evidence='pose',motion=None):
    return dict(status='completed',output=[dict(type='message',content=[dict(type='output_text',
        text=json.dumps(dict(verdict=verdict,evidence=evidence,**({'motion':motion} if motion else {}))))])])

def signal(t,positive=True):
    return [t]+([1.5,.1,1.4,.1,1.2,.1] if positive else [1.4,1.4,.1,.15,.11,.05])
def vol(t):return [t,.7,.89,.92,.3,.5,.01]

class AV(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.d=api.Diary(self.tmp.name)
        self.addCleanup(self.d.recordings.release)
        self.t=int(time.time()*1000)-3600000
        self.calls=[]
        self.cloud=av.Cloud(self.d.study,self.mock,lambda:self.fail('unexpected environment key lookup'))
        self.permit=self.cloud.toggle(dict(enable=True,approved=True,service=review_fixture()))['permit']

    def mock(self,*args):
        self.calls.append(args)
        return packet()

    def check(self,op='learnState',**kw):return self.d.handle(op,kw)
    def recording(self,session=0,boundary='split',add_face=True,add_voice=True,active=False,bulk=False):
        rid=uuid.uuid4().hex
        start=self.t+session*100000
        with patch('recording_local.now',return_value=start):
            self.check('recordStart',id=rid,stamp=start,approved=True,config='normal-1011',audio=True)
        for index,(a,b) in enumerate([(0,3200),(3200,17000)]):
            self.d.recordings.chunk(rid,index,0,start+a,start+b,WEBM+b'fixture')
            self.check('recordSeal',id=rid,part=index,reason=boundary if index==0 else 'stop',end=start+b)
        if not active:self.check('recordFinish',id=rid,end=start+17000,failed=False)
        plan=self.check('learnPlan')
        for job in plan['jobs']:
            if job['id']!=rid:continue
            part=job['part']
            a=part['start']-start
            b=part['end']-start
            faces=[];voices=[];events=[]
            for i in range(4 if bulk else 1):
                base=1300+3700*i
                if add_face:faces.extend(signal(start+t,i%2==0) for t in range(base,base+2700,50) if a<=t<b)
                if add_voice:voices.extend(vol(start+t) for t in range(base+300,base+2940,64) if a+64<=t<=b)
            if not add_face and not a:
                events=[dict(stamp=start+1960,at=start+2100,label='mouth',x=[.1]*12,base=True)]
            self.check('learnPart',epoch=plan['epoch'],id=rid,part=part['part'],tag=job['tag'],
                data=dict(frames=400,usable=400,sound=True,gaps=[],events=events,signals=dict(largeFace=faces,shriek=voices)))
        return rid

    def request(self,item,retry=False,**kwargs):
        obj=dict(key=item['key'],epoch=self.check()['epoch'],permit=self.permit,image=jpeg(),retry=retry)
        obj.update(kwargs)
        # The legacy single-image format is restricted to one host and model.
        # Substitute only this test's endpoint; keep the exact allow-list checks.
        with patch.multiple(av,PROVIDER=TEST_HOST,MODEL=TEST_MODEL):
            return self.cloud.send(obj)

    def test_single_image_denied_for_custom_endpoint(self):
        self.recording()
        item=self.check()['longs'][0]['items'][0]
        with self.assertRaises(ValueError):
            self.cloud.send(dict(key=item['key'],epoch=self.check()['epoch'],permit=self.permit,image=jpeg(),retry=False))
        self.assertFalse(self.calls)

    def test_gate(self):
        self.assertEqual([],list(av.signal_events('largeFace',[signal(t) for t in range(0,2001,50)])))
        self.assertEqual([],list(av.signal_events('shriek',[vol(i*70) for i in range(1,32)])))
        r=list(av.signal_events('largeFace',[signal(t,t<2100) for t in range(0,4000,50)]))
        self.assertEqual((1,0,2050,3950),(len(r),r[0]['start'],r[0]['at'],r[0]['end']))
        self.assertEqual(signal(0)[1:]*2,r[0]['x'])
        self.assertEqual([],list(av.signal_events('largeFace',[signal(t) if t!=1050 else [t] for t in range(0,2400,50)])))

    def test_split_and_separate_judgments(self):
        rid=self.recording()
        q=self.check()
        self.assertEqual(1,len(q['longs']))
        row=q['longs'][0]
        self.assertEqual((0,1,True,True,True),(row['first'],row['last'],row['audio'],row['decoded'],row['both']))
        self.assertGreater(row['overlap'],2000)
        face,voice=row['items']
        self.assertEqual(('largeFace','shriek'),(face['kind'],voice['kind']))
        self.assertEqual('possible',face['local'])
        self.assertNotIn('cloud',voice)
        self.assertEqual(self.check('learnTrain')['longTotals']['largeFace'],[0,0,0])
        with self.assertRaises(ValueError):self.request(voice)
        with self.assertRaises(ValueError):self.request(face,permit='bad')
        self.assertFalse(self.calls)
        self.assertEqual('done',self.request(face)['status'])
        self.assertEqual(len(self.calls),1)
        host,path,key,body=self.calls[0]
        self.assertEqual((host,path,body['model'],body['store']),(TEST_HOST,'/v1/responses',TEST_MODEL,False))
        self.assertEqual(key,review_fixture()['key'])
        self.assertNotIn(key,str(body))
        message=body['input'][0]['content']
        self.assertEqual([x['type'] for x in message],['input_text','input_image'])
        self.assertNotIn(rid,str(body))
        self.assertNotIn('input_audio',str(body))
        self.assertNotIn('input_video',str(body))
        self.assertTrue(self.check()['longs'][0]['conflict'])
        with self.assertRaises(ValueError):self.request(face,retry=True)
        self.assertEqual(self.check('learnTrain')['longTotals']['shriek'],[0,0,0])
        self.check('dualReview',key=face['key'],label='ordinary',together='unsure',epoch=0)
        res=self.check('dualReview',key=voice['key'],label='possible',together='yes',epoch=0)
        self.assertEqual(res['longTotals'],dict(largeFace=[0,1,1],shriek=[1,0,1],joint=[0,0,0]))
        self.assertFalse(res['longs'][0]['pending'])
        self.assertTrue(res['longs'][0]['different'])
        self.assertEqual(res['longs'][0]['items'][1]['together'],'yes')
        self.assertNotIn(rid.encode(),self.d.study.statefile.read_bytes())
        self.assertNotIn('image/jpeg',str(self.d.study.profile()))
        self.assertNotIn('no-secret-fixture',str(self.d.study.profile()))
        self.check('recordDelete',id=rid,confirmed=True)
        self.assertFalse(self.check()['longs'])
        self.assertFalse(self.d.study.profile()['dual']['cloud'])
        self.assertFalse(self.d.study.profile()['dual']['reviews'])

    def test_timing_gap_never_crossed(self):
        self.recording(boundary='away')
        self.assertFalse(self.check()['longs'])

    def test_voice_only_stays_a_video_and_short_mark_visible(self):
        self.recording(add_face=False)
        r=self.check()['longs'][0]
        self.assertEqual(['shriek'],[e['kind'] for e in r['items']])
        self.assertEqual(r['other'][0]['label'],'mouth')
        self.assertTrue(r['audio'] and not r['both'])
        with self.assertRaises(ValueError):self.request(r['items'][0])
        self.assertFalse(self.calls)

    def test_opt_in_voice_context_is_image_only_and_no_acoustic_comparison(self):
        self.recording(add_face=False)
        e=self.check()['longs'][0]['items'][0]
        self.assertEqual('possible',e['local'])
        self.assertEqual('unsure',e['viewLocal'])
        with self.assertRaises(ValueError):self.request(e)
        self.permit=self.cloud.toggle(dict(enable=True,approved=True,context=True,service=review_fixture()))['permit']
        result=self.request(e)
        self.assertEqual(result['verdict'],'ordinary')
        picture=self.calls[0][-1]
        self.assertEqual([v['type'] for v in picture['input'][0]['content']],['input_text','input_image'])
        self.assertNotIn('shriek',str(picture))
        q=self.check('learnTrain')
        self.assertEqual(q['longTotals']['shriek'],[0,0,0])
        updated=q['longs'][0]['items'][0]
        self.assertEqual((updated['local'],updated['human'],updated['conflict']),('possible','',False))
        self.assertTrue(updated['different'])

    def test_active_and_unsure_not_fitted(self):
        rid=self.recording(active=True)
        q=self.check()
        e=q['longs'][0]['items'][0]
        self.check('dualReview',key=e['key'],label='possible',together='unsure',epoch=0)
        self.assertEqual(self.check('learnTrain')['longTotals']['largeFace'],[0,0,0])
        self.check('recordFinish',id=rid,end=self.t+17000,failed=False)
        self.assertEqual(self.check()['longTotals']['largeFace'],[1,0,1])
        self.check('dualReview',key=e['key'],label='unsure',together='unsure',epoch=0)
        self.assertEqual(self.check('learnTrain')['longTotals']['largeFace'],[0,0,0])

    def test_independent_fit_deletion_and_label_correction(self):
        ids=[self.recording(i,add_voice=False,bulk=True) for i in range(3)]
        q=self.check()
        self.assertEqual(len(q['longs']),12)
        # Intentionally reverse the synthetic base rule to make a measurable holdout task.
        self.assertFalse(q['longModels'])
        for r in q['longs']:
            e=r['items'][0]
            self.check('dualReview',key=e['key'],label='ordinary' if e['base']=='possible' else 'possible',together='unsure',epoch=0)
        trained=self.check('learnTrain')
        self.assertIn('largeFace',trained['longModels'])
        self.assertEqual(trained['iterations']['tracks'],dict(largeFace=dict(rounds=1,promoted=1)))
        self.assertEqual(trained['longReports']['largeFace']['test'],4)
        self.assertFalse(trained['models'])
        self.assertEqual(self.check('learnTrain')['longVersion'],1)
        self.assertTrue(all(item['local']==item['base'] for row in trained['longs'] for item in row['items']))
        q=self.check('dualReview',key=e['key'],label='remove',together='unsure',epoch=0)
        self.assertFalse(q['longModels'])
        self.assertFalse(q['longUndo'])
        self.check('recordDelete',id=ids[0],confirmed=True)
        self.assertEqual(len(self.check()['longs']),8)

    def test_do_not_restore_deleted_results_after_network(self):
        rid=self.recording()
        item=self.check()['longs'][0]['items'][0]
        arrived=threading.Event();resume=threading.Event()
        def slow(*args):
            arrived.set();resume.wait(4)
            return packet()
        result=[]
        self.cloud.transmit=slow
        th=threading.Thread(target=lambda:result.append(self.request(item)))
        th.start()
        self.assertTrue(arrived.wait(3))
        with self.assertRaises(ValueError):self.request(item)
        self.check('recordDelete',id=rid,confirmed=True)
        resume.set();th.join(5)
        self.assertEqual(result,[dict(status='discarded')])
        self.assertFalse(self.d.study.profile()['dual']['cloud'])

    def test_bad_response_no_retries_or_raw_text(self):
        self.recording()
        item=self.check()['longs'][0]['items'][0]
        self.cloud.transmit=lambda *args:packet('ordinary','raw text')
        self.assertEqual(self.request(item)['status'],'failed')
        self.assertNotIn('raw text',str(self.d.study.profile()))
        self.assertNotIn('verdict',self.check()['longs'][0]['items'][0]['cloud'])
        with self.assertRaises(ValueError):self.request(item)
        self.cloud.transmit=lambda *args:packet('unsure','unclear')
        self.assertEqual(self.request(item,retry=True)['status'],'done')
        row=self.check()['longs'][0]
        self.assertTrue(row['different'] and not row['conflict'])
        self.assertEqual(self.check('learnTrain')['longTotals']['largeFace'],[0,0,0])

    def test_joint_prefix_and_actual_improvement(self):
        from learning_local import evaluate
        x=[.6,1.,.85,.3,.4,.1]*2
        rows=[[t,1.1,.15,1.1,.1,.11,.1] for t in range(0,2101,50)]
        rows[-1][2]=2.5
        v=av.paired_vector(x,rows,0,2048)
        self.assertEqual(v,[*x[:6],.15,1.1,.1,.11,.1,1])
        self.assertEqual(av.paired_vector(x,rows[10:],0,2048),[])
        pairs=[dict(id=str(n),session=n+1,key=str(n)+'-'+str(i),y=i%2,base=False,
              x=x[:6]+[i%2]*6,single=x,co='yes' if i%2 else 'no') for n in range(3) for i in range(4)]
        r,m=evaluate(pairs)
        self.assertEqual(r['state'],'passed')
        self.assertTrue(m and r['audioOnly']['miss']>r['result']['miss'])
        r,m=evaluate([dict(s,single=s['x']) for s in pairs])
        self.assertFalse(m)
        self.assertEqual(r['state'],'kept')

    def test_live_cue_rescues_compressed_miss_and_deduplicates(self):
        rid=uuid.uuid4().hex
        t=self.t
        with patch('recording_local.now',return_value=t):
            self.check('recordStart',id=rid,stamp=t,approved=True,config='normal-1011',audio=True)
        self.d.recordings.chunk(rid,0,0,t,t+7000,WEBM+b'fixture')
        x=vol(0)[1:]*2
        for k in ('largeFace','shriek'):
            body=dict(id=rid,key=uuid.uuid4().hex,kind=k,start=t+1010,at=t+3058,
                x=x if k=='shriek' else signal(t)[1:]*2,verdict='unsure',version=1,joint=x if k=='shriek' else [])
            self.check('recordLong',**body)
            self.check('recordLong',**body)
        self.check('recordSeal',id=rid,part=0,reason='stop',end=t+7000)
        self.check('recordFinish',id=rid,end=t+7000,failed=False)
        plan=self.check('learnPlan')
        data=dict(frames=130,usable=100,sound=True,events=[],gaps=[],
                  signals=dict(largeFace=[signal(t+j) for j in range(1100,3900,50)],shriek=[]))
        self.check('learnPart',id=rid,part=0,tag=plan['jobs'][0]['tag'],epoch=0,data=data)
        state=self.check()
        self.assertEqual(len(state['longs']),1)
        row=state['longs'][0]
        self.assertTrue(row['both'])
        self.assertEqual([e['replayed'] for e in row['items']],[True,False])
        self.assertTrue(all(e['local']=='unsure' and e['version']==1 for e in row['items']))
        self.assertEqual(len(self.check('recordDetail',id=rid)['avLive']),2)
        self.assertFalse(state['queue'])
        self.assertNotIn(b'shriek',self.d.recordings.path(rid).read_bytes())
        self.check('dualReview',key=row['items'][1]['key'],label='possible',together='yes',epoch=0)
        self.assertEqual(self.check()['longTotals']['joint'],[1,0,1])
        self.check('dualReview',key=row['items'][1]['key'],label='possible',together='unsure',epoch=0)
        self.assertEqual(self.check()['longTotals']['joint'],[0,0,0])

    def test_malformed_and_wiped(self):
        self.recording()
        item=self.check()['longs'][0]['items'][0]
        with self.assertRaises(ValueError):self.request(item,image='data:image/jpeg;base64,xyz')
        with self.assertRaises(ValueError):self.request(item,image=jpeg(),note='not sent')
        self.cloud.stop()
        with self.assertRaises(ValueError):self.request(item)
        self.assertFalse(self.calls)
        self.check('learnReset',confirmed=True)
        self.assertEqual(self.check()['longs'],[])
        self.assertNotIn('dual',self.d.study.profile())
        with self.assertRaises(ValueError):av.validate(dict(largeFace=[[0,1]],shriek=[]),{'start':0,'end':200},False)
        with self.assertRaises(ValueError):av.validate(dict(largeFace=[],shriek=[vol(128)]),{'start':0,'end':200},False)

if __name__=='__main__':unittest.main()
