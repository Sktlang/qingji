// A deliberately narrow remuxer for THIS app's Chromium VP8 / Opus streams.
// Rebuild complete SimpleBlocks from the source parts; never treat a 2 s
// dataavailable blob as a standalone file. No frame decoding or re-encoding.
const fail=()=>{throw Error('这段画面格式不支持单独导出，仍可在本机回看。')};
const need=ok=>{if(!ok)fail()};
const number=(bytes,start,end)=>{
 let n=0;for(let i=start;i<end;i++)n=n*256+bytes[i];
 return n
};
function vint(bytes,at,id=false){
 const first=bytes[at];need(first);
 const size=Math.clz32(first)-23;
 need(size>0&&size<=(id?4:8)&&at+size<=bytes.length);
 const mask=128>>(size-1);
 let n=id?first:first&(mask-1),unknown=!id&&n===mask-1;
 for(let i=1;i<size;i++){n=n*256+bytes[at+i];unknown=unknown&&bytes[at+i]===255}
 need(unknown||Number.isSafeInteger(n));
 return [unknown?-1:n,at+size]
}
function element(b,pos,end=b.length){
 const [id,s]=vint(b,pos,true),[n,start]=vint(b,s);
 const limit=n===-1?end:start+n;
 need(start<=limit&&limit<=end);
 return {id,pos,start,end:limit,unknown:n===-1}
}
function* children(b,p){
 let pos=p.start;
 while(pos<p.end){
  const child=element(b,pos,p.end);need(!child.unknown);
  yield child;pos=child.end
 }
}
const hex=b=>Array.from(b,v=>v.toString(16).padStart(2,'0')).join('');
function tracksIn(b,parent){
 const tracks=new Map(),types=new Set();
 for(const row of children(b,parent)){
  if(row.id!==0xae)continue;
  const fields={};
  for(const item of children(b,row))fields[item.id]=b.subarray(item.start,item.end);
  const id=fields[0xd7]?.[0],codec=String.fromCharCode(...(fields[0x86]||[]).slice(0,20));
  need(fields[0xd7]?.length===1&&id>0&&id<127&&!tracks.has(id));
  need(['V_VP8','A_OPUS'].includes(codec)&&!types.has(codec));
  const signature=[0x86,0xe0,0xe1,0x63a2].map(n=>hex(fields[n]||[])).join('/');
  types.add(codec);tracks.set(id,{id,video:codec==='V_VP8',signature})
 }
 need(types.has('V_VP8'));
 return tracks
}
function parse(b,offset,from,to,analysis=false){
 const header=element(b,0);need(header.id===0x1a45dfa3&&!header.unknown);
 const segment=element(b,header.end);need(segment.id===0x18538067);
 const blocks=[];
 let tracks,rawTracks,scale,base,pos=segment.start;
 while(pos<segment.end){
  let e=element(b,pos,segment.end);pos=e.end;
  if(e.id===0x1f43b675){base=null;pos=e.start;continue}
  need(!e.unknown);
  // Chromium may wrap the primary VP8 track in a BlockGroup alongside
  // alpha-channel data. Decode the colour plane only for measurements.
  // Export remains strict so it never strips the additional track data.
  let grouped=false;
  if(e.id===0xa0&&analysis){
   const block=[...children(b,e)].filter(child=>child.id===0xa1);
   need(block.length===1);
   e=block[0];grouped=true
  }
  if(e.id===0x1549a966){
   for(const f of children(b,e))if(f.id===0x2ad7b1)scale=number(b,f.start,f.end)
  }else if(e.id===0x1654ae6b){
   tracks=tracksIn(b,e);rawTracks=b.subarray(e.pos,e.end)
  }else if(e.id===0xe7){
   need(e.end-e.start<=6);base=offset+number(b,e.start,e.end)
  }else if(e.id===0xa3||grouped){
   need(Number.isSafeInteger(base)&&tracks&&e.end-e.start>=5);
   const p=e.start,track=tracks.get(b[p]&127),flags=b[p+3];
   need((b[p]&128)&&track&&!(flags&6));
   const ms=base+((b[p+1]<<24)>>16)+b[p+2];
   if(ms>=from&&ms<to){
    const key=grouped?(!track.video||!(b[p+4]&1)):!!(flags&128);
    if(track.video&&key)need(!(b[p+4]&1)&&b[p+7]===157&&b[p+8]===1&&b[p+9]===42);
    blocks.push({ms,track,key,flags,payload:b.subarray(p+4,e.end)})
   }
  }else if(e.id===0xa0)fail();
 }
 need(scale===1000000&&tracks);
 return {header:b.subarray(0,header.end),tracks,rawTracks,blocks}
}
// Replay analysis reuses the validated demuxer. Only VP8 samples are
// exposed to the visual scanner, in their original presentation time.
export function videoSamples(bytes){
 return parse(bytes,0,0,Infinity,true).blocks.filter(b=>b.track.video)
}
export function audioSamples(bytes){
 return parse(bytes,0,0,Infinity,true).blocks.filter(b=>!b.track.video)
}
function size(n){
 for(let k=1;k<=4;k++)if(n<2**(7*k)-1){
  const out=new Uint8Array(k);
  for(let i=k-1;i>=0;i--){out[i]=n&255;n=Math.floor(n/256)}
  out[0]|=1<<(8-k);return out
 }
 fail()
}
const u=(...a)=>Uint8Array.of(...a);
function tag(id,...chunks){
 const payload=chunks.reduce((total,x)=>total+x.byteLength,0);
 return [id,size(payload),...chunks]
}
export const makeClip=(parts,range,read)=>remux(parts,range,read,false);
export const makeReviewSpan=(parts,range,read)=>remux(parts,range,read,true);
async function remux(parts,range,read,review){
 need(range&&range.start<range.end&&range.end-range.start<=(review?13600:10000)&&range.last>=range.first);
 const blocks=[];
 let head;
 for(let i=range.first;i<=range.last;i++){
  const p=parts[i],prev=parts[i-1];
  if(i>range.first)need(prev.reason==='split'&&p.start>=prev.end&&p.start-prev.end<250);
  const bytes=new Uint8Array(await (await read(i)).arrayBuffer());
  const source=parse(bytes,p.start,range.start,Math.min(p.end,range.end),review);
  head??=source;
  need(head.tracks.size===source.tracks.size);
  for(const track of source.tracks.values()){
   const mapped=[...head.tracks.values()].find(t=>t.signature===track.signature);
   need(mapped);track.output=mapped.id
  }
  for(const b of source.blocks)blocks.push(b)
 }
 blocks.sort((a,b)=>a.ms-b.ms);
 const first=blocks.find(b=>b.track.video&&b.key);
 if(!first||first.ms-range.start>1500)throw Error('这段开头没有可用关键帧，请在整场录像中回看。');
 const duration=range.end-first.ms;
 const time=new Uint8Array(8);
 new DataView(time.buffer).setFloat64(0,duration,false);
 const name=new TextEncoder().encode('QingJi');
 const info=tag(u(21,73,169,102),u(42,215,177,131,15,66,64),u(68,137,136),time,
  ...tag(u(77,128),name),...tag(u(87,65),name));
 const chunks=[head.header,u(24,83,128,103,1,255,255,255,255,255,255,255),...info,head.rawTracks];
 let base=null,video=0,audio=0;
 for(const b of blocks){
  if(b.ms<first.ms)continue;
  if(b.track.video&&!video&&!b.key)continue;
  if(base===null||b.track.video&&b.key&&b.ms>base){
   base=b.ms;const relative=base-first.ms;
   chunks.push(u(31,67,182,117,1,255,255,255,255,255,255,255,231,130,relative>>8,relative&255))
  }
  const rel=b.ms-base;
  chunks.push(u(163),size(b.payload.length+4),u(128|b.track.output,rel>>8,rel&255,b.flags|(b.key?128:0)),b.payload);
  if(b.track.video)video++;else audio++
 }
 need(video>0&&(head.tracks.size===1||audio>0));
 return {blob:new Blob(chunks,{type:'video/webm'}),start:first.ms,end:range.end}
}
