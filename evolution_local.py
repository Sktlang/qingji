"""Encrypted per-track training history. No identifiers, predictions or features."""
from collections import defaultdict

LIMIT=1600
MAX_POINTS=96

def recent(rows):
    # The last component is the event timestamp. Part numbers in keys are
    # unpadded (10 sorts before 2); never use their lexical order as a clock.
    def order(r):
        suffix=r['key'].rsplit(':',1)[-1]
        return r['session'],int(suffix) if suffix.isdecimal() else 0,r['key']
    return sorted(rows,key=order)[-LIMIT:]


def count(rows):
    n=sum(r['y'] for r in rows)
    return [n,len(rows)-n,len({r['id'] for r in rows})]


def partition(rows,cutoff=0):
    """Prefer the smallest fresh suffix with 2/2, keeping 4/4 in two earlier sessions.

    If the next validation set is incomplete, show the largest usable partial
    suffix instead. Simultaneous sessions must stay on the same side.
    """
    by_date=defaultdict(list)
    for r in rows:by_date[r['session']].append(r)
    positive,negative,sessions=count(rows)
    if sessions<3 or min(positive,negative)<4:return rows,[]
    pos=neg=0
    tests=[]
    for stamp in sorted(by_date,reverse=True):
        if stamp<=cutoff:break
        batch=by_date[stamp]
        p,n,s=count(batch)
        if positive-p<4 or negative-n<4 or sessions-s<2:break
        tests.extend(batch)
        pos+=p;neg+=n
        positive-=p;negative-=n;sessions-=s
        if min(pos,neg)>=2:break
    if not tests:return rows,[]
    start=tests[-1]['session']
    return [r for r in rows if r['session']<start],[r for r in rows if r['session']>=start]


def before_round(state):
    # Don't compare displayed version numbers: a different action in this group
    # may have changed while this particular track stayed put.
    return state['models'].copy(),state['cutoffs'].copy()


def compact(points):
    if len(points)<=MAX_POINTS:return points
    # Keep sparse older decisions through bursts of manual annotations.
    keep={i for i,p in enumerate(points) if p['kind']!='label'}
    keep=set(sorted(keep)[-40:])
    for i in reversed(range(len(points))):
        if len(keep)>=MAX_POINTS:break
        keep.add(i)
    return [points[i] for i in sorted(keep)]


def progress(state,examples,prior,action,now,save):
    """Return UI snapshots with a non-persisted live position when needed."""
    old_models,old_cutoffs=prior
    charts={}
    for key,rows in examples.items():
        total=count(rows)
        usable=recent(rows)
        cutoff=state['cutoffs'].get(key,0)
        fit,test=partition(usable,cutoff)
        points=state.get('timeline',{}).get(key,[])
        last=points[-1] if points else {}
        report=state['reports'].get(key,{})
        event=dict(at=now,counts=total,version=state['version'],model=key in state['models'])
        if action=='learnTrain' and cutoff>old_cutoffs.get(key,0) and report.get('cutoff')==cutoff and 'result' in report:
            event['kind']=report['state']
            event['test']={k:report[k] for k in ('result','previous','baseline','audioOnly','train','hold') if k in report}
            event['compared']=key in old_models
        elif old_models.get(key)!=state['models'].get(key):
            event['kind']='rolled' if action in ('learnUndo','dualUndo') else 'revoked'
        elif (last and (last['counts']!=total or last['model']!=event['model'])) or (not last and total[2]):
            event['kind']='label'
        else:event=None
        if event and save:
            points=compact([*points,event])
            state.setdefault('timeline',{})[key]=points
        elif event or not points:
            points=[*points,dict(at=0,kind='now',counts=total,model=key in state['models'],version=state['version'])]
        held=count(test)
        charts[key]=dict(points=points,fit=count(fit),hold=held,limited=len(usable)<len(rows),
                         fresh=bool(cutoff),ready=min(held[:2])>=2,recorded=bool(event and save))
    return charts


def iterations(state,charts,now,legacy=False):
    """Count one completed evaluation batch per request, across both track groups.

    Only a new chronologically held-out test counts. A scan, a partial sample
    set, an unchanged fingerprint, undo and reannotation cannot start a round.
    Historical snapshots are capped so never try to reconstruct an exact count
    from them. Counters contain no session ids, features or raw media.
    """
    ledger=state.get('iterations')
    if ledger is None:
        ledger=dict(rounds=0,promoted=0,tracks={},recent=[],legacy=bool(legacy))
    tested={}
    for k,c in charts.items():
        p=c['points'][-1]
        if c.get('recorded') and p['kind'] in ('passed','kept') and p.get('test'):
            tested[k]=p['kind']=='passed'
    if tested:
        ledger['rounds']+=1
        ledger['promoted']+=int(any(tested.values()))
        for key,won in tested.items():
            track=ledger['tracks'].setdefault(key,dict(rounds=0,promoted=0))
            track['rounds']+=1
            track['promoted']+=int(won)
        ledger['recent']=[dict(number=ledger['rounds'],at=now,tracks=tested)]+ledger['recent'][:11]
        state['iterations']=ledger
    return ledger

def has_earlier_evaluations(state):
    # A profile that predates the cumulative counter may have lost old points.
    return any(s.get('cutoffs') or s.get('version') or s.get('models')
               for s in (state,state.get('dual',{})))

def overview(state,charts,now,save):
    """Capture all tracks at once. These are model examples, not unique episodes."""
    points=state.get('overview',[])
    heads=[c['points'][-1] for c in charts.values()]
    changes=[c['points'][-1] for c in charts.values() if c.pop('recorded',False)]
    last=points[-1] if points else {}
    counts=[sum(p['counts'][i] for p in heads) for i in range(2)]
    counts.append(sum(bool(sum(p['counts'][:2])) for p in heads))
    passed=sum(p['kind']=='passed' for p in changes)
    kept=sum(p['kind']=='kept' for p in changes)
    kind=next((e for e in ('revoked','rolled','passed','kept') if any(p['kind']==e for p in changes)),'label')
    data=dict(counts=counts,models=sum(p['model'] for p in heads),version=state['version'],
              longVersion=state['dual']['version'])
    if all(last.get(k)==v for k,v in data.items()) and kind=='label':return points
    if not save or not points and counts[2]==0 and kind=='label' and not data['models']:
        return [*points,dict(data,at=0,kind='now')]
    points=compact([*points,dict(data,at=now,kind=kind,passed=passed,kept=kept)])
    state['overview']=points
    return points

