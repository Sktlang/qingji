"""Compare prompt strategies on generated measurements only, without an archive."""
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import forecast_local as forecast
import fusion_local as f


def model(*enabled, legacy=False):
    """Independent neurons read the current face channels of the same stream."""
    outputs = f.OUTPUTS[:-1] if legacy else f.OUTPUTS
    return dict(schema=f.SCHEMA, enabled=list(enabled), centre=[0.] * f.DIM,
                scale=[1.] * f.DIM, offset=[0.] * len(enabled),
                kernel=[[float(i == j+1) for j in range(len(enabled))] for i in range(3*f.DIM)],
                projection=[[10. if j < len(enabled) and enabled[j] == k else 0. for k in outputs]
                            for j in range(3*len(enabled))], bias=[-5.] * len(outputs))


def timeline(*channels, end=30000, cut=None, reason='away'):
    parts, streams = [], {}
    for i, (a, b) in enumerate([(0, end)] if cut is None else [(0, cut), (cut, end)]):
        parts.append(dict(start=a, end=b, part=i, reason=reason))
        face = [[t, 512, *(512 if t in channel else 0 for channel in channels),
                 *([0] * (13-len(channels)))] for t in range(a, b, 50)]
        streams[i] = dict(flow=dict(face=face), sound=False)
    return f.Timeline(parts, streams)


def labels(*keys, rid='r'):
    return [dict(id=rid, anchor=at, labels=dict.fromkeys(keys, y))
            for at, y in ((4000, 1), (12500, 1), (7300, 0), (16500, 0))]


class Comparison(unittest.TestCase):
    def setUp(self):
        self.both = {3000, 3100, 11500, 11600}
        self.first = {3000, 3100}
        self.stream = timeline(self.both, self.first)
        self.old = model('ahead', legacy=True)
        self.new = model('ahead', 'opportunity')
        self.keys = ['ahead', 'opportunity']

    def test_worse_live_prompts_cannot_replace_legacy_checkpoint(self):
        rows = labels(*self.keys)
        old, new, blank = [f.evaluation(net, rows, self.keys, {'r': self.stream})
                           for net in (self.old, self.new, None)]
        self.assertEqual([r['opportunity']['source'] for r in (old, new, blank)],
                         ['ahead', 'opportunity', None])
        self.assertEqual([r['opportunity']['hits'] for r in (old, new, blank)], [2, 1, 0])
        self.assertEqual([r['ahead']['hits'] for r in (old, new, blank)], [2, 2, 0])
        self.assertEqual(old['opportunity']['eligible'], new['opportunity']['eligible'])
        self.assertEqual(blank['opportunity']['triggers'], 0)
        self.assertFalse(f.approve(new, old, blank))
        self.assertEqual(forecast.replay(self.old, self.stream)['ahead'], [3100, 11600])
        self.assertEqual(forecast.replay(self.new, self.stream)['ahead'], [3100])
        self.assertEqual(forecast.replay(self.new, self.stream, source='ahead')['ahead'], [3100, 11600])
        self.assertEqual(f.timing_quality(self.new, rows, 'ahead', {'r': self.stream}), new['ahead'])
        self.assertEqual(f.timing_quality(self.old, rows, 'opportunity', {'r': self.stream}),
                         old['opportunity'])

    def test_genuine_live_improvement_can_pass_and_legacy_false_alarm_is_counted(self):
        stream = timeline({6100, 6200}, self.both)
        old, new, blank = [forecast.evaluate(net, labels('opportunity'), ['opportunity'],
                                             {'r': stream}) for net in (self.old, self.new, None)]
        self.assertEqual((old['opportunity']['hits'], old['opportunity']['fp']), (0, 1))
        self.assertEqual((new['opportunity']['hits'], new['opportunity']['fp']), (2, 0))
        self.assertTrue(f.approve(new, old, blank))

    def test_opportunity_cannot_stand_in_for_movement_prediction(self):
        net = model('opportunity')
        scores = forecast.evaluate(net, labels(*self.keys), self.keys, {'r': self.stream})
        self.assertEqual(scores['opportunity']['hits'], 2)
        self.assertEqual(scores['ahead']['hits'], 0)
        self.assertEqual(scores['ahead']['eligible'], 0)
        self.assertIsNone(scores['ahead']['source'])
        self.assertEqual(scores['ahead'], f.timing_quality(net, labels('ahead'), 'ahead',
                                                         {'r': self.stream}))

    def test_onset_coverage_does_not_borrow_forecast_eligibility(self):
        stream = timeline({0, 100}, set(), end=4000)
        rows = [dict(id='r', anchor=100, labels={'onset': 1, 'ahead': 1})]
        for net in (model('onset'), model('onset', 'ahead')):
            result = forecast.evaluate(net, rows, ['onset', 'ahead'], {'r': stream})
            self.assertEqual((result['onset']['hits'], result['onset']['eligible']), (1, 40))
            self.assertEqual(result['ahead']['eligible'], 17 if 'ahead' in net['enabled'] else 0)

    def test_missing_frame_scores_do_not_switch_head_or_mutate_diagnostics(self):
        # Opportunity is missing at 3100 and 11600, despite a reliable ahead score.
        scores = [{'ahead': float(t in self.both), **({'opportunity': 1.} if t == 3000 else {})}
                  for t in range(0, 30000, 100)]
        with patch.object(f, 'predict', return_value=scores) as predict:
            result = forecast.evaluate(self.new, labels(*self.keys), self.keys, {'r': self.stream})
        predict.assert_called_once()
        self.assertEqual(result['opportunity']['triggers'], 0)
        self.assertEqual(result['opportunity']['eligible'], 1)
        self.assertEqual(result['ahead']['hits'], 2)
        self.assertEqual(scores[31], {'ahead': 1.})

    def test_one_pass_per_batch_and_independent_cooldowns_across_batches(self):
        # An early, unmatched opportunity suppresses another opportunity after
        # the batch boundary, but cannot suppress the independent ahead hit.
        stream = timeline({39000, 39100}, {36500, 36600, 39000, 39100}, {40900, 41000},
                          end=42000)
        keys = [*self.keys, 'onset']
        rows = [dict(id='r', anchor=40000, labels=dict.fromkeys(self.keys, 1)),
                dict(id='r', anchor=41000, labels={'onset': 1})]
        for net in (self.old, model(*keys)):
            with patch.object(f, 'predict', wraps=f.predict) as predict:
                result = forecast.evaluate(net, rows, keys, {'r': stream})
            self.assertEqual([len(c.args[1]) for c in predict.call_args_list], [384, 36])
            self.assertEqual(result['ahead']['hits'], 1)
            self.assertEqual(result['opportunity']['hits'], int(net is self.old))
            self.assertEqual(result['opportunity']['unverified'], int(net is not self.old))
            self.assertEqual(result['onset']['hits'], int(net is not self.old))
            for score in result.values():
                expected = (42000, 420) if score['source'] else (0, 0)
                self.assertEqual((score['replayMs'], score['frames']), expected)

    def test_disjoint_recordings_do_not_inflate_exposure_or_share_signals(self):
        rows = labels('ahead') + labels('opportunity', rid='s')
        with patch.object(f, 'predict', wraps=f.predict) as predict:
            result = forecast.evaluate(self.new, rows, self.keys,
                                       {'r': self.stream, 's': timeline(set(), self.both, end=18000)})
        self.assertEqual(predict.call_count, 2)
        self.assertEqual((result['ahead']['hits'], result['ahead']['replayMs']), (2, 30000))
        self.assertEqual((result['opportunity']['hits'], result['opportunity']['replayMs']), (2, 18000))

    def test_no_matching_across_pause_even_at_same_timestamp(self):
        # 3100 is a real alert in the first run. 3300 is an onset in the next.
        net = model('ahead', 'onset')
        rows = [dict(id='r', anchor=3200, labels={'opportunity': 1}),
                dict(id='r', anchor=3150, labels={'onset': 1}),
                dict(id='r', anchor=3800, labels={'ahead': 0})]
        for reason, expected in (('away', 0), ('split', 1)):
            stream = timeline(self.first, {3200, 3300}, cut=3200, reason=reason)
            result = forecast.evaluate(net, rows, [*self.keys, 'onset'], {'r': stream})
            self.assertEqual(result['opportunity']['hits'], expected)
            self.assertEqual(result['onset']['hits'], expected)
            self.assertEqual(result['ahead']['fp'], expected)
            for score in result.values():
                self.assertEqual((score['triggers'], score['unverified']), (1, 1-expected))

    def test_scoring_at_decision_does_not_move_training_or_other_anchors(self):
        rows = [dict(id='r', source='prompt:a', at=3050, anchor=3100, labels={'opportunity': 1}),
                dict(id='r', source='prompt:b', at=11550, anchor=11600, labels={'opportunity': 0}),
                dict(id='r', at=3000, anchor=4000, labels={'ahead': 1})]
        scores = forecast.evaluate(self.old, rows, self.keys, {'r': self.stream})
        result = scores['opportunity']
        self.assertEqual((result['hits'], result['fp'], result['unverified'], result['medianMs']),
                         (1, 1, 0, 0))
        self.assertEqual(scores['ahead']['medianMs'], 900)
        self.assertEqual((rows[0]['at'], rows[0]['anchor']), (3050, 3100))

    def test_tap_guard_blocks_contaminated_hits_and_controls_without_moving_lead_origin(self):
        rows = [dict(id='r', source='urge:a', at=3550, anchor=4000, labels={'opportunity': 1}),
                dict(id='r', source='calm:b', at=12050, anchor=12500, labels={'opportunity': 0})]
        for lead in (1501, 1500, 450, 449, 0):
            traces = {'r': dict(ahead=[4000-lead, 12500-lead])}
            result = forecast.measure(traces, rows, 'opportunity')
            matched = int(450 <= lead <= 1500)
            self.assertEqual((result['hits'], result['fp'], result['unverified']),
                             (matched, matched, 2-2*matched))
            self.assertEqual(result['medianMs'], lead if matched else None)

    def test_visible_actions_still_suppress_each_head(self):
        stream = timeline(self.both, self.both, {2600, 2700})
        for key in ('action', 'onset'):
            trace = forecast.replay(model(key), self.stream)
            self.assertEqual(trace[key], [3100, 11600])
            net = model(*self.keys, key)
            scores = forecast.evaluate(net, labels(*self.keys), self.keys, {'r': stream})
            for score in scores.values():
                self.assertEqual((score['hits'], score['miss'], score['triggers']), (1, 1, 1))


if __name__ == '__main__':
    unittest.main()
