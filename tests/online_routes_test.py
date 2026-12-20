"""Consent and routing tests without real media, keys, DNS, or a remote provider."""
import json, tempfile, unittest
from probe import api
from system_test import packet
from album_test import row, post_key, today

def custom(data,protocol,base='https://cloud.example.org/customer/v1'):
    return {**data,'base':base,'protocol':protocol,'model':'sample/route-1:latest','provider':'custom'}

def response(s):
    return dict(status='completed',output=[dict(type='message',content=[dict(type='output_text',text=s)])])

class Routes(unittest.TestCase):
    def setUp(self):
        folder=tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.d=api.Diary(folder.name)
        self.addCleanup(self.d.recordings.release)
        self.sent=[]

    def capture(self,reply):
        def mock(host,path,key,body):
            self.sent.append((host,path,key,body))
            self.assertEqual(host,'cloud.example.org')
            self.assertNotIn(key,json.dumps(body))
            self.assertNotIn('requestId',body)
            self.assertNotIn('thinking',body)
            self.assertEqual(body['model'],'sample/route-1:latest')
            return reply
        return mock

    def test_response_review_image_only(self):
        obj=custom(packet(),'responses','https://cloud.example.org/customer/v1/responses')
        self.assertEqual(api.review(obj,self.capture(response('{"labels":["eyes"]}')))['labels'],['eyes'])
        host,path,key,body=self.sent[0]
        self.assertEqual(path,'/customer/v1/responses')
        self.assertEqual(obj['key'],key)
        self.assertFalse(body['store'])
        content=body['input'][0]['content']
        self.assertEqual([x['type'] for x in content],['input_image']*3+['input_text'])
        self.assertNotIn('input_audio',str(body))
        self.assertEqual(api.review(obj,self.capture(response('{"labels":["cough"]}')))['label'],'unclear')
        self.assertEqual(api.review(obj,self.capture(dict(response('{"labels":["eyes"]}'),status='failed')))['label'],'unclear')

    def test_audio_requires_explicit_chat_and_audio(self):
        obj=custom(packet('audio'),'chat')
        self.assertEqual(api.review(obj,self.capture({'choices':[{'message':{'content':'{"label":"cough"}'}}]}))['label'],'cough')
        self.assertEqual(self.sent[0][1],'/customer/v1/chat/completions')
        self.assertNotIn('image_url',str(self.sent[0][3]))
        for proto in ['images','responses','bad',None]:
            with self.assertRaises(api.UserError):api.review(dict(obj,protocol=proto),self.capture({}))
        self.assertEqual(len(self.sent),1)

    def test_independent_postcard_endpoints(self):
        photo=row()
        self.d.handle('addPhoto',photo)
        req=custom(dict(post_key(),day=today,ids=[photo['id']],key='drawing-only'),'images')
        answer=api.postcard(req,True,self.d,self.capture({'data':[{'b64_json':photo['image'].split(',')[1]}]}))
        self.assertEqual(answer['image'],photo['image'])
        self.assertEqual(self.sent[0][1:3],('/customer/v1/images/generations','drawing-only'))
        self.assertEqual(self.sent[0][3]['image'],photo['image'])
        self.assertNotIn('day',self.sent[0][3])
        for mode in ('responses','chat'):
            line='晚风送来一枚小小的月亮。'
            result=response(line) if mode=='responses' else dict(choices=[dict(message=dict(content=line))])
            reply=api.postcard(custom(post_key(),mode),False,self.d,self.capture(result))
            self.assertEqual(reply['line'],line)
            self.assertNotIn('image',str(self.sent[-1][-1]))
        self.assertEqual([t[1] for t in self.sent[1:]],['/customer/v1/responses','/customer/v1/chat/completions'])

    def test_no_fallback_on_wrong_endpoint_or_missing_consent(self):
        for endpoint in ('/chat/completions','/responses','/images/generations'):
            base='https://cloud.example.org/v1'+endpoint
            for proto in ('chat','responses','images'):
                if api.gateway.ROUTES[proto]==endpoint:continue
                with self.assertRaises(api.UserError):api.endpoint('custom',base,proto)
        for arg in ({'approved':False},{'key':'x\ny'},{'base':api.ARK+'?private=1'},{'base':'http://example.org'},
                    {'base':'https://api.example.net/./foo'},{'base':'https://127.0.0.1'},
                    {'base':'https://example@cloud.example.org/'},{'provider':'ark'},{'protocol':'unknown'},
                    {'model':'https://example.org'}):
            with self.assertRaises((api.UserError,api.AlbumError)):
                api.postcard(dict(custom(post_key(),'responses'),**arg),False,self.d,self.capture({}))
            with self.assertRaises(api.UserError):
                api.review(dict(custom(packet(),'responses'),**arg),self.capture({}))
        with self.assertRaises(api.UserError):api.postcard(custom(post_key(),'chat'),True,self.d,self.capture({}))
        with self.assertRaises(api.UserError):api.postcard(custom(post_key(),'images'),False,self.d,self.capture({}))
        self.assertFalse(self.sent)

if __name__=='__main__':unittest.main()
