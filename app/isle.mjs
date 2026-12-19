import {drawSkiff} from './cue-art.mjs';

// A pet lives in its own window. The PiP keeps waving even when the main
// document is minimized. Neither drawing surface enters the captured stream.
export function mountPet(deck,stage=null){
 const canvas=deck.querySelector('canvas'),doc=deck.ownerDocument,w=doc.defaultView;
 const still=w.matchMedia('(prefers-reduced-motion: reduce)');
 let timer,started=-Infinity,seen=true,closed=false;
 function draw(){
  w.clearTimeout(timer);
  const now=w.performance.now(),wave=now-started<1400;
  if(closed||!seen||doc.hidden||stage?.matches('.sample')||doc.querySelector('dialog[open]'))return;
  drawSkiff(canvas,still.matches?(wave?.45:.25):wave?(now-started)/1400:now%6100/6100,wave);
  if(wave||!still.matches)timer=w.setTimeout(draw,still.matches?1450:wave?42:110)
 }
 const watch=new w.MutationObserver(draw);
 if(stage)watch.observe(stage,{attributes:true,attributeFilter:['class']});
 for(const dialog of doc.querySelectorAll('dialog'))watch.observe(dialog,{attributes:true,attributeFilter:['open']});
 const visibility=new w.IntersectionObserver(([entry])=>{seen=entry.isIntersecting;draw()});
 visibility.observe(deck);
 doc.addEventListener('visibilitychange',draw);
 still.addEventListener('change',draw);
 deck.onclick=()=>{started=w.performance.now();draw()};
 draw();
 return ()=>{closed=true;w.clearTimeout(timer);watch.disconnect();visibility.disconnect();
  still.removeEventListener('change',draw);doc.removeEventListener('visibilitychange',draw);deck.onclick=null}
}
export function installSkiff(){
 const stage=document.getElementById('stage'),deck=document.getElementById('petDeck');
 const slot=document.getElementById('petSlot'),view=document.getElementById('stageView');
 function position(){
  const parent=stage.matches('.live:not(.quiet)')?slot:view;
  if(deck.parentElement!==parent)parent.prepend(deck)
 }
 new MutationObserver(position).observe(stage,{attributes:true,attributeFilter:['class']});
 position();mountPet(deck,stage)
}
