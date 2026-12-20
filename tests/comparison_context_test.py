"""Offline comparison authorization on temporary, synthetic recordings only."""
import unittest
import uuid
from unittest.mock import patch

from anticipation_test import offsets, packet
import dual_local as dual
import dual_test as sample
import fusion_local as fusion
from recording_local import WEBM


class ContextPermission(unittest.TestCase):
    def setUp(self):
        fixture = sample.AV()
        fixture.setUp()
        self.addCleanup(fixture.doCleanups)
        self.check, self.study, self.start = fixture.check, fixture.d.study, fixture.t
        self.image = sample.jpeg()
        self.calls = []
        self.cloud = dual.Cloud(self.study, self.transmit)
        self.reply = packet(cues=['eyes'])

    def transmit(self, host, path, key, body):
        self.calls.append(body)
        return self.reply

    def permit(self, **options):
        return self.cloud.toggle(dict(enable=True, approved=True, extended=True,
                                      service=sample.review_fixture(), **options))['permit']

    def capture(self, *sources):
        rid = uuid.uuid4().hex
        start, end = self.start, self.start+10000*(len(sources)+1)
        with patch('recording_local.now', return_value=start):
            self.check('recordStart', id=rid, approved=True, stamp=start, config='normal-1011', audio=True)
        self.study.diary.recordings.chunk(rid, 0, 0, start, end, WEBM+b'synthetic')
        self.check('recordSeal', id=rid, part=0, end=end, reason='stop')
        self.check('recordFinish', id=rid, end=end, failed=False)
        events, short, voices = [], [], []
        for i, source in enumerate(sources, 1):
            t = start+10000*i
            if source=='shriek':
                voices.extend(sample.vol(t+j) for j in range(64,2500,64))
            elif source=='bookmark':
                short.append(dict(start=t,end=t+200))
            else:
                for name in (('eyes','throat') if source=='mixed' else (source,)):
                    events.append(dict(stamp=t, at=t+200, label=name, base=True, x=[.1]*12))
        flow = {k:[] for k in fusion.FLOW}
        flow['face'] = [[t,512]+[0]*13 for t in range(start,end,50)]
        n = len(flow['face'])
        job, = self.check('learnPlan')['jobs']
        self.check('learnPart', epoch=0, id=rid, part=0, tag=job['tag'],
                   data=dict(frames=n, usable=n, sound=True, events=events, gaps=[], flow=flow,
                             audit=dict(faceFound=n, poseOnly=0, shoulders=[], short=short),
                             signals=dict(largeFace=[],shriek=voices)))
        return rid

    def mark(self, index, ordinary=False):
        t = self.start+index*10000
        row, = [r for r in self.check()['queue'] if r['stamp']==t]
        self.check('learnReview', epoch=0, key=row['key'], anchor=t,
                   kind='ordinary' if ordinary else 'yes', labels=[] if ordinary else ['eyes'])

    def save(self):
        for job in self.check()['leadJobs']:
            self.check('leadSave', epoch=0, key=job['key'], image=self.image,
                       offsets=offsets(job['lo'],job['hi'],16))
        comparison, = self.check()['comparisons']
        return comparison

    def locate_voice(self):
        state = self.check()
        row, = [r for r in state['longs']+state['shortCloud'] if r['items'][0]['kind']=='shriek']
        event, = row['items']
        lo, hi = max(row['lo'],event['start']-1400), min(row['hi'],event['at']+1400)
        data = dict(epoch=0,key=event['key'],retry=False,images=[self.image]*2,offsets=offsets(lo,hi))
        with self.assertRaises(ValueError):
            self.cloud.send(dict(data,permit=self.permit(context=False)))
        self.assertFalse(self.calls)
        self.reply = packet(verdict='possible',motion='eyes',evidence='abrupt',onset=15,endFrame=20)
        result = self.cloud.send(dict(data,permit=self.permit(context=True)))
        self.assertIn('anchor',result)
        self.assertTrue(self.study.profile()['dual']['cloud'][event['key']]['requiresContext'])
        self.calls.clear()
        self.reply = packet(cues=['eyes'])
        return event['key']

    def compare(self, row, permit, retry=False, **extra):
        return self.cloud.patterns(dict(key=row['key'], epoch=0, permit=permit, retry=retry, **extra))

    def test_legacy_voice_first_rechecked_after_restart_with_ordinary_control(self):
        rid = self.capture('shriek','eyes','nose')
        key = self.locate_voice()
        self.mark(2)
        self.mark(3,ordinary=True)
        before = self.save()
        self.assertTrue(before['control'])
        # Simulate an existing archive: old results had no provenance flag.
        state = self.study.profile()
        del state['dual']['cloud'][key]['requiresContext']
        self.study.store(self.study.statefile,state)
        self.cloud = dual.Cloud(self.study,self.transmit)
        row, = self.check()['comparisons']
        self.assertTrue(row['requiresContext'])
        self.assertEqual(row,before)
        original = self.study.diary.recordings.path(rid).read_bytes()
        profile = self.study.statefile.read_bytes()
        for options in ({},{'context':False}):
            permit = self.permit(**options)
            with self.assertRaises(ValueError):
                self.compare(row,permit)
        with self.assertRaises(ValueError):
            self.compare(row,self.permit(context=False),requiresContext=False)
        self.assertFalse(self.calls)
        self.assertEqual(self.study.statefile.read_bytes(),profile)
        self.assertIsNone(self.cloud.inflight)
        for slot in range(3):
            preview = self.check('leadView',epoch=0,section='comparison',index=0,slot=slot)
            self.assertEqual(preview['positive'],slot<2)
        self.assertEqual(self.compare(row,self.permit(context=True))['status'],'done')
        self.assertEqual(len(self.calls),1)
        self.assertEqual([v['type'] for v in self.calls[0]['input'][0]['content']],
                         ['input_text']+['input_image']*3)
        for name in (rid,'requiresContext','input_audio','shriek'):
            self.assertNotIn(name,str(self.calls[0]))
        self.assertEqual(self.check()['lead']['cues'],{'eyes':1})
        self.assertEqual(self.study.profile()['reviews'],state['reviews'])
        self.assertEqual(self.study.diary.recordings.path(rid).read_bytes(),original)

    def test_legacy_short_voice_second_and_retry_require_current_permission(self):
        self.capture('eyes','throat')
        self.mark(1)
        key = self.locate_voice()
        state = self.study.profile()
        del state['dual']['cloud'][key]['requiresContext']
        self.study.store(self.study.statefile,state)
        row = self.save()
        self.assertTrue(row['requiresContext'])
        self.assertFalse(row['control'])
        self.reply = {}
        old = self.permit(context=True)
        self.assertEqual(self.compare(row,old)['status'],'failed')
        retry, = self.check()['comparisons']
        self.assertTrue(retry['requiresContext'])
        self.assertEqual(retry['status'],'failed')
        current = self.permit(context=False)
        for token in (old,current):
            with self.assertRaises(ValueError):
                self.compare(retry,token,retry=True)
        self.assertEqual(len(self.calls),1)
        self.assertEqual(self.check()['comparisons'],[retry])
        self.reply = packet(cues=['eyes'])
        self.assertEqual(self.compare(retry,self.permit(context=True),retry=True)['status'],'done')
        self.assertEqual(len(self.calls),2)
        self.assertEqual(self.check()['lead']['exploratory'],{'eyes':1})

    def test_bookmark_with_manual_visual_correction_still_originates_from_sound(self):
        self.capture('bookmark','eyes')
        self.mark(1)
        self.mark(2)
        row = self.save()
        self.assertTrue(row['requiresContext'])
        self.assertEqual(self.check()['fusion']['totals']['ahead'],[2,0,1])
        with self.assertRaises(ValueError):
            self.compare(row,self.permit())
        self.assertFalse(self.calls)
        self.assertEqual(self.compare(row,self.permit(context=True))['status'],'done')

    def test_independent_visual_and_ordinary_sources_still_allowed(self):
        self.capture('mixed','eyes','nose')
        self.mark(1)
        self.mark(2)
        self.mark(3,ordinary=True)
        row = self.save()
        self.assertIs(row['requiresContext'],False)
        self.assertTrue(row['control'])
        self.assertEqual(self.compare(row,self.permit(context=False))['status'],'done')
        self.assertEqual(self.check()['lead']['cues'],{'eyes':1})

    def test_third_sheet_can_itself_require_context(self):
        rid = self.capture('eyes','eyes','throat')
        self.mark(1)
        self.mark(2)
        self.locate_voice()
        self.check('status', key=uuid.uuid4().hex, stamp=self.start+30000, recording=rid,
                   via='replay', kind='ordinary', labels=['eyes'], intensity=0, activity='', moods=[], note='')
        self.mark(3,ordinary=True)
        jobs = sorted(self.check()['leadJobs'],key=lambda j:j['anchor'])
        self.assertEqual([j['requiresContext'] for j in jobs],[False,False,True])
        row = self.save()
        self.assertTrue(row['control'])
        self.assertTrue(row['requiresContext'])
        permit = self.permit(context=False)
        with self.assertRaises(ValueError):
            self.compare(row,permit)
        self.assertFalse(self.calls)
        self.assertEqual(self.compare(row,self.permit(context=True))['status'],'done')
        self.assertEqual(self.check()['lead']['cues'],{'eyes':1})

    def merged_note(self, source, legacy):
        rid = self.capture(source,'eyes')
        self.mark(2)
        key = self.locate_voice()
        original = self.save()
        if legacy:
            state = self.study.profile()
            del state['dual']['cloud'][key]['requiresContext']
            self.study.store(self.study.statefile,state)
        self.check('status', key=uuid.uuid4().hex, stamp=self.start+10000, recording=rid,
                   via='replay', kind='felt', labels=['eyes'], intensity=0, activity='', moods=[], note='')
        changed = self.save()
        self.assertEqual(changed['key'],original['key'])
        self.assertTrue(changed['requiresContext'])
        with self.assertRaises(ValueError):
            self.compare(changed,self.permit(context=False))
        self.assertFalse(self.calls)

    def test_later_visual_note_cannot_remove_voice_origin(self):
        self.merged_note('throat',False)

    def test_legacy_sound_only_event_survives_later_visual_note(self):
        self.merged_note('throat',True)

    def test_legacy_sound_only_bookmark_survives_later_visual_note(self):
        self.merged_note('bookmark',True)

    def test_revocation_while_preparing_comparison_prevents_dispatch(self):
        self.capture('eyes','throat')
        self.mark(1)
        self.locate_voice()
        row = self.save()
        permit = self.permit(context=True)
        load = self.study.load
        def revoke(path):
            if '-lead-' in path.name:
                self.cloud.stop()
            return load(path)
        with patch.object(self.study,'load',side_effect=revoke):
            with self.assertRaises(ValueError):
                self.compare(row,permit)
        self.assertFalse(self.calls)
        self.assertEqual(self.check()['comparisons'],[row])
        self.assertIsNone(self.cloud.inflight)


if __name__=='__main__':
    unittest.main()
