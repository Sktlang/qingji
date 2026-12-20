// The intervention is over before we ask about it. There is no default
// answer. Dismissal, timeout and interruption all leave the record open.
const answers=[
 ['helped','有预感，及时且有帮助','提醒前已有预感，来得及，也有帮助。后来没抽动也可以选。'],
 ['noticed','提醒才注意，及时有帮助','看到提醒才注意到，来得及，有帮助。不会据此认定事前有无预感。'],
 ['timely','有预感，帮助未定','提醒前已有预感，也来得及，但还说不清有没有帮助。'],
 ['noHelp','有预感，没帮助','提醒前已有预感，也来得及，但没有帮助。'],
 ['late','提醒晚了','提醒来得偏晚。'],
 ['noUrge','没预感，不需要','提醒前没有预感，也不需要这次提醒。经提醒才发现且觉得有帮助时，请选“提醒才注意”。'],
 ['bothered','被打扰了','这次提醒打扰了我。'],
 ['unsure','说不清','暂时说不清这次提醒的效果。']
];

// An unhidden element may still be on an inactive page, outside the
// viewport, or underneath a modal. Only count the displayed hint itself.
export function hintVisible(el){
 if(!el?.isConnected||el.hidden)return false;
 const d=el.ownerDocument,w=d.defaultView;
 if(!w||w.closed||d.hidden||d.visibilityState!=='visible')return false;
 if(el.checkVisibility&&!el.checkVisibility({opacityProperty:true,visibilityProperty:true,contentVisibilityAuto:true}))return false;
 const box=el.getBoundingClientRect();
 const x=box.left+box.width/2,y=box.top+box.height/2;
 if(!box.width||!box.height||x<0||y<0||x>=w.innerWidth||y>=w.innerHeight)return false;
 return el.contains(d.elementFromPoint(x,y))
}

// Both windows share one answer function. A detached or replaced button
// cannot accidentally answer the next prompt.
export function createPromptFeedback(mini,onError){
 const bars=new Map();
 let active=null,showTimer,hideTimer;
 function detach(d){
  bars.get(d)?.remove();bars.delete(d)
 }
 function clear(){
  active=null;clearTimeout(showTimer);clearTimeout(hideTimer);
  for(const d of bars.keys())detach(d)
 }
 function mount(d){
  if(!active?.ready||bars.has(d))return;
  const main=d===document,anchor=d.getElementById(main?'homePaper':'watch')||
   d.getElementById(main?'timingHint':'miniTiming');
  if(!anchor?.isConnected)return;
  const task=active;
  const bar=d.createElement('section');
  bar.id=main?'promptFeedback':'miniPromptFeedback';bar.className='promptFeedback';
  bar.setAttribute('aria-label','刚才的提醒有帮助吗？可以稍后回答');
  const head=d.createElement('div'),title=d.createElement('strong');
  head.className='promptQuestion';title.textContent='来得及吗？';
  function button(label,hint,value){
   const b=d.createElement('button');b.type='button';b.textContent=label;b.title=hint;
   if(value){b.dataset.answer=value;b.setAttribute('aria-description',hint)}
   b.onclick=async()=>{
    if(task!==active||bars.get(d)!==bar)return;
    clear();
    if(value)try{await task.answer(value)}catch{onError?.('未确认保存，可稍后在「提醒与预感」补记。')}
   };
   return b
  }
  const later=button('稍后补记','稍后可到「提醒与预感」补记。未反馈不会算作误报。');
  later.className='promptLater';
  const simple=button('及时帮我调整了','我来得及调整，而且确实有帮助。只记录帮助和调整，事前感受和后来是否抽动留空。','useful');
  head.append(title,simple,later);
  const choices=d.createElement('div');choices.className='promptAnswers';
  for(const [value,label,hint] of answers)choices.append(button(label,hint,value));
  bar.append(head,choices);anchor.after(bar);bars.set(d,bar)
 }
 function show(answer){
  clear();
  const task=active={answer,ready:false};
  showTimer=setTimeout(()=>{
   if(active!==task)return;
   task.ready=true;mount(document);
   const w=mini();if(w&&!w.closed)mount(w.document);
   function expire(){
    if(active!==task)return;
    if([...bars.values()].some(b=>b.matches(':focus-within,:active'))){
     hideTimer=setTimeout(expire,3000);return
    }
    clear()
   }
   hideTimer=setTimeout(expire,30000)
  },2400)
 }
 return {show,clear,attach:mount,detach}
}
