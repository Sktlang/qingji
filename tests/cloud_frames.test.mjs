import test from 'node:test';
import assert from 'node:assert/strict';
import {chooseStamps} from '../app/dual.mjs';
const lo=1766079258123,hi=lo+3050;
const times=(n,len=3050)=>Array.from({length:n},(_,i)=>lo+Math.floor(i*len/n));
test('cloud: 32 unique in-order frame timestamps at variable fps; no future context outside approval',()=>{
 for(const n of [32,33,36,45,72,90,190]){
  const raw=times(n).map((t,i)=>i%4===3?t-8:t);
  const all=[lo-61,...raw,hi,hi+25];
  const chosen=chooseStamps(all,lo,hi,lo+1400,lo+1650);
  assert.equal(chosen.length,32);
  assert.ok(chosen.every((t,i)=>raw.includes(t)&&(!i||t>chosen[i-1])));
  assert.ok(chosen.some(t=>lo+1400<=t&&t<=lo+1650))
 }
});
test('cloud: never reuse duplicate frames, bridge missing intervals or drop a short onset',()=>{
 const raw=times(36);
 assert.deepEqual(chooseStamps(times(31).flatMap(t=>[t,t]),lo,hi,lo+1400,lo+1550),[]);
 assert.deepEqual(chooseStamps(times(100).filter((t,i)=>i<50||i>58),lo,hi,lo+1400,lo+1700),[]);
 assert.deepEqual(chooseStamps(raw,lo,hi,raw[10]+1,raw[11]-1),[]);
 assert.ok(chooseStamps(raw,lo,hi,raw[10]-5,raw[10]+65).includes(raw[10]));
 assert.equal(chooseStamps([raw[1],raw[0],...raw.slice(2)],lo,hi,raw[9],raw[15]).length,0);
});
