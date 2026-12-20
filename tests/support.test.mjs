import test from 'node:test';
import assert from 'node:assert/strict';
import {afterAdjustment,smallRate,prioritize} from '../app/support.mjs';
import {Exposure,installSupportLive} from '../app/support-live.mjs';

test('later outcomes remain separate by version and require an explicit adjustment',()=>{
 const rows=['lighter','none','same','happened','unsure',null].map(outcome=>({model:'v',adjusted:'yes',outcome}));
 rows.push({...rows[1],model:'u'},{...rows[1],adjusted:'no'},{...rows[1],calm:true});
 assert.deepEqual(afterAdjustment(rows,'v'),{total:6,none:1,lighter:1,other:2,unknown:2});
 assert.equal(afterAdjustment(rows,'u').total,1);
 assert.equal(afterAdjustment(rows,'never').total,0);
 assert.equal(smallRate(0,0,30),'—');
 assert.equal(smallRate(1,1,30),'1 / 1');
 assert.equal(smallRate(21,30,30),'70%')
});

test('prompt monitoring excludes suspension, mute, dropouts and reversed clocks',()=>{
 const exposure=new Exposure();
 for(const [at,ok] of [[100,true],[200,true],[300,true],[400,false],[500,true],[1700,true],[1500,true],[1600,true]])exposure.tick(at,ok);
 assert.deepEqual(exposure.take(),[[100,300],[1500,1600]]);
 exposure.tick(1800,true);
 assert.deepEqual(exposure.take(),[[1600,1800]]);
 exposure.reset();exposure.tick(2100,true);assert.deepEqual(exposure.take(),[])
});

test('trial frequency cap follows an acknowledgment, not an attempted notification',async t=>{
 const previous=globalThis.document;const prior=globalThis.performance;
 let now=4000;
 globalThis.document={getElementById:()=>({})};
 globalThis.performance={now:()=>now};
 t.after(()=>{globalThis.document=previous;globalThis.performance=prior});
 const s={trial:true,trialKey:'fixed',notifyAhead:true,held:false};
 let delivered=false;
 const events=[],writes=[];
 const reminders={timing(kind,cb){events.push(kind);if(delivered)cb?.({at:Date.now(),channel:'main'})}};
 const movie={id:'recording',current:true};
 const a=installSupportLive({api:async(name,request)=>writes.push([name,request]),movie:()=>movie,session:()=>s,
  reminders,learning:{epoch:()=>0,feedbackChanged:()=>{}},toast:()=>{}});
 const send=(kind='ahead')=>a.timing({kind,t:now});
 send();delivered=true;send();
 assert.equal(writes.length,1);
 now+=119999;send();assert.equal(events.length,2);
 send('action');assert.equal(events.at(-1),'action');
 now++;send();assert.equal(writes.length,2);
 movie.current=false;send();assert.equal(events.length,4);
 s.trial=false;send();assert.equal(events.length,5);
 s.notifyAhead=false;send();assert.equal(events.length,5);
 s.notifyAhead=true;s.held=true;send();assert.equal(events.length,5);
 s.held=false;s.trial=true;movie.current=true;movie.id='new';send();
 assert.equal(writes.at(-1)[1].id,'new')
});

test('review prioritizes located vs missing anchors across different recordings',()=>{
 const make=(id,n)=>({id,key:id+n,stamp:n,review:'yes',correct:['eyes']});
 const lists=prioritize({queue:[make('x',1),make('x',2),make('y',10),{...make('x',3),anchor:3},
  {...make('x',4),review:'',cloud:{anchor:4}},{...make('u',6),active:true}],
  longs:[{id:'b',key:'a',items:[{kind:'largeFace',start:7,human:'possible'}]},
  {id:'b',key:'b',items:[{kind:'largeFace',start:8,base:'ordinary'}]}]});
 assert.deepEqual(lists.map(a=>a.map(r=>r.key)),[['x1','a','y10','x2'],['x4'],['b']])
})
