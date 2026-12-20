"""Synthetic continuous replay and authorization checks. No archive or device."""
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent))
from forecast_comparison_test import model, timeline, labels
import forecast_local as forecast
import fusion_local as f


class Exposure(unittest.TestCase):
    def test_missing_inputs_and_wall_clock_padding_cannot_authorize(self):
        rows = labels('opportunity')
        net = model('opportunity')
        original = timeline({3000, 3100, 11500, 11600, 22900, 23000})
        for minutes in (0, 30):
            parts = [dict(start=0, end=30000, part=0, reason='split')]
            chunks = {0: dict(flow=original.runs[0][3][0], sound=False)}
            for i in range(1, minutes+1):
                start = parts[-1]['end']
                parts.append(dict(start=start, end=start+60000, part=i, reason='split'))
                chunks[i] = dict(flow={'face': [[start]]}, sound=False)
            result = forecast.evaluate(net, rows, ['opportunity'], {'r': f.Timeline(parts, chunks)})
            r = result['opportunity']
            self.assertEqual((r['hits'], r['unverified'], r['eligible']), (2, 1, 277))
            self.assertEqual((r['replayMs'], r['eligibleMs']), (30000+60000*minutes, 27600))
            self.assertFalse(f.prompt_ready(result))

    def test_authorization_needs_current_measured_time_and_respects_exact_cap(self):
        sample = dict(policy=forecast.POLICY, replayMs=3600000, hits=2, pos=2, neg=2,
                      fp=0, unverified=1)
        self.assertEqual(forecast.POLICY, 'continuous-4')
        self.assertFalse(f.prompt_ready({'ahead': dict(sample, unverified=0)}))
        for ms in (0, -1, True, None, float('inf'), 3600001):
            self.assertFalse(f.prompt_ready({'ahead': dict(sample, unverified=0, eligibleMs=ms)}))
        self.assertFalse(f.prompt_ready({'ahead': dict(sample, policy='continuous-3', eligibleMs=3600000)}))
        self.assertFalse(f.prompt_ready({'ahead': dict(sample, eligibleMs=1799999)}))
        self.assertTrue(f.prompt_ready({'ahead': dict(sample, eligibleMs=1800000)}))

    def test_duration_follows_actual_intervals_and_cuts_across_absent_scores(self):
        line = timeline(set(), end=42000)
        net = model('ahead', 'onset')
        r = forecast.replay(net, line)
        self.assertEqual((r['eligibleMs'], r['onsetEligibleMs']), (39600, 41900))
        resumed = forecast.replay(net, timeline(set(), end=42000, cut=20000))
        self.assertEqual((resumed['eligibleMs'], resumed['onsetEligibleMs']), (37200, 41800))
        times = [0, 100, 360, 621, 721, 821, 921, 1021, 1121, 1221]
        scores = [dict(ahead=.1, onset=.1) for _ in times]
        del scores[4]['ahead']
        scores[7]['ahead'] = float('nan')
        with patch.object(forecast, 'batches', return_value=[(times, [])]), \
             patch.object(f, 'predict', return_value=scores):
            r = forecast.replay(net, line)
        self.assertEqual((r['eligible'], r['eligibleMs'], r['onsetEligibleMs']), (8, 560, 960))

    def test_only_live_prompt_task_uses_extended_scope_including_earlier_checkpoint(self):
        keys = ['ahead', 'opportunity', 'onset']
        rows = labels(*keys)
        signal = {3000, 3100, 11500, 11600}
        lines = {rid: timeline(signal, signal) for rid in ('r', 'extra', 'fit')}
        scope = {'r': (), 'extra': ((3100, 13100),)}
        for net in (model('ahead', legacy=True), model(*keys), None):
            diagnostics = f.evaluation(net, rows, keys, lines)
            with patch.object(f, 'predict', wraps=f.predict) as predict:
                extended = f.evaluation(net, rows, keys, lines, prompt_scope=scope)
            self.assertEqual(predict.call_count, 2 if net else 0)
            for key in ('ahead', 'onset'):
                self.assertEqual(extended[key], diagnostics[key])
            r = extended['opportunity']
            self.assertEqual((r['pos'], r['neg']), (2, 2))
            self.assertEqual((r['hits'], r['fp'], r['unverified'], r['intervenedTriggers']),
                             (2, 0, 2, 2) if net else (0, 0, 0, 0))
            self.assertEqual((r['replayMs'], r['eligibleMs'], r['intervenedMs']),
                             (60000, 45200, 10000) if net else (0, 0, 0))
        legacy = model('ahead', legacy=True)
        r = f.evaluation(legacy, rows, ['ahead'], lines, prompt_scope=scope)['ahead']
        self.assertEqual((r['replaySessions'], r['unverified']), (2, 2))

    def test_delivery_guards_merge_clip_and_never_earn_a_hit(self):
        rows = labels('opportunity')
        lines = {'r': timeline({3000, 3100, 11500, 11600})}
        runs = {'r': dict(active=False, session=1, delivered=[3100, 4000],
                          notices=[1000, 3100, 14050, 29000])}
        scope, _ = f.prompt_replays([1, 1], runs, lines, {})
        self.assertEqual(scope['r'], ((1000, 14000), (14050, 24050), (29000, 39000)))
        result = forecast.evaluate(model('opportunity'), rows, ['opportunity'], lines, prompt_scope=scope)
        r = result['opportunity']
        self.assertEqual((r['hits'], r['fp'], r['unverified'], r['intervenedTriggers']), (0, 0, 2, 2))
        self.assertEqual((r['eligibleMs'], r['intervenedMs']), (5000, 22600))
        self.assertFalse(f.prompt_ready(result))


class FormalHoldout(unittest.TestCase):
    def setUp(self):
        self.state = dict(use=True, support={})
        self.runs = {}
        self.lines = {}
        self.examples = dict(mouth=[dict(id='other', session=430, at=6000, y=1, base=False)])
        # Two fit sessions. Neither the first nor last held-out recording
        # alone has enough controls, so the independent fold spans [300,500].
        for rid, session in [('fit1', 100), ('fit2', 200), ('first', 300), ('last', 500)]:
            train = session < 300
            self.add(rid, session, {3900, 4000, 15900, 16000} if train else {3900, 4000})
            self.runs[rid]['urges'] = [('a', 5000), ('b', 17000)] if train else [('a', 5000)]
            self.state['support'][rid] = dict(calm={'c': 11000, 'd': 23000} if train else {'c': 11000})
        pulse = {3300, 3400, 11600, 11700, 20000, 20100, 28700, 28800}
        self.add('empty', 400, pulse)
        self.add('other', 430, {3300, 3400})
        self.add('same', 500, set())
        self.add('before', 290, pulse)
        self.add('later', 510, pulse)
        self.add('live', 450, pulse, active=True)
        self.add('reset', 450, pulse, untrustedTiming=True)
        self.add('pending', 405, pulse)
        del self.lines['pending']
        self.runs['other']['notices'] = [3050]

    def add(self, rid, session, signal, **flags):
        self.runs[rid] = dict(session=session, active=False, audio=False, clicks=[], urges=[])
        self.runs[rid].update(flags)
        self.lines[rid] = timeline(signal)

    def run_training(self, action='fusionTrain', deferred=None):
        summary = dict(longs=[], _runs=self.runs, _timelines=self.lines)
        f.training(self.state, summary, self.examples, action, 555, deferred)
        return summary['fusion']

    def fit(self):
        with patch.object(f, 'fit', return_value=(model('opportunity'), [.1])) as fit:
            result = self.run_training()
        self.assertEqual({r['id'] for r in fit.call_args.args[0]}, {'fit1', 'fit2'})
        return result

    def test_closed_fold_includes_unmarked_and_other_labels_but_never_fit_or_live(self):
        result = self.fit()
        u = self.state['unified']
        log = result['journal'][0]
        self.assertEqual((u['through'], log['fitSessions'], log['hold'], log['test']), (500, 2, 2, 4))
        self.assertEqual(u['active']['replayWindow'], [300, 500])
        proof = u['active']['proof']
        self.assertEqual({k.split(':')[0] for k in proof if k.endswith(':replay')},
                         {'first', 'last', 'empty', 'other', 'same'})
        score = log['byLabel']['opportunity']['result']
        self.assertEqual((score['pos'], score['neg'], score['hits'], score['fp']), (2, 2, 2, 0))
        self.assertEqual((score['triggers'], score['unverified'], score['intervenedTriggers']), (7, 5, 1))
        self.assertEqual((score['replaySessions'], score['eligibleMs']), (5, 5*27600-10000))
        self.assertFalse(result['notifyAhead'])
        self.assertEqual(self.run_training()['rounds'], 1)
        self.assertIsNotNone(self.run_training('learnState')['net'])

    def test_changed_unlabelled_input_revokes_checkpoint_without_polluting_experiment(self):
        start = self.fit()
        self.lines['later'] = timeline(set())
        self.runs['live']['notices'] = [5500]
        self.assertIsNotNone(self.run_training('learnState')['net'])
        self.lines['empty'] = timeline(set())
        after = self.run_training('learnState')
        self.assertIsNone(after['net'])
        self.assertEqual(start['evidenceRevision'], after['evidenceRevision'])

    def test_late_feature_or_missing_stream_or_changed_guard_revokes_even_after_undo(self):
        for edit in ('late', 'missing', 'guard'):
            with self.subTest(edit=edit):
                self.setUp()
                self.fit()
                u = self.state['unified']
                u['prior'], u['active'] = u['active'], None
                self.run_training('learnState')
                self.assertIsNotNone(u['prior'])
                if edit == 'late':
                    self.lines['pending'] = timeline(set())
                elif edit == 'missing':
                    del self.lines['empty']
                else:
                    self.runs['empty']['delivered'] = [9000]
                self.run_training('learnState')
                self.assertIsNone(u['prior'])
                self.assertFalse(u['undo'])

    def test_stale_background_fit_rejected_when_unmarked_stream_changes(self):
        with self.assertRaises(f.FitRequest) as raised:
            self.run_training(deferred=False)
        request = raised.exception
        self.assertEqual(set(request.compare[2]), {'first', 'last', 'empty', 'same', 'other'})
        self.assertFalse({r['id'] for r in request.rows}.intersection(request.compare[2]))
        with patch.object(f, 'fit', return_value=(model('opportunity'), [.1])):
            candidate = request.compute()
        self.lines['empty'] = timeline(set())
        result = self.run_training(deferred=(request.token, candidate))
        self.assertEqual((result['rounds'], result['promoted']), (0, 0))
        self.assertIsNone(result['net'])

    def test_new_independent_control_reopens_unknown_trigger_but_prompt_reply_does_not(self):
        self.runs['empty']['delivered'] = [12400]
        reply = dict(at=12400, decision=12350, answer=None, outcome=None)
        self.state['support']['empty'] = dict(prompts={'p': reply})
        self.fit()
        reply.update(answer='helped', outcome='none')
        self.assertIsNotNone(self.run_training('learnState')['net'])
        reply.update(answer='noUrge', outcome='happened')
        self.assertIsNotNone(self.run_training('learnState')['net'])
        self.state['support']['empty']['calm'] = {'c': 29800}
        self.assertIsNone(self.run_training('learnState')['net'])

    def test_old_augmented_proof_can_still_recognize_but_has_no_rollout_permission(self):
        self.fit()
        active = self.state['unified']['active']
        active.update(policy='continuous-3', promptReady=True)
        active.pop('replayWindow')
        active['proof'] = {k: v for k, v in active['proof'].items()
                           if k.split(':')[0] in ('fit1', 'fit2', 'first', 'last')}
        result = self.run_training('learnState')
        self.assertIsNotNone(result['net'])
        self.assertFalse(result['notifyAhead'])
        self.assertFalse(f.support.available(self.state)[0])


if __name__ == '__main__':
    unittest.main()
