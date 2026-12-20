"""Windows loopback/DPAPI tests, always using a temporary diary and fake provider."""
from pathlib import Path
import base64,datetime as dt,http.client,io,json,sys,time,tempfile,unittest,uuid,wave
from concurrent.futures import ThreadPoolExecutor
from probe import api,serve

def packet(mode="image"):
    if mode=="audio":
        buf=io.BytesIO()
        with wave.open(buf,"wb") as f:
            f.setnchannels(1);f.setframerate(16000);f.setsampwidth(2)
            f.writeframes(bytes(49000))
        media=[base64.b64encode(buf.getvalue()).decode()]
    else:media=[base64.b64encode(b"\xff\xd8\xff\xe0sample\xff\xd9").decode()]*3
    return dict(approved=True,requestId=str(uuid.uuid4()),base=api.ARK,provider="ark",model="test-model",mode=mode,key="local-dummy",media=media)
def saved(note):
    return dict(note=note,stamp=int(time.time()*1000),label='throat',mood='有点痒')
def example():
    stats=dict(duration=300,rms=-184,peak=-97,hz=500,coverage=83,sensitivity='normal',
               label='throat',reason='pass',scores=[201,91,21],bands=[60,35,5])
    return dict(approved=True,source=uuid.uuid4().hex,start=1000,end=5800,
                stamp=int(time.time()*1000)-1700,kind='yes',via='recent',stats=stats,shape=[12,50,25,13])
class LocalTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.addCleanup(self.tmp.cleanup)
        self.db=api.Diary(self.tmp.name)
        self.today=dt.date.today().isoformat()
    def test_local_server_uses_private_range_and_retries_port_collision(self):
        from unittest.mock import patch
        real=api.secrets.randbelow
        with api.LocalServer(self.tmp.name) as first:
            retry=iter([first.server_port-49152])
            with patch.object(api.secrets,'randbelow',side_effect=lambda n:next(retry,real(n))):
                with api.LocalServer(self.tmp.name) as second:
                    self.assertEqual(second.server_address[0],'127.0.0.1')
                    self.assertNotEqual(first.server_port,second.server_port)
                    self.assertTrue(49152<=second.server_port<=65535)
    def test_expression_masks_and_legacy_exposure(self):
        t=int(time.time()*1000)-71000
        row=dict(id=uuid.uuid4().hex,run=uuid.uuid4().hex,revision=1,start=t,end=t+30000,
                 counts=[0,0,0,0,0,0,1,0,1,1],active=[30000,0,0,30000],overlap=30000,
                 config='normal-1011',activity='学习',sets={'832':1})
        old=row|dict(id=uuid.uuid4().hex,start=t+31000,end=t+61000,counts=[0]*8,sets={})
        self.db.handle('tally',dict(blocks=[old,row]))
        self.db.handle('save',saved('')|dict(label='lookUp',labels=['lookUp','mouth'],
            original='lookUp',originals=['lookUp','mouth','throat'],block=row['id']))
        data=self.db.handle('trend',{'from':dt.date.fromtimestamp(t/1000).isoformat(),'to':self.today})
        self.assertEqual(sorted(len(b['counts']) for b in data['blocks']),[8,10])
        self.assertEqual(data['confirmed'][0]['originals'],['lookUp','mouth'])
        for invalid in [old|dict(sets={'768':1}),row|dict(counts=[0]*9),row|dict(sets={'1792':1}),
                        row|dict(sets={'768':2}),row|dict(sets={'768':1,'832':1}),
                        row|dict(counts=[1]*10,sets={'960':1})]:
            self.assertRaises(api.UserError,api.valid_block,invalid)
    def test_diary(self):
        self.db.handle('save',saved('猫今天来睡午觉'))
        self.assertNotIn('猫今天'.encode(),self.db.file.read_bytes())
        self.db.handle('seal',{'day':self.today,'name':'lotus'})
        self.db.handle('memo',{'day':'2024-02-29','note':'今天吃到小蛋糕'})
        book=api.Diary(self.tmp.name).handle('list',{})
        self.assertEqual(book['items'][1]['note'],'猫今天来睡午觉')
        self.assertEqual(book['seals'][self.today],'lotus')
        self.assertEqual(book['items'][0]['day'],'2024-02-29')
        self.assertNotIn('小蛋糕'.encode(),self.db.file.read_bytes())
        self.assertRaises(api.UserError,self.db.handle,'clear',{})
        self.db.handle('delete',{'id':book['items'][0]['id']})
        self.assertEqual(len(self.db.read()['items']),1)
        self.db.handle('seal',{'day':self.today,'name':''})
        self.assertFalse(self.db.read()['seals'])
        self.db.handle('clear',{'confirmed':True})
        self.assertFalse(self.db.file.exists())
    def test_example_storage_deletion_and_separation(self):
        db=self.db;demo=example()
        self.assertEqual(db.handle('examples',{}),{'samples':[]})
        self.assertFalse(db.handle('list',{})['hasExamples'])
        db.handle('save',saved('diary unchanged'))
        original=db.file.read_bytes()
        result=db.handle('addExample',demo)
        self.assertEqual(set(result['samples'][0]),{'id','kind','stamp','via','duration','hz'})
        self.assertEqual(result['added'],result['samples'][0]['id'])
        self.assertTrue(db.handle('list',{})['hasExamples'])
        blob=db.examples.read_bytes()
        self.assertNotIn(demo['source'].encode(),blob)
        decoded=json.loads(api.crypt(blob,False))
        self.assertEqual(decoded['schema'],1)
        self.assertEqual(decoded['samples'][0],{k:v for k,v in demo.items() if k!='approved'}|{'id':result['added']})
        self.assertEqual(db.file.read_bytes(),original)
        self.assertFalse(db.dayfiles())
        self.assertRaises(api.UserError,db.handle,'addExample',demo|{'via':'auto','kind':'other','start':3400,'end':8200})
        self.assertEqual(db.examples.read_bytes(),blob)
        second=db.handle('addExample',demo|{'start':5800,'end':10600,'kind':'miss'})
        self.assertEqual(len(second['samples']),2)
        self.assertEqual(db.handle('removeExample',{'id':second['added']})['samples'],result['samples'])
        self.assertRaises(api.UserError,db.handle,'wipeExamples',{'confirmed':1})
        self.assertEqual(db.handle('wipeExamples',{'confirmed':True}),{'samples':[]})
        self.assertFalse(db.examples.exists());self.assertEqual(db.file.read_bytes(),original)
        db.handle('addExample',demo);db.handle('clear',{'confirmed':True})
        self.assertFalse(db.examples.exists() or db.file.exists())
    def test_example_whitelist_and_corruption(self):
        db=self.db;demo=example()
        for change in [{'approved':1},{'approved':False},{'media':'raw'},{'note':'text'},{'source':'one'},
                {'start':True},{'end':6200},{'kind':'cough'},{'via':'cloud'},{'end':33001},{'stamp':0},
                {'stamp':demo['stamp']+20000},{'shape':[1,2,3,2]},{'shape':[True,5,1,93]},
                {'shape':[25]*5},{'shape':[-5,25,50,30]},{'shape':None},{'stats':demo['stats']|{'rms':-670}},
                {'stats':demo['stats']|{'hz':0}},{'stats':demo['stats']|{'waveform':[0]*50}}]:
            self.assertRaises(api.UserError,db.handle,'addExample',demo|change)
        self.assertFalse(db.examples.exists())
        db.examples.write_bytes(b'unreadable')
        for action,params in [('addExample',demo),('examples',{}),('removeExample',{'id':uuid.uuid4().hex})]:
            self.assertRaises(api.UserError,db.handle,action,params)
            self.assertEqual(db.examples.read_bytes(),b'unreadable')
        self.assertEqual(db.handle('wipeExamples',{'confirmed':True}),{'samples':[]})
    def test_example_races_and_failed_replace(self):
        from unittest.mock import patch
        demo=example()
        def put(i):
            try:return api.Diary(self.tmp.name).handle('addExample',demo|{'kind':('yes','other')[i%2]})['added']
            except api.UserError:return None
        with ThreadPoolExecutor(max_workers=2) as pool:
            self.assertEqual(sum(map(bool,pool.map(put,range(3)))),1)
        blob=self.db.examples.read_bytes()
        with patch.object(api.os,'replace',side_effect=PermissionError()):
            self.assertRaises(api.UserError,self.db.handle,'addExample',example())
        self.assertEqual(self.db.examples.read_bytes(),blob)
        self.assertFalse(self.db.examples.with_suffix('.tmp').exists())
    def test_overlapping_writes_and_migration(self):
        self.db.file.write_bytes(api.crypt(api.encode([dict(saved("old diary"),id="old")])))
        def insert(i):api.Diary(self.tmp.name).handle('save',saved(str(i)))
        with ThreadPoolExecutor(max_workers=3) as pool:list(pool.map(insert,range(7)))
        self.assertEqual(len(self.db.read()['items']),8)
        self.assertEqual(self.db.read()['items'][-1]['note'],"old diary")
    def test_bad_data(self):
        for d in ['2024-02-30','2027-15-44','0001-12-01','9999-12-31',None]:
            self.assertRaises(api.UserError,self.db.handle,'seal',dict(day=d,name='fish'))
        self.assertRaises(api.UserError,self.db.handle,'seal',dict(day=self.today,name='script'))
        self.assertRaises(api.UserError,self.db.handle,'memo',dict(day=self.today,note=' '))
        self.db.file.write_bytes(b'corrupt')
        self.assertRaises(api.UserError,self.db.handle,'save',saved('test'))
        self.assertEqual(self.db.file.read_bytes(),b'corrupt')
    def test_sound_summary_whitelist_and_deletion(self):
        f=dict(duration=300,rms=-210,peak=-80,hz=650,coverage=100,label='throat',scores=[200,31,-1],
               bands=[29,35,36],reason='pass',sensitivity='normal')
        data=dict(saved('synthetic'),soundStats=f)
        self.db.handle('save',data)
        row=self.db.read()['items'][0]
        self.assertEqual(row['soundStats'],f)
        self.assertNotIn(b'soundStats',self.db.file.read_bytes())
        for changes in [dict(wav='AAAA'),dict(media=[]),dict(samples=[1,2]),dict(reason='speech'),
                        dict(scores=[0,1001,-1]),dict(scores=[True,0,0]),dict(coverage=101),
                        dict(label='none'),dict(duration=7000),dict(rms=-5),dict(bands=[0,1,2])]:
            self.assertRaises(api.UserError,self.db.handle,'save',dict(data,soundStats={**f,**changes}))
        self.assertRaises(api.UserError,self.db.handle,'save',dict(data,label='eyes'))
        self.assertEqual(len(self.db.read()['items']),1)
        self.db.handle('delete',dict(id=row['id']))
        self.assertFalse(self.db.read()['items'])
    def test_multiselect_migration_correction_and_summary(self):
        self.db.handle('save',saved('old'))
        before=self.db.read()['items'][0]
        self.assertEqual(set(before),{'id','day','stamp','label','mood','note'})
        updated=dict(id=before['id'],version=0,labels=['eyes','nose','throat'],moods=['有点紧','有点痒'])
        edited=self.db.handle('edit',updated)['items'][0]
        self.assertEqual((edited['stamp'],edited['day'],edited['id']),(before['stamp'],before['day'],before['id']))
        self.assertEqual(edited['labels'],updated['labels'])
        self.assertEqual(edited['moods'],updated['moods'])
        self.assertEqual(edited['note'],'old')
        self.assertRaises(api.UserError,self.db.handle,'edit',updated)
        for invalid in (dict(labels=['eyes','eyes']),dict(labels=['memo']),dict(moods=['bad']),dict(labels=[]),
                        dict(note='x'*241),dict(stamp=0),dict(original='eyes'),dict(block=uuid.uuid4().hex),dict(soundStats={})):
            self.assertRaises(api.UserError,self.db.handle,'edit',{**updated,'version':1,**invalid})
        self.assertEqual(self.db.read()['items'][0],edited)
        self.db.handle('edit',dict(id=before['id'],version=1,labels=['eyes'],moods=[],note='fixed'))
        after=self.db.read()['items'][0]
        self.assertNotIn('labels',after);self.assertNotIn('moods',after)
        self.assertEqual((after['mood'],after['label'],after['note']),('','eyes','fixed'))
        self.assertNotIn(b'fixed',self.db.file.read_bytes())
    def test_joint_counts_and_partial_confirmations(self):
        key=uuid.uuid4().hex
        end=int(time.time()*1000)-2000
        start=end-1000
        day=dt.datetime.fromtimestamp(start/1000).date().isoformat()
        row=dict(id=key,run=uuid.uuid4().hex,start=start,end=end,revision=2,activity='学习',config='normal-1011',
                 counts=[1,1,0,0,0,0,1,0],active=[1000,0,0,1000],sets={'67':1},overlap=1000)
        self.db.handle('tally',dict(blocks=[row]))
        for overlap in [False,-1,0,800,1001,1.0,'']:
            self.assertRaises(api.UserError,self.db.handle,'tally',dict(blocks=[dict(row,overlap=overlap)]))
        for mask in [{'3':2},{'67':1,'3':1},{'192':1},{'0':1},{'4':-1},{'3':True},{'084':1},{'x':2},{'256':1}]:
            self.assertRaises(api.UserError,self.db.handle,'tally',dict(blocks=[dict(row,sets=mask)]))
        self.db.handle('save',dict(saved('paired'),block=key,original='nose',originals=['nose','eyes','throat'],
                                   labels=['throat','eyes','shoulder'],moods=['有点痒','有点紧']))
        result=self.db.handle('trend',{'from':day,'to':day})
        self.assertEqual(result['blocks'][0],row)
        self.assertEqual(result['confirmed'][0]['originals'],['eyes','throat'])
        self.assertEqual(result['savedPairs'],[dict(block=key,labels=['throat','eyes','shoulder'])])
        self.assertNotIn('paired',str(result))
        item=self.db.read()['items'][0]
        self.db.handle('edit',dict(id=item['id'],version=0,labels=['eyes','nose','throat']))
        self.assertEqual(len(self.db.handle('trend',{'from':day,'to':day})['confirmed'][0]['originals']),3)
        self.db.handle('edit',dict(id=item['id'],version=1,labels=['shake']))
        self.assertFalse(self.db.handle('trend',{'from':day,'to':day})['confirmed'])
        self.assertEqual(self.db.read_day(day)[key],row)
    def test_sound_features_alongside_visual_labels(self):
        f=dict(duration=300,rms=-210,peak=-80,hz=650,coverage=100,label='throat',scores=[200,31,-1],
               bands=[29,35,36],reason='pass',sensitivity='normal')
        req=dict(saved('combined'),label='eyes',labels=['eyes','throat','nose'],soundStats=f,soundLabel='throat')
        self.db.handle('save',req)
        r=self.db.read()['items'][0]
        self.assertEqual(r['soundStats'],f);self.assertEqual(r['soundLabel'],'throat')
        self.assertRaises(api.UserError,self.db.handle,'edit',dict(id=r['id'],version=0,labels=['eyes']))
        self.db.handle('edit',dict(id=r['id'],version=0,labels=['nose','cough'],soundLabel='cough'))
        updated=self.db.read()['items'][0]
        self.assertEqual(updated['soundStats'],f);self.assertEqual(updated['soundLabel'],'cough')
        self.assertRaises(api.UserError,self.db.handle,'save',dict(req,soundLabel='sniff'))
    def test_minimal_requests(self):
        for mode in ('audio','image'):
            obj=dict(packet(mode),mood='private',note='private',extra='private',stamp='private')
            h,p,k,payload,labels=api.prepare(obj)
            self.assertEqual(h,'ark.cn-beijing.volces.com')
            self.assertEqual(p,'/api/v3/chat/completions')
            for secret in ['private','local-dummy',obj['requestId']]:self.assertNotIn(secret,json.dumps(payload))
            self.assertNotIn("tools",payload)
            msg=payload['messages'][0]['content']
            self.assertEqual(msg[-1]['type'],'text')
            if mode=='audio':
                self.assertEqual(len(msg),2)
                self.assertEqual(msg[0]['input_audio']['format'],'wav')
            else:
                self.assertEqual(len(msg),4)
                self.assertTrue(msg[0]['image_url']['url'].startswith('data:image/jpeg;base64,'))
            h,p,k,body,_=api.prepare(dict(obj,provider='custom',base='https://example.com/v1'))
            self.assertEqual(p,'/v1/chat/completions')
            self.assertNotIn('thinking',body)
    def test_rejection(self):
        for change in [dict(approved=False),dict(approved=1),dict(media=[]),dict(media=['AAAA']),
                       dict(media=packet()['media']*2),dict(mode='audio'),dict(key='x\nbad'),
                       dict(base='https://example.com'),dict(model='weird?'),dict(provider='bad')]:
            self.assertRaises(api.UserError,api.prepare,dict(packet(),**change))
        for url in ['http://example.com','https://example.com/?credentials','https://example.com@evil.com','https://localhost','https://example.com/..']:
            self.assertRaises(api.UserError,api.endpoint,'custom',url)
        self.assertRaises(api.UserError,api.post_model,'127.0.0.1','/fake','fake',{})
    def test_output_filter(self):
        for reply,want in [('{"label":"nose"}','nose'),('{"label":"ill"}','unclear'),('free form','unclear'),
                           ('{"label":"cough"}','unclear'),('{"label":"eyes","comment":"arbitrary text"}','eyes')]:
            response=api.review(packet(),lambda *a:{'choices':[{'message':{'content':reply}}]})
            self.assertEqual(response['label'],want)
            self.assertNotIn('arbitrary',str(response))
    def test_combination_review_filter(self):
        def response(mode,labels):
            content=json.dumps({'labels':labels,'explanation':'ignore me'})
            return api.review(packet(mode),lambda *a:{'choices':[{'message':{'content':content}}]})
        for mode,labels in [('image',['eyes','nose']),('audio',['sniff','throat'])]:
            result=response(mode,labels)
            self.assertEqual(result['labels'],labels)
            self.assertEqual(result['observation'],'、'.join(api.OPTIONS[k] for k in labels))
            self.assertNotIn('ignore me',str(result))
        for mode,labels in [('image',['eyes','cough']),('audio',['nose']),('image',['nose','nose']),
                            ('image',['none','nose']),('audio',['unclear','sniff']),('image',[]),
                            ('audio','throat'),('image',[{}]),('image',['none','unclear'])]:
            self.assertEqual(response(mode,labels)['label'],'unclear')
    def test_host_guard_and_duplicate_request(self):
        attempts=[]
        s=serve(self.tmp.name,lambda *params: attempts.append(params) or {'choices':[]})
        self.addCleanup(s.server_close);self.addCleanup(s.shutdown)
        def post(where,body,headers={}):
            h={'X-Session':s.token,'Origin':'http://'+s.host,'Content-Type':'application/json',**headers}
            c=http.client.HTTPConnection('127.0.0.1',s.server_port,timeout=3)
            try:
                c.request('POST','/api/'+where,api.encode(body),h);res=c.getresponse();res.read();return res.status
            finally:c.close()
        for patch in [{'X-Session':'bad'},{'Origin':'http://bad.test'},{'Host':'bad.test'},{'Content-Type':'text/plain'}]:
            self.assertEqual(post('review',packet(),patch),403)
        self.assertEqual(post('review',dict(packet(),approved=False)),400);self.assertFalse(attempts)
        obj=packet()
        self.assertEqual(post('review',obj),200);self.assertEqual(post('review',obj),400)
        self.assertEqual(len(attempts),1)
        for path in ('/../assistant_local.py','/../notes.bin','/%2E%2E/notes.bin','/app/../notes.bin'):
            c=http.client.HTTPConnection('127.0.0.1',s.server_port)
            c.request('GET',path);self.assertEqual(c.getresponse().status,404);c.close()
if __name__=='__main__':unittest.main(verbosity=2)
