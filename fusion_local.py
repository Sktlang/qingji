"""A single personalized causal audio-visual network for the desktop app.

Frozen landmark and general audio extractors run on-device in the browser.
Only quantized measurements enter this module. Labels are sparse, explicit
votes; an absent class is unknown, never an implicit negative.
"""
from array import array
from bisect import bisect_right
from collections import defaultdict
import hashlib
import json
import math
import os
import time
import statistics

FLOW={'face':(14,165),'pose':(4,260),'sound':(6,135),'classes':(7,470)}
OUTPUTS=('lookUp','mouth','eyes','nose','nod','shake','shoulder','throat','cough','sniff','largeFace','shriek','joint','ahead','onset','action')
AUDIO={'throat','cough','sniff','shriek'}
DIM=sum(n for n,_ in FLOW.values())
TICKS=24
STRIDE=100
WIDTH=12
STEPS=80
LIMIT=1600
SCHEMA='flow-1'

def check(good):
    if not good:raise ValueError('invalid stream')

def verify(data,part):
    flow=data['flow']
    check(type(flow)==dict and set(flow)==set(FLOW))
    for k,(width,_) in FLOW.items():
        rows=flow[k]
        check(type(rows)==list and len(rows)<=18000)
        if k in ('sound','classes') and not data['sound']:check(not rows)
        prev=-1
        for row in rows:
            check(type(row)==list and len(row) in (1,width+1) and type(row[0])==int and
                  part['start']<=row[0]<=part['end'] and row[0]>prev and
                  (len(row)==1 or row[1]==512) and all(type(i)==int and abs(i)<=1536 for i in row[1:]))
            prev=row[0]

class PackedFlow:
    """Per-minute features kept as signed 16-bit channels, no Python floats.
    Each slot includes its presence bit. An explicit dropout clears all bits.
    """
    def __init__(self,flow):
        self.series={}
        for k,(n,_) in FLOW.items():
            stamps=array('q');values=array('h');empty=(0,)*n
            for row in flow.get(k,()):
                stamps.append(row[0])
                values.extend(row[1:] if len(row)>1 else empty)
            self.series[k]=(stamps,values)
    def size(self):
        return sum(len(s)*8+len(v)*2 for s,v in self.series.values())

class Timeline:
    """A continuous run can cross a normal part split, never a pause.
    Store references to compact, immutable per-minute arrays. Each lookup
    traverses only the parts covering its causal prefix.
    """
    def __init__(self,parts,by_part):
        self.runs=[]
        prev=None
        for part in parts:
            data=by_part.get(part['part'],{})
            if 'flow' not in data:
                prev=None
                continue
            if not prev or prev['reason']!='split' or not 0<=part['start']-prev['end']<250:
                self.runs.append([part['start'],part['end'],[],[]])
            r=self.runs[-1];r[1]=part['end']
            r[2].append(part['start'])
            flow=data['flow']
            r[3].append(flow if isinstance(flow,PackedFlow) else PackedFlow(flow))
            prev=part
        self.starts=[r[0] for r in self.runs]

    def anchored(self,anchor,t):
        # Even a complete feature history before a break is not evidence
        # about an event after the break (and vice versa).
        i=bisect_right(self.starts,anchor)-1
        if i<0:return None
        start,end=self.runs[i][:2]
        if not start<=t<=end or anchor>end:return None
        return self.prefix(t)

    def prefix(self,t):
        run=bisect_right(self.starts,t)-1
        if run<0 or t>self.runs[run][1]:return None
        _,_,starts,chunks=self.runs[run]
        latest=bisect_right(starts,t)-1
        result=[0.]*(DIM*TICKS)
        start=0
        for k,(n,limit) in FLOW.items():
            chunk=latest
            stamps,values=chunks[chunk].series[k]
            pos=bisect_right(stamps,t)-1
            for j in reversed(range(TICKS)):
                end=t-(TICKS-1-j)*STRIDE
                while pos>=0 and stamps[pos]>end:pos-=1
                while pos<0 and chunk:
                    # A minute with no samples of this stream cannot borrow
                    # values from more than 'limit' ms before the current tick.
                    if end-starts[chunk]>limit:break
                    chunk-=1
                    stamps,values=chunks[chunk].series[k]
                    pos=bisect_right(stamps,end)-1
                if pos<0:
                    if chunk==0:break
                    continue
                if end-stamps[pos]<=limit and values[pos*n]:
                    i=j*DIM+start
                    result[i:i+n]=[a/512 for a in values[pos*n:(pos+1)*n]]
            start+=n
        return result

def observed(x,label):
    if not x or len(x)!=DIM*TICKS:return False
    v,p,a=x[-DIM],x[-DIM+14],x[-DIM+18]
    if label in ('ahead','onset','action'):
        if not (v or p):return False
        return label!='ahead' or all(x[i] or x[i+14] for i in range(0,len(x),DIM))
    if label=='joint':return bool(a and (v or p))
    if label in AUDIO:return bool(a and (label=='shriek' or x[-DIM+24]))
    if label=='shoulder':return bool(p)
    return bool(v or label=='largeFace' and p)

def numpy():
    # Small kernels use a single BLAS thread; avoid competing with capture.
    os.environ['OPENBLAS_NUM_THREADS']='1'
    import numpy as np
    return np

def encode(x,centre,scale):
    np=numpy()
    diff=(x-centre)/scale
    valid=(diff**2).mean(axis=(1,2))<=9.
    z=np.clip(diff,-3,3)
    pad=np.pad(z,((0,0),(2,0),(0,0)))
    design=np.concatenate([z,pad[:,1:-1,:],pad[:,:-2,:]],axis=2)
    return design,valid

def forward(design,params):
    np=numpy()
    kernel,offset,projection,bias=params
    n=design.shape[0]
    activ=np.tanh((design.reshape(-1,DIM*3)@kernel+offset).reshape(n,TICKS,-1))
    pool=np.concatenate([activ[:,-1,:],activ[:,-4:,:].mean(1),activ.mean(1)],axis=1)
    scores=1/(1+np.exp(-np.clip(pool@projection+bias,-40,40)))
    return scores,activ,pool

def fit(rows,enabled):
    """One causal convolution, one shared trunk and masked multi-label loss.
    No hold-out rows or test-time information may affect the optimizer.
    """
    np=numpy()
    n=len(rows)
    x=np.asarray([r['x'] for r in rows],dtype='float64').reshape(n,TICKS,DIM)
    centre=x.mean((0,1));scale=np.maximum(.04,x.std((0,1)))
    design,_=encode(x,centre,scale)
    y=np.zeros((n,len(OUTPUTS)));mask=np.zeros_like(y)
    for i,r in enumerate(rows):
        for label,target in r['labels'].items():
            if label in enabled:
                index=OUTPUTS.index(label)
                y[i,index]=target;mask[i,index]=r.get('mass',1.)
    # Balance by event, then cap the total influence of unverified votes.
    # The shared trunk gives early recognition the highest priority.
    weak=np.array([bool(r.get('weak')) for r in rows])[:,None]
    weight=np.zeros_like(mask)
    for sign in (0,1):
        hit=mask*(y==sign)
        strong=(hit*~weak).sum(0)
        soft=(hit*weak).sum(0)
        factor=np.where(strong>0,np.minimum(.2,strong*.33/np.maximum(soft,1)),.2)
        known=hit*np.where(weak,factor,1.)
        weight+=.5*known/np.maximum(1e-6,known.sum(0))
    weight*=np.array([{'ahead':4.,'onset':1.6}.get(k,1.) for k in OUTPUTS])
    weight[:,OUTPUTS.index('ahead')]*=np.array([common_weight(r) for r in rows])
    rng=np.random.default_rng(26073)
    params=[rng.normal(0,.08,(3*DIM,WIDTH)),np.zeros(WIDTH),rng.normal(0,.11,(3*WIDTH,len(OUTPUTS))),np.zeros(len(OUTPUTS))]
    m=[np.zeros_like(p) for p in params];v=[np.zeros_like(p) for p in params]
    losses=[]
    for epoch in range(1,STEPS+1):
        scores,act,pool=forward(design,params)
        if epoch in (1,20,40,60,80):
            loss=-(weight*(y*np.log(scores+1e-12)+(1-y)*np.log(1-scores+1e-12))).sum()/len(enabled)
            losses.append(round(float(loss),6))
        delta=(scores-y)*weight/len(enabled)
        grad=delta@params[2].T
        d=np.repeat(grad[:,None,2*WIDTH:]/TICKS,TICKS,axis=1)
        d[:,-4:,:]+=grad[:,None,WIDTH:2*WIDTH]*.25
        d[:,-1,:]+=grad[:,:WIDTH]
        d*=(1-act*act)
        gradients=[design.reshape(-1,DIM*3).T@d.reshape(-1,WIDTH),d.sum((0,1)),pool.T@delta,delta.sum(0)]
        for i,g in enumerate(gradients):
            if i in (0,2):g+=.003*params[i]
            m[i]=.9*m[i]+.1*g;v[i]=.999*v[i]+.001*g*g
            params[i]-=.024*(m[i]/(1-.9**epoch))/(np.sqrt(v[i]/(1-.999**epoch))+1e-8)
    check(all(np.isfinite(p).all() for p in params))
    net=dict(schema=SCHEMA,enabled=[k for k in OUTPUTS if k in enabled],centre=centre.tolist(),scale=scale.tolist())
    net.update({k:v.tolist() for k,v in zip(('kernel','offset','projection','bias'),params)})
    return net,losses

def predict(net,windows):
    if not net:return [{} for _ in windows]
    check(net['schema']==SCHEMA)
    np=numpy()
    x=np.asarray(windows,dtype='float64').reshape(-1,TICKS,DIM)
    design,ok=encode(x,np.array(net['centre']),np.array(net['scale']))
    p,_,_=forward(design,[np.array(net[k]) for k in ('kernel','offset','projection','bias')])
    return [{k:float(p[i,OUTPUTS.index(k)]) for k in net['enabled'] if ok[i] and observed(r,k)} for i,r in enumerate(windows)]

def vote(net,x,k):
    if not net or k not in net['enabled'] or not observed(x,k):return None
    return predict(net,[x])[0].get(k)

def current(state):
    u=state.get('unified') or {}
    if state.get('use') and u.get('active'):return u['active']['net'],u['version']
    return None,0

def judge(state,timeline,event):
    net,version=current(state)
    x=timeline.prefix(event['at']) if timeline else None
    p=vote(net,x,event['kind'])
    local='possible' if p is not None and p>=.82 else 'ordinary' if p is not None and p<=.12 else event['base']
    return dict(local=local,version=version if p is not None else 0,
                coupled=bool(p is not None and x[-DIM+18] and (x[-DIM] or x[-DIM+14])))

def decision(p,base):
    if p is None:return base
    return p>=.82 or (base and p>.12)

def count(rows,k=None):
    pos=neg=0;ids=set()
    for row in rows:
        if k and k not in row['labels']:continue
        ys=[row['labels'][k]] if k else list(row['labels'].values())
        if not ys:continue
        ids.add(row['id']);pos+=sum(ys);neg+=len(ys)-sum(ys)
    return [pos,neg,len(ids)]

def enough(nums,fit=True):
    return min(nums[:2])>=(4 if fit else 2) and nums[2]>=(2 if fit else 1)

def split(rows,cutoff,protect=()):
    # A single chronological boundary for ALL labels. Never let another
    # output consume a test session during optimization.
    grouped=defaultdict(list)
    for row in rows:grouped[row['session']].append(row)
    totals={k:count(rows,k) for k in OUTPUTS}
    suffix={k:[0,0,0] for k in OUTPUTS}
    fit,test,ready=rows,[],[]
    best=0
    for date in sorted(grouped,reverse=True):
        if date<=cutoff:break
        for k in OUTPUTS:
            suffix[k]=[a+b for a,b in zip(suffix[k],count(grouped[date],k))]
        usable=[k for k in OUTPUTS if enough([a-b for a,b in zip(totals[k],suffix[k])])]
        if not usable or not set(protect).issubset(usable):break
        selected=[k for k in usable if enough(suffix[k],False)]
        valid=selected and set(protect).issubset(selected)
        # Show the largest useful incomplete suffix until a fold is viable.
        score=len(selected)+20*int('ahead' in selected)+2*int('onset' in selected) if valid else 0
        if best and score<=best:continue
        if not best and not score and not any(sum(suffix[k][:2]) for k in usable):continue
        fit=[r for r in rows if r['session']<date];test=[r for r in rows if r['session']>=date]
        ready=selected if valid else []
        best=score
    return fit,test,ready

def quality(net,rows,keys):
    scores=predict(net,[r['x'] for r in rows])
    result={}
    for k in keys:
        miss=fp=pos=neg=0
        for row,s in zip(rows,scores):
            if k not in row['labels']:continue
            y=row['labels'][k]
            yes=decision(s.get(k),row['base'][k])
            pos+=y;neg+=1-y
            miss+=int(y and not yes);fp+=int(not y and yes)
        result[k]=dict(pos=pos,neg=neg,miss=miss,fp=fp)
    return result

def aggregate(results):
    return {key:sum(r[key] for r in results.values()) for key in ('pos','neg','miss','fp')}

def approve(result,prior,baseline):
    # Never deploy a partially evaluated checkpoint or trade a regression in
    # one label against improvement in a more frequent label.
    if not result or set(result)!=set(prior) or set(prior)!=set(baseline):return False
    for k,r in result.items():
        if min(r['pos'],r['neg'])<2 or r['miss']/r['pos']+r['fp']/r['neg']>.5:return False
        for old in (prior[k],baseline[k]):
            if r['miss']>old['miss'] or r['fp']>old['fp']:return False
    loss=lambda values:sum(v['miss']+v['fp'] for v in values.values())
    return loss(result)<min(loss(prior),loss(baseline))

def collect(examples,items,timelines):
    grouped={}
    def add(rid,at,session,key,y,base):
        if key=='squeeze':key='eyes'
        if key not in OUTPUTS or rid not in timelines:return
        row=grouped.get((rid,at))
        if row is None:
            x=timelines[rid].prefix(at)
            if x is None:return
            row=grouped[rid,at]=dict(id=rid,at=at,session=session,x=x,labels={},base={},conflict=set())
        if not observed(row['x'],key):return
        if key in row['labels'] and row['labels'][key]!=int(y):row['conflict'].add(key)
        row['labels'][key]=int(y);row['base'][key]=bool(base)
    for k,samples in examples.items():
        for r in samples:
            if r.get('at') is not None:add(r['id'],r['at'],r['session'],k,r['y'],r['base'])
    for item in items:
        if item['active']:continue
        for e in item['items']:
            if e.get('human') not in ('possible','ordinary'):continue
            add(item['id'],e['at'],item['session'],e['kind'],e['human']=='possible',e['base']!='ordinary')
            if e['kind']=='shriek' and e.get('together') in ('yes','no'):
                add(item['id'],e['at'],item['session'],'joint',e['together']=='yes',e.get('viewLocal')=='possible')
    rows=[]
    for row in grouped.values():
        for k in row.pop('conflict'):
            row['labels'].pop(k,None);row['base'].pop(k,None)
        if row['labels']:rows.append(row)
    return sorted(rows,key=lambda r:(r['session'],r['at'],r['id']))

def timed_rows(targets,timelines):
    """Each calibrated event has one vote per output, never one per frame.
    An unknown beginning can only supervise a visible instance. The negative
    controls are reviewed ordinary segments, never arbitrary idle time.
    """
    rows=[];weak=[]
    for t in targets:
        rid=t['id'];moment=t['at'];y=t['y'];line=timelines.get(rid)
        if not line or t['active']:continue
        def emit(at,tag,keys):
            x=line.anchored(moment,at)
            if not x:return
            labels={k:y for k in keys if observed(x,k)}
            if not labels:return
            row=dict(id=rid,at=at,session=t['session'],x=x,anchor=moment,labels=labels,
                     base={k:False for k in labels},tag=tag,weak=not t['manual'],source=t['key'])
            if tag=='action' and y and t['clean'] and t['explicit']:
                row['before_action']=True
            if tag=='ahead' and y and t.get('common'):
                row.update(cues=t['common'],comparison=t['comparison'])
            (rows if t['manual'] else weak).append(row)
        if t['explicit'] and t['clean']:
            emit(moment-1000,'ahead',['ahead'])
        if t['explicit']:
            emit(moment+100,'onset',['onset'])
        labels=['action']
        # Teach the actual AI motion (not the original local proposal). Never
        # learn acoustic categories from a photo. Coarse aliases are not forced
        # into a more specific motion. The generic action still participates.
        if not t['manual'] or t['source']=='long':
            labels.extend(k for k in t['labels'] if k in OUTPUTS and k not in AUDIO and k not in ('joint','onset','ahead','largeFace'))
            if t['source']=='long' and not t['manual']:labels.append('largeFace')
        # If the last frame is already back to baseline, sample inside
        # the movement rather than supervising a later, ordinary frame.
        at=moment+min(200,max(0,t['duration']//2)) if t.get('duration') else moment+200
        emit(at,'action',labels)
    return rows,weak

def proof_key(row):
    return row['id']+':'+str(row['at'])+(':'+row['tag'] if row.get('tag') else '')

def common_weight(row):
    # The assistant's visual comparison changes only a capped loss weight,
    # never a feature, the class, a target time, or a validation score.
    if not row.get('cues'):return 1.
    dims={'eyes':(1,2,3),'gaze':(12,13),'nose':(4,5),'mouth':(6,7,8),
          'head':(9,10,11),'shoulder':(15,16)}
    x=row['x']
    for cue in row['cues']:
        for d in dims.get(cue,()):
            vals=[x[i+d] for i in range(0,len(x),DIM) if x[i+(14 if d>=15 else 0)]]
            if len(vals)>=20 and max(vals)-min(vals)>.035:return 1.2
    return 1.

def expand_training(rows,timelines,keys):
    """Training-only time jitter; the original event carries total weight 1.
    No holdout window, AI cue, or post-event frame can enter an ahead sample.
    """
    out=[]
    for row in rows:
        if row.get('before_action') and 'action' in keys:
            # The same lead-in can signal "soon" but cannot also mean
            # "already moving". Only a located, isolated start permits
            # these contrasts. Do not call the lead-in an ordinary clip.
            t=row['anchor'];timeline=timelines[row['id']]
            batch=[row]
            for d in (-1300,-900,-500,-250):
                x=timeline.anchored(t,t+d)
                if observed(x,'action'):
                    batch.append(dict(row,x=x,at=t+d,labels={'action':0}))
            out.extend(dict(v,mass=1/len(batch)) for v in batch)
            continue
        if row.get('tag') not in ('ahead','onset') or row['tag'] not in keys:
            out.append(row);continue
        k=row['tag'];t=row['anchor'];timeline=timelines[row['id']]
        offsets=(-1300,-1000,-700) if k=='ahead' else (0,100,200)
        batch=[]
        for d in offsets:
            x=timeline.anchored(t,t+d)
            if observed(x,k):batch.append(dict(row,x=x,at=t+d))
        if k=='onset' and row['labels'][k]:
            for d in (-600,-350):
                x=timeline.anchored(t,t+d)
                if observed(x,k):batch.append(dict(row,x=x,at=t+d,labels={k:0}))
        for sample in batch:
            sample['mass']=1/len(batch)
            out.append(sample)
    return out

def timing_quality(net,rows,k,timelines):
    offsets=range(-1500,-499,100) if k=='ahead' else range(-500,401,100)
    result=dict(pos=0,neg=0,fp=0,miss=0)
    times=[]
    for r in rows:
        if k not in r['labels']:continue
        truth=r['labels'][k]
        result['pos' if truth else 'neg']+=1
        t=r['anchor'];stream=timelines[r['id']]
        scores=predict(net,[stream.anchored(t,t+d) or [0.]*(DIM*TICKS) for d in offsets]) if net and k in net['enabled'] else []
        run=0;hit=None;acting=starting=0
        for d,val in zip(offsets,scores):
            run=run+1 if val.get(k,0)>=.82 else 0
            if k=='ahead':
                acting=acting+1 if val.get('action',0)>=.82 else 0
                starting=starting+1 if val.get('onset',0)>=.82 else 0
                if acting>=2 or starting>=2:break
            if run>=2:
                hit=d
                break
        if not truth:result['fp']+=int(hit is not None)
        elif hit is None or k=='onset' and not -100<=hit<=400:result['miss']+=1
        else:times.append(-hit if k=='ahead' else abs(hit))
    result['hits']=len(times)
    result['medianMs']=round(statistics.median(times)) if times else None
    return result

def evaluation(net,test,keys,timelines):
    result=quality(net,test,keys)
    for k in ('ahead','onset'):
        if k in keys:result[k]=timing_quality(net,test,k,timelines)
    return result

def signature(rows):
    result={}
    for r in rows:
        value=[r['x'],r['labels'],r['base']]
        if r.get('tag'):
            value.extend((r['tag'],r['anchor'],r['source'],r.get('weak',False),r.get('cues'),r.get('comparison')))
            if r.get('before_action'):value.append('located-action')
        result[proof_key(r)]=hashlib.sha256(json.dumps(value,separators=(',',':'),sort_keys=True).encode()).hexdigest()[:24]
    return result

def new():
    return dict(version=0,rounds=0,promoted=0,through=0,active=None,prior=None,undo=False,journal=[],last=0,history=[])
def prune(state,rid):
    u=state.get('unified')
    if not u:return
    if any(key.startswith(rid+':') for key in (u['active'] or {}).get('proof',{})):
        u['active']=None
    u.pop('shadow',None)
    u.update(undo=False,prior=None,journal=[],rounds=0,promoted=0,last=0,history=[])

def validate(state,proof):
    u=state.get('unified')
    if not u:return False
    def missing(record):
        return record and any(proof.get(key)!=digest for key,digest in record['proof'].items())
    if missing(u['active']):
        u.update(active=None,prior=None,undo=False)
        return True
    if missing(u['prior']):
        u.update(prior=None,undo=False)
        return True
    return False

def fold_counts(rows):
    return {k:count(rows,k) for k in OUTPUTS}
class FitRequest(Exception):
    """Release archive lock, then compute a candidate from a frozen input."""
    def __init__(self,token,rows,keys):
        super().__init__('fit queued')
        self.token=token
        self.rows=rows
        self.keys=keys

def fit_if_current(train,keys,token,deferred):
    if deferred is None:return fit(train,keys)
    if not deferred:raise FitRequest(token,train,keys)
    # A racing human edit, reset or model replacement wins. Never write
    # a stale checkpoint or count an abandoned fit as a completed round.
    return deferred[1] if deferred[0]==token else None

def training(state,summary,examples,action,now,deferred=None):
    timelines=summary.pop('_timelines',{})
    rows=collect(examples,summary['longs'],timelines)
    timed,weak=timed_rows(summary.pop('_targets',[]),timelines)
    if timed:rows=sorted(rows+timed,key=lambda r:(r['session'],r['at'],r['id']))
    allproof=signature(rows+weak)
    revoked=validate(state,allproof)
    changed=revoked
    u=state.get('unified') or new()
    if u.get('shadow') and any(allproof.get(k)!=v for k,v in u['shadow']['proof'].items()):
        u.pop('shadow');changed=True
    kind='revoked' if revoked else 'label'
    if action=='fusionUndo':
        check(u['undo'])
        u.update(version=u['version']+1,active=u['prior'],prior=None,undo=False)
        changed=True;kind='rolled'
    def enabled():
        return u['active']['net']['enabled'] if u['active'] else []
    window=rows[-LIMIT:]
    fit_rows,hold,keys=split(window,u['through'],enabled())
    if action=='fusionTrain' and keys:
        # Other labels in these sessions remain unknown for this update.
        # They cannot be slipped into training from a reserved recording.
        train=[r for r in fit_rows if set(r['labels']).intersection(keys)]
        test=[r for r in hold if set(r['labels']).intersection(keys)]
        before=min(r['session'] for r in hold)
        reserve={r['id'] for r in hold}
        weak_fit=[r for r in weak if r['session']<before and r['id'] not in reserve and set(r['labels']).intersection(keys)]
        train+=weak_fit[-max(0,LIMIT-len(train)):] if len(train)<LIMIT else []
        token=(state.get('epoch',0),u['through'],u['version'],tuple(keys),len(train),
               tuple((r['session'],proof_key(r),allproof[proof_key(r)]) for r in train+test))
        fitted=fit_if_current(expand_training(train,timelines,keys),keys,token,deferred)
    else:fitted=None
    if fitted is not None:
        net,losses=fitted
        previous=u['active']['net'] if u['active'] else None
        results=evaluation(net,test,keys,timelines)
        prior=evaluation(previous,test,keys,timelines)
        basic=evaluation(None,test,keys,timelines)
        win=approve(results,prior,basic)
        u.update(through=max(r['session'] for r in hold),last=now,rounds=u['rounds']+1)
        if win:
            u.update(prior=u['active'],active=dict(proof=signature(train+test),net=net),
                     version=u['version']+1,undo=True,promoted=u['promoted']+1)
        kind='passed' if win else 'kept'
        log=dict(number=u['rounds'],at=now,version=u['version'],kind=kind,loss=losses,keys=keys,
                 weak=sum(bool(r.get('weak')) for r in train),
                 assisted=sum(common_weight(r)>1 for r in train),
                 train=len(train),test=len(test),hold=count(test)[2],fitSessions=count(train)[2],
                 compared=bool(previous),samples={k:sum(count(train,k)[:2]) for k in keys},
                 paired=sum(bool(r['x'][-DIM+18] and (r['x'][-DIM] or r['x'][-DIM+14])) for r in train),
                 result=aggregate(results),previous=aggregate(prior),baseline=aggregate(basic),
                 byLabel={k:dict(result=results[k],previous=prior[k],baseline=basic[k]) for k in keys})
        u['journal']=[log,*u['journal'][:11]]
        changed=True
        fit_rows,hold,keys=split(window,u['through'],enabled())
    # Unverified examples can train a private candidate, never an active
    # checkpoint. Each validated fit starts from scratch without reusing it.
    if fitted is not None and 'shadow' in u:u.pop('shadow')
    if action=='fusionTrain' and not keys and fitted is None and weak:
        earlier=min((r['session'] for r in hold),default=float('inf'))
        pool=sorted((r for r in rows+weak if r['session']<earlier),key=lambda r:(r['session'],r['at']))[-LIMIT:]
        targets=[k for k in OUTPUTS if min(count(pool,k)[:2])>=2]
        pool=[r for r in pool if set(targets)&r['labels'].keys()]
        if targets and any(r.get('weak') for r in pool):
            proof=signature(pool)
            if proof!=u.get('shadow',{}).get('proof'):
                token=('shadow',state.get('epoch',0),u['through'],u['version'],tuple(targets),tuple(proof.items()))
                candidate=fit_if_current(expand_training(pool,timelines,targets),targets,token,deferred)
                if candidate is not None:
                    u['shadow']=dict(at=now,proof=proof,net=candidate[0],loss=candidate[1],keys=targets,
                        size=len(pool),weak=sum(bool(r.get('weak')) for r in pool))
                    changed=True
    shadow={k:v for k,v in u.get('shadow',{}).items() if k not in ('net','proof')}
    summary['fusion']=dict(weak=fold_counts(weak),weakCount=len(weak),shadow=shadow,version=u['version'],rounds=u['rounds'],promoted=u['promoted'],undo=u['undo'],
        last=u['last'],ready=keys,enabled=enabled(),counts=count(rows),n=len(rows),limited=len(rows)>LIMIT,
        seen=bool(u['through']),journal=u['journal'],fit=fold_counts(fit_rows),hold=fold_counts(hold),
        net=u['active']['net'] if state['use'] and u['active'] else None,totals=fold_counts(rows),
        paired=sum(bool(r['x'][-DIM+18] and (r['x'][-DIM] or r['x'][-DIM+14])) for r in rows))
    point=dict(counts=count(rows),size=len(rows),enabled=enabled(),rounds=u['rounds'],version=u['version'],totals=summary['fusion']['totals'])
    last=u['history'][-1] if u['history'] else {}
    if changed or any(point[k]!=last.get(k) for k in point) and (rows or last):
        u['history']=[*u['history'][-95:],dict(point,kind=kind,at=now)]
        changed=True
    summary['fusion']['history']=u['history']
    if changed:state['unified']=u
    return changed
