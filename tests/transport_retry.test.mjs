import test from 'node:test';
import assert from 'node:assert/strict';
import {recordTransport} from '../app/recorder.mjs';

const blob=new Blob(['WebM test fixture']);
const send=()=>recordTransport('key').write('r',2,7,100,200,blob);
test('missing local reply retries the identical chunk under a single deadline',async t=>{
 const sent=[];
 t.mock.method(globalThis,'fetch',async(path,o)=>{
  sent.push({path,...o});
  if(sent.length===1)throw new TypeError('connection reset');
  if(sent.length===2)return new Response('{"bytes":');
  return Response.json({bytes:20,duration:100,free:999});
 });
 assert.equal((await send()).bytes,20);
 assert.equal(sent.length,3);
 for(const o of sent){
  assert.equal(o.path,'/api/recordChunk');
  assert.equal(o.body,blob);
  assert.equal(o.signal,sent[0].signal);
  assert.equal(o.redirect,'error');
  assert.deepEqual(o.headers,{'X-Session':'key','Content-Type':'application/octet-stream','X-Recording':'r',
   'X-Part':2,'X-Seq':7,'X-Start':100,'X-End':200})
 }
});
test('explicit rejections and disk errors stop without extra writes',async t=>{
 let n=0;
 t.mock.method(globalThis,'fetch',async()=>Response.json({error:'保留原件'},{status:[400,403,413,500][n++]}));
 for(let i=0;i<4;i++)await assert.rejects(send,/保留原件/);
 assert.equal(n,4)
});
test('a persistent outage stops in bounded attempts, ordinary reads never resend',async t=>{
 let n=0;
 t.mock.method(globalThis,'fetch',async()=>{n++;throw new TypeError('connection reset')});
 await assert.rejects(send,/连接中断/);assert.equal(n,3);
 await assert.rejects(()=>recordTransport('key').read('r',2),/连接中断/);assert.equal(n,4)
});
