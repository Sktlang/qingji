"""Review policy with synthetic encrypted sources and an offline stand-in."""
import json,unittest,threading
import dual_test as sample
import review_service as svc

def custom(proto='chat'):
    return dict(base='https://vision.example.net/v1',protocol=proto,model='vendor/test-vision',key='temporary-example-only')

class Review(unittest.TestCase):
    def setUp(self):
        f=self.f=sample.AV();f.setUp()
        self.addCleanup(f.doCleanups)
        self.images=[sample.jpeg()]*2

    def send(self,e):
        f=self.f
        return f.cloud.send(dict(key=e['key'],permit=f.permit,epoch=0,images=self.images,retry=False))

    def test_no_forward_no_bad_urls(self):
        def never():self.fail('used a system key for a custom URL')
        for url in ['file:///x','https://127.0.0.1','https://x.y:9000','http://x.net',
                    'https://key@foo.com','https://x.net/v1?k=1','https://x.net/../j',
                    'https://x.net/responses','https://x.net//ao']:
            with self.assertRaises(ValueError):svc.configure(dict(custom(),base=url),never)
        for p in ('chat','responses'):
            service=svc.configure(custom(p),never)
            self.assertEqual(service.path,'/v1'+svc.VALID_ENDS[p])
            self.assertNotIn(custom()['key'],repr(service))
        with self.assertRaises(ValueError):svc.configure(dict(custom(),key=''),never)

    def test_no_preset_no_environment_fallback(self):
        f=self.f
        f.cloud.stop()
        for fields in ({},dict(service=None),dict(service=dict(custom(),key='')),dict(service=custom(),approved=False)):
            with self.assertRaises(ValueError):
                f.cloud.toggle({**dict(enable=True,approved=True),**fields})
            self.assertIsNone(f.cloud.service)
            self.assertFalse(f.cloud.permit)
        with self.assertRaises(ValueError):
            f.cloud.probe(dict(approved=True,service=dict(custom(),key='')))
        self.assertFalse(f.calls)

    def test_different_motion_survives_and_no_local_information_sent(self):
        f=self.f;rid=f.recording(add_voice=False)
        q=f.check();e=q['longs'][0]['items'][0]
        self.assertEqual((e['local'],e['motion']),('possible','mixed'))
        f.permit=f.cloud.toggle(dict(enable=True,approved=True,service=custom()))['permit']
        def inspect(host,path,key,body):
            self.assertEqual((host,path,key),('vision.example.net','/v1/chat/completions',custom()['key']))
            self.assertEqual(body['model'],custom()['model'])
            parts=body['messages'][0]['content']
            self.assertEqual([c['type'] for c in parts],['text','image_url','image_url'])
            self.assertNotIn(rid,str(body));self.assertNotIn(key,str(body))
            self.assertNotIn('input_audio',str(body))
            return dict(choices=[dict(message=dict(content=json.dumps(dict(motion='nose',verdict='possible',evidence='abrupt'))))])
        f.cloud.transmit=inspect
        self.assertEqual(self.send(e)['status'],'done')
        q=f.check();r=q['longs'][0]
        self.assertTrue(r['different'] and r['conflict'] and r['pending'])
        self.assertEqual(r['items'][0]['triage'],'different')
        self.assertNotIn(custom()['key'],str(f.d.study.profile()))
        f.cloud.stop()
        self.assertIsNone(f.cloud.service)

    def test_discard_pure_visual_without_erasing_recording(self):
        f=self.f;rid=f.recording(add_voice=False)
        e=f.check()['longs'][0]['items'][0]
        before=f.check('recordDetail',id=rid)
        f.cloud.transmit=lambda *a:sample.packet(motion='none')
        self.assertEqual(self.send(e),dict(status='discarded',reason='ordinary'))
        for _ in range(2):
            q=f.check()
            self.assertEqual((q['longs'],q['discarded']),([],1))
            d=f.d.study.profile()['dual']
            self.assertFalse(d['cloud'] or d['reviews'] or d['original'])
        self.assertEqual(before,f.check('recordDetail',id=rid))
        with self.assertRaises(ValueError):self.send(e)
        f.check('recordDelete',id=rid,confirmed=True)
        self.assertEqual(f.check()['discarded'],0)

    def test_voice_kept_even_if_visual_ordinary(self):
        f=self.f;f.recording()
        e=next(e for e in f.check()['longs'][0]['items'] if e['kind']=='largeFace')
        f.cloud.transmit=lambda *a:sample.packet(motion='none')
        self.assertEqual(self.send(e)['status'],'done')
        q=f.check()
        self.assertTrue(q['longs'][0]['both'] and q['longs'][0]['pending'])
        self.assertEqual(q['discarded'],0)

    def test_human_edit_while_awaiting(self):
        f=self.f;f.recording(add_voice=False)
        e=f.check()['longs'][0]['items'][0]
        entered=threading.Event();finish=threading.Event()
        def slow(*a):
            entered.set();finish.wait(4)
            return sample.packet(motion='none')
        f.cloud.transmit=slow
        result=[]
        t=threading.Thread(target=lambda:result.append(self.send(e)));t.start()
        try:
            self.assertTrue(entered.wait(5))
            f.check('dualReview',epoch=0,key=e['key'],label='possible',together='unsure')
        finally:finish.set();t.join(4)
        self.assertEqual(result[0]['status'],'done')
        self.assertEqual(f.check()['longs'][0]['items'][0]['human'],'possible')

    def test_invalid_output_not_deleted(self):
        f=self.f;f.recording(add_voice=False)
        e=f.check()['longs'][0]['items'][0]
        f.cloud.transmit=lambda *a:sample.packet()
        self.assertEqual(self.send(e)['status'],'failed')
        self.assertEqual(len(f.check()['longs']),1)
        for m in ('unknown','head','other'):
            with self.assertRaises(ValueError):svc.parse(f.cloud.service,sample.packet(motion=m))

    def test_only_synthetic_tiles_to_probe(self):
        from PIL import Image
        import io,base64
        def mock(host,path,key,data):
            self.assertEqual((host,path,key,data['model']),('vision.example.net','/v1/chat/completions',custom()['key'],custom()['model']))
            content=data['messages'][0]['content']
            self.assertEqual(len(content),3)
            colors=[]
            for i in content[1:]:
                image=Image.open(io.BytesIO(base64.b64decode(i['image_url']['url'].split(',')[1])))
                self.assertEqual(image.size,(128,128))
                r,g,b=image.getpixel((3,4))
                colors.append('BLUE' if b>200 else 'YELLOW' if r>180 and g>180 else 'RED' if r>180 else 'GREEN')
            return {'choices':[{'message':{'content':','.join(colors)}}]}
        self.f.cloud.transmit=mock
        self.assertEqual(self.f.cloud.probe(dict(approved=True,service=custom()))['status'],'done')
        with self.assertRaises(ValueError):self.f.cloud.probe(dict(approved=True,service=custom(),images=self.images))
if __name__=='__main__':unittest.main()
