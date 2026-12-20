"""Local, intervention-aware feedback for the single streaming network.

An alert can change what happens next. Nothing in the outcome fields is a
training target. Only an explicit report about the *pre-prompt* experience
can label opportunity. Delivered prompts and elapsed time are separate.
"""
from bisect import bisect_left, bisect_right
from collections import Counter
import hashlib
import json
import re
from recording_local import RecordingError

TOKEN = re.compile(r'[0-9a-f]{32}')
HELPFUL = ('helped', 'noticed', 'useful')
ANSWERS = HELPFUL + ('timely', 'noHelp', 'late', 'noUrge', 'bothered', 'unsure')
DECISIVE = HELPFUL + ('noHelp', 'late', 'noUrge', 'bothered')
FOLLOW_UP = ('none', 'lighter', 'same', 'happened', 'unsure')
ADJUSTED = ('yes', 'no', 'unsure')
CHANNELS = ('main', 'mini', 'desktop', 'audio')
# Personal trial criteria, not a clinical benchmark or an intervention effect.
GOAL = dict(sessions=3, hours=2, answers=30, coverage=.70, helpful=.70,
            botherPerHour=2, taps=10, tapCoverage=.60, tapWindowMs=3000)
COMMANDS = {'supportDelivery', 'supportReview', 'supportExposure', 'supportCalm',
            'supportRemoveCalm', 'supportTrial'}
POLICY = 'personal-3'
GUARD = 10000


def check(ok):
    if not ok:
        raise ValueError('invalid prompt record')


def identifier(value):
    return type(value) is str and TOKEN.fullmatch(value)


def model_key(net, trial=False):
    if not net or not {'opportunity', 'ahead'}.intersection(net.get('enabled', ())):
        return ''
    canonical = json.dumps([POLICY, trial, net], sort_keys=True, separators=(',', ':'), allow_nan=False)
    return hashlib.sha256(canonical.encode()).hexdigest()[:32]


def trial_record(state):
    # A deployed recognizer can have good classification results while its
    # reminder stream still needs evaluation. Reuse that same network first.
    import forecast_local as forecast
    u = state.get('unified') or {}
    active, shadow = u.get('active') or {}, u.get('shadow') or {}
    if (active.get('policy') == forecast.POLICY and active.get('promptReady')
            and model_key(active.get('net'))):
        return {}
    for record in (shadow, active):
        if record.get('policy') == forecast.POLICY and model_key(record.get('net'), True):
            return record
    return {}


def available(state):
    import forecast_local as forecast
    model = state.get('unified') or {}
    active = model.get('active') or {}
    primary = (model_key(active.get('net')) if active.get('policy')==forecast.POLICY
               and active.get('promptReady') is True else '')
    candidate = '' if primary else model_key(trial_record(state).get('net'),True)
    chosen = primary or (candidate if state.get('supportTrial') == candidate else '')
    return primary, candidate, chosen if state.get('use') else ''


def merge_ranges(spans):
    out = []
    for a, b in sorted(spans):
        if b <= a:
            continue
        if out and a <= out[-1][1]:
            out[-1][1] = max(out[-1][1], b)
        else:
            out.append([a,b])
    return out


def clipped(spans, parts):
    valid = merge_ranges([[p['start'], p['end']] for p in parts
                          if p.get('bytes', 1) and p.get('reason') != 'error'])
    out = []
    i = 0
    for a, b in merge_ranges(spans):
        while i < len(valid) and valid[i][1] <= a:
            i += 1
        j = i
        while j < len(valid) and valid[j][0] < b:
            out.append([max(a, valid[j][0]), min(b, valid[j][1])])
            j += 1
    return out


def handle(study, state, action, obj, now):
    """Called under the archive lock. Bound every write to an existing take.

    Repeated delivery/heartbeat requests are idempotent. A revision prevents
    a delayed quick response from overwriting a subsequent manual correction.
    """
    check(type(obj) is dict)
    primary, candidate, chosen = available(state)
    if action == 'supportTrial':
        check(set(obj) == {'key'} and type(obj['key']) is str and
              (not obj['key'] or obj['key'] == candidate and state.get('use')))
        state['supportTrial'] = obj['key']
        return
    rid = obj.get('id')
    check(identifier(rid))
    db = state.setdefault('support', {})
    entry = db.setdefault(rid, dict(prompts={}, calm={}, spans=[]))
    if action in ('supportReview', 'supportRemoveCalm'):
        key = obj.get('key')
        check(identifier(key))
        clicked = now
        if action == 'supportRemoveCalm':
            check(set(obj) == {'id','key'} and key in entry['calm'])
            del entry['calm'][key]
        else:
            record = entry['prompts'].get(key)
            check(record is not None and set(obj)-{'disturbed','respondedAt'} == {'id','key','revision','answer','outcome','adjusted'})
            check(type(obj.get('disturbed',False)) is bool)
            check(type(obj['revision']) is int and obj['revision'] == record['revision'])
            if 'respondedAt' in obj:
                # Only immediate replies can be queued behind a missing
                # delivery receipt. Never backdate a later manual edit.
                clicked = obj['respondedAt']
                check(type(clicked) is int and obj['revision'] == 0 and obj['answer'] in ANSWERS and
                      max(record['at'], now-120000) <= clicked <= now+1000)
            for k, choices in (('answer', ANSWERS), ('outcome', FOLLOW_UP), ('adjusted', ADJUSTED)):
                val = obj[k]
                check(val is None or val in choices)
                record[k] = val
            # An edit cannot remove an original button click from the causal
            # history. Only clicks in this recording can mask later windows.
            marks = record.setdefault('responseTimes',[])
            if not marks and record.get('updated'):
                marks.append(record['updated'])  # Older archives kept just the edit time.
            if clicked not in marks:
                marks.append(clicked)
            record.update(revision=record['revision']+1, updated=now,
                          disturbed=bool(obj.get('disturbed') or obj['answer']=='bothered'))
        # A correction can concern a prior take while another is being
        # recorded. Attribute the physical interaction to the live take too.
        recordings = getattr(getattr(study,'diary',None),'recordings',None)
        live = getattr(recordings,'active',None)
        if live and 'respondedAt' in obj and live != rid:
            try:
                recordings.check_link(live, clicked)
            except (ValueError, RecordingError):
                live = None
        if live:
            book = db.setdefault(live, dict(prompts={}, calm={}, spans=[]))
            interactions = book.setdefault('interactions',[])
            if clicked not in interactions:
                interactions.append(clicked)
        return
    rec = study.diary.recordings
    def valid_at(t):
        check(type(t) is int and now-120000 <= t <= now+1000)
        rec.check_link(rid, t)
    check(type(obj.get('epoch')) is int and obj['epoch'] == state['epoch'])
    if action == 'supportCalm':
        check(set(obj) == {'id','epoch','key','at'} and identifier(obj['key']))
        valid_at(obj['at'])
        check(entry['calm'].get(obj['key'], obj['at']) == obj['at'])
        entry['calm'][obj['key']] = obj['at']
        return
    model = obj.get('model')
    check(identifier(model))
    if 'model' not in entry:
        check(model == chosen)
        entry.update(model=model, trial=model == candidate,
                     version=state.get('unified', {}).get('version', 0))
    # Pinned for the duration of a recording, even if another checkpoint is promoted.
    check(entry['model'] == model)
    if action == 'supportExposure':
        check(set(obj) == {'id','epoch','model','spans'})
        spans = obj['spans']
        check(type(spans) is list and 0 < len(spans) <= 256)
        check(all(type(s) is list and len(s) == 2 and type(s[0]) is int and type(s[1]) is int
                  and 0 < s[1]-s[0] <= 65000 for s in spans))
        valid_at(min(s[0] for s in spans))
        valid_at(max(s[1] for s in spans))
        entry['spans'] = merge_ranges(entry['spans'] + spans)
        return
    check(action == 'supportDelivery' and
          set(obj) == {'id','epoch','model','key','at','decision','channel'})
    key, at, decision = obj['key'], obj['at'], obj['decision']
    check(identifier(key) and obj['channel'] in CHANNELS)
    valid_at(at)
    valid_at(decision)
    check(0 <= at-decision <= 15000)
    data = dict(key=key, at=at, decision=decision, channel=obj['channel'])
    prior = entry['prompts'].get(key)
    if prior:
        check(all(prior.get(k) == v for k,v in data.items()))
        return
    check(not any(abs(p['decision']-decision) < 1000 for p in entry['prompts'].values()))
    entry['prompts'][key] = dict(data, answer=None, outcome=None, adjusted=None, revision=0)


def annotate_runs(state, runs):
    for rid, run in runs.items():
        item = state.get('support', {}).get(rid, {})
        prompts = list(item.get('prompts', {}).values())
        # Masks in encrypted recording headers are timestamp-only failovers,
        # never delivery receipts, subjective reports, or action labels.
        guards = [part.get('guards',{}) for part in run.get('parts',())]
        alerts = {t for marks in guards for t in marks.get('alerts',())}
        run['delivered'] = sorted(alerts | {p['at'] for p in prompts})
        run['notices'] = sorted({t for marks in guards for t in marks.get('notices',())})
        replies = {v for p in prompts for v in p.get('responseTimes',())}
        replies.update(t for marks in guards for t in marks.get('replies',()))
        replies.update(item.get('interactions',()))
        replies.update(p['updated'] for p in prompts if not p.get('responseTimes') and p.get('updated'))
        run['clicks'] = sorted(set(run['clicks']) | set(item.get('calm', {}).values()) | replies)


def opportunity_rows(state, runs, timelines, targets):
    """Use frozen history ending at/before the decision or before a manual tap.

    Avoid the last 450 ms at a tap and do not reuse a response, an earlier
    adjustment or a movement as evidence for an independent new opportunity.
    """
    import fusion_local as f
    rows = []
    omitted = Counter()
    origins = Counter()
    motions = {}
    for t in targets:
        if t['y']:
            motions.setdefault(t['id'], []).append((t['at'], max(t['at']+500,t.get('observedEnd',0))))
    for rid, data in runs.items():
        book = state.get('support', {}).get(rid, {})
        marks = [(t-450,t,1,'urge',key) for key,t in data.get('urges', ())]
        marks += [(t-450,t,0,'calm',key) for key,t in book.get('calm', {}).items()]
        replies = []
        for key,p in book.get('prompts', {}).items():
            if p['answer'] not in ('helped','timely','noHelp','noUrge'):
                continue
            if not 0 <= p['at']-p['decision'] <= 1000:
                omitted['delay'] += 1
                continue
            replies.append((p['decision']-50, p['decision'], int(p['answer']!='noUrge'), 'prompt', key))
        if data.get('untrustedTiming'):
            if marks or replies:
                omitted['reset'] += len(marks) + len(replies)
            continue
        line = timelines.get(rid)
        clicks = sorted(set(data.get('clicks', ())) | {m[1] for m in marks})
        delivered = sorted(data.get('delivered', ()))
        notices = sorted(data.get('notices', ()))
        # Replay may credit the second confirmation 1500 ms before the mark.
        # The previous one can be 260 ms earlier. Include the 23 preceding
        # ticks, then the oldest possible pose or acoustic measurement.
        first = f.forecast.MAX_LEAD + f.forecast.MAX_STEP
        carry = 975 + f.FLOW['classes'][1] if data.get('audio', True) else f.FLOW['pose'][1]
        history = first + (f.TICKS-1)*f.STRIDE + carry
        fixed = []
        kept = []
        # A reply may train the model but must never veto, replace, or
        # duplicate an independently recorded mark, regardless of its answer.
        for candidates in (marks, replies):
            last = -float('inf')
            candidates.sort(key=lambda r: (r[0], r[2], str(r[4])))
            opposite = {y: [r[0] for r in candidates if r[2]!=y] for y in (0,1)}
            for end, stamp, y, origin, key in candidates:
                if data.get('active') or not line:
                    omitted['waiting'] += 1
                    continue
                if bisect_left(opposite[y],end+2500)>bisect_right(opposite[y],end-2500):
                    omitted['conflict'] += 1
                    continue
                prompt = origin == 'prompt'
                if end-last < 3000 or (prompt and bisect_left(fixed,end+3000)>bisect_right(fixed,end-3000)):
                    omitted['repeat'] += 1
                    continue
                # Include each prior click, even during the 450 ms motor
                # exclusion. Exempt only the manual tap that is being graded.
                left = stamp-history
                click_stop = bisect_right(clicks,end+250) if prompt else bisect_left(clicks,stamp)
                previous = end if prompt else stamp
                if (bisect_right(delivered,previous) != bisect_left(delivered,end-GUARD) or
                    bisect_right(notices,stamp) != bisect_left(notices,stamp-GUARD) or
                    click_stop != bisect_left(clicks,left) or
                    any(a <= end and b >= left for a,b in motions.get(rid,())) or
                    any(a <= end and b >= left for a,b in data.get('uncertain',()))):
                    omitted['overlap'] += 1
                    continue
                x = line.anchored(stamp,end)
                if (not f.observed(x, 'opportunity') or line.anchored(stamp,left) is None or
                    not f.observed(line.anchored(stamp,stamp-first), 'opportunity')):
                    omitted['gap'] += 1
                    continue
                kept.append(dict(id=rid, session=data['session'], at=end, anchor=stamp, x=x,
                                 source=origin+':'+str(key), tag='opportunity', weak=False,
                                 labels={'opportunity':y}, base={'opportunity':False}))
                if not prompt:
                    fixed.append(end)
                origins[origin] += 1
                last = end
        rows.extend(sorted(kept,key=lambda r:r['at']))
    return rows, dict(origins=origins, omitted=omitted)


def _score(g):
    counts = Counter(p['answer'] for p in g['prompts'])
    decisive = sum(counts[k] for k in DECISIVE)
    n = len(g['prompts'])
    hours = g['ms']/3600000
    coverage = decisive/n if n else None
    good = sum(counts[k] for k in HELPFUL)
    helped = good/decisive if decisive else None
    disturbed = sum(bool(p.get('disturbed') or p['answer']=='bothered') for p in g['prompts'])
    bother = disturbed/hours if hours else None
    tap_rate = g['linked']/g['taps'] if g['taps'] else None
    # A short empty take cannot supply a missing session of personal
    # feedback. Retain its monitored time and any unanswered deliveries.
    answered_sessions = sum(bool(s['decisive']) for s in g['bySession'])
    goals = dict(sessions=answered_sessions >= GOAL['sessions'], time=hours >= GOAL['hours'],
                 answers=decisive >= GOAL['answers'], coverage=coverage is not None and coverage >= GOAL['coverage'],
                 helpful=helped is not None and helped >= GOAL['helpful'],
                 bother=bother is not None and bother <= GOAL['botherPerHour'],
                 taps=g['taps'] >= GOAL['taps'], linked=tap_rate is not None and tap_rate >= GOAL['tapCoverage'])
    enough = all(goals[k] for k in ('sessions','time','answers','coverage')) and not g['live']
    useful = enough and goals['helpful'] and goals['bother']
    status = ('collecting' if not enough else 'improve' if not useful else
              'check' if not goals['taps'] else 'useful' if goals['linked'] else 'improve')
    return dict(model=g['model'], trial=g['trial'], version=g['version'], sessions=g['sessions'],
                answeredSessions=answered_sessions,
                bySession=sorted(g['bySession'],key=lambda s:-s['at']),
                milliseconds=g['ms'], delivered=n, decisive=decisive, helped=good, disturbed=disturbed,
                helpedPerDelivery=good/n if n else None,
                coverage=coverage, helpful=helped, botherPerHour=bother,
                unanswered=counts[None], counts={k:counts[k] for k in ANSWERS},
                taps=g['taps'], linked=g['linked'], unlinked=g['taps']-g['linked'],
                tapCoverage=tap_rate, promptedTaps=g.get('promptedTaps',0),
                goals=goals, status=status, last=g['last'],
                utilityMet=useful, live=g['live'])


def report(state, runs, samples):
    import forecast_local as forecast
    primary,candidate,chosen = available(state)
    groups = {}
    history = []
    for rid, record in state.get('support', {}).items():
        run = runs.get(rid)
        if not run:
            continue
        for key, at in record.get('calm', {}).items():
            history.append(dict(id=rid, key=key, at=at, calm=True))
        model = record.get('model')
        if not model:
            continue
        prompts = list(record['prompts'].values())
        history.extend(dict(p, id=rid, model=model, trial=record['trial']) for p in prompts)
        intervals = clipped(record['spans'], run['parts'])
        elapsed = sum(b-a for a,b in intervals)
        g = groups.setdefault(model, dict(model=model, trial=record['trial'], version=record['version'],
                                          sessions=0, ms=0, prompts=[], taps=0, linked=0,
                                          promptedTaps=0, bySession=[], last=0, live=False))
        g['live'] |= bool(run['active'])
        g['ms'] += elapsed
        g['sessions'] += int(elapsed > 0 and not run['active'])
        g['last'] = max(g['last'], run['session'])
        g['prompts'].extend(prompts)
        if elapsed > 0 and not run['active']:
            g['bySession'].append(dict(at=run['session'],milliseconds=elapsed,delivered=len(prompts),
                decisive=sum(p['answer'] in DECISIVE for p in prompts),
                helped=sum(p['answer'] in HELPFUL for p in prompts),
                disturbed=sum(bool(p.get('disturbed') or p['answer']=='bothered') for p in prompts)))
        # Match each delivered prompt at most once. Only use a manual mark
        # if its complete comparison interval was monitored in this take.
        taps = []
        for t in sorted(t for _,t in run.get('urges', ())):
            if (not taps or t-taps[-1]>=GOAL['tapWindowMs']) and any(
                    a <= t-GOAL['tapWindowMs'] and t <= b for a,b in intervals):
                taps.append(t)
        # Neither newly noticed urges nor undifferentiated confirmations
        # establish what the user knew before seeing this prompt.
        prompted,_ = forecast.align([p['at'] for p in prompts if p['answer'] in ('noticed','useful')],
                                    taps, 0, GOAL['tapWindowMs'])
        excluded = {t for _,t in prompted}
        g['promptedTaps'] += len(excluded)
        taps = [t for t in taps if t not in excluded]
        pairs,_ = forecast.align([p['at'] for p in prompts if p['answer'] not in
                                  ('late','noUrge','bothered','noticed','useful')], taps, 1, GOAL['tapWindowMs'])
        g['taps'] += len(taps)
        g['linked'] += len(pairs)
    scores = sorted((_score(g) for g in groups.values()), key=lambda g:-g['last'])
    history.sort(key=lambda p:-p['at'])
    live = (state.get('unified') or {}).get('active') if primary else trial_record(state)
    return dict(policy=POLICY, goal=GOAL, primary=primary, candidate=candidate, chosen=chosen,
                source=forecast.prompt_source((live or {}).get('net')),
                opted=bool(candidate and state.get('supportTrial') == candidate),
                groups=scores, history=history, **samples)
