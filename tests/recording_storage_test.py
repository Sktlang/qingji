"""Only isolated, disposable storage. No devices, external requests or personal files."""
from probe import api,serve
import uuid,sqlite3,http.client,tempfile,time,unittest,json
from contextlib import closing
from unittest.mock import patch
from recording_local import RecordingError,WEBM,RESERVE,MAX_CHUNK

def key():return uuid.uuid4().hex

class LocalRecordingTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.d=api.Diary(self.temp.name)
        self.rec=self.d.recordings
        self.addCleanup(self.rec.release)
        self.rid=key()
        self.t=int(time.time()*1000)-45000
        self.begin=dict(id=self.rid,stamp=self.t,approved=True,audio=True,config='normal-1011')
        self.fragment=WEBM+b'test-local-video-and-opus-sentinel'
        self.report=dict(key=key(),stamp=self.t+12500,recording=self.rid,kind='felt',intensity=3,
            via='live',labels=['eyes','nose','throat'],moods=['有点痒','有预感'],activity='学习',note='private-status-sentinel')
        self.cue=dict(id=self.rid,key=key(),stamp=self.t+12100,trigger=self.t+12300,labels=['eyes'],
                      kind='auto',activity='private-activity',scores=[])
    def action(self,name,**payload):
        return self.d.handle('record'+name,{'id':self.rid,**payload})
    def start(self):
        return self.d.handle('recordStart',self.begin)
    def write(self,i=0,seq=0,start=1000,end=13500,data=None):
        with self.d.exclusive():
            return self.rec.chunk(self.rid,i,seq,self.t+start,self.t+end,self.fragment if data is None else data)
    def stop(self,end=14000,reason='stop'):
        self.action('Seal',part=0,end=self.t+end,reason=reason)
        return self.action('Finish',end=self.t+end,failed=False)
    def test_require_explicit_start_and_valid_camera_config(self):
        for changes in [{'id':'*'},{'approved':False},{'approved':1},{'audio':1},{'extra':0},
                        {'config':'normal-0010'},{'config':'low-1100'},{'stamp':0}]:
            self.assertRaises(RecordingError,self.d.handle,'recordStart',self.begin|changes)
        self.assertFalse(self.rec.files())
        self.assertRaises(RecordingError,self.write)
    def test_face_labels_and_video_stall_round_trip(self):
        self.start();self.write()
        for labels in [['lookUp'],['lookUp','mouth']]:
            self.d.handle('recordCue',self.cue|dict(labels=labels))
        self.d.handle('status',self.report|dict(labels=['mouth','lookUp']))
        self.stop(reason='stall')
        stored=self.action('Detail')
        self.assertEqual(stored['parts'][0]['reason'],'stall')
        self.assertEqual(stored['cues'][0]['labels'],['lookUp','mouth'])
        self.assertEqual(stored['notes'][0]['labels'],['mouth','lookUp'])
    def test_single_writer_survives_conflict(self):
        self.start();self.write()
        other=api.Diary(self.temp.name)
        self.addCleanup(other.recordings.release)
        self.assertRaises(RecordingError,other.handle,'recordStart',self.begin|{'id':key()})
        self.assertRaises(RecordingError,other.handle,'recordDelete',dict(id=self.rid,confirmed=True))
        self.assertRaises(RecordingError,other.handle,'clear',dict(confirmed=True))
        self.assertEqual(self.action('Read',part=0),self.fragment)
        self.stop()
        other.handle('recordStart',self.begin|{'id':key()})
    def test_order_and_identical_retry(self):
        self.start()
        self.assertRaises(RecordingError,self.write,i=1)
        self.assertRaises(RecordingError,self.write,seq=1)
        self.assertRaises(RecordingError,self.write,data=b'no-webm')
        self.assertRaises(RecordingError,self.write,data=WEBM+bytes(MAX_CHUNK))
        size=self.write()['bytes']
        self.assertEqual(size,self.write()['bytes'])
        self.assertRaises(RecordingError,self.write,data=self.fragment+b'other')
        self.assertRaises(RecordingError,self.write,seq=2,data=b'again')
        self.assertRaises(RecordingError,self.write,i=1,start=13900,end=14100)
        self.write(seq=1,end=14000,data=b'next')
        self.stop()
        self.assertEqual(self.action('Read',part=0),self.fragment+b'next')
        self.assertRaises(RecordingError,self.write)
        self.assertRaises(RecordingError,self.d.handle,'recordStart',self.begin)
        self.assertIsNone(self.rec.lease)
    def test_low_space_and_tail_recovery(self):
        with patch.object(self.rec,'free',return_value=RESERVE-1):
            self.assertRaisesRegex(RecordingError,'剩余空间',self.start)
        self.start();self.write()
        with patch.object(self.rec,'free',return_value=RESERVE+1):
            self.assertRaisesRegex(RecordingError,'剩余空间',self.write,seq=1,end=15000,data=b'tail')
        info=self.action('Finish',end=self.t+15100,failed=True)
        self.assertEqual(info['state'],'interrupted')
        self.assertEqual(self.action('Read',part=0),self.fragment)
        self.assertIsNone(self.rec.lease)
    def test_restart_after_unclean_exit(self):
        self.start();self.write()
        self.rec.release()
        reopened=api.Diary(self.temp.name)
        info=reopened.handle('recordIndex',{})['items'][0]
        self.assertEqual(info['state'],'interrupted')
        self.assertEqual(reopened.handle('recordRead',dict(id=self.rid,part=0)),self.fragment)
    def test_encrypted_cues_and_notes(self):
        self.start();self.write()
        self.d.handle('recordCue',self.cue)
        self.cue.update(labels=['eyes','nose','throat'],scores=[109,148,-1],trigger=self.t+12400)
        self.d.handle('recordCue',self.cue)
        self.d.handle('status',self.report)
        self.stop()
        detail=self.action('Detail')
        self.assertEqual(len(detail['cues']),1)
        self.assertEqual(detail['cues'][0]['clip'],dict(start=self.t+2400,end=self.t+12400))
        self.assertEqual(detail['notes'][0]['clip'],dict(start=self.t+2500,end=self.t+12500))
        self.assertFalse(self.d.dayfiles())
        raw=self.rec.path(self.rid).read_bytes()
        for sentinel in [self.fragment,b'private-activity',b'private-status-sentinel',b'throat',b'normal-1011']:
            self.assertNotIn(sentinel,raw)
        self.assertNotIn(b'private-status-sentinel',self.d.file.read_bytes())
        self.assertEqual(self.action('Read',part=0),self.fragment)
    def test_edit_preserves_source_and_never_implicitly_recounts(self):
        self.start();self.write()
        saved=self.d.handle('status',self.report)['item']
        self.stop()
        self.d.handle('status',self.report)
        self.assertEqual(len(self.d.read()['items']),1)
        for changes in [{'recording':''},{'via':'manual'},{'stamp':self.t+10500},{'version':2}]:
            self.assertRaises(api.UserError,self.d.handle,'status',self.report|{'version':0}|changes)
        changed=self.report|dict(version=0,kind='ordinary',intensity=0,note='我后来想起是打喷嚏')
        updated=self.d.handle('status',changed)['item']
        self.assertEqual(updated['clip'],saved['clip'])
        self.assertEqual(updated['version'],1)
        self.assertRaises(api.UserError,self.d.handle,'status',changed)
        self.assertEqual(self.action('Detail')['notes'][0],updated)
        self.assertFalse(self.d.dayfiles())
        self.assertRaises(RecordingError,self.action,'Delete',confirmed=1)
        self.action('Delete',confirmed=True)
        self.assertFalse(self.rec.path(self.rid).exists())
        self.assertEqual(self.d.read()['items'][0],updated)
        self.d.handle('status',changed|{'version':1})
        self.assertRaises(RecordingError,self.d.handle,'status',self.report|{'key':key()})
    def test_cue_validation_and_dismiss(self):
        self.start();self.write()
        for changes in [{'labels':['eyes','eyes']},{'labels':['other']},{'scores':[1,2]},
                        {'scores':[5,8,1051]},{'extra':'unexpected'},{'trigger':self.t+11000},
                        {'trigger':self.t+19900},{'activity':'x'*25}]:
            self.assertRaises(RecordingError,self.d.handle,'recordCue',self.cue|changes)
        self.d.handle('recordCue',self.cue)
        self.assertRaises(RecordingError,self.d.handle,'recordCue',self.cue|dict(kind='weak'))
        self.d.handle('recordCue',self.cue|dict(kind='dismissed'))
        self.assertRaises(RecordingError,self.d.handle,'recordCue',self.cue)
        self.stop()
        self.assertEqual(self.action('Detail')['cues'][0]['kind'],'dismissed')
    def test_reject_invalid_status(self):
        self.start();self.write();self.stop()
        for changes in [{'labels':['nose','nose']},{'moods':['有点痒','没感觉']},{'intensity':True},
                        {'kind':'quiet'},{'note':'哈'*241},{'activity':'读'*25},{'via':'device'},
                        {'clip':{}},{'version':False}]:
            self.assertRaises(api.UserError,self.d.handle,'status',self.report|changes)
        for changes in [{'recording':'bad'},{'stamp':self.t-100},{'stamp':self.t+14500}]:
            self.assertRaises(RecordingError,self.d.handle,'status',self.report|changes)
        self.assertFalse(self.d.read()['items'])
    def test_missing_fragment_keeps_other_parts_readable(self):
        self.start();self.write()
        self.action('Seal',part=0,end=self.t+14000,reason='away')
        self.write(i=1,start=15000,end=16500)
        self.action('Seal',part=1,end=self.t+16500,reason='stop')
        self.action('Finish',end=self.t+16500,failed=False)
        with closing(sqlite3.connect(self.rec.path(self.rid))) as db:
            db.execute('delete from fragments where part=0');db.commit()
        self.assertRaises(RecordingError,self.action,'Read',part=0)
        self.assertEqual(self.action('Read',part=1),self.fragment)
    def test_corrupt_index_is_not_overwritten(self):
        self.start();self.write();self.stop()
        damaged=self.rec.path(key());damaged.write_bytes(b'broken')
        rows=self.d.handle('recordIndex',{})['items']
        self.assertEqual([x['state'] for x in rows],['saved','unreadable'])
        self.assertRaises(RecordingError,self.d.handle,'recordDetail',dict(id=damaged.stem))
        self.assertEqual(damaged.read_bytes(),b'broken')
    def test_clear_all_removes_only_the_expected_files(self):
        self.start();self.write();self.d.handle('status',self.report);self.stop()
        neighbor=self.rec.folder/'other.txt';neighbor.write_bytes(b'keep')
        self.d.handle('clear',{'confirmed':True})
        self.assertFalse(self.rec.files() or self.d.file.exists())
        self.assertEqual(neighbor.read_bytes(),b'keep')
    def test_loopback_requires_a_valid_session_and_matching_origin(self):
        s=serve(self.temp.name,lambda *a: self.fail('unexpected remote request'))
        try:
            def post(name,data,changes={}):
                conn=http.client.HTTPConnection('127.0.0.1',s.server_port,timeout=4)
                try:
                    headers={'Content-Type':'application/json','Origin':'http://'+s.host,'X-Session':s.token}
                    conn.request('POST','/api/'+name,data if isinstance(data,bytes) else api.encode(data),headers|changes)
                    r=conn.getresponse();r.read();return r.status
                finally:conn.close()
            self.assertEqual(post('recordStart',self.begin,{'X-Session':''}),403)
            self.assertEqual(post('recordStart',self.begin,{'Origin':'https://example.invalid'}),403)
            self.assertEqual(post('recordStart',self.begin),200)
            chunk={'Content-Type':'application/octet-stream','X-Recording':self.rid,'X-Seq':'0','X-Part':'0',
                   'X-Start':str(self.t+1000),'X-End':str(self.t+13500)}
            self.assertEqual(post('recordChunk',self.fragment,chunk|{'X-Session':''}),403)
            self.assertEqual(post('recordChunk',self.fragment,chunk),200)
            self.assertEqual(post('recordRead',dict(id=self.rid,part=0),{'X-Session':''}),403)
            self.assertEqual(post('recordRead',dict(id=self.rid,part=0)),200)
            self.assertEqual(post('recordRead',dict(id=self.rid,part=1)),400)
            self.assertEqual(post('close',{}),200)
            self.assertFalse(s.diary.recordings.lease)
        finally:s.shutdown();s.server_close()

if __name__=='__main__':unittest.main()
