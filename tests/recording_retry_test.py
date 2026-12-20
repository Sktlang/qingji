"""Deterministic loss before delivery, after commit and on stop. Fake local video only."""
from recording_test import run,press,wait,poll,expect,rows,inspect,okay
from hashlib import sha256

def scenario(pg,s):
    pg.uncheck('#sound')
    pg.evaluate("""()=>{
     const send=window.fetch,seen=new Map();
     window.receipts=[];window.finishGlitch=false;
     window.fetch=async (url,args)=>{
      if(url!='/api/recordChunk')return send(url,args)
      const seq=Number(args.headers['X-Seq']),part=Number(args.headers['X-Part']);
      const key=part+'-'+seq,tries=seen.get(key)||0;
      seen.set(key,tries+1);
      const bytes=await args.body.arrayBuffer();
      const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
      let item={key,tries,size:bytes.byteLength,hash,result:'ok'};
      receipts.push(item);
      if(seq===0&&!tries){item.result='before';throw Error('offline')}
      const result=await send(url,args);
      if(!result.ok)throw Error('unexpected refusal')
      if(!tries&&(seq===1||finishGlitch)){
       item.result=finishGlitch?'tail':'after';await result.json();throw Error('lost ack')
      }
      return result
     }
    }""")
    press(pg,'start');wait(pg,'companion');poll(pg,"recBar.classList.contains('taking')")
    poll(pg,'receipts.some(x=>x.key==="0-1"&&x.tries===1)')
    pg.wait_for_timeout(420)
    pg.evaluate('finishGlitch=true')
    press(pg,'quickMark')
    expect(pg.locator('#quickMark')).to_contain_text('已标记')
    press(pg,'start');expect(pg.locator('#start')).to_be_enabled()
    okay(pg)
    entries=rows(s);assert len(entries)==1 and entries[0]['state']=='saved'
    record=inspect(s,entries[0])
    assert len(record['notes'])==1 and len(record['parts'])==1
    info=record['parts'][0];payload=s.diary.handle('recordRead',{'id':entries[0]['id'],'part':0})
    receipts=pg.evaluate('receipts')
    assert {'before','after','tail','ok'}=={h['result'] for h in receipts},receipts
    items={}
    for r in receipts:items.setdefault(r['key'],[]).append(r)
    assert len(items)==info['pieces']
    offset=0
    for j in range(info['pieces']):
        group=items[f'0-{j}'];first=group[0];end=offset+first['size']
        assert group[-1]['result']=='ok' and len(group)==(1 if first['result']=='ok' else 2)
        assert {x['hash'] for x in group}=={sha256(payload[offset:end]).hexdigest()}
        offset=end
    assert offset==len(payload)==info['bytes']
    print("PASS pre-delivery, committed reply and final reply loss, each stored once, valid WebM, one quick mark")
if __name__=='__main__':run(scenario)
