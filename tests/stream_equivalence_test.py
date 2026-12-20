"""Synthetic streams only. Replay the same integer clocks through Python and JS."""
import json
from pathlib import Path
import subprocess
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import forecast_local as forecast
import fusion_local as f


def row(key, at, v=64):
    return [at, 512] + [v] * (f.FLOW[key][0] - 1)


def net(label, channel=None):
    """A single neuron with either constant or channel-dependent confidence."""
    return dict(schema=f.SCHEMA, enabled=list(dict.fromkeys(['ahead', 'onset', label])),
                centre=[0.] * f.DIM, scale=[1.] * f.DIM,
                kernel=[[float(i == channel)] for i in range(f.DIM * 3)], offset=[0.],
                projection=[[10. if i == 0 and k == label else 0. for k in f.OUTPUTS]
                            for i in range(3)],
                bias=[5. if k == label and channel is None else -5. for k in f.OUTPUTS])


def browser(stream, model):
    js = """
    import {Flow, prefix} from './app/flow.mjs';
    import {readFileSync} from 'node:fs';
    const {stream, model} = JSON.parse(readFileSync(0,'utf8'));
    const f = new Flow({face:true, body:true, sound:true},model);
    const stamps = [...new Set(Object.values(stream).flat().map(r=>r[0]))].sort((a,b)=>a-b);
    const output = {times:[], windows:[], ahead:[], onset:[], action:[]};
    for (const t of stamps) {
      let camera=false;
      for (const [key,rows] of Object.entries(stream)) {
        for(const [stamp,...v] of rows) if (stamp===t) {
          if(key==='face'||key==='pose') camera=true;
          f.push(key,t,v.map(n=>n/512));
        }
      }
      if(!camera) continue;
      const {timing} = f.camera(t);
      if(f.signals.last===t) {
        output.times.push(t);
        output.windows.push([...prefix(f.rows,t)]);
      }
      if(timing) output[timing.kind].push(timing.t);
    }
    console.log(JSON.stringify(output));
    """
    result = subprocess.check_output(['node', '--input-type=module', '-e', js], cwd=ROOT,
                                     input=json.dumps(dict(stream=stream, model=model)).encode())
    return json.loads(result)


class StreamEquivalence(unittest.TestCase):
    def check_windows(self, timeline, expected, windows=None):
        for size in (1, 2, 384):
            at = []
            for run in timeline.runs:
                for times, batch in forecast.batches(run, size=size):
                    self.assertLessEqual(len(times), size)
                    for stamp, x in zip(times, batch):
                        self.assertEqual(x.tolist(), timeline.prefix(stamp), stamp)
                        if windows is not None:
                            self.assertEqual(x.tolist(), windows[len(at)], stamp)
                        at.append(stamp)
            self.assertEqual(at, expected)

    def check_browser(self, timeline, stream, model):
        live = browser(stream, model)
        self.check_windows(timeline, live['times'], live['windows'])
        source = 'opportunity' if 'opportunity' in model['enabled'] else 'ahead'
        offline = forecast.replay(model, timeline, source=source)
        self.assertEqual(offline['frames'], len(live['times']))
        for key in ('onset', 'ahead', 'action'):
            self.assertEqual(offline[key], live[key])
        return live

    def test_silent_split_clears_audio_without_mutating_cache_or_erasing_history(self):
        parts = [dict(start=i*1000, end=(i+1)*1000, part=i, reason='split') for i in range(3)]
        voice = dict(face=[row('face', 900)], sound=[row('sound', 900)], classes=[row('classes', 900)])
        silent = dict(pose=[row('pose', 1000), row('pose', 1100)], sound=[], classes=[])
        back = dict(face=[row('face', 2000), row('face', 2100)],
                    sound=[row('sound', 2050)], classes=[row('classes', 2080)])
        for packed in (False, True):
            for flag in ({'sound': False}, {}):
                streams = {i: dict(flow=f.PackedFlow(v) if packed else v)
                           for i, v in enumerate((voice, silent, back))}
                streams[1].update(flag)
                timeline = f.Timeline(parts, streams)
                self.assertEqual(len(timeline.runs), 1)
                x = timeline.prefix(1000)
                self.assertTrue(x[-f.DIM])  # still-recent face from the preceding part
                for offset in (18, 24):
                    self.assertEqual(x[-2*f.DIM+offset], 1.)
                    self.assertEqual(x[-f.DIM+offset], 0.)
                    self.assertEqual(timeline.prefix(2100)[-f.DIM+offset], 1.)
                self.assertFalse(f.observed(x, 'joint'))
                self.check_windows(timeline, [900, 1000, 1100, 2000, 2100])
                if packed:
                    self.assertFalse(streams[1]['flow'].series['sound'][0])
                    self.assertFalse(streams[1]['flow'].series['classes'][0])
                else:
                    self.assertEqual(silent['sound'], [])
                    self.assertEqual(silent['classes'], [])
        expected = {k: voice.get(k, []) + ([[1000]] if k in ('sound','classes') else [])
                    + silent.get(k, []) + back.get(k, []) for k in f.FLOW}
        self.check_browser(timeline, expected, net('onset', 18))

    def test_dropouts_cannot_arm_or_consume_a_slot_even_with_recent_pose(self):
        # 100: missing face with stale pose. 215: fresh pose despite face loss.
        # 475 and 736 exercise the 260/261 ms reset boundary.
        stream = dict(face=[row('face', 0), [100], row('face', 120), row('face', 214),
                            [215], row('face', 475), row('face', 736), row('face', 831)],
                      pose=[row('pose', 0), row('pose', 215), [320], [475]])
        t = f.Timeline([dict(start=0, end=900, part=0)], {0: dict(flow=stream)})
        live = self.check_browser(t, stream, net('onset'))
        self.assertEqual(live['times'], [0, 120, 215, 475, 736, 831])
        self.assertEqual(live['onset'], [120, 831])
        self.assertFalse(t.prefix(100)[-f.DIM])
        self.assertTrue(t.prefix(100)[-f.DIM+14])

    def test_equal_split_time_uses_last_row_per_channel(self):
        parts = [dict(start=0, end=100, part=0, reason='split'), dict(start=100, end=300, part=1)]
        a = dict(face=[row('face', 0), row('face', 100)], pose=[[100]])
        b = dict(face=[[100], row('face', 120), row('face', 215)])
        for pose in ([], [row('pose', 100)]):
            b['pose'] = pose
            t = f.Timeline(parts, {0: dict(flow=a), 1: dict(flow=b)})
            stream = {k: a[k] + b[k] for k in a}
            live = self.check_browser(t, stream, net('onset'))
            self.assertEqual(live['times'], [0, 100 if pose else 120, 215])

    def test_ahead_and_opportunity_ignore_dropouts_before_true_second_frame(self):
        stream = dict(face=[row('face', t) for t in range(0, 2400, 100)]
                      + [[2400], row('face', 2420)], pose=[row('pose', 2300)])
        t = f.Timeline([dict(start=0, end=2500, part=0)], {0: dict(flow=stream)})
        for label in ('ahead', 'opportunity'):
            live = self.check_browser(t, stream, net(label))
            self.assertEqual(live['ahead'], [2420])

    def test_continuous_confirmations_cooldown_and_visible_action_suppression(self):
        model = net('ahead', 1)
        model['projection'][0][f.OUTPUTS.index('onset')] = -10.
        positive = {2300, 2400, 4000, 4100, 10300, 10400, 18400, 18500, 19600, 19700}
        negative = {17100, 17200}
        stream = dict(face=[row('face', t, 512 if t in positive else -512 if t in negative else 0)
                            for t in range(0, 19800, 100)])
        parts = [dict(start=0, end=6000, part=0, reason='split'),
                 dict(start=6000, end=19800, part=1)]
        t = f.Timeline(parts, {0: dict(flow=dict(face=stream['face'][:60])),
                               1: dict(flow=dict(face=stream['face'][60:]))})
        live = self.check_browser(t, stream, model)
        self.assertEqual(live['ahead'], [2400, 10400, 19700])
        self.assertEqual(live['onset'], [17200])

    def test_breaks_do_not_reuse_history_or_confirmation(self):
        for reason, gap in (('split', 250), ('away', 0)):
            parts = [dict(start=0, end=100, part=0, reason=reason),
                     dict(start=100+gap, end=700, part=1)]
            streams = {0: dict(flow=dict(face=[row('face', 0)])),
                       1: dict(flow=dict(face=[row('face', 100+gap), row('face', 200+gap)]))}
            t = f.Timeline(parts, streams)
            self.assertEqual(len(t.runs), 2)
            self.assertFalse(any(t.prefix(100+gap)[:-f.DIM]))
            self.check_windows(t, [0, 100+gap, 200+gap])
            self.assertEqual(forecast.replay(net('onset'), t)['onset'], [200+gap])


if __name__ == '__main__':
    unittest.main()
