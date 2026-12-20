import test from 'node:test';
import {strict as assert} from 'node:assert';
import {remaining,phase,plotSeries,niceTop,nextStep} from '../app/evolution.mjs';
import {evolve,monotonePath} from '../app/flight.mjs';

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

test('Hermite curves interpolate raw values, keep each interval monotone and retain tangent continuity',()=>{
 let seed=83741;
 function next(){seed=(seed*16807)%2147483647;return seed}
 for(let trial=0;trial<40;trial++){
  let x=0;
  const knots=Array.from({length:3+next()%93},(_,i)=>{
   x+=1+next()%100;
   return Object.freeze({x,y:trial===0?0:trial===1?i:trial===2?100-i:next()%11})
  });
  const d=monotonePath(Object.freeze(knots)).split(' ');
  assert.deepEqual(d.splice(0,3),['M',String(knots[0].x),String(knots[0].y)]);
  let slope;
  for(let j=1;j<knots.length;j++){
   const a=knots[j-1],b=knots[j];
   assert.equal(d.shift(),'C');
   const [x1,y1,x2,y2,x3,y3]=d.splice(0,6).map(Number);
   assert.deepEqual([x3,y3],[b.x,b.y]);
   assert.ok(a.x<x1&&x1<x2&&x2<b.x);
   const left=(y1-a.y)/(x1-a.x);
   if(j>1)assert.ok(Math.abs(left-slope)<1e-8);
   slope=(b.y-y2)/(b.x-x2);
   let prev=a.y;
   for(let i=1;i<=80;i++){
    const t=i/80,u=1-t;
    const y=u**3*a.y+3*u*u*t*y1+3*u*t*t*y2+t**3*b.y;
    assert.ok(y>=Math.min(a.y,b.y)-1e-10&&y<=Math.max(a.y,b.y)+1e-10);
    assert.ok((y-prev)*Math.sign(b.y-a.y)>=-1e-10);
    prev=y
   }
  }
  assert.equal(d.length,0)
 }
});

test('no curve for one observation, no bends for two, and no bridges at resets or bad inputs',()=>{
 const point=(x,y=x)=>({x,y});
 assert.equal(monotonePath([]),'');
 assert.equal(monotonePath([point(0)]),'');
 assert.equal(monotonePath([point(0),point(1)]),'M 0 0 L 1 1');
 for(const gap of [null,undefined,point(2,null),point(2,NaN),point(2,Infinity),point(NaN,3)]){
  assert.equal(monotonePath([point(0),point(1),gap,point(3),point(4)]),'M 0 0 L 1 1 M 3 3 L 4 4')
 }
 assert.equal(monotonePath([point(0),point(1),{...point(2),breakBefore:true},point(3)]),'M 0 0 L 1 1 M 2 2 L 3 3');
 assert.equal(monotonePath([point(0),point(1),point(1,2),point(2,3)]),'M 0 0 L 1 1 M 1 2 L 2 3')
});

test('missing validation rounds, invalid results and version changes produce separate runs',()=>{
 const point=(number,version=1,result={pos:4,miss:1,neg:5,fp:0})=>({version,kind:'kept',test:{number,result}});
 const rows=plotSeries([point(1),{kind:'label'},point(2),point(4),point(5,2),point(6,2,{pos:2,neg:2,miss:1}),point(7,2),
  {kind:'rolled'},point(8,3),{kind:'kept'},point(9,3)],false,true);
 assert.deepEqual(rows.map(r=>r.p.test.number),[1,2,4,5,7,8,9]);
 assert.deepEqual(rows.map(r=>r.gap),[undefined,undefined,'missing','version','missing','rolled','missing']);
 for(const result of [{pos:0,miss:0,neg:1,fp:0},{pos:1,miss:2,neg:1,fp:0},{pos:4,miss:1,neg:4,fp:null}]){
  assert.deepEqual(plotSeries([point(1,1,result)],false,true),[])
 }
});

test('old checkpoints with no count for a new output never create artificial zero samples',()=>{
 const p=(at,eyes,version=0)=>({at,enabled:[],rounds:0,kind:'label',totals:eyes?{eyes}:{},counts:[1,2,1],version});
 const history=[p(1,[1,2,1]),p(2),p(3,[2,4,1]),p(4,[2,4,1],1),p(5,[2,4,1],1)];
 const data={fusion:{history,totals:{eyes:[2,4,1]},journal:[],ready:[],fit:{},hold:{}}};
 const points=evolve(data).evolution.eyes.points;
 const rows=plotSeries(points,false,false);
 assert.deepEqual(rows.map(r=>[r.p.at,r.a,r.b,r.gap]),[[1,1,2,undefined],[3,2,4,'missing'],[4,2,4,'version']]);
 assert.deepEqual(plotSeries([{counts:[null,5,3]}],false,false).map(r=>[r.a,r.b]),[[null,5]])
});
