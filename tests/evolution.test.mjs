import test from 'node:test';
import {strict as assert} from 'node:assert';
import {remaining,phase,plotSeries,niceTop,nextStep} from '../app/evolution.mjs';

test('unknown error is not zero and revisions do not get plotted as evaluations',()=>{
 const init={at:0,counts:[0,0,0],models:0};
 assert.deepEqual(plotSeries([init],false,true),[]);
 assert.deepEqual(plotSeries([init],true,false),[{a:0,b:0,p:init}]);
 const p={at:4,kind:'kept',counts:[17,21,6],test:{result:{pos:4,neg:10,miss:1,fp:2}}};
 const rollback={at:5,kind:'rolled',counts:p.counts};
 assert.deepEqual(plotSeries([init,p,rollback],false,true),[{p,a:25,b:20}]);
 assert.deepEqual(plotSeries([init,{...p,test:{result:{pos:0,neg:2,miss:0,fp:0}}}],false,true),[]);
 assert.equal(plotSeries([init,{counts:[6,8,1],models:1}],true,true)[1].a,1)
});
test('readiness needs independent sessions even if totals are large',()=>{
 const mk=(fit,hold,ready=false)=>({points:[{counts:fit}],fit,hold,ready});
 const empty=mk([0,0,0],[0,0,0]);
 assert.equal(phase(empty),'等待标定');
 assert.deepEqual(remaining(empty),[[4,4,2],[2,2,1]]);
 assert.ok(nextStep(mk([9,10,1],[0,0,0])).includes('1 场'));
 const c=mk([6,5,3],[5,1,1]);
 assert.deepEqual(remaining(c),[[0,0,0],[0,1,0]]);
 assert.ok(nextStep(c).includes('1 个普通'));
 assert.equal(phase(mk([4,4,2],[2,2,1],true)),'可以验证')
});
test('sample count scale never clips a datapoint or labels fractional examples',()=>{
 for(const n of [0,1,4,5,8,9,10,13,21,35,41,54,77,100,200,900,1600,9234,43819,77001]){
  const ceil=niceTop(n);
  assert.ok(ceil>=n&&ceil>0&&Number.isInteger(ceil/4))
 }
});