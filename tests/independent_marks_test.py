"""Synthetic intervention clocks. No browser, device, archive, or network."""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import anticipation_local as early
import forecast_local as forecast
import fusion_local as f
import support_local as support


T = 15000


def stream(*, pulse=False, audio=False, cut=None, reason='away', missing=False, gap=None):
    bounds = [(0, 45000)] if cut is None else [(0, cut), (cut, 45000)]
    parts, data = [], {}
    for i, (a, b) in enumerate(bounds):
        part = dict(part=i, start=a, end=b, reason=reason if i==0 and cut else 'stop', bytes=1)
        parts.append(part)
        if missing and i == 0:
            continue
        flow = {k: [] for k in f.FLOW}
        for t in range(a, b, 50):
            if gap and gap[0] <= t < gap[1]:
                continue
            flow['face'].append([t, 512, 512*int(pulse and t==11200),
                                 512*int(t in (13400,13500))] + [0]*11)
            if audio:
                flow['sound'].append([t, 512] + [0]*5)
                flow['classes'].append([t, 512] + [0]*6)
        data[i] = dict(flow=flow, sound=audio)
        f.verify(data[i],part)
    return f.Timeline(parts,data)


def two_features(key):
    # A prior pulse anywhere in the prefix AND a current cue. The only
    # possible consecutive highs are at 13.4 and 13.5 seconds.
    return dict(schema=f.SCHEMA, enabled=[key], centre=[0.]*f.DIM, scale=[1.]*f.DIM,
                offset=[0.,0.], kernel=[[4.*(i==1),4.*(i==2)] for i in range(3*f.DIM)],
                projection=[[w if k==key else 0. for k in f.OUTPUTS]
                            for w in (0.,10.,0.,0.,240.,0.)], bias=[-15.]*len(f.OUTPUTS))


def action(at=T, review='yes'):
    return dict(id='r', key='event-'+str(at), stamp=at, anchor=at, active=False,
                proposals=['eyes'], correct=['eyes'] if review=='yes' else [],
                review=review, reason=[])


class IndependentMarks(unittest.TestCase):
    def setUp(self):
        self.run = dict(session=1, active=False, audio=False, clicks=[], urges=[])
        self.runs = {'r':self.run}
        self.book = dict(calm={},prompts={})
        self.state = dict(support={'r':self.book})
        self.lines = {'r':stream()}

    def mark(self, positive=True):
        self.run['clicks'] = [T]
        self.run['urges'] = [('u',T)] if positive else []
        self.book['calm'] = {} if positive else {'c':T}

    def prompt(self, decision, answer, delivery=None):
        at = decision+100 if delivery is None else delivery
        self.book['prompts']['p'] = dict(key='p', decision=decision, at=at,
                                        answer=answer, outcome='none', updated=at+900)
        support.annotate_runs(self.state,self.runs)

    def marks(self, targets=()):
        return support.opportunity_rows(self.state,self.runs,self.lines,targets)

    def targets(self, *events):
        summary = dict(_runs=self.runs,_timelines=self.lines,longs=[])
        return early.raw_targets(self.state,summary,list(events) or [action()])

    def test_one_frame_changes_replay_but_not_the_training_proof(self):
        self.mark()
        for key in ('opportunity','ahead'):
            model = two_features(key)
            proofs, streams, alarms, hits = [], [], [], []
            for pulse in (False,True):
                self.lines['r'] = stream(pulse=pulse)
                self.run['clicks'] = [T]
                if key=='opportunity':
                    rows = self.marks()[0]
                else:
                    rows = [r for r in f.timed_rows(self.targets(),self.lines)[0] if r['tag']=='ahead']
                self.assertEqual(len(rows),1)
                proofs.append(f.signature(rows,self.lines))
                streams.append(f.replay_proof(rows,self.lines))
                trace = forecast.replay(model,self.lines['r'])
                alarms.append(trace['ahead'])
                hits.append(forecast.measure({'r':trace},rows,key)['hits'])
                self.run['clicks'] = [11200,T]
                self.assertFalse(self.marks()[0])
                self.assertFalse(self.targets()[0]['clean'])
            self.assertEqual(proofs[0],proofs[1])
            self.assertNotEqual(streams[0],streams[1])
            self.assertEqual(alarms,[[],[13500]])
            self.assertEqual(hits,[0,1])

    def test_exact_first_confirmation_clock_and_previous_click(self):
        for audio, history in ((False,4320),(True,5505)):
            self.run['audio'] = audio
            self.lines['r'] = stream(audio=audio)
            for positive in (True,False):
                self.mark(positive)
                event = action(review='yes' if positive else 'ordinary')
                for click, allowed in ((T-history-1,True),(T-history,False),
                                       (T-1,False),(T+1,True)):
                    with self.subTest(audio=audio, positive=positive, click=click):
                        self.run['clicks'] = [T,click]
                        self.assertEqual(bool(self.marks()[0]),allowed)
                        self.assertEqual(self.targets(event)[0]['clean'],allowed)

    def test_incomplete_prefix_and_pause_do_not_remove_action_class(self):
        self.mark()
        for line in (stream(cut=10900), stream(cut=10900,reason='split',missing=True),
                     stream(gap=(10700,11300)), None):
            self.lines = {} if line is None else {'r':line}
            self.assertFalse(self.marks()[0])
            targets = self.targets()
            self.assertFalse(targets[0]['clean'])
            self.assertEqual(targets[0]['labels'],['eyes'])
            if line is not None:
                self.assertEqual([r['tag'] for r in f.timed_rows(targets,self.lines)[0]],
                                 ['onset','action'])
        self.lines = {'r':stream(cut=10900,reason='split')}
        self.assertTrue(self.marks()[0])
        self.assertTrue(self.targets()[0]['clean'])

    def test_later_reply_cannot_change_a_fixed_urge_or_control(self):
        for positive in (True,False):
            self.book['prompts'].clear()
            self.run['delivered'] = []
            self.mark(positive)
            original, = self.marks()[0]
            self.assertEqual((original['at'],original['anchor']),(14550,T))
            self.assertEqual(original['labels'],{'opportunity':int(positive)})
            for answer in ('noUrge','helped','noHelp','timely','late',None):
                self.prompt(15200,answer)
                self.assertEqual(self.marks()[0],[original],answer)
            # A decision before the tap is still undelivered at tap time.
            self.prompt(14500,'noUrge',15100)
            self.assertEqual(self.marks()[0],[original])

    def test_prior_intervention_own_click_and_conflicting_manual_marks(self):
        self.mark()
        self.assertEqual(len(self.marks()[0]),1)
        self.book['calm']['c'] = T+300
        self.assertFalse(self.marks()[0])
        self.book['calm'].clear()
        self.prompt(T-200,None,T-1)
        self.assertFalse(self.marks()[0])
        self.prompt(T-200,None,T)
        self.assertFalse(self.marks()[0])

    def test_feedback_stays_eligible_for_fit_only_without_a_later_action(self):
        self.mark()
        self.prompt(8000,'helped')
        self.run.update(urges=[('u',T),('later',30000)],clicks=[T,30000])
        support.annotate_runs(self.state,self.runs)
        rows, counts = self.marks()
        self.assertEqual([r['source'] for r in rows],['prompt:p','urge:later'])
        self.assertEqual(rows[0]['labels'],{'opportunity':1})
        self.assertEqual(rows[0]['at'],7950)
        self.assertEqual(counts['origins'],{'prompt':1,'urge':1})

    def test_balanced_feedback_needs_an_independent_holdout(self):
        times = (6000,17500,29000,40500)
        for i,t in enumerate(times):
            self.book['prompts'][str(i)] = dict(at=t+100, decision=t, updated=t+900,
                                                answer='helped' if i%2 else 'noUrge')
        support.annotate_runs(self.state,self.runs)
        feedback = self.marks()[0]
        self.assertEqual(f.count(feedback,'opportunity'),[2,2,1])
        sessions = [dict(row,id=str(i),session=i) for i in range(1,4) for row in feedback]
        self.assertEqual(f.split(sessions,0)[1:],([],[]))

        self.book['prompts'].clear()
        self.book['calm'] = {'a':times[0],'b':times[2]}
        self.run.update(session=3,delivered=[],clicks=list(times),urges=[('u',times[1]),('v',times[3])])
        independent = [dict(row,id='3') for row in self.marks()[0]]
        fit,hold,keys = f.split(sessions[:8]+independent,0)
        self.assertEqual(keys,['opportunity'])
        self.assertEqual(fit,sessions[:8])
        self.assertEqual(hold,independent)
        self.assertEqual(f.count(hold,'opportunity'),[2,2,1])

    def test_earlier_motion_and_uncertain_segment_overlap_the_first_frame(self):
        self.mark()
        for review in ('yes','unclear'):
            targets = self.targets(action(10700,review),action())
            self.assertFalse(targets[-1]['clean'])
            self.assertFalse(self.marks(targets)[0])

    def test_reset_prevents_timing_but_preserves_other_training(self):
        self.mark()
        self.book['calm']['c'] = 24000
        self.prompt(35000,'helped')
        self.run['untrustedTiming'] = True
        rows, counts = self.marks()
        self.assertEqual(rows,[])
        self.assertEqual(counts['omitted']['reset'],3)
        targets = self.targets()
        self.assertFalse(targets[0]['clean'])
        rows = f.timed_rows(targets,self.lines)[0]
        self.assertEqual([r['tag'] for r in rows],['onset','action'])
        self.assertTrue(all('before_action' not in r for r in rows))

    def test_ordinary_notice_cannot_disqualify_its_own_action(self):
        self.mark()
        for notice,clean in ((T-10001,True),(T-10000,False),(T-1,False),(T,True),(T+1,True)):
            self.run['notices'] = [notice]
            self.assertEqual(self.targets()[0]['clean'],clean,notice)
            self.assertEqual(bool(self.marks()[0]),clean and notice!=T,notice)
        self.run.update(urges=[],clicks=[])
        self.prompt(T,'helped')
        self.run['notices'] = [T-25]
        self.assertFalse(self.marks()[0])


if __name__=='__main__':
    unittest.main()
