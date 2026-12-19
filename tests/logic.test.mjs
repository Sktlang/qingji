import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Detector} from '../app/detector.mjs';
import {pickFrames,wavData} from '../app/sensors.mjs';
import {cards,dayKey,dateOf,serial,firstCard} from '../app/paper.mjs';
import {gridFor,shiftMonth} from '../app/lake.mjs';
import {drawLandscape} from '../app/landscape.mjs';

const f={l:.12,r:.14,nose:.01,upper:.1,jaw:.1,smile:.06,yaw:0,pitch:0};
const posture={a:.38,b:.37,ya:.96,yb:.97,ear:.57,w:.62};
function make(settings={}){
 const d=new Detector(settings);
 let t=0;
 const face=(v={},frames=1)=>{
  let hit;
  while(frames--)hit=d.face(t+=50,v&&{...f,...v})||hit;
  return hit?.label;
 };
 const body=(v={},frames=1)=>{
  let hit;
  while(frames--)hit=d.shoulders(t+=100,v&&{...posture,...v})||hit;
  return hit?.label;
 };
 return {d,face,body}
}
test('still posture before and after calibration',()=>{
 const {d,face}=make();assert.equal(face({},45),undefined);assert.equal(d.faceReady,false);
 assert.equal(face({},400),undefined);assert(d.faceReady);face(null,15);assert(!d.faceReady);
});
for(const [k,v] of Object.entries({nod:{pitch:16},shake:{yaw:19},nose:{nose:.41},eyes:{l:.87,r:.85}})){
 test(k+' candidate requires a recovery',()=>{
  const {face}=make();face({},60);assert.equal(face(v,6),undefined);assert.equal(face(),k);
  const {face:skip}=make({face:false,body:false});skip({},60);skip(v,6);assert.equal(skip(),undefined)
 })
}
test('brief blinks, blink cluster and long single wink',()=>{
 const {face}=make();face({},60);
 for(let i=0;i<3;i++){face({l:.8,r:.83},2);assert.equal(face({},4),i===2?'eyes':undefined)}
 face({},40);face({l:.99,r:.18},4);assert.equal(face(),'eyes');
});
test('reject a slow head turn, speech mouth motion and a momentary tracking spike',()=>{
 const {face}=make();face({},70);
 for(let i=0;i<80;i++)assert.equal(face({yaw:i*.3}),undefined);
 face({},80);face({upper:.8,jaw:.48},5);assert.equal(face(),undefined);
 face({yaw:42});assert.equal(face(),undefined);
});
test('shoulder lift but no change caused solely by lowering chin',()=>{
 const {body}=make();body({},36);body({a:.22,ya:.81},3);assert.equal(body(),'shoulder');
 body({},12);body({a:.24},3);assert.equal(body(),undefined)
});
test('sound class filter rejects speech, silence, repeated triggers and competing sneeze',()=>{
 const d=new Detector({});assert.equal(d.audio(0,{Sniff:.8},.1)?.label,'sniff');
 assert.equal(d.audio(200,{Cough:.92},.1),null);assert.equal(d.audio(1600,{Sniff:.43,Speech:.94},.1),null);
 assert.equal(d.audio(2000,{Sniff:.35,Sneeze:.75},.1),null);
 assert.equal(d.audio(2100,{Cough:.9},.0001),null);
 assert.equal(d.audio(2500,{'Throat clearing':.62},.16)?.label,'throat');
 assert.equal(d.audio(4000,{Cough:.82},.1)?.label,'cough')
});
test('bounded frame selection and single-channel signed WAV',()=>{
 const frames=Array.from({length:15},(_,i)=>({t:i*70}));
 assert.deepEqual(pickFrames(frames,735).map(z=>z.t),[420,700,980]);
 assert.equal(pickFrames([],1200).length,0);
 const b=Buffer.from(wavData(new Float32Array([-2,0,1])).split(',')[1],'base64');
 assert.deepEqual([b.readUInt16LE(22),b.readUInt32LE(24),b.readUInt16LE(34),b.readInt16LE(44),b.readInt16LE(48)],[1,16000,16,-32768,32767])
});
test('calendar starts Monday, local dates, leap days, year bounds',()=>{
 assert.equal(gridFor('2026-12-17')[1],'2026-12-01');assert.equal(gridFor('2026-12-17').at(-1),'2026-12-31');
 assert.equal(gridFor('2024-02-14').at(-1),'2024-02-29');
 assert.equal(shiftMonth('2023-01-31',1),'2023-02-28');assert.equal(shiftMonth('2024-03-31',-1),'2024-02-29');
 assert.equal(shiftMonth('2026-01-31',-1),'2025-12-31');
 for(const k of ['2026-03-08','2026-11-01','2024-02-29','2026-12-31'])assert.equal(dayKey(dateOf(k)),k)
});
test('one scene per day and a full non-repeating 400-day cycle',()=>{
 const all=Object.values(cards).flat();assert.equal(new Set(all).size,400);
 assert.deepEqual(Object.values(cards).map(x=>x.length),[164,96,95,45]);
 for(const s of [...cards.poem,...cards.wise])assert.match(s,/^.+\n.*《.+》$/);
 const deck=Array.from({length:400},(_,i)=>firstCard(dayKey(new Date(1969,11,1+i))));
 assert.deepEqual(new Set(deck.map(({kind,index})=>cards[kind][index[kind]])),new Set(all));
 const days=Array.from({length:365},(_,i)=>dayKey(new Date(2026,0,1+i)));
 assert.equal(new Set(days.map(k=>drawLandscape(k,serial(k)))).size,365)
});
