"""On-device preparation for timed visual review and causal anticipation.

The media cache and model inputs have different lifetimes. No photo or
absolute time is a model feature. Rebuild the manifest from the encrypted
archive on every edit; never trust offsets supplied by a remote model.
"""
import hashlib
import json
import re
from collections import Counter,defaultdict
from bisect import bisect_left
import review_service as gateway

SOUND={'throat','cough','sniff','shriek','otherSound'}
SPECIFIC={'lookUp','eyes','nose','mouth','shoulder','nod','shake'}
REASONS={'border','weak','squeeze','different','replay','unsure','close','disagree',
         'conflict','gap','nearGap','tap','untimed','shortVoice','missed'}
PROTECT={'weak','shortVoice','tap','quick','human','missed','unsure','conflict','untimed',
         'dismissed','nearGap','gap','bodyVisible'}
MEDIA=re.compile(r'[a-f0-9]{32}-lead-[a-f0-9]{32}\.(?:bin|tmp)')
def check(ok):
    if not ok:raise ValueError('invalid timed source')

def digest(*rows):
    return hashlib.sha256(json.dumps(rows,separators=(',',':'),sort_keys=True).encode()).hexdigest()[:32]

def stamps(values,lo,hi,n):
    check(type(values)==list and len(values)==n and all(type(t)==int and 0<=t<hi-lo for t in values))
    width=(hi-lo)/n
    check(width>0 and all(a<b for a,b in zip(values,values[1:])))
    check(all(abs(t-width*(i+.5))<=max(175,width*1.75)+1 for i,t in enumerate(values)))
    return [lo+t for t in values]

def timed(result,frames,e):
    a,b=result.pop('onset',0),result.pop('endFrame',0)
    if not frames or result.get('verdict')!='possible' or a<2:return
    at=frames[a-1]
    # Require a visible preceding frame and an onset within the searched
    # neighbourhood. A clip that starts mid-motion has no usable onset.
    if not e['start']-1250<=at<=e['at']+520 or at-frames[a-2]>300:return
    result.update(anchor=at,frame=a,precision=at-frames[a-2])
    if b>a and frames[b-1]-frames[b-2]<=300:
        result.update(end=frames[b-1],endFrame=b,duration=frames[b-1]-at)

def sound_only(q):
    # Use the trigger, not the motion assigned later by a reviewer. A tap
    # or a simultaneous visual candidate is an independent source.
    labels=set(q['proposals'])
    return bool(('shortVoice' in q['reason'] or labels&SOUND)
                and not labels-SOUND and 'tap' not in q['reason'])

def short_rows(groups,queue,state):
    d=state.get('dual',{})
    lookup={g['key']:g for g in groups}
    rows=[]
    for q in queue:
        key=q['key'];g=lookup[key]
        c=d.get('cloud',{}).get(key,{}).copy()
        c.pop('ticket',None)
        if c:q['cloud']=c
        if key in state['reviews'] or q['review']=='human' or gateway.discarded(d,q):continue
        reasons=set(q['reason'])
        risky=bool(reasons&REASONS or (set(q['proposals'])-set(q['personal'])))
        if not risky and not c:continue
        sound=sound_only(q)
        start=g['stamp'];ps=g['parts']
        left,right=ps[0]['start'],ps[-1]['end']
        # Include reaction time around taps, without leaving the sealed run.
        a=max(left,start-(1000 if 'tap' in reasons else 210))
        b=min(right,max(start+450,max((e['at'] for e in g['events'].values()),default=start)))
        if b<=a:continue
        lo=max(left,a-1400);hi=min(right,b+1400);guard=max(left,lo-1500)
        span=[p for p in ps if p['start']<hi and p['end']>guard]
        if not span:continue
        motion=next((k for k in q['proposals'] if k in SPECIFIC),'unknown')
        label=motion if motion!='unknown' else 'largeFace'
        local='possible' if q['decision'] else 'unsure'
        protected=bool(q['review'] or reasons&PROTECT or len(q['proposals'])!=1 or
            motion=='unknown' or set(q['proposals'])&SOUND or not q['decision'])
        e=dict(key=key,kind='shriek' if sound else label,start=a,at=b,end=b,
               motion=motion,base=local,local=local,cloud=c or dict(status='pending'))
        rows.append(dict(key=key,id=g['id'],session=g['session'],items=[e],short=True,protected=protected,
                    stamp=start,
                    guard=guard,lo=lo,hi=hi,start=a,first=span[0]['part'],last=span[-1]['part'],
                    active=g.get('active',False),both=False))
    return rows

def raw_targets(state,summary,queue):
    """One anchor per event. Human corrections supersede overlapping AI votes.
    Class-only reviews can supervise an instance, never an invented start.
    """
    import fusion_local as f
    d=state.get('dual',{})
    groups=defaultdict(list)
    blocked=defaultdict(list)
    uncertain=defaultdict(list)
    def add(rid,key,start,labels,review,anchor,cloud,active,visual=True,kind='short',end=None,*,sound=False):
        labels=sorted(set(labels)-SOUND)
        if review:blocked[rid].append(start)
        if review in ('skip','unclear','conflict','unsure'):
            uncertain[rid].append((start,end or start+500))
            return
        if review in ('yes','possible','ordinary','human'):
            positive=review!='ordinary' and bool(labels)
            if not visual and not positive:return
            if review in ('yes','possible') and not labels:return
            if not positive and review=='human':return
            when=anchor if anchor is not None else start
            manual=True
            explicit=anchor is not None or not positive
            # If the person confirmed the class but did not place the start,
            # the timing remains strictly AI-only.
            weak_time=positive and not explicit and cloud.get('anchor') and (
                not labels or cloud.get('motion') in labels or 'largeFace' in labels or 'otherMotion' in labels)
            if weak_time:when=cloud['anchor'];explicit=True;manual=False
        else:
            if cloud.get('status')!='done' or cloud.get('verdict') not in ('ordinary','possible'):return
            positive=cloud['verdict']=='possible'
            if not positive and not visual:return
            when=cloud.get('anchor',start)
            explicit='anchor' in cloud or not positive
            manual=False
            if positive:labels=[cloud.get('motion','unknown')]
        data=summary['_runs'].get(rid)
        if not data:return
        # Never train on labels taken from unfinished captures.
        groups[rid].append(dict(id=rid,key=key,session=data['session'],at=when,stamp=start,
            active=active,y=int(positive),manual=manual,labels=labels,explicit=explicit,
            source=kind,human=bool(review),duration=cloud.get('duration') if not manual else None,
            requiresContext=bool(sound or cloud.get('requiresContext')),
            observedEnd=max(when, end or when, when+(cloud.get('duration') or 0) if not manual else when)))
    for q in queue:
        rid,key=q['id'],q['key'];review=q['review']
        visual=bool(set(q['proposals']+q['correct'])-SOUND or not q['proposals'] and 'shortVoice' not in q['reason'])
        labs=q['correct'] if review and review!='ordinary' else q['proposals']
        if review=='human' and not labs and q.get('ordinary'):labs=q['ordinary'];review='ordinary'
        add(rid,key,q['stamp'],labs,review,q.get('anchor'),q.get('cloud',{}),q['active'],visual,
            sound=q.get('soundOrigin') or sound_only(q))
    for r in summary['longs']:
        for e in r['items']:
            voice=e['kind']=='shriek'
            key=e['key']
            if voice and not e.get('cloud',{}).get('anchor'):continue
            human=e.get('human','') if not voice else ''
            labels=['largeFace']
            if e.get('humanMotion'):labels.append(e['humanMotion'])
            add(r['id'],key,e['start'],labels,human,e.get('humanAnchor'),e.get('cloud',{}),
                r['active'],not voice,'long',e.get('end',e.get('at')),sound=voice)
    for key,rec in d.get('controls',{}).items():
        rid=key.split(':',1)[0]
        if rid not in summary['_runs']:continue
        add(rid,key,rec['start'],[rec.get('motion','largeFace')],'',None,dict(status='done',verdict='ordinary'),
            summary['_runs'][rid]['active'],True,'short' if rec.get('short') else 'long')
    for rid,data in summary['_runs'].items():
        data['uncertain']=sorted(uncertain[rid])
    result=[]
    for rid,rr in groups.items():
        blocks=sorted(blocked[rid]);kept=[];moments=[]
        for t in sorted(rr,key=lambda r:(not r['human'],not r['manual'],not r['explicit'],-r['y'],r['at'],r['key'])):
            at=t['at']
            if not t['human']:
                if any(bisect_left(blocks,a-700)!=bisect_left(blocks,a+701) for a in (at,t['stamp'])):continue
            i=bisect_left(moments,at)
            if any(abs(at-s)<650 and not (at!=s and t['manual'] and t['explicit'] and t['y'] and
                   kept[j]['manual'] and kept[j]['explicit'] and kept[j]['y'])
                   for j,s in enumerate(moments[max(0,i-1):i+1],start=max(0,i-1))):continue
            kept.insert(i,t);moments.insert(i,at)
        # The first of two confirmations can precede the earliest credited
        # alarm by 260 ms. Its oldest input is another 23 ticks plus either
        # pose carry-forward or the audio classifier's window and TTL.
        data=summary['_runs'][rid]
        first=f.forecast.MAX_LEAD+f.forecast.MAX_STEP
        carry=975+f.FLOW['classes'][1] if data.get('audio',True) else f.FLOW['pose'][1]
        history=first+(f.TICKS-1)*f.STRIDE+carry
        timeline=summary.get('_timelines',{}).get(rid)
        clicks=sorted(data.get('clicks',()))
        prompts=sorted(data.get('delivered', ()))
        notices=sorted(data.get('notices',()))
        obstacles=sorted(uncertain[rid])
        last_end=-1
        obscured=-1
        j=0
        for i,t in enumerate(kept):
            at=t['at']
            while j<len(obstacles) and obstacles[j][0]<at:
                obscured=max(obscured,obstacles[j][1]);j+=1
            recent=bisect_left(clicks,at-history)<bisect_left(clicks,at)
            recent|=max(last_end,obscured)>=at-history
            if t['y']:
                last_end=max(last_end,t['observedEnd'],at+(t.get('duration') or 500))
            nearby=not t['y'] and any(r['y'] for r in kept[i+1:bisect_left(moments,at+1501)])
            # Any delivered prompt can change behavior, even without an
            # answer. Keep its aftermath out of the untreated timing task.
            intervened=bisect_left(prompts,at-10000)<bisect_left(prompts,at+1501)
            # A notification caused by the action itself is not prior treatment.
            intervened|=bisect_left(notices,at-10000)<bisect_left(notices,at)
            clean=not (recent or nearby or intervened or data.get('untrustedTiming'))
            if clean and '_timelines' in summary:
                # Preserve the class and onset even when a pause, missing
                # recording or empty early visual window forbids prediction.
                clean=(timeline is not None and timeline.anchored(at,at-history) is not None
                       and f.observed(timeline.anchored(at,at-first),'ahead')
                       and f.observed(timeline.anchored(at,at-f.forecast.MIN_LEAD),'ahead'))
            t['clean']=clean
            if not nearby:result.append(t)
    return sorted(result,key=lambda r:(r['session'],r['at'],r['key']))

def pre_span(t,source):
    at=t['at']
    ps=source['parts']
    i=bisect_left(source['ends'],at+1)
    if i>=len(ps) or ps[i]['start']>at or not ps[i]['bytes'] or ps[i]['reason'] in ('','error'):return
    j=i
    while j and ps[j]['start']>at-5500 and ps[j-1]['reason']=='split' and ps[j-1]['bytes'] and 0<=ps[j]['start']-ps[j-1]['end']<250:j-=1
    left=ps[j]['start']
    lo=max(left,at-4000);hi=at-500
    if hi-lo<2000:return
    guard=max(left,lo-1500)
    span=[p for p in ps[j:i+1] if p['start']<hi and p['end']>guard]
    if not span:return
    key=t['id']+'-lead-'+digest('lead-v1',t['key'],at,lo,hi,t['y'],t['labels'],t['manual'])
    # Rebuild permissions from the source on every snapshot, including for
    # old sheets. The photo key, file contents and training labels stay put.
    return dict(key=key,id=t['id'],guard=guard,start=lo,lo=lo,hi=hi,anchor=at,first=span[0]['part'],last=span[-1]['part'],
                requiresContext=bool(t.get('requiresContext')))

def requires_context(jobs,files):
    return any(jobs[ident]['requiresContext'] for ident in files)

def path(study,key):
    check(type(key)==str and MEDIA.fullmatch(key+'.bin'))
    return study.root/(key+'.bin')

def manifest(study,state,summary,queue,prune=False):
    targets=raw_targets(state,summary,queue)
    jobs={};usable=[];saved=set()
    for t in targets:
        if not t['explicit']:continue
        job=pre_span(t,summary['_runs'][t['id']])
        if not job:continue
        ident=job['key'];jobs[ident]=job
        if path(study,ident).is_file():saved.add(ident)
        t['photo']=ident
        if not t['active'] and t['clean']:usable.append(t)
    patterns=state.get('patterns',{})
    # A comparison can only affect its newest example. Past dependencies
    # always precede it in the same chronological training fold.
    positives=[];normal=[];pairs={};tally=Counter();exploratory=Counter()
    by_session=defaultdict(list)
    for t in usable:by_session[t['session']].append(t)
    for session,batch in sorted(by_session.items()):
        normal.extend(t for t in batch if not t['y'])
        for t in batch:
            if not t['y']:continue
            if positives:
                first=next((v for v in reversed(positives) if set(t['labels'])&set(v['labels']) and
                      (v['id']!=t['id'] or t['at']-v['at']>=4500)),None)
                if first is None:first=next((v for v in reversed(positives) if v['id']!=t['id'] or t['at']-v['at']>=4500),None)
                ref=next((v for v in reversed(normal) if all(v['id']!=a['id'] or abs(v['at']-a['at'])>=4500 for a in (t,first) if a)),None)
                if first:
                    files=[first['photo'],t['photo']]+([ref['photo']] if ref else [])
                    key=digest('pattern-v1',files)
                    pairs[key]=files
                    item=patterns.get(key,{})
                    if item.get('status')=='done':
                        if len(files)==3:
                            t['common']=item['cues'];tally.update(item['cues'])
                            if t['common']:t['comparison']=key
                        else:exploratory.update(item['cues'])
            positives.append(t)
    dirty=False
    if prune:
        for k in list(patterns):
            if k not in pairs:del patterns[k];dirty=True
        if study.root.exists():
            for p in study.root.glob('*-lead-*.bin'):
                if MEDIA.fullmatch(p.name) and p.stem not in jobs:p.unlink(missing_ok=True)
    pending=[v for k,v in jobs.items() if k not in saved]
    compare=[dict(key=k,status=patterns.get(k,{}).get('status','pending'),at=patterns.get(k,{}).get('at',0),
                  control=len(files)==3,requiresContext=requires_context(jobs,files))
             for k,files in pairs.items() if saved.issuperset(files)]
    # These descriptors contain only offsets and local identifiers. The UI
    # skips undecodable sources in memory, so never hide older work behind them.
    summary.update(leadJobs=pending,comparisons=compare,lead=dict(
        photos=len(saved),waiting=len(pending),pairs=sum(x['status']=='done' for x in compare),cues=dict(tally),exploratory=dict(exploratory),
        timed=sum(bool(t['y'] and t['explicit']) for t in targets),
        controls=sum(not t['y'] for t in targets),ai=sum(not t['manual'] for t in targets),
        manual=sum(bool(t['manual'] and t['explicit'] and t['y']) for t in targets)))
    summary['_targets']=targets
    return jobs,{k:v for k,v in pairs.items() if saved.issuperset(v)},dirty

def snapshot(study,state,details=False):
    import dual_local as dual
    from learning_local import classify
    summary,_,groups=study.snapshot(state)
    queue,_=classify(groups,state,summary['_timelines'])
    short_rows(groups,queue,state)
    dual.annotate(state,summary['longs'],'learnState',{},summary['_timelines'])
    jobs,pairs,_=manifest(study,state,summary,queue)
    return (jobs,pairs,summary['_targets']) if details else (jobs,pairs)

def view(study,state,obj):
    import dual_local as dual
    check(set(obj)=={'epoch','index','section','slot'} and obj['epoch']==state['epoch']
        and obj['section'] in ('comparison','photo') and type(obj['index'])==int
        and type(obj['slot'])==int and obj['index']>=0 and obj['slot']>=0)
    jobs,pairs,targets=snapshot(study,state,True)
    files={t['photo']:t for t in targets if t.get('photo') and path(study,t['photo']).is_file()}
    index=obj['index'];slot=obj['slot']
    if obj['section']=='comparison':
        check(index<len(pairs))
        key=list(reversed(pairs))[index]
        series=pairs[key]
        item=state.get('patterns',{}).get(key,{})
        result=dict(status=item.get('status','pending'),cues=item.get('cues',[]),count=len(pairs))
    else:
        check(index<len(files))
        series=[list(reversed(files))[index]]
        result=dict(status='individual',cues=[],count=len(files))
    check(slot<len(series))
    ident=series[slot];job=jobs[ident];t=files[ident]
    data=study.load(path(study,ident))
    sha,image=dual.jpeg(data['image'])
    check(sha==data['sha'] and ident==data['key'])
    times=stamps(data['offsets'],job['lo'],job['hi'],16)
    return dict(**result,image=image,slot=slot,size=len(series),anchor=t['at'],positive=bool(t['y']),
        manual=t['manual'],first=times[0]-t['at'],last=times[-1]-t['at'],clean=t['clean'])

def save(study,state,obj):
    import dual_local as dual
    check(set(obj)=={'epoch','key','image','offsets'} and obj['epoch']==state['epoch'])
    key=obj['key'];output=path(study,key)
    jobs,_=snapshot(study,state)
    check(key in jobs)
    job=jobs[key];stamps(obj['offsets'],job['lo'],job['hi'],16)
    sha,image=dual.jpeg(obj['image'])
    if not output.exists():
        study.diary.recordings.space(len(image))
        study.store(output,dict(key=key,offsets=obj['offsets'],image=image,sha=sha))
    return dict(saved=True)
