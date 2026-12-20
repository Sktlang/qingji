"""No user folder, microphone, camera, paid endpoints or personal material."""
from pathlib import Path
import base64, datetime as dt, http.client, io, json, tempfile, time, unittest, uuid
from unittest.mock import patch
from PIL import Image
from probe import api,serve
from art_local import AlbumError, LIMIT, decode_data, clean_frame, greeting_result, result_image

def jpeg():
    buf=io.BytesIO()
    Image.new('RGB',(174,108),'#519a92').save(buf,format='JPEG')
    return buf.getvalue()

def frame(data):
    return 'data:image/jpeg;base64,'+base64.b64encode(data).decode()
today=dt.date.today().isoformat()
def offset(days):
    return (dt.date.today()-dt.timedelta(days=days)).isoformat()
def row():
    return {'stamp':int(time.time()*1000),'image':frame(jpeg()),'id':uuid.uuid4().hex,'approved':True}
def post_key():
    return dict(theme='orbit',provider='ark',base=api.ARK,key='test-key-not-real',model='test-model',approved=True,requestId=str(uuid.uuid4()))

class AlbumChecks(unittest.TestCase):
    def setUp(self):
        temp=tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.db=api.Diary(temp.name)
        self.album=self.db.album
        self.card=dict(image=frame(jpeg()),approved=True,day=today,replace='',kind='local')
    def read(self):
        return self.db.handle('dayPhotos',{'day':today})
    def test_encrypt_separate_and_delete(self):
        db=self.db
        db.handle('memo',dict(day=today,note='never-send-me'))
        unchanged=db.file.read_bytes()
        demo=row();self.assertTrue(db.handle('addPhoto',demo)['kept'])
        db.handle('addPhoto',demo)
        self.assertEqual(len(self.read()['photos']),1)
        self.assertEqual(db.handle('list',{})['photoDays'],[today])
        self.assertNotIn('image',json.dumps(db.handle('list',{})))
        a=db.handle('keepCard',self.card)['id']
        with self.assertRaises(AlbumError):db.handle('keepCard',self.card)
        self.assertNotEqual(a,db.handle('keepCard',{**self.card,'replace':a})['id'])
        files=list(self.album.folder.rglob('*.bin'))
        self.assertEqual(len(files),2)
        for p in files:
            enc=p.read_bytes()
            self.assertNotIn(b'image/jpeg',enc)
            self.assertNotIn(demo['id'].encode(),enc)
            self.assertNotIn(jpeg(),enc)
            self.assertIn(b'image/jpeg',api.crypt(enc,False))
        for k in ('clearPhotos','deleteCard'):
            with self.assertRaises(AlbumError):db.handle(k,dict(day=today,confirmed=False))
        db.handle('clearPhotos',dict(day=today,confirmed=True))
        self.assertTrue(self.read()['card']);self.assertFalse(self.read()['photos'])
        self.assertEqual(db.file.read_bytes(),unchanged)
        db.handle('addPhoto',demo)
        db.handle('clear',dict(confirmed=True))
        self.assertFalse(self.read()['card']);self.assertFalse(self.read()['photos'])
        self.assertFalse(list(self.album.folder.rglob('*.bin')))
    def test_keep_seven_local_dates_dont_touch_postcards(self):
        self.db.handle('addPhoto',row())
        for delta in (6,7,8):
            date=offset(delta)
            self.db.handle('keepCard',{**self.card,'day':date})
            (self.album.photos/(date+'.bin')).write_bytes((self.album.photos/(today+'.bin')).read_bytes())
        unrelated=self.album.photos/'other.bin';unrelated.write_bytes(b'not an album')
        lost=self.album.photos/(today+'.tmp');lost.write_bytes(b'partial write')
        result=self.db.handle('list',{})
        self.assertEqual(result['photoDays'],[offset(6),today])
        self.assertEqual(result['cardDays'],[offset(8),offset(7),offset(6)])
        self.assertFalse(lost.exists());self.assertTrue(unrelated.exists())
        self.db.handle('clear',dict(confirmed=True))
        self.assertTrue(unrelated.exists())
    def test_cap_and_replacement(self):
        rows=[row() for i in range(LIMIT+2)]
        for r in rows[:LIMIT]:self.db.handle('addPhoto',r)
        with patch('art_local.secrets.randbelow',return_value=LIMIT):
            self.assertFalse(self.db.handle('addPhoto',rows[-2])['kept'])
        with patch('art_local.secrets.randbelow',return_value=0):
            self.assertTrue(self.db.handle('addPhoto',rows[-1])['kept'])
        ids=[v['id'] for v in self.read()['photos']]
        self.assertEqual(len(set(ids)),24);self.assertNotIn(rows[0]['id'],ids)
        self.assertIn(rows[-1]['id'],ids)
        self.db.handle('deletePhoto',dict(id=ids[0],day=today))
        self.assertEqual(len(self.read()['photos']),23)
    def test_damaged_file_can_be_removed_alone(self):
        self.db.handle('addPhoto',row());self.db.handle('keepCard',self.card)
        p=self.album.photos/(today+'.bin');p.write_bytes(b'impossible')
        with self.assertRaises(AlbumError):self.read()
        self.assertTrue(p.exists())
        self.db.handle('clearPhotos',dict(day=today,confirmed=True))
        self.assertTrue(self.read()['card'])
    def test_no_exif_links_or_extra_data(self):
        good=jpeg()
        def mark(tag,stuff):
            return good[:2]+b'\xff'+bytes([tag])+(len(stuff)+2).to_bytes(2,'big')+stuff+good[2:]
        self.assertEqual(clean_frame(frame(mark(0xe2,b'ICC_PROFILE\x00demo'))),frame(good))
        for data in (mark(0xe1,b'Exif\x00\x00unsafe'),mark(0xe2,b'other'),mark(0xfe,b'comment'),good+b'append',b'no',good[:90]):
            with self.assertRaises(AlbumError):clean_frame(frame(data))
        for obj in [{'approved':False},{'image':'http://example.com/x'},{'id':'../'}, {'stamp':0},{'note':'private'}]:
            with self.assertRaises(AlbumError):self.db.handle('addPhoto',{**row(),**obj})
        for d in ('../a','20250205',offset(-1),None):
            with self.assertRaises(AlbumError):self.db.handle('dayPhotos',{'day':d})
        for response in ({'data':[{'url':'https://example.org/secret'}]},{'data':[{'b64_json':'<svg>'}]},{'data':[]},{'data':[{},{}]}):
            with self.assertRaises(AlbumError):result_image(response)
        for text in ('你必须接受治疗。','https://example.org','<script>','算了','天'*35):
            with self.assertRaises(AlbumError):greeting_result({'choices':[{'message':{'content':text}}]})
    def test_one_consent_one_route_no_replay(self):
        attempts=[]
        def fake(*a):
            attempts.append(a)
            if a[1].endswith('/generations'):return {'data':[{'b64_json':frame(jpeg()).split(',')[1]}]}
            return {'choices':[{'message':{'content':'送你一只会发光的纸飞机。'}}]}
        s=serve(self.db.file.parent,fake)
        self.addCleanup(s.server_close);self.addCleanup(s.shutdown)
        def post(path,obj,status=200,headers=None):
            h={'X-Session':s.token,'Content-Type':'application/json','Origin':'http://'+s.host,**(headers or {})}
            conn=http.client.HTTPConnection('127.0.0.1',s.server_port,timeout=4)
            try:
                conn.request('POST','/api/'+path,api.encode(obj),h)
                response=conn.getresponse();body=json.loads(response.read())
                self.assertEqual(response.status,status,(path,body))
                return body
            finally:conn.close()
        for endpoint in ('dayPhotos','photoMode','illustrate','greeting','keepCard'):
            post(endpoint,{},403,{'X-Session':'wrong'})
            post(endpoint,{},403,{'Origin':'http://bad.invalid'})
        r=row()
        post('addPhoto',r,400)
        permit1=post('photoMode',{'enabled':True})['permit']
        permit2=post('photoMode',{'enabled':True})['permit']
        post('photoMode',{'enabled':False,'permit':permit1})
        post('addPhoto',{**r,'permit':permit1},400)
        post('addPhoto',{**r,'permit':permit2})
        post('photoMode',{'enabled':False,'permit':permit2})
        post('addPhoto',{**row(),'permit':permit2},400)
        basic={'day':today,'ids':[r['id']],'protocol':'images'}
        for extra in ({'approved':False},{'ids':[]},{'ids':[r['id']]*2},{'theme':'x'},{'ids':['0'*32]},{'note':'secret'},{'model':'https://example.org'}):
            post('illustrate',{**post_key(),**basic,**extra},400)
        post('greeting',{**post_key(),**basic},400)
        post('greeting',{**post_key(),'approved':False},400)
        self.assertFalse(attempts)
        req=post_key()
        post('illustrate',{**req,**basic})
        post('illustrate',{**req,**basic},400)
        post('greeting',req,400)
        post('greeting',post_key())
        self.assertEqual(len(attempts),2)
        self.assertEqual(attempts[0][-1]['image'],r['image'])
        self.assertEqual(set(attempts[0][-1]),{'model','prompt','image','size','response_format','watermark'})
        self.assertNotIn('image',attempts[1][-1])
        self.assertTrue(all(today not in str(a[-1]) and req['key'] not in str(a[-1]) for a in attempts))
        post('deletePhoto',{'day':today,'id':r['id']})
        post('illustrate',{**post_key(),**basic},400)
        self.assertEqual(len(attempts),2)
        post('photoMode',{'enabled':True})
        post('close',{})
        self.assertFalse(s.photoPermit)

if __name__=='__main__':unittest.main()
