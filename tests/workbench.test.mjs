import {test} from 'node:test';
import assert from 'node:assert/strict';
import {nextTask} from '../app/workbench.mjs';

test('home prioritises the person’s own marks before asking for other judgements',()=>{
 const data={taps:5,short:42,long:7,pending:3,trained:2,files:1,processing:true};
 const result=nextTask(data);
 assert.equal(result[3],'tap');assert.match(result[0],/5 组/);
 assert.equal(nextTask({...data,taps:0})[3],'clips');
 assert.equal(nextTask({...data,taps:0,short:0})[3],'dual');
});
test('the home link shows processing or manual review only if there are files',()=>{
 const queued={pending:1,files:1,processing:false,auto:false};
 assert.match(nextTask(queued)[1],/手动/);
 assert.match(nextTask({...queued,processing:true})[0],/正在/);
 assert.equal(nextTask({...queued,files:0})[3],'help');
});
test('a completed review goes to actual progress, including a disabled model',()=>{
 const done={files:2,trained:0};
 assert.equal(nextTask(done)[3],'evolution');
 assert.doesNotMatch(nextTask(done)[0],/已通过/);
 assert.match(nextTask({...done,trained:2,use:false})[1],/暂停/);
});
