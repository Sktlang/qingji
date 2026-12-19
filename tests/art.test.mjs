import test from 'node:test';
import assert from 'node:assert/strict';
import {drawRefs,notes,randomIndex,loadPicture} from '../app/postcard.mjs';
import {pickFrame} from '../app/photo-mode.mjs';
import {cards} from '../app/paper.mjs';
import {readFileSync} from 'node:fs';

test('0-24 results yield at most 3 distinct references and rotate on redraw',()=>{
 for(let n=0;n<=24;n++){
  const pool=Array.from({length:n},(_,id)=>({id}));
  let prev=[];
  for(let i=0;i<50;i++){
   const raw=JSON.stringify(pool),ids=drawRefs(pool,prev,()=>0);
   assert.equal(JSON.stringify(pool),raw);
   assert.equal(new Set(ids).size,Math.min(3,n));
   if(i&&n>3)assert.ok(ids.some(x=>!prev.includes(x)));
   if(i&&n===2||i&&n===3)assert.notDeepEqual(prev,ids);
   prev=ids;
  }
 }
 assert.throws(()=>randomIndex(0));assert.throws(()=>randomIndex(-1));
});
test('one nearest visual frame per event, skip sound and missing media',()=>{
 const f={mode:'image',media:['left','center','right'],frameTimes:[1,8,21],peak:19};
 const a={mode:'audio',media:['voice-only']};
 assert.equal(pickFrame(a),null);assert.equal(pickFrame({}),null);
 assert.equal(pickFrame(f),'right');assert.equal(pickFrame({...a,alternate:f}),'right');
 assert.equal(pickFrame({...f,peak:0}),'left');
 assert.equal(pickFrame({...f,frameTimes:undefined}),'center');
 assert.equal(pickFrame({...f,media:[]}),null)
});
test('offline short notes are distinct and suitable for 40-character layout',()=>{
 const lines=Object.values(notes).flat();
 assert.equal(lines.length,32);assert.equal(new Set(lines).size,32);
 for(const line of lines)assert.ok(line.length<=40&&!/抽动|病人|治疗/.test(line))
});
test('all 140 poetry and classic excerpts have verifiable source records',()=>{
 const catalogue=JSON.parse(readFileSync(new URL('../research/选句核对.json',import.meta.url),'utf8'));
 const actual=new Set([...cards.poem,...cards.wise]);
 assert.equal(catalogue.quotes.length,140);
 for(const [line,source,credit] of catalogue.quotes){
  assert.ok(actual.has(line+'\n'+credit));
  assert.match(catalogue.sources[source].sha256,/^[a-f0-9]{64}$/);
 }
 assert.equal(new Set(catalogue.jokes).size,32);
 const license=readFileSync(new URL('../app/public-notices.txt',import.meta.url),'utf8');
 for(const str of [catalogue.jokeCommit,'Tanox','JackeyGao'])assert.ok(license.includes(str));
});
test('remote image URLs and non-raster formats are never loaded by the renderer',async()=>{
 for(const src of ['https://example.org/ref','file:///image.jpg','data:image/svg+xml;base64,PHN2Zz4='])
  await assert.rejects(()=>loadPicture(src),/只接受本机图片/)
});
