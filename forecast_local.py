"""Time-ordered evaluation of a single frozen streaming checkpoint.

There is no per-event rewind. The gate mirrors TimingSignals in app/flow.mjs.
Unverified time is never silently labelled as ordinary behaviour.
"""
from bisect import bisect_left, bisect_right
from collections import defaultdict
import math
import statistics
from support_local import GOAL

MIN_LEAD = 500
MAX_LEAD = 1500
REFRACTORY = 8000
THRESHOLD = .82
MAX_STEP = 260
# GOAL is the separate, user-reported intervention criterion. This module
# measures only time alignment on untreated historical labels.
POLICY = 'continuous-4'


class Gate:
    def __init__(self):
        self.count = {}
        self.last = self.visible = self.alarm = -math.inf

    def advance(self, t, scores, source='ahead'):
        if t - self.last < 95:
            return None
        if t - self.last > MAX_STEP:
            self.count.clear()
        self.last = t
        for key in ('ahead', 'onset', 'action'):
            value = scores.get(source if key == 'ahead' else key, 0)
            high = value is not None and math.isfinite(value) and value >= THRESHOLD
            self.count[key] = self.count.get(key, 0) + 1 if high else 0
        if self.count['onset'] >= 2 or self.count['action'] >= 2:
            self.visible = t
            if self.count['onset'] == 2:
                return 'onset'
            if self.count['action'] == 2:
                return 'action'
        elif self.count['ahead'] == 2 and t - self.visible >= 2500 and t - self.alarm >= REFRACTORY:
            self.alarm = t
            return 'ahead'
        return None


def align(alerts, events, lo=MIN_LEAD, hi=MAX_LEAD, *, cutoffs=None):
    """Earliest available prediction to earliest eligible event, one-to-one."""
    alerts = sorted(alerts)
    events = sorted(events)
    used = []
    skipped = []
    i = 0
    for at in events:
        while i < len(alerts) and alerts[i] < at-hi:
            skipped.append(alerts[i])
            i += 1
        latest = min(at-lo, cutoffs.get(at, at-lo)) if cutoffs else at-lo
        if i < len(alerts) and alerts[i] <= latest:
            used.append((alerts[i], at))
            i += 1
    return used, skipped + alerts[i:]


def batches(run, left=None, right=None, size=384):
    """Look up as-of measurements at real camera frames, in bounded batches.

    Vectorized version of Timeline.prefix. Ordinary storage splits are joined.
    A pause or missing part is a new run, never a time-compressed bridge.
    """
    import fusion_local as f
    np = f.numpy()
    start, end, _, chunks = run
    if left is not None:
        start = max(start, left)
    if right is not None:
        end = min(end, right)
    if end <= start:
        return
    series = {}
    for key, (width, limit) in f.FLOW.items():
        times = np.concatenate([np.frombuffer(c.series[key][0], dtype=np.int64) for c in chunks])
        vals = np.concatenate([np.frombuffer(c.series[key][1], dtype=np.int16) for c in chunks]).reshape(-1, width)
        series[key] = (times, vals)
    # Match Flow.camera: only a new, present face or pose can consume a
    # decision slot. Keep dropout rows in the as-of arrays above to clear
    # stale features. At a shared split timestamp the last row wins.
    def fresh(key):
        stamps, values = series[key]
        present = values[:, 0] != 0
        present[:-1] &= stamps[:-1] != stamps[1:]
        return stamps[present]

    source = np.union1d(fresh('face'), fresh('pose'))
    times = []
    last = -math.inf
    for t in source[np.searchsorted(source, start):np.searchsorted(source, end, side='right')].tolist():
        if t-last >= 95:
            times.append(t)
            last = t
    del source
    for begin in range(0, len(times), size):
        selected = times[begin:begin+size]
        grid = np.asarray(selected)[:, None] - f.STRIDE*np.arange(f.TICKS-1, -1, -1)
        x = np.zeros((len(selected), f.TICKS, f.DIM), dtype=np.float64)
        j = 0
        for key, (n, ttl) in f.FLOW.items():
            stamps, values = series[key]
            if len(stamps):
                p = np.searchsorted(stamps, grid, side='right') - 1
                valid = (p >= 0) & (grid - stamps[p] <= ttl)
                x[:, :, j:j+n] = (values[p] * valid[:, :, None]) / 512.
            j += n
        yield selected, x.reshape(len(selected), -1)


def prompt_source(net):
    """Flow.camera selects a channel per checkpoint, never per score or frame."""
    enabled = (net or {}).get('enabled', ())
    return next((k for k in ('opportunity', 'ahead') if k in enabled), None)


def prompt_task(keys):
    return next((k for k in ('opportunity', 'ahead') if k in keys), None)


def _guard_overlap(guards, start, end):
    """Intersect [start, end) with disjoint sorted delivery guards."""
    i = bisect_left(guards, (end,)) - 1
    overlap = 0
    while i >= 0 and guards[i][1] > start:
        a, b = guards[i]
        overlap += min(b, end) - max(a, start)
        i -= 1
    return overlap


def _replays(net, timeline, left, right, sources, guards=()):
    """One forward pass per batch. Each requested policy has its own cooldown."""
    import fusion_local as f
    traces = {s: dict(ahead=[], onset=[], action=[], frames=0, eligible=0, onsetEligible=0,
                      milliseconds=0, eligibleMs=0, onsetEligibleMs=0,
                      intervenedMs=0, runs=[]) for s in sources}
    if not net or not set(net.get('enabled', ())).intersection((*traces, 'onset', 'action')):
        return traces
    for run in timeline.runs:
        lo = max(run[0], left if left is not None else run[0])
        hi = min(run[1], right if right is not None else run[1])
        if hi <= lo:
            continue
        gates = {s: Gate() for s in traces}
        # Carry exposure through an inference batch boundary, never through
        # a pause, missing decision, long gap or unsupported output.
        last = {}
        for times, windows in batches(run, left, right):
            for out in traces.values():
                out['frames'] += len(times)
            for at, scores in zip(times, f.predict(net, windows)):
                for source, gate in gates.items():
                    out = traces[source]
                    for key, field in ((source, 'eligible'), ('onset', 'onsetEligible')):
                        value = scores.get(key)
                        slot = (source, field)
                        if value is None or not math.isfinite(value):
                            last.pop(slot, None)
                            continue
                        out[field] += 1
                        prev = last.get(slot, at)
                        if 0 < at-prev <= MAX_STEP:
                            out[field+'Ms'] += at-prev
                            if guards and field == 'eligible':
                                out['intervenedMs'] += _guard_overlap(guards, prev, at)
                        last[slot] = at
                    kind = gate.advance(at, scores, source)
                    if kind:
                        out[kind].append(at)
        for out in traces.values():
            out['milliseconds'] += hi-lo
            # Keep the origin of each alert even when adjacent runs share
            # a timestamp. A pause breaks matching as well as the gate.
            out['runs'].append((lo, hi, {k: len(out[k]) for k in ('ahead', 'onset', 'action')}))
    return traces


def replay(net, timeline, left=None, right=None, source=None):
    """Replay live timing by default. Pass an explicit head for diagnostics."""
    if source is None:
        source = prompt_source(net)
    return _replays(net, timeline, left, right, (source,))[source]


def _intervals(trace, signal, positives, negatives):
    """Limit one-to-one matches to a continuous run, as in Timeline.anchored."""
    alerts = trace.get(signal, [])
    runs = trace.get('runs')
    if not runs:
        yield alerts, positives, negatives
        return
    positives, negatives = sorted(positives), sorted(negatives)
    offset = 0
    for i, (start, end, counts) in enumerate(runs):
        limit = counts[signal]
        if limit == offset:
            continue

        def inside(stamps):
            stop = bisect_right(stamps, end)
            if i+1 < len(runs):
                stop = min(stop, bisect_left(stamps, runs[i+1][0]))
            return stamps[bisect_left(stamps, start):stop]

        yield alerts[offset:limit], inside(positives), inside(negatives)
        offset = limit


def measure(traces, rows, key='ahead', *, prompt_scope=None):
    """Unmatched triggers outside human controls are *unknown*, never negatives."""
    positive = defaultdict(list)
    negative = defaultdict(list)
    cutoffs = defaultdict(dict)
    for r in rows:
        if key in r['labels']:
            # For opportunity, at is the earlier feature cutoff. Match the
            # original decision or tap clock, just as we match marked onsets.
            (positive if r['labels'][key] else negative)[r['id']].append(r['anchor'])
            if key == 'opportunity' and r.get('source', '').startswith(('urge:', 'calm:')):
                # A model reacting to the tap itself must not earn a hit.
                # Preserve the same pre-tap exclusion as training, but still
                # compute lead relative to the tap. For feedback on a delivered
                # prompt, the exact decision frame is valid evidence.
                cutoffs[r['id']][r['anchor']] = r['at']
    lo, hi = {'ahead':(MIN_LEAD,MAX_LEAD), 'opportunity':(0,1500)}.get(key,(-400,100))
    hits = []
    fp = pos = neg = unknown = fired = frames = eligible = elapsed = 0
    eligible_ms = intervened_ms = intervened = 0
    signal = 'ahead' if key == 'opportunity' else key
    coverage = 'onsetEligible' if key == 'onset' else 'eligible'
    recordings = positive.keys() | negative.keys()
    if prompt_scope is not None:
        recordings.update(prompt_scope)
    for rid in recordings:
        trace = traces.get(rid, {})
        guards = prompt_scope.get(rid, ()) if prompt_scope is not None else ()
        pos += len(positive[rid])
        neg += len(negative[rid])
        frames += trace.get('frames', 0)
        eligible += trace.get(coverage, 0)
        eligible_ms += trace.get(coverage+'Ms', 0)
        if guards:
            intervened_ms += trace.get('intervenedMs', 0)
        elapsed += trace.get('milliseconds', 0)
        for alerts, yes, no in _intervals(trace, signal, positive[rid], negative[rid]):
            fired += len(alerts)
            if guards:
                # A prompt can change the outcome. Keep any subsequent
                # triggers in the burden count but never credit them as hits.
                clean = [a for a in alerts if not _guard_overlap(guards, a, a+1)]
                intervened += len(alerts) - len(clean)
                unknown += len(alerts) - len(clean)
                alerts = clean
            matched, remaining = align(alerts, yes, lo, hi, cutoffs=cutoffs.get(rid))
            hits.extend(t-a if key == 'ahead' else abs(t-a) for a, t in matched)
            errors, rest = align(remaining, no, lo, hi, cutoffs=cutoffs.get(rid))
            fp += len(errors)
            unknown += len(rest)
    result = dict(pos=pos, neg=neg, miss=pos-len(hits), fp=fp, hits=len(hits),
                  medianMs=round(statistics.median(hits)) if hits else None,
                  triggers=fired, unverified=unknown, frames=frames, eligible=eligible,
                  replayMs=elapsed, eligibleMs=eligible_ms-intervened_ms, policy=POLICY)
    if prompt_scope is not None:
        result.update(intervenedMs=intervened_ms, intervenedTriggers=intervened,
                      replaySessions=len(traces))
    return result


def evaluate(net, test, keys, timelines, left=None, right=None, *, prompt_scope=None):
    """Compare live prompt policies, keeping movement forecasting independent."""
    live = prompt_source(net)
    enabled = (net or {}).get('enabled', ())
    # An older checkpoint can prompt via ahead without an opportunity head.
    # The converse is deliberately false: opportunity is not onset prediction.
    sources = {'ahead': 'ahead' if 'ahead' in enabled else None,
               'opportunity': live, 'onset': 'onset' if 'onset' in enabled else None}
    selected = {key: {} for key in keys if key in sources}
    prompt = prompt_task(selected) if prompt_scope is not None else None
    requested = defaultdict(set)
    # Only a formal prompt comparison has a frozen set of complete holdout
    # streams. Ordinary diagnostics and experiments keep their own labels.
    if prompt and sources[prompt] is not None:
        for rid in prompt_scope:
            requested[rid].add(prompt)
    for row in test:
        for key in selected.keys() & row['labels'].keys():
            # A missing output is a no-alert baseline. Its coverage must not
            # change when another output happens to be evaluated alongside it.
            if key != prompt and sources[key] is not None:
                requested[row['id']].add(key)
    for rid, labels in requested.items():
        if rid not in timelines:
            continue
        # Onset precedes both kinds of forecast in Gate.advance and can use
        # either gate, including a standalone visible-only model.
        gates = {k: sources[k] for k in labels if k != 'onset'}
        if 'onset' in labels:
            gates['onset'] = gates.get('opportunity', gates.get('ahead', live))
        guards = prompt_scope[rid] if prompt in labels else ()
        traces = _replays(net, timelines[rid], left, right, set(gates.values()), guards)
        for key in labels:
            selected[key][rid] = traces[gates[key]]
    results = {}
    for key, traces in selected.items():
        result = results[key] = measure(traces, test, key,
                                       prompt_scope=prompt_scope if key == prompt else None)
        result['source'] = sources[key]
    return results


def experiment(rows, weak, timelines):
    """Exploratory transfer check, never changes the app's deployed network.

    Split by time *before* augmentation. Reserve a newer whole recording if
    possible. The fallback uses a pre-specified 50% cut and a 10 s guard.
    """
    import time
    import fusion_local as f
    usable = sorted((r for r in rows+weak if 'ahead' in r['labels']),
                    key=lambda r: (r['session'],r['anchor']))
    if not usable:
        return dict(status='empty')
    ids = {r['id'] for r in usable}
    if len(ids) >= 2 and min(f.count([r for r in usable if r['session'] < usable[-1]['session']], 'ahead')[:2]) >= 2:
        split = usable[-1]['session']
        fit_rows = [r for r in rows + weak if r['session'] < split]
        test = [r for r in usable if r['session'] >= split]
        mode = 'session'
        left = None
    else:
        focus = [r for r in usable if r['session'] == usable[-1]['session']]
        cut = focus[len(focus)//2]['anchor']
        left = cut - 5000
        # No shared prefix or labels across sides of the split.
        fit_rows = [r for r in rows+weak if r['session'] < focus[0]['session'] or
                    (r['session'] == focus[0]['session'] and max(r.get('anchor',r['at']), r['at']) < cut-10000)]
        test = [r for r in focus if r['anchor'] >= cut]
        mode = 'within'
    # A comparison could have used a later ordinary picture in this session.
    # Do not use any of those loss hints in the exploratory experiment.
    train = sorted((dict(r, cues=None) for r in fit_rows),
                   key=lambda r:(r['session'],r['at'],r['id']))[-f.LIMIT:]
    out = dict(mode=mode, fit=f.count(train,'ahead'), test=f.count(test,'ahead'),
               aiTest=sum(bool(r.get('weak')) for r in test), gapMs=10000 if left else None)
    keys = [k for k in f.OUTPUTS if min(f.count(train,k)[:2])>=2]
    if 'ahead' not in keys or min(out['test'][:2]) < 1:
        return dict(out, status='insufficient')
    use = [r for r in train if set(keys).intersection(r['labels'])]
    f.numpy()
    started = time.perf_counter()
    expanded = f.expand_training(use, timelines, keys)
    net, loss = f.fit(expanded, keys)
    trained = time.perf_counter()
    result = evaluate(net, test, ['ahead'], timelines, left)['ahead']
    stopped = time.perf_counter()
    return dict(out, status='ok', rows=len(use), expanded=len(expanded), steps=f.STEPS,
                fitMs=round((trained-started)*1000), replayMs=round((stopped-trained)*1000),
                outputs=keys, result=result, loss=loss)


# A separate, descriptive repeatability check. These are engineering
# targets for one person's marks, not clinical operating characteristics.
REPEAT_GOAL = dict(sessions=3, each=20, minEachPerSession=2, sensitivity=.70, control=.10)


def repeatability(result, sessions):
    """Keep active use and an offline test of pre-mark signals independent."""
    goal = REPEAT_GOAL
    n = goal['minEachPerSession']
    balanced = [s for s in sessions if min(s['pos'],s['neg'])>=n]
    better = sum(s['hits']*s['neg']>s['fp']*s['pos'] for s in balanced)
    comparisons = dict(
        sessions=len(balanced)>=goal['sessions'],
        sample=min(result['pos'],result['neg'])>=goal['each'],
        hits=bool(result['pos'] and result['hits']/result['pos']>=goal['sensitivity']),
        controls=bool(result['neg'] and result['fp']/result['neg']<=goal['control']),
        repeated=better>=goal['sessions'])
    status = ('collecting' if not (comparisons['sessions'] and comparisons['sample'])
              else 'repeated' if all(comparisons.values()) else 'below')
    return dict(status=status, checks=comparisons, balanced=len(balanced), better=better)


def opportunity_check(rows, weak, timelines, runs, books):
    """Retrospective time split. No second live model, rollout or writes.

    Freeze the earliest viable training prefix, with no holdout selection
    based on scores. Reuse the same shared model and decision clock. Never
    withhold an alert to get a control. Sessions with advance prompt exposure
    are excluded as a whole, even if that exposure led to no delivered alert.
    """
    import fusion_local as f
    key = 'opportunity'
    complete = {}
    for rid, run in runs.items():
        if run.get('active') is not False or run.get('untrustedTiming'):
            continue
        parts = [p for p in run['parts'] if p.get('bytes',1) and p.get('reason')!='error']
        line = timelines.get(rid)
        complete[rid] = bool(parts and line and sum(len(r[2]) for r in line.runs)==len(parts))
    clean = sorted((r for r in rows if complete.get(r['id'])),key=lambda r:(r['session'],r['at'],r['id']))
    labels = [r for r in clean if key in r['labels']]
    plan = dict(goal=REPEAT_GOAL, fit=f.count(labels,key), mode='frozen',
                incomplete=sum(not ok for ok in complete.values()))
    if not f.enough(plan['fit']):
        return dict(plan,status='training')
    # Finish the entire session that completes the first balanced training set.
    dates = sorted({r['session'] for r in labels})
    cutoff = None
    for date in dates:
        earlier = [r for r in clean if r['session']<=date][-f.LIMIT:]
        if f.enough(f.count(earlier,key)):
            cutoff = date
            break
    if cutoff is None:
        return dict(plan,status='training')
    plan['fit']=f.count(earlier,key)
    # A completed recording can span a clock boundary. Keep it intact.
    eligible = {rid for rid,ok in complete.items() if ok and runs[rid]['session']>cutoff}
    excluded = {rid for rid in eligible if runs[rid].get('delivered') or books.get(rid,{}).get('model')}
    scope = {}
    for rid in sorted(eligible-excluded,key=lambda r:(runs[r]['session'],r)):
        spans = f.support.merge_ranges((t,t+f.support.GUARD) for t in runs[rid].get('notices',()))
        scope[rid]=tuple(map(tuple,spans))
    test = [r for r in labels if r['id'] in scope and r.get('source','').startswith(('urge:','calm:'))]
    plan.update(skippedExposed=len(excluded),test=f.count(test,key),replaySessions=len(scope))
    if not test or not min(plan['test'][:2]):
        return dict(plan,status='testing')
    # The checkpoint cannot look at newer images through paired AI hints.
    keys = [k for k in f.OUTPUTS if f.enough(f.count(earlier,k))]
    train = [r for r in earlier if set(keys).intersection(r['labels'])]
    aux = sorted((r for r in weak if complete.get(r['id']) and r['session']<=cutoff and
                  set(keys).intersection(r['labels'])),key=lambda r:(r['session'],r['at'],r['id']))
    if len(train)<f.LIMIT:
        train += aux[-(f.LIMIT-len(train)):]
    train = [dict(r,cues=None,comparison=None) for r in train]
    net,_ = f.fit(f.expand_training(train,timelines,keys),keys)
    traces = {rid:_replays(net,timelines[rid],None,None,{key},guards)[key] for rid,guards in scope.items()}
    result = measure(traces,test,key,prompt_scope=scope)
    by_id = defaultdict(list)
    for r in test:
        by_id[r['id']].append(r)
    sessions = []
    for rid,guards in scope.items():
        sample = measure({rid:traces[rid]},by_id[rid],key,prompt_scope={rid:guards})
        sessions.append({k:sample[k] for k in ('pos','neg','hits','fp','unverified','eligibleMs','medianMs')})
    verdict = repeatability(result,sessions)
    # Incomplete later takes can still contain missing labels or false alarms.
    if any(not ok and runs[rid]['session']>cutoff for rid,ok in complete.items()):
        verdict['status']='incomplete'
    return dict(plan,**verdict,result=result,sessions=sessions,outputs=keys)
