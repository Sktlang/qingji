// Offline miniatures. No profile, symptom data or network is used to choose a line.
import {extra} from './lines.mjs';
const original = {
 fun: [
  '白鹭为什么只用一条腿站着？\n因为两条都收起来，就坐水里了。',
  '小数点放假去了。\n回来发现自己身价涨了十倍。',
  '我问小猫会不会做高数。\n它点点头，把草稿纸推到了地上。降维了。',
  '路过一家钟表店，里面全是表。\n看来老板很有时间。',
  '小鱼上班迟到了。\n它说，今天路上全是水，游得有点堵。',
  '面包去跑步，跑着跑着觉得自己膨胀了。\n低头一看，原来是刚出炉。',
  '朋友问我最近在忙什么。\n我说在研究被窝的引力，目前还没能逃逸。',
  '两条平行线约好周末见面。\n它们想了想，决定改成视频通话。',
  '鸭子去修电脑，师傅问哪里有问题。\n鸭子说，你听，嘎、嘎、嘎。师傅说，换个键盘吧。',
  '小蜗牛搬家只用了三秒。\n它转了个身，家就朝南了。',
  '鱼群开会谁来记笔记？\n当然是墨鱼，它自己带墨。',
  '今天的闹钟格外体贴。\n我按了五次“再睡一会儿”，它一次都没反对。',
  '小云朵去理发，理发师问想剪什么样。\n它说，随便吹吹就好。',
  '一只蚊子落在数学书上。\n它大概也想找个适合下嘴的点。',
  '为什么湖面这么平静？\n因为风请了半天假，去放风筝了。',
  '早晨起床做的第一道选择题：\n再睡五分钟，还是再睡三百秒？',
  '小熊问面包，你怎么这么软？\n面包说，我揉过了好多次，已经想开了。',
  '我买了一本《如何克服拖延》。\n准备挑个好日子开始看。',
  '小猫坐在键盘上，把文件改名成了“kkkkk”。\n这是我们第一次联合署名。',
  '铅笔和橡皮一起去旅行。\n铅笔说，我来画路线。橡皮说，你放心走错。',
  '今天见到一朵长得像棉花糖的云。\n多看了两眼，发现是只正在变胖的羊。',
  '老师问，什么是绝对值？\n我说，买一赠十。老师说，这确实绝对值。',
  '太阳下班前，把湖水染成了橘子汽水。\n一条小鱼游过去，打了个泡泡嗝。',
  '听说深呼吸能闻到春天。\n我在宿舍试了试，闻到了隔壁的泡面。',
  '冰箱为什么半夜亮灯？\n因为它早就料到我会来。',
  '螃蟹去参加直线跑比赛。\n出发前，它默默把起跑线转了九十度。',
  '书签今天夸我有毅力。\n它说，这一页，咱们已经坚守三个星期了。',
  '问号照了照镜子，说今天要挺起腰板。\n于是它变成了感叹号！',
  '新买的杯子特别有礼貌。\n每次我一抬手，它就先碰我的嘴。',
  '树叶寄来的明信片只有一个字。\n我翻过来一看，果然是“秋”。',
  '我对着山谷喊，今天吃什么？\n山谷反问我三遍。看来它也没想好。',
  '小鱼说自己会隐身。\n它往水里一钻，还真把脚印都藏好了。',
  '橘子去应聘，面试官问有什么特长。\n它说，我很擅长把事情分成几瓣。',
  '一支铅笔讲了个冷笑话。\n全班都没笑，只有卷笔刀笑得直转。',
  '我问月亮能不能借点光。\n它说，你等一下，我也是跟太阳借的。',
  '今天和沙发谈好了。\n我负责躺平，它负责把我接住。'
 ],
 kind: [
  '允许自己慢一点。湖里的倒影，也要等水静下来才看得清。',
  '如果今天只做成了一件小事，就把那一件认认真真算进去。',
  '你可以很喜欢远方，也很享受路边这一小块树荫。',
  '一道题可以有好几种解法，今天也可以有好几种过法。',
  '今天有一件事值得庆祝。你又和这个世界见面了。',
  '有时候，勇敢是轻轻说一句，“我想请你帮个忙”。',
  '今天的你，也值得听见自己对朋友说过的那些好话。',
  '把一件难事分得再小一点，小到你愿意动手做第一步就好。',
  '窗边那束阳光，落在你身上时并没有先看成绩单。',
  '今天也给喜欢的事留个座位。哪怕它只坐五分钟。',
  '你不必把每一分钟都用好。有几分钟拿来发呆，刚刚好。',
  '风有时顺着吹，有时迎面吹。你可以趁它小一点再出发。',
  '走熟的路上，也许有一棵今天才开花的树。',
  '有些进步很安静，像冰面下慢慢流动的水。',
  '你可以一边觉得有点难，一边为已经走过的路感到骄傲。',
  '希望今天有人记得问你想吃什么。这个人也可以是你自己。',
  '一页草稿可以写得很乱，漂亮的答案常常从那里长出来。',
  '给今天的自己留一句好评。三个字也行，“辛苦了”。',
  '世界上有很多种好日子。睡得香、吃得好，也算一种。',
  '想停一会儿就停一会儿。白鹭在水边站着，也很好看。',
  '有些路是走过以后，才发现自己原来走得了。',
  '愿你今天遇到一件小事，开心得想立刻讲给谁听。',
  '把昨天留给昨天。今天这张纸，还有很多空白可以画。',
  '哪怕只弄懂了一个小问题，世界也比刚才清楚了一点。',
  '你可以中途改主意。风筝能飞起来，也靠不断调整方向。',
  '不想说话的时候，安安静静待一会儿也很好。',
  '今天看见了什么好看的颜色？偷偷把它收进口袋吧。',
  '试过以后才知道不合适，也是一条很有用的消息。',
  '花有花期，人有自己的步子。你可以照着自己的节奏走。',
  '在很忙的一天里，也可以认真享受一口热乎的饭。',
  '愿你能把今天那点小得意，放心地笑出来。',
  '有时候，一次好好休息就是今天最值得做的事。',
  '别忘了，已经做到的那些小事，曾经也是你盼着的事。',
  '你可以把“我得全部学会”换成“我先看懂这一行”。',
  '一颗小石子也能让整片湖光动起来。小小的念头值得一试。',
  '今晚可以安心合上这本书。明天再翻开，书签会替你记得。'
 ]
};

// Fixed ordering keeps the date's first line stable between launches, offline.
function mix(list){
 let seed=0x481c5;
 for(let i=list.length-1;i>0;i--){
  seed=(Math.imul(seed,1664525)+1013904223)>>>0;
  const j=seed%(i+1);[list[i],list[j]]=[list[j],list[i]]
 }
 return list
}
const captions={fun:'笑话',kind:'鼓励',poem:'诗词',wise:'名言'};
const kinds=Object.keys(captions);
export const cards=Object.fromEntries(kinds.map(k=>[k,mix([...(original[k]||[]),...extra[k]])]));
const wrap=(v,n)=>(v%n+n)%n;
// Spread the four decks in proportion to their size. Every item gets one day per cycle.
const schedule=kinds.flatMap(kind=>cards[kind].map((_,i)=>({kind,i,at:(i+.5)/cards[kind].length}))).sort((a,b)=>a.at-b.at);
export function firstCard(day){
 const n=serial(day),{kind,i}=schedule[wrap(n,schedule.length)];
 const index=Object.fromEntries(kinds.map(k=>[k,wrap(n,cards[k].length)]));
 index[kind]=i;
 return {kind,index}
}
export function dayKey(date=new Date()){
 return [date.getFullYear(),date.getMonth()+1,date.getDate()].map(v=>String(v).padStart(2,'0')).join('-')
}
export const dateOf=day=>new Date(day+'T12:00:00');
export const serial=day=>Math.floor(Date.parse(day+'T00:00:00Z')/86400000);
const choices=new Map();
// One shared choice per date. The mini window belongs to a different document.
const surfaces=new Map();
// Draw without replacement. When a deck rolls over, keep the previous
// punchline out of the first draw, not out of the whole new round.
export function shuffleBag(n,random=Math.random){
 let pool=[],last=-1;
 return ()=>{
  if(!pool.length){
   pool=Array.from({length:n},(_,i)=>i);
   for(let i=n-1;i>0;i--){
    const j=Math.floor(random()*(i+1));[pool[i],pool[j]]=[pool[j],pool[i]]
   }
   if(n>1&&pool.at(-1)===last)[pool[0],pool[n-1]]=[pool[n-1],pool[0]]
  }
  return last=pool.pop()
 }
}
const joke=shuffleBag(cards.fun.length);
const rates=[15,30,60,120,0];
let interval=30,timer;
try{const v=Number(sessionStorage.getItem('joke-rate')??30);if(rates.includes(v))interval=v}catch{}
function scheduleJoke(){
 clearTimeout(timer);
 const day=dayKey(),card=choices.get(day);
 if(!interval||card?.kind!=='fun'||![...surfaces.values()].includes(day))return;
 timer=setTimeout(()=>{
  if(day!==dayKey())return;
  const visible=[...surfaces].some(([el,date])=>date===day&&el.isConnected&&
   !el.ownerDocument.hidden&&el.getClientRects().length&&(!el.ownerDocument.querySelector('dialog[open]')||el.closest('dialog[open]')));
  if(visible){
   card.index.fun=joke();
   for(const [el,date] of surfaces)if(date===day)el.querySelector('.saying').textContent=cards.fun[card.index.fun]
  }
  scheduleJoke()
 },interval*1000)
}
export function unmountPaper(root){surfaces.delete(root)}
export function todayPaper(day=dayKey()){
 for(const root of surfaces.keys())if(root.id!=='lakePaper')paper(root,day);
}
export function paper(root,day){
 const doc=root.ownerDocument;
 surfaces.set(root,day);
 let card=choices.get(day);
 if(!card){
  card=firstCard(day);
  if(day===dayKey()){card.kind='fun';card.index.fun=joke()}
  choices.set(day,card)
  if(day===dayKey())scheduleJoke()
 }
 const list=cards[card.kind];
 const message=list[card.index[card.kind]];
 const text=doc.createElement('p');text.textContent=message;
 text.className='saying';text.setAttribute('aria-live',card.kind==='fun'&&interval?'off':'polite');
 if(card.kind==='poem'||card.kind==='wise'){
  const [line,source]=message.split('\n'),credit=doc.createElement('small');
  text.textContent=line;credit.textContent=source;text.append(credit)
 }
 const actions=doc.createElement('div');actions.className='paperButtons';
 actions.setAttribute('role','group');actions.setAttribute('aria-label','选择短句类型，或在同类中换一条');
 function button(label,title,act,key){
  const b=doc.createElement('button');b.type='button';b.textContent=label;b.title=title;
  if(key)b.setAttribute('aria-pressed',String(card.kind===key));
  b.onclick=()=>{
   act();
   for(const [other,key] of surfaces)if(key===day)paper(other,day);
   if(day===dayKey())scheduleJoke()
  };
  actions.append(b);
 }
 const next=()=>{card.index[card.kind]=card.kind==='fun'?joke():(card.index[card.kind]+1)%list.length};
 for(const k of kinds)button(captions[k],'看一条'+captions[k],()=>{if(card.kind===k)next();else card.kind=k},k);
 button('换一条','同一类再来一条',next);
 if(card.kind==='fun'&&day===dayKey()){
  const speed=doc.createElement('select');speed.className='jokeRate';
  speed.title='笑话自动随机轮换';speed.setAttribute('aria-label',speed.title);
  for(const n of rates){
   const o=doc.createElement('option');o.value=n;o.textContent=n?'随机 '+n+' 秒':'手动切换';speed.append(o)
  }
  speed.value=String(interval);
  speed.onchange=()=>{
   interval=Number(speed.value);
   try{sessionStorage.setItem('joke-rate',String(interval))}catch{}
   for(const [el,date] of surfaces)if(date===day){
    const other=el.querySelector('.jokeRate');if(other)other.value=String(interval);
    el.querySelector('.saying').setAttribute('aria-live',interval?'off':'polite')
   }
   scheduleJoke()
  };
  actions.append(speed)
 }
 const pos=Array.from(root.querySelectorAll('button')).indexOf(doc.activeElement);
 root.replaceChildren(text,actions);
 if(pos>=0)actions.children[pos]?.focus({preventScroll:true});
}
