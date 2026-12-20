"""Private, unified streaming learning from explicitly reviewed onset windows.

The archive is the source of truth. Samples contain only bounded measurements,
never pixels, audio, context text, or predictions used as ground truth.
"""
import hashlib
import dual_local as dual
import anticipation_local as ahead
import fusion_local as fusion
import support_local as support
import evolution_local as evolution
import json
import math
import os
from pathlib import Path
from collections import OrderedDict
import re
import statistics
import time
import zlib

LABELS=('lookUp','mouth','eyes','nose','nod','shake','shoulder','throat','cough','sniff')
SOUNDS={'throat','cough','sniff'}
# Auxiliary eye measurements are NOT interchangeable with blink features.
CHANNELS=LABELS+('squeeze',)
EXTRA_REPORTS=('otherSound','otherMotion')
DIM=12
FORMAT=2
TOKEN=re.compile('[a-f0-9]{32}')
COMMANDS={'leadView','leadSave','learnTrack','fusionTrain','fusionUndo','dualReview','dualUndo','learnState','learnPlan','learnPart','learnTrain','learnReview','learnPrefs','learnReset','learnUndo','learnExperiment'}|support.COMMANDS

def check(value):
    if not value:raise ValueError('training input')

def tick():
    return int(time.time()*1000)

def digest(value):
    return hashlib.sha256(json.dumps(value,sort_keys=True,separators=(',',':')).encode()).hexdigest()[:24]

def bounded(x):
    return min(3,max(-3,x))

def sigmoid(x):
    return 1/(1+math.exp(-min(50,max(-50,x))))

def train(rows):
    """Class-balanced, regularised logistic regression. Fit scaling on train only."""
    n=len(rows)
    positives=sum(x['y'] for x in rows)
    check(0<positives<n)
    columns=list(zip(*(r['x'] for r in rows)))
    means=[statistics.fmean(x) for x in columns]
    sd=[max(.08,statistics.pstdev(x)) for x in columns]
    design=[([bounded((a-b)/s) for a,b,s in zip(r['x'],means,sd)],r['y'],
             .5/(positives if r['y'] else n-positives)) for r in rows]
    weights=[0.]*DIM
    bias=0.
    for step in range(100):
        gradient=[.065*w for w in weights]
        delta=0.
        for x,y,importance in design:
            d=(sigmoid(bias+sum(a*b for a,b in zip(x,weights)))-y)*importance
            for i,a in enumerate(x):gradient[i]+=a*d
            delta+=d
        eta=.31/(1+step*.015)
        weights=[w-eta*d for w,d in zip(weights,gradient)]
        bias-=eta*delta
    return dict(w=weights,b=bias,mean=means,sd=sd)

def score(model,x):
    if not model or len(x)!=DIM:return None
    xs=[(a-b)/s for a,b,s in zip(x,model['mean'],model['sd'])]
    if sum(z*z for z in xs)>9*DIM:return None
    return sigmoid(model['b']+sum(w*bounded(z) for w,z in zip(model['w'],xs)))

def decision(model,row):
    p=score(model,row['x'])
    if p is None:return row['base']
    return p>=.82 or (row['base'] and p>.12)

def quality(model,test):
    pos=sum(r['y'] for r in test)
    neg=len(test)-pos
    missed=sum(1 for r in test if r['y'] and not decision(model,r))
    fp=sum(1 for r in test if not r['y'] and decision(model,r))
    return dict(pos=pos,neg=neg,miss=missed,fp=fp)

def improves(result,prior):
    return (result['pos']>=2 and result['neg']>=2 and
            result['miss']<=prior['miss'] and result['fp']<=prior['fp'] and
            result['miss']+result['fp']<prior['miss']+prior['fp'] and
            result['miss']/result['pos']+result['fp']/result['neg']<=.5)

def evaluate(rows,incumbent=None,prior_cutoff=0):
    """Hold back chronologically newer, entire recordings never seen in fit.

    A later evaluation of an incumbent needs fresh validation recordings too.
    Re-opened or re-labelled old clips cannot be recycled as new validation.
    """
    dates={r['id']:r['session'] for r in rows}
    ids=sorted(dates,key=lambda k:(dates[k],k))
    pos=sum(r['y'] for r in rows)
    report=dict(positive=pos,negative=len(rows)-pos,sessions=len(ids),state='samples')
    if min(pos,len(rows)-pos)<4:return report,None
    report['state']='validation'
    fit,test=evolution.partition(rows,prior_cutoff)
    if min(evolution.count(test)[:2])<2:return report,None
    hold={r['id'] for r in test}
    candidate=train(fit)
    result=quality(candidate,test)
    baseline=quality(None,test)
    prior=quality(incumbent,test)
    report.update(train=len(fit),test=len(test),hold=len(hold),result=result,baseline=baseline,
                  previous=prior,cutoff=max(dates.values()))
    better=True
    if 'single' in rows[0]:
        # Compare on identical held-out sessions with a matched acoustic-only
        # fit. Paired features must justify their extra complexity.
        simple_fit=[dict(r,x=r['single']) for r in fit]
        simple_test=[dict(r,x=r['single']) for r in test]
        report['audioOnly']=quality(train(simple_fit),simple_test)
        better=improves(result,report['audioOnly'])
    if better and improves(result,prior) and (not incumbent or improves(result,baseline)):
        report['state']='passed'
        return report,candidate
    report['state']='kept'
    return report,None

def check_result(data,part):
    check(type(data)==dict and set(data)-{'signals','audit','flow','bursts'}=={'frames','usable','sound','events','gaps'})
    if 'signals' in data:dual.validate(data['signals'],part,data['sound'])
    check(type(data['frames'])==int and type(data['usable'])==int and
          0<=data['usable']<=data['frames']<=18000 and data['frames']>0 and type(data['sound'])==bool)
    check(type(data['events'])==list and len(data['events'])<=3500)
    check(type(data['gaps'])==list and len(data['gaps'])<=400)
    def stamp(t):return type(t)==int and part['start']<=t<=part['end']
    if 'flow' in data:fusion.verify(data,part)
    if 'bursts' in data:
        check('flow' in data and 'signals' in data and type(data['bursts'])==list and len(data['bursts'])<=400)
        last=-1
        for b in data['bursts']:
            check(type(b)==dict and set(b)=={'burst','motion','kind','start','at','x'} and b['burst'] is True and
                  b['kind']=='largeFace' and b['motion'] in ('mouth','face','head','shoulder') and
                  stamp(b['at']) and type(b['start'])==int and b['start']>last and 65<=b['at']-b['start']<=1250 and
                  type(b['x'])==list and len(b['x'])==12 and all(type(a) in (float,int) and 0<=a<=3 for a in b['x']))
            last=b['at']
    if 'audit' in data:
        a=data['audit']
        check(type(a)==dict and set(a)=={'faceFound','poseOnly','shoulders','short'})
        check(type(a['faceFound'])==int and type(a['poseOnly'])==int and
              data['usable']<=a['faceFound']<=data['frames'] and 0<=a['poseOnly']<=data['frames']-a['faceFound'])
        check(type(a['shoulders'])==list and len(a['shoulders'])==len(data['gaps']) and all(type(b)==bool for b in a['shoulders']))
        check(type(a['short'])==list and len(a['short'])<=400 and (data['sound'] or not a['short']))
        prev=-1
        for s in a['short']:
            check(type(s)==dict and set(s)=={'start','end'} and stamp(s['start']) and stamp(s['end']) and
                  100<=s['end']-s['start']<2000 and s['start']>prev)
            prev=s['end']
    for e in data['events']:
        check(type(e)==dict and set(e)-{'route'}=={'stamp','at','label','x','base'} and e['label'] in LABELS
              and stamp(e['stamp']) and stamp(e['at']) and 0<=e['at']-e['stamp']<=4500
              and type(e['base'])==bool and type(e['x'])==list and len(e['x']) in (0,DIM)
              and (e['base'] or len(e['x'])==DIM)
              and all(type(v) in (float,int) and math.isfinite(v) and abs(v)<=3 for v in e['x']))
        if 'route' in e:
            check(e['route']=='squeeze' and e['label']=='eyes' and e['base'] is False and 40<=e['at']-e['stamp']<=180)
    for gap in data['gaps']:
        check(type(gap)==dict and set(gap)=={'start','end'} and stamp(gap['start']) and
              stamp(gap['end']) and gap['end']-gap['start']>=500)

def source_tag(info,part):
    return digest([FORMAT,dual.VERSION,info['id'],info['config'],info['stamp'],part['part'],part['start'],
                   part['end'],part['bytes'],part['reason']])

def new_state():
    return dict(format=FORMAT,auto=True,minutes=5,use=True,epoch=0,version=0,models={},
                reviews={},reports={},history=[],prior=None,last=0,trained='',cutoffs={},proof={})

def labels(note):
    return [k for k in note.get('labels',[note.get('label')]) if k in LABELS]

def fresh_key(rid,part,stamp):
    return rid+':'+str(part)+':'+str(stamp)

def early_pairs(notes,parts,anchors):
    # Use a live one-tap only, and only a manually corrected onset in the
    # same uninterrupted recorded interval. No automatic guess is a target.
    marks=sorted(n['stamp'] for n in notes if n.get('status')=='urge' and n.get('via')=='quick')
    regions=[]
    for p in parts:
        if regions and regions[-1][2]=='split' and 0<=p['start']-regions[-1][1]<250:
            regions[-1][1:]=[p['end'],p['reason']]
        else:regions.append([p['start'],p['end'],p['reason']])
    diffs=[]
    # One selected action cannot validate several clicks.
    for i,t in enumerate(marks):
        end=next((b for a,b,_ in regions if a<=t<=b),0)
        upper=min(t+10000,end,marks[i+1]-1 if i+1<len(marks) else end)
        onset=min((x for x in anchors if t<x<=upper),default=None)
        if onset is not None and onset-t>=250:diffs.append(onset-t)
    return len(marks),diffs

def review_parts(parts,part,stamp):
    """Only complete, temporally adjacent storage splits may share an anchor."""
    def joined(a,b):
        return (a['reason']=='split' and b['reason'] and b['reason']!='error' and a['bytes'] and b['bytes']
                and 0<=b['start']-a['end']<250)
    if not parts:return [part]
    left=right=part['part']
    while left>0 and parts[left]['start']>stamp-10000 and joined(parts[left-1],parts[left]):left-=1
    while right+1<len(parts) and parts[right]['end']<stamp+2100 and joined(parts[right],parts[right+1]):right+=1
    return parts[left:right+1]

def assemble(detail,part,data):
    """Make one review per onset group, with strictly one feature vector per class."""
    rid=detail['info']['id']
    start,end=part['start'],part['end']
    groups=[]
    def create(stamp):
        g=dict(key=fresh_key(rid,part['part'],stamp),id=rid,part=part['part'],stamp=stamp,start=start,end=end,
               session=detail['info']['stamp'],events={},predicted=[],sources=[],votes={},uncertain=False,
               parts=review_parts(detail.get('parts'),part,stamp),active=detail['info'].get('state')=='active')
        groups.append(g)
        return g
    def closest(stamp,tolerance=610):
        return min((g for g in groups if abs(g['stamp']-stamp)<=tolerance),
                   key=lambda g:abs(g['stamp']-stamp),default=None)
    def source(g,k):
        if k not in g['sources']:g['sources'].append(k)
    def propose(g,keys):
        g['predicted']+= [k for k in keys if k not in g['predicted']]
    def vote(g,keys,value):
        for k in keys:g['votes'].setdefault(k,set()).add(value)
    for e in sorted(data.get('events',[]),key=lambda x:x['stamp']):
        if e['label'] not in LABELS:continue
        g=closest(e['stamp'],480)
        if not g or e['label'] in g['events']:g=create(e['stamp'])
        g['events'][e['label']]=e
        propose(g,[e['label']])
        source(g,'base' if e['base'] else 'border')
        if e.get('route')=='squeeze':source(g,'squeeze')
    for c in detail['cues']:
        if not start<=c['stamp']<end:continue
        keys=labels(c)
        if not keys:continue
        g=closest(c['stamp']) or create(c['stamp'])
        propose(g,keys)
        source(g,{'weak':'weak','auto':'live','dismissed':'dismissed'}[c['kind']])
        if c['kind']=='dismissed':vote(g,keys,0)
    # Later diary edits also add proposals. Preserve the original automatic
    # trigger separately so a visual note cannot reclassify a voice upload.
    for g in groups:
        g['soundOrigin']=all(k in ahead.SOUND for k in g['predicted'])
    for n in detail['notes']:
        if not start<=n['stamp']<end or n.get('status') in ('urge','quiet'):continue
        status=n.get('status','felt')
        ks=labels(n)
        tol=800 if n.get('via')!='replay' else 460
        # Do not let one detection in between pull two distinct user taps
        # into a single already-reviewed group (e.g. -534ms and +623ms).
        g=closest(n['stamp'],tol)
        if not g or abs(g.get('first_note',n['stamp'])-n['stamp'])>tol:g=create(n['stamp'])
        g.setdefault('first_note',n['stamp'])
        if n.get('via')=='quick':
            source(g,'quick')
            g['quick_stamp']=n['stamp']
            if status in ('felt','missed'):g.setdefault('quick_times',[]).append(n.get('missed_time',n['stamp']))
        if 'missed_time' in n:
            source(g,'untimed')
            g['missed_time']=n['missed_time']
        if status=='unsure':g['uncertain']=True;source(g,'unsure');continue
        if status=='ordinary':
            vote(g,ks or g['predicted'],0);source(g,'human')
        elif status in ('missed','felt'):
            if ks:vote(g,ks,1);source(g,'human')
            else:source(g,'tap')
            if status=='missed':source(g,'missed')
        propose(g,ks)
    audit=data.get('audit',{})
    for s in audit.get('short',[]):
        # Bookmark only. It cannot self-label as cough, throat clearing, or a tic.
        g=closest(s['start'],380) or create(s['start'])
        # No earlier automatic event means the short sound itself triggered it.
        g.setdefault('soundOrigin',True)
        source(g,'shortVoice')
    for j,gap in enumerate(data.get('gaps',[])):
        g=closest(gap['start'],380) or create(gap['start'])
        source(g,'gap')
        pose=audit.get('shoulders',[])
        if j<len(pose) and pose[j]:source(g,'bodyVisible')
        # A quick mark can be made after the camera reacquires the eyes.
        # This context is never an input to a model or a proxy label.
        for entry in groups:
            at=entry.get('quick_stamp',entry['stamp'])
            if 'quick' in entry['sources'] and gap['start']<=at and gap['end']>at-2500:
                source(entry,'nearGap')
                if j<len(pose) and pose[j]:source(entry,'bodyVisible')
    return groups

def classify(groups,state,timelines=None,extra=None):
    """Priority is for human attention. It is not a probability of a tic."""
    net,_=fusion.current(state)
    d=state.get('dual',{})
    if d.get('discarded'):
        # A later human mark or an audio cue must remain reviewable, even if
        # a visual-only suggestion at this time was previously dismissed.
        groups=[g for g in groups if (g['key'] in state['reviews'] or
                set(g['sources'])&ahead.PROTECT or set(g['predicted'])&ahead.SOUND or
                not dual.gateway.discarded(d,g))]
    queue=[];examples={k:[] for k in CHANNELS};sources={};potential={};nearby={}
    for g in groups:
        if any(e['x'] for e in g['events'].values()) or 'shortVoice' in g['sources']:
            nearby.setdefault((g['id'],g['part']),[]).append(g)
        for k,e in g['events'].items():
            if e['x']:sources.setdefault((g['id'],g['part'],k),[]).append(e)
    for g in groups:
        key=g['key'];review=state['reviews'].get(key)
        anchor=review.get('anchor') if review else None
        if review:
            kind=review['kind']
            votes={k:int(kind=='yes') for k in (review['labels'] if kind=='yes' else
                   g['predicted'] if kind=='ordinary' else [])}
            if kind=='yes':votes.update({k:0 for k in review.get('ordinary',[])})
        else:
            conflict=any(len(v)>1 for v in g['votes'].values())
            if conflict:g['sources'].append('conflict')
            votes={} if conflict or g['uncertain'] else {k:next(iter(v)) for k,v in g['votes'].items()}
            kind='human' if votes else ''
        reason=list(g['sources'])
        suggested=[];compared=[];onsets=[];disagree=False;close=False;trainable=0
        match=[];normal=[];undecided=[]
        active=g['events'];owners={}
        if anchor is not None:
            active={}
            for k in LABELS:
                matches=((p['part'],e) for p in g['parts'] for e in sources.get((g['id'],p['part'],k),[]))
                aligned=min(matches,key=lambda pair:abs(pair[1]['stamp']-anchor),default=None)
                if aligned and abs(aligned[1]['stamp']-anchor)<=400:owners[k],active[k]=aligned
        for k,e in active.items():
            channel=e.get('route',k)
            if timelines is not None:
                timeline=timelines.get(g['id'])
                p=fusion.vote(net,timeline.prefix(e['at']),k) if net and timeline and e['x'] else None
                yes=fusion.decision(p,e['base'])
            else:
                model=state['models'].get(channel) if state['use'] else None
                p=score(model,e['x']);yes=decision(model,e)
            if e['x'] and k not in SOUNDS:onsets.append(e['at']-e['stamp'])
            if p is not None:
                compared.append(k)
                if p>=.82:match.append(k)
                elif p<=.12:normal.append(k)
                else:undecided.append(k);close=True
                if yes!=e['base']:disagree=True
            if yes:suggested.append(k)
            if k in votes and e['x'] and ('missed_time' not in g or anchor is not None):
                event=fresh_key(g['id'],owners.get(k,g['part']),e['stamp'])
                sample=dict(key=event,id=g['id'],session=g['session'],at=e['at'],x=e['x'],base=e['base'],y=votes[k])
                if g.get('active'):trainable+=1
                else:potential.setdefault((channel,event),[]).append((len(queue),sample))
        # A human-specified onset can teach a missed event even when the
        # old feature proposer was silent. Avoid counting guesses or quick taps.
        if anchor is not None and extra is not None and not g.get('active') and g['id'] in timelines:
            for k,v in votes.items():
                if k not in LABELS or active.get(k,{}).get('x'):continue
                if not fusion.observed(timelines[g['id']].prefix(anchor),k):continue
                extra.setdefault(k,[]).append(dict(id=g['id'],at=anchor,session=g['session'],base=False,y=v))
                trainable+=1
        if disagree:reason.insert(0,'disagree')
        if close:reason.insert(0,'close')
        if 'border' in reason and 'live' in reason and not suggested:reason.insert(0,'different')
        if 'base' in reason and 'live' not in reason:reason.insert(0,'replay')
        priorities={'untimed':105,'conflict':100,'unsure':95,'tap':94,'disagree':93,'close':91,'missed':89,
                    'different':86,'replay':84,'squeeze':83,'shortVoice':80,'weak':78,'border':70,'gap':65,'live':52,'base':48}
        reason=sorted(set(reason),key=lambda k:(-priorities.get(k,0),k))
        # A clue is a navigation link only. Do not infer that a preceding
        # action belongs to a tap, borrow a vote, or cross a recording pause.
        previous=[]
        for when in g.get('quick_times',[]):
            options=(item for part in g['parts'] for item in nearby.get((g['id'],part['part']),())
                     if item['key']!=key and 0<when-item['stamp']<=2500)
            match_before=max(options,key=lambda item:item['stamp'],default=None)
            previous.append(dict(key=match_before['key'],offset=when-match_before['stamp']) if match_before else None)
        queue.append(dict(key=key,id=g['id'],part=g['part'],stamp=g['stamp'],anchor=anchor,previousClues=previous,
                          tapStamp=g.get('quick_stamp'),quickTimes=g.get('quick_times',[]),
                          measured=[k for k,e in active.items() if e['x']],proposals=g['predicted'],
                          decision=suggested,personal=compared,spans=onsets,reason=reason,review=kind,
                          soundOrigin=g.get('soundOrigin',False),
                          match=match,normal=normal,undecided=undecided,
                          correct=[k for k,v in votes.items() if v],ordinary=[k for k,v in votes.items() if not v],
                          trainable=trainable,legacy=g.get('legacy',False),active=g.get('active',False),
                          rank=max((priorities.get(k,0) for k in reason),default=0)))
    for (k,event),matches in potential.items():
        if len({item['y'] for _,item in matches})!=1:
            for i,_ in matches:
                queue[i]['reason'].insert(0,'conflict');queue[i]['rank']=100
                queue[i]['review']='conflict'
            continue
        examples[k].append(matches[0][1])
        for i,_ in matches:queue[i]['trainable']+=1
    return sorted(queue,key=lambda g:(-g['rank'],-g['stamp'])),examples

def fingerprints(rows):
    return {r['key']:digest([r['y'],r['base'],r['x']]+([r['single'],r['co']] if 'single' in r else [])) for r in rows}

def train_snapshot(state,examples):
    """Test each candidate before replacement. Never reuse a holdout for tuning."""
    changed=[];reports={}
    proof={k:fingerprints(rows) for k,rows in examples.items()}
    signature=digest(proof)
    if state['trained']==signature:return False
    before={k:state[k].copy() for k in ('models','proof')}
    for k,rows in examples.items():
        rows=evolution.recent(rows)
        prior=state['reports'].get(k,{})
        sig=digest(proof[k])
        if prior.get('sig')==sig:
            reports[k]=prior
            continue
        report,model=evaluate(rows,state['models'].get(k),state['cutoffs'].get(k,0))
        report['sig']=sig
        if report.get('cutoff'):state['cutoffs'][k]=report['cutoff']
        if model:
            changed.append(k);state['models'][k]=model;state['proof'][k]=fingerprints(rows)
        reports[k]=report
    state.update(reports=reports,last=tick(),trained=signature)
    if changed:
        state['prior']=before
        state['version']+=1
    state['history']=[dict(at=state['last'],version=state['version'],changed=changed,
                      count=sum(len(r) for r in examples.values()))]+state['history'][:11]
    return True

class Study:
    def __init__(self,diary,crypt):
        self.diary=diary
        self.root=diary.file.parent/'learning'
        self.statefile=self.root/'profile.bin'
        self.crypt=crypt
        # Read-through cache of sealed numerical measurements, never media.
        # The encrypted file must still exist with the same identity. Any
        # rewrite, clear or recording deletion invalidates its entry.
        self.cached=OrderedDict()
        self.cached_bytes=0
        self.cache_limit=48*1024*1024

    def evict(self,path):
        entry=self.cached.pop(path,None)
        if entry:self.cached_bytes-=entry[2]

    def measurements(self,path,tag):
        try:
            stat=path.stat()
        except OSError:
            self.evict(path)
            return {}
        ident=(stat.st_ino,stat.st_mtime_ns,stat.st_ctime_ns,stat.st_size,tag)
        entry=self.cached.get(path)
        if entry and entry[0]==ident:
            self.cached.move_to_end(path)
            return entry[1]
        self.evict(path)
        payload=self.load(path)
        if payload['tag']!=tag:return {}
        data=payload['data']
        size=4096+len(data['events'])*1664+len(data['gaps'])*512+len(data.get('bursts',()))*1400
        if 'flow' in data:
            data['flow']=fusion.PackedFlow(data['flow'])
            size+=data['flow'].size()
        if 'signals' in data:
            signals=data['signals']
            focus=signals['focus']=dual.Focus(signals.get('focus',()))
            size+=focus.size()+sum(450*len(signals[k]) for k in dual.KINDS)
        size+=512*len(data.get('audit',{}).get('short',()))
        if size<=self.cache_limit:
            while self.cached and (len(self.cached)>=512 or self.cached_bytes+size>self.cache_limit):
                self.evict(next(iter(self.cached)))
            self.cached[path]=(ident,data,size)
            self.cached_bytes+=size
        return data

    def load(self,path):
        return json.loads(zlib.decompress(self.crypt(path.read_bytes(),False)))

    def store(self,path,obj):
        path.parent.mkdir(parents=True,exist_ok=True)
        tmp=path.with_suffix('.tmp')
        try:
            payload=json.dumps(obj,allow_nan=False,separators=(',',':')).encode()
            tmp.write_bytes(self.crypt(zlib.compress(payload,5)))
            os.replace(tmp,path)
            self.evict(path)
        finally:tmp.unlink(missing_ok=True)

    def profile(self):
        if not self.statefile.exists():return new_state()
        state=self.load(self.statefile)
        check(state['format']==FORMAT)
        return state

    def path(self,rid,part):
        check(type(rid)==str and TOKEN.fullmatch(rid) and type(part)==int and part>=0)
        return self.root/(rid+'-'+str(part)+'.bin')

    def reset(self,all_data=False):
        self.cached.clear();self.cached_bytes=0
        if self.root.exists():
            for p in self.root.iterdir():
                if ahead.MEDIA.fullmatch(p.name) or re.fullmatch(r'(?:[0-9a-f]{32}-[0-9]+|profile)\.(bin|tmp)',p.name):
                    p.unlink(missing_ok=True)
        # A tombstone prevents an in-flight, pre-clear worker from repopulating
        # either the queue or a deleted model. Outside a full diary clear it
        # also keeps the user's explicit decision to stop background analysis.
        if not all_data:
            state=new_state()
            cleared=tick()
            state.update(epoch=cleared,auto=False,use=False,timingResetAt=cleared)
            self.store(self.statefile,state)

    def forget(self,rid):
        check(TOKEN.fullmatch(rid))
        for p in list(self.cached):
            if p.name.startswith(rid+'-'):self.evict(p)
        if not self.root.is_dir():return
        for p in self.root.glob(rid+'-*'):
            if ahead.MEDIA.fullmatch(p.name) or re.fullmatch(r'[0-9a-f]{32}-[0-9]+\.(bin|tmp)',p.name):p.unlink(missing_ok=True)
        state=self.profile()
        prefix=rid+':'
        dual.forget(state,rid)
        state.get('support',{}).pop(rid,None)
        for k,item in list(state.get('patterns',{}).items()):
            if rid in item.get('sources',[]):del state['patterns'][k]
        fusion.prune(state,rid)
        state.pop('timeline',None)
        state.pop('overview',None)
        state.pop('iterations',None)
        state['reviews']={k:v for k,v in state['reviews'].items() if not k.startswith(prefix)}
        for k,proof in list(state['proof'].items()):
            if any(k.startswith(prefix) for k in proof):
                state['models'].pop(k,None);state['proof'].pop(k,None)
        state.update(epoch=max(tick(),state['epoch']+1),prior=None,trained='',reports={},history=[],last=0)
        self.store(self.statefile,state)

    def snapshot(self,state,plan_only=False,upgrade=False,only=None):
        timelines={};old=0;runs={}
        archive=self.diary.recordings
        notes={} if plan_only else self.diary.read()['items']
        grouped={}
        for n in notes:
            if n.get('recording'):grouped.setdefault(n['recording'],[]).append(n)
        plan=[];groups=[];longs=[];done=0;faults=0;silent=0;waiting=0;taps=0;anchors=0;diffs=[];coverage={};manual=0
        files=archive.files()
        for path in files:
            rid=path.stem
            if only is not None and rid!=only:continue
            try:
                detail=archive.action('recordDetail',{'id':rid})
            except Exception:
                faults+=1;continue
            detail['notes']=grouped.get(rid,[])
            info=detail['info']
            if not plan_only:
                # Training reset erases intervention history. Do not use
                # older diary entries as if they came from untouched sessions.
                runs[rid]=dict(session=info['stamp'],audio=info['audio'],parts=detail['parts'],ends=[p['end'] for p in detail['parts']],
                    untrustedTiming=info['stamp']<=state.get('timingResetAt',0),
                    urges=[(n.get('id',n['stamp']),n['stamp']) for n in detail['notes'] if n.get('via')=='quick' and n.get('status')=='urge'],
                    active=info.get('state')=='active',clicks=[n['stamp'] for n in detail['notes'] if n.get('via')=='quick' or n.get('status')=='urge'])
                manual+=sum(n.get('via')=='quick' and n.get('status','felt') in ('felt','missed') for n in detail['notes'])
                moments=sorted(set(v['anchor'] for k,v in state['reviews'].items() if k.startswith(rid+':')
                              and v['kind']=='yes' and v.get('anchor') is not None))
                n,delta=early_pairs(detail['notes'],detail['parts'],moments)
                taps+=n;anchors+=len(moments);diffs+=delta
            # Sort timestamps once. Avoid re-reading every cue for every
            # minute of a long recording when a single review changes.
            if not plan_only:
                per_part={}
                for field in ('notes','cues'):
                    i=0
                    for note in sorted(detail[field],key=lambda x:x['stamp']):
                        while i<len(detail['parts']) and detail['parts'][i]['end']<=note['stamp']:i+=1
                        if (field=='notes' and i>0 and note.get('via')=='quick' and note.get('status')=='felt'
                                and not labels(note) and (i==len(detail['parts']) or note['stamp']<detail['parts'][i]['start'])):
                            prev=detail['parts'][i-1]
                            # Recovery is a context bookmark, never evidence during an outage.
                            if prev['reason']=='stall' and 0<=note['stamp']-prev['end']<=1800:
                                per_part.setdefault((i-1,field),[]).append(dict(note,
                                    stamp=max(prev['start'],prev['end']-100),missed_time=note['stamp']))
                                continue
                        if i==len(detail['parts']):break
                        per_part.setdefault((i,field),[]).append(note)
            long_parts={};flow_parts={}
            for p in detail['parts']:
                # Even inside a long active take, only a sealed part is immutable.
                if not p['reason'] or not p['bytes'] or p['reason']=='error':
                    waiting+=1;continue
                tag=source_tag(info,p)
                cache=self.path(rid,p['part'])
                data={}
                try:data=self.measurements(cache,tag)
                except Exception:pass
                if data and 'flow' not in data:old+=1
                if not data or upgrade and 'flow' not in data:
                    plan.append(dict(id=rid,part=p,tag=tag,info={k:info[k] for k in ('id','config','stamp','audio')}))
                else:
                    done+=1
                    if info['audio'] and not data['sound']:silent+=1
                if not plan_only and data:
                    report=coverage.setdefault(rid,dict(frames=0,usable=0,poseOnly=0,faceFound=0,
                                     parts=0,legacy=0,missingAudio=0,issues=[],seconds=0,index=[],session=info['stamp'],periods=[]))
                    report['periods'].append([p['start'],p['end']])
                    report['parts']+=1
                    report['seconds']+=(p['end']-p['start'])/1000
                    report['frames']+=data['frames']
                    report['usable']+=data['usable']
                    if info['audio'] and not data['sound']:report['missingAudio']+=1
                    audit=data.get('audit')
                    # Only stamps and types for matching independent, blind, local checks.
                    # Neither review answers nor classifier parameters are used.
                    report['index'].extend([e['stamp'],e['label']] for e in data['events'])
                    if audit:
                        report['poseOnly']+=audit['poseOnly']
                        report['faceFound']+=audit['faceFound']
                    else:report['legacy']+=1
                    for i,gap in enumerate(data['gaps']):
                        report['issues'].append(dict(part=p['part'],start=gap['start'],end=gap['end'],
                                                pose=bool(audit and audit['shoulders'][i])))
                    isolated=dict(detail,cues=per_part.get((p['part'],'cues'),[]),notes=per_part.get((p['part'],'notes'),[]))
                    for group in assemble(isolated,p,data):
                        group['legacy']='flow' not in data
                        groups.append(group)
                    if 'signals' in data:long_parts[p['part']]=data
                    if 'flow' in data:flow_parts[p['part']]=data
            if flow_parts:timelines[rid]=fusion.Timeline(detail['parts'],flow_parts)
            if long_parts:
                for row in dual.assemble(detail,long_parts):
                    lo,hi=row['lo'],row['hi']
                    # Never discard a human bookmark, separately labelled action
                    # or a sound just because the vision endpoint saw no motion.
                    row['protected']=(any(lo<=n['stamp']<=hi for n in detail['notes']) or
                        any(lo<=n['stamp']<=hi and (n['kind']=='weak' or any(k in SOUNDS for k in labels(n))) for n in detail['cues']) or
                        any(lo<=t['start']<hi for x in long_parts.values() for t in x.get('audit',{}).get('short',[])) or
                        any(lo<=e['stamp']<hi and e['label'] in SOUNDS for x in long_parts.values() for e in x.get('events',[])) or
                        any(k.startswith(rid+':') and lo<=int(k.rsplit(':',1)[-1])<=hi for k in state['reviews']))
                    longs.append(row)
        plan.sort(key=lambda job:(-job['info']['stamp'],job['part']['part']))
        summary=dict(oldParts=old,pending=len(plan),processed=done,files=len(files),unreadable=faults,silent=silent,waiting=waiting)
        if not plan_only:
            support.annotate_runs(state,runs)
            summary.update(longs=longs,coverage=coverage,manual=manual,_timelines=timelines,_runs=runs)
        if not plan_only:summary['early']=dict(taps=taps,anchors=anchors,pairs=len(diffs),median=statistics.median(diffs) if diffs else 0)
        return summary,plan,groups

    def validate(self,state,examples):
        # Editing a training label, deleting a session or losing an encrypted
        # part invalidates the old weights. A new positive alone does not.
        changed=False
        for k,proof in list(state['proof'].items()):
            actual=fingerprints(examples[k])
            if any(actual.get(key)!=v for key,v in proof.items()):
                state['models'].pop(k,None);state['proof'].pop(k,None)
                state['reports'].pop(k,None)
                state['trained']='';state['prior']=None;changed=True
        return changed

    def save_part(self,state,obj):
        check(set(obj)=={'id','part','epoch','tag','data'} and obj['epoch']==state['epoch'])
        rid,part=obj['id'],obj['part']
        path=self.path(rid,part)
        archive=self.diary.recordings
        with archive._db(rid) as db:
            info=archive._meta(db);p=archive._part(db,part)
        check(p['reason'] and p['reason']!='error' and p['bytes']>0 and obj['tag']==source_tag(info,p))
        data=obj['data'];check_result(data,p)
        bits=info['config'].split('-')[-1]
        check(all(bits[1 if b['motion'] in ('head','shoulder') else 0]=='1' for b in data.get('bursts',[])))
        if 'flow' in data:
            check((bits[1]=='1' or not data['flow']['pose']) and
                  ('1' in bits[:2] or not data['flow']['face']) and (bits[2]=='1' or not data['sound']))
        check(info['audio'] or not data['sound'] and all(e['label'] not in SOUNDS for e in data['events']))
        # Preserve previously reviewed proposal times on cache migration.
        # New features can be attached without retargeting manual labels.
        if 'flow' in data and path.exists():
            try:old=self.load(path)
            except Exception:old={}
            prior=old.get('data',{}) if old.get('tag')==obj['tag'] else {}
            if prior and 'flow' not in prior:
                if prior['sound'] and not data['sound']:raise ValueError('audio not decoded')
                if any(k.startswith(f'{rid}:{part}:') for k in state['reviews']) or prior.get('events'):
                    data=dict(data,events=prior['events'],gaps=prior['gaps'],usable=prior['usable'],frames=prior['frames'])
                    if 'audit' in prior:data['audit']=prior['audit']
                    else:data.pop('audit',None)
                if 'signals' in prior:
                    data=dict(data,signals=prior['signals'])
                check_result(data,p)
        self.store(path,dict(tag=obj['tag'],data=data))
        return {'saved':True}

    def track(self,state,rid):
        """Only the requested archive, no refitting and no external requests."""
        check(type(rid)==str and TOKEN.fullmatch(rid))
        detail=self.diary.recordings.action('recordDetail',{'id':rid})
        by_part={}
        for p in detail['parts']:
            if not p['reason'] or p['reason']=='error' or not p['bytes']:continue
            try:
                data=self.measurements(self.path(rid,p['part']),source_tag(detail['info'],p))
                if 'signals' in data:by_part[p['part']]=data
            except (OSError,ValueError,KeyError):continue
        indexed={}
        d=state.get('dual',{})
        for e in detail.get('avLive',[]):
            key=rid+':'+e['kind']+':'+str(e['start'])
            indexed[key]=dict(e,key=key,live=e['verdict'])
        if by_part:
            for r in dual.assemble(detail,by_part):
                for e in r['items']:indexed[e['key']]=e
        events=[]
        for key,e in indexed.items():
            if dual.gateway.discarded(d,e):continue
            source=d.get('original',{}).get(key,{})
            human=d.get('reviews',{}).get(key,{})
            cloud=d.get('cloud',{}).get(key,{})
            events.append(dict(key=key,kind=e['kind'],stamp=e['start'],trigger=e['at'],end=e.get('end',e['at']),
                               burst=bool(e.get('burst')),motion=dual.gateway.motion(e),human=human.get('label'),
                               local=source.get('local') or e.get('live') or e.get('base'),online=cloud.get('verdict'),
                               motionCloud=cloud.get('motion'),motionHuman=human.get('motion')))
        return {'marks':sorted(events,key=lambda e:e['stamp'])}

    def handle(self,action,obj):
        if action=='learnExperiment':
            check(obj=={} or obj=={'target':'opportunity'})
            with self.diary.exclusive():
                state=self.profile()
                summary,_,groups=self.snapshot(state)
                timelines=summary['_timelines']
                extra={}
                queue,examples=classify(groups,state,timelines,extra)
                dual.annotate(state,summary['longs'],'learnState',{},timelines)
                ahead.short_rows(groups,queue,state)
                ahead.manifest(self,state,summary,queue,False)
                rows=fusion.collect({k:rows+extra.get(k,[]) for k,rows in examples.items()},summary['longs'],timelines)
                timed,weak=fusion.timed_rows(summary['_targets'],timelines)
            # The private checkpoint and its metrics are never persisted.
            if obj:
                runs=summary['_runs']
                marks,_=support.opportunity_rows(state,runs,timelines,summary['_targets'])
                result=fusion.forecast.opportunity_check(rows+timed+marks,weak,timelines,runs,state.get('support',{}))
                if summary['unreadable']:
                    result['unreadable']=summary['unreadable']
                    if 'result' in result:result['status']='incomplete'
                return result
            return fusion.forecast.experiment(rows+timed,weak,timelines)
        if action not in ('learnTrain','fusionTrain'):return self.locked(action,obj)
        try:
            return self.locked(action,obj,())
        except fusion.FitRequest as plan:
            work=plan
        # Independent of the recording writer and the network branch. A
        # fresh snapshot under lock validates exactly what was fitted.
        fitted=work.compute()
        return self.locked('fusionTrain',obj,(work.token,fitted))

    def locked(self,action,obj,deferred=None):
        with self.diary.exclusive():
            if action=='learnReset':
                check(obj=={'confirmed':True} and obj['confirmed'] is True)
                self.reset();return {'reset':True}
            state=self.profile()
            if action in support.COMMANDS:
                support.handle(self,state,action,obj,tick())
                self.store(self.statefile,state)
                return {'saved':True}
            if action=='leadView':return ahead.view(self,state,obj)
            if action=='leadSave':return ahead.save(self,state,obj)
            if action=='learnTrack':
                check(set(obj)=={'id'})
                return self.track(state,obj['id'])
            if action=='learnPart':return self.save_part(state,obj)
            if action=='learnPrefs':
                check(set(obj)=={'auto','use','minutes'} and type(obj['auto'])==bool and
                      type(obj['use'])==bool and type(obj['minutes'])==int and obj['minutes'] in (2,5,15,30))
                state.update(obj,epoch=state['epoch']+1);self.store(self.statefile,state)
                return {'saved':True}
            if action=='learnPlan':
                check(not obj or obj=={'upgrade':True})
                summary,plan,_=self.snapshot(state,True,bool(obj))
                return dict(**summary,epoch=state['epoch'],auto=state['auto'],jobs=plan[:32])
            if action=='learnReview':
                check(set(obj)-{'anchor','ordinary'}=={'key','kind','labels','epoch'} and obj['epoch']==state['epoch'])
                key=obj['key'];kind=obj['kind'];ks=obj['labels']
                ordinary=obj.get('ordinary',[])
                check(type(ks)==list and type(ordinary)==list and all(k in LABELS and k not in ks for k in ordinary)
                      and len(set(ordinary))==len(ordinary) and (not ordinary or kind=='yes'))
                check(type(key)==str and kind in ('yes','ordinary','unclear','skip','remove') and
                      type(ks)==list and all(k in LABELS+EXTRA_REPORTS for k in ks) and len(ks)==len(set(ks)) and
                      (bool(ks) if kind=='yes' else not ks))
            elif action!='dualReview':check(not obj)
            summary,_,groups=self.snapshot(state)
            legacy=evolution.has_earlier_evaluations(state)
            before=evolution.before_round(state)
            dirty=False
            if action=='learnReview':
                group=next((g for g in groups if g['key']==key),None)
                check(group is not None)
                prior_anchor=state['reviews'].get(key,{}).get('anchor')
                anchor=obj.get('anchor')
                if anchor is not None:
                    check(kind in ('yes','ordinary') and type(anchor)==int and any(p['start']<=anchor<p['end'] for p in group['parts'])
                          and -10000<=anchor-group['stamp']<=2100)
                if kind=='remove':state['reviews'].pop(key,None)
                else:state['reviews'][key]=dict(kind=kind,labels=ks,ordinary=ordinary,when=tick(),anchor=anchor)
                dirty=True
                # Refresh the timing report only if a calibrated onset changed.
                if anchor is not None or prior_anchor is not None:
                    summary,_,groups=self.snapshot(state)
            if action=='learnUndo':
                prev=state['prior'];check(prev is not None)
                for k,model in state['models'].items():
                    if model!=prev['models'].get(k) and k in state['reports']:
                        state['reports'][k]['state']='rolled'
                state.update(prev,version=state['version']+1,prior=None)
                state['history']=[dict(at=tick(),version=state['version'],changed=[],undo=True,count=0)]+state['history'][:11]
                dirty=True
            timelines=summary['_timelines']
            extra={}
            queue,examples=classify(groups,state,timelines,extra)
            if self.validate(state,examples):dirty=True
            if action=='learnTrain' and timelines:action='fusionTrain'
            if action=='learnTrain':
                if (any(examples.values()) or state['trained']) and train_snapshot(state,examples):
                    dirty=True;queue,examples=classify(groups,state)
            change,details=dual.annotate(state,summary['longs'],action,obj,timelines)
            summary.update(details)
            summary['shortCloud']=ahead.short_rows(groups,queue,state)
            _,_,media_changed=ahead.manifest(self,state,summary,queue,True)
            dirty=dirty or media_changed
            summary['evolution']=evolution.progress(state,examples,before,action,tick(),dirty)
            summary['evolution'].update(summary.pop('longEvolution'))
            summary['iterations']=evolution.iterations(state,summary['evolution'],tick(),legacy)
            summary['journey']=evolution.overview(state,summary['evolution'],tick(),dirty or change)
            before_net=fusion.current(state)
            data={k:rows+extra.get(k,[]) for k,rows in examples.items()}
            change=fusion.training(state,summary,data,action,tick(),deferred) or change
            if fusion.current(state)!=before_net:
                queue,_=classify(groups,state,timelines,{})
                summary['shortCloud']=ahead.short_rows(groups,queue,state)
            if dirty or change:self.store(self.statefile,state)
            totals={k:[sum(e['y'] for e in rows),sum(1-e['y'] for e in rows),len({e['id'] for e in rows})]
                    for k,rows in examples.items()}
            params={k:state[k] for k in ('minutes','epoch','auto','use','models','version','history','reports','last')}
            return dict(**params,**summary,totals=totals,queue=queue,undo=state['prior'] is not None)
