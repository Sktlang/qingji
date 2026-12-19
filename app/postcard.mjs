/* A local illustrated postcard. No external fonts, scripts or image requests. */
export const notes={
 orbit:['我在土星环上给你留了个靠窗的座位。','银河今天包邮，寄你一小罐星光。','月亮说，晚点到也行，它会等你。','拍了拍口袋，发现昨天的星星还亮着。','你的宇宙快递到了，请凭一个哈欠签收。','刚从火星回来，还是你这边的晚饭香。','路上遇到一只猫，它说地球值得再来。','收信人是你，邮戳是今晚的月亮。'],
 cloud:['飞机飞到云层上面，发现太阳一直在。','风替你请了半天假，快上纸飞机。','云朵今天暂停营业，集体去看海了。','让烦恼坐下一班，我们先出发。','借了天空一支蓝铅笔，画了条回家的路。','今天的彩虹多了一种颜色，是你挑的。','小鲸鱼捎来口信，说云海的浪刚刚好。','给你打包了半朵云，打开前记得摇匀。'],
 night:['末班电车多停了一站，专门让你看月亮。','城市把灯一盏盏点亮，像在等谁回家。','夜风有点凉，口袋里给你放了颗热栗子。','导航说，前方两百米有家好吃的面馆。','今晚的列车长是柴犬，终点站叫散步。','下过雨的马路，把整座城又画了一遍。','月亮没带零钱，我请它坐了一站车。','今晚车票背面，印着明天的好天气。'],
 forest:['松鼠把秋天存进树洞，给你留了把钥匙。','有只小鸟想和你合唱，跑调也算和声。','树荫下那块温热的石头，一直给你留着。','小熊刚做了果酱，路过时记得带面包。','萤火虫说，今晚的小路归它们照亮。','给你一片叶子，翻过来是夏天。','山谷收到了你的问好，正在排练回音。','听见没，整片森林刚刚跟你打了个招呼。']
};
const palettes={
 orbit:['#08173b','#293673','#fa8462','#ffdd85','#485398','#172454','#081735'],
 cloud:['#14679f','#32a9c9','#fee1a9','#fff6c5','#a1dfdd','#458fba','#184873'],
 night:['#1a1445','#542d84','#f7677e','#ffc879','#563373','#2a215d','#100f35'],
 forest:['#0a3438','#157164','#ffd88a','#fff1b9','#399273','#185b4f','#073631']
};
export function randomIndex(bound){
 if(!Number.isInteger(bound)||bound<1||bound>10000)throw RangeError('bound');
 const x=new Uint32Array(1),limit=2**32-(2**32%bound);
 do{crypto.getRandomValues(x)}while(x[0]>=limit);
 return x[0]%bound
}
export function drawRefs(rows,old=[],rand=randomIndex){
 const copy=rows.slice();
 for(let i=0;i<Math.min(3,copy.length);i++){
  const j=i+rand(copy.length-i);[copy[i],copy[j]]=[copy[j],copy[i]]
 }
 const refs=copy.slice(0,3);
 if(copy.length>3&&refs.every(x=>old.includes(x.id)))refs[rand(3)]=copy[3+rand(copy.length-3)];
 else if(refs.length>1&&refs.every((r,i)=>r.id===old[i]))refs.push(refs.shift());
 return refs.map(x=>x.id)
}
export async function loadPicture(src){
 if(!/^data:image\/(png|jpeg);base64,/.test(src))throw Error('只接受本机图片。');
 const img=new Image();img.src=src;
 try{await img.decode()}catch{throw Error('这张图片无法显示，请选另一张。')}
 return img
}
function generator(seed){
 let state=seed|0;
 return ()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296}
}
function scene(c,key,seed,hasPhotos){
 const [sky,mid,edge,sun,haze,hill,dark]=palettes[key],rnd=generator(seed);
 const tau=2*Math.PI;
 const disk=(x,y,r,fill)=>{c.fillStyle=fill;c.beginPath();c.arc(x,y,r,0,tau);c.fill()};
 function curve(d,fill,stroke,width=1){
  const p=new Path2D(d);
  if(fill){c.fillStyle=fill;c.fill(p)}if(stroke){c.strokeStyle=stroke;c.lineWidth=width;c.stroke(p)}
 }
 const grad=c.createLinearGradient(0,0,0,1024);
 grad.addColorStop(0,sky);grad.addColorStop(.55,mid);grad.addColorStop(.84,edge);grad.addColorStop(1,sun);
 c.fillStyle=grad;c.fillRect(0,0,1100,1100);
 for(let i=0;i<240;i++){
  const x=rnd()*1100,y=rnd()*790,r=.5+2.5*rnd();
  disk(x,y,r,i%3?sun+'a0':'#ffffffef');
  if(i%16===0){
   curve('M'+(x-10)+' '+y+'q10 -1 10 -15q1 14 10 15q-9 1 -10 15q0 -14 -10 -15','#fff1bb')
  }
 }
 const px=hasPhotos?791:722,py=hasPhotos?227:353,pr=hasPhotos?135:198;
 const halo=c.createRadialGradient(px,py,pr*.7,px,py,pr*2.4);
 halo.addColorStop(0,sun+'60');halo.addColorStop(1,sun+'00');disk(px,py,pr*2.4,halo);
 const light=c.createLinearGradient(0,py-pr,0,py+pr);
 light.addColorStop(0,'#fff9da');light.addColorStop(1,key==='orbit'?'#ff8d61':sun);
 disk(px,py,pr,light);
 if(key==='orbit'){
  c.save();c.translate(px,py);c.rotate(-.36);c.scale(1,.19);
  for(let i=0;i<4;i++){
   c.strokeStyle=i===1?'#ffb487':'#ffe6aa';c.lineWidth=i===1?22:4;
   c.beginPath();c.arc(0,0,pr*(1.5+i*.15),-0.86,Math.PI+0.86);c.stroke()
  }c.restore();
  for(let i=0;i<5;i++){
   const x=rnd()*500+130,y=80+rnd()*480;
   curve('M'+x+' '+y+'l135 -66l-130 71Z',i%2?'#fff3c8':'#86e6ea')
  }
  disk(167,259,45,'#7489c8');disk(152,243,35,'#9aaedf')
 }
 if(key==='cloud'){
  for(let band=0;band<3;band++){
   const col=['#fce2c3','#ffefd9','#fdf9e4'][band],y=540+band*95;
   for(let i=0;i<16;i++)disk(78*i,y+rnd()*100,100+rnd()*64,col);
   c.fillStyle=col;c.fillRect(0,y+60,1100,280)
  }
  c.save();c.translate(126,hasPhotos?208:330);c.rotate(-.17);c.scale(.9,.9);
  curve('M0 41 Q70 104 225 45 Q374 -8 426 -95 Q380 35 475 73 Q346 102 236 87 Q80 166 0 41','#c3eeed');
  curve('M0 41 Q70 -26 190 28 Q330 76 392 -14 Q316 134 143 99 Q24 80 0 41','#fffbea');
  disk(73,44,5,sky);c.restore()
 }
 if(key==='night'){
  for(let j=0;j<3;j++)for(let x=-25;x<1140;){
   const w=54+rnd()*116,h=85+rnd()*290+(j===0?150:0),y=910-h+j*35;
   c.fillStyle=[haze,hill,dark][j];c.fillRect(x,y,w,1100-y);
   if(rnd()>.55){c.fillRect(x+w*.3,y-32,w*.4,33);c.fillRect(x+w*.65,y-110,4,116);disk(x+w*.65,y-110,5,'#fff4a4')}
   for(let a=x+12;a<x+w-13;a+=21)for(let b=y+16;b<933;b+=24){
    if(rnd()>.44){c.fillStyle=rnd()>.3?'#ffd982':'#83eff3';c.fillRect(a,b,7+rnd()*5,8)}
   }x+=w+10
  }
  curve('M-30 850 Q350 942 1150 621',null,'#9ae9e8',13);
  curve('M-30 872 Q350 964 1150 643',null,'#faabc7',5)
 }else{
  for(let k=0;k<3;k++){
   c.beginPath();c.moveTo(-10,1100);
   for(let x=-10;x<=1120;x+=5){
    const y=760+93*k+91*Math.sin((x/245)+1.61*k)+30*Math.cos(x/73+k);
    c.lineTo(x,y+rnd()*6);
   }
   c.lineTo(1120,1120);c.closePath();c.fillStyle=[haze,hill,dark][k];c.fill()
  }
 }
 if(key==='forest'){
  for(let i=0;i<60;i++){
   const x=i%2?rnd()*160:1100-rnd()*160,y=rnd()*1040;
   c.save();c.translate(x,y);c.rotate(i%2?rnd()*.6:-2.6-rnd()*.6);
   curve('M0 0Q87 -85 158 -44Q115 33 0 0',i%3?dark:hill);
   curve('M0 0L138 -40',null,haze,2);c.restore()
  }
  for(let i=0;i<40;i++){const x=rnd()*1100,y=400+rnd()*650;disk(x,y,14,'#fdde7835');disk(x,y,4,'#ffed89')}
 }
 function rounded(x,y,w,h,r,fill){
  c.beginPath();c.roundRect(x,y,w,h,r);c.fillStyle=fill;c.fill()
 }
 function traveler(x,y,scale=1,angle=0){
  c.save();c.translate(x,y);c.rotate(angle);c.scale(scale,scale);c.lineCap='round';
  curve('M-18 48L-26 128L-11 129M20 48L37 126L53 126',null,'#163151',22);
  curve('M-30 116L-32 137L-2 137Q1 125 -16 123L-16 116ZM27 115L31 134L65 134Q64 122 49 121L47 113Z','#ffe2a9');
  rounded(-58,2,49,68,13,'#964445');rounded(-57,10,34,34,7,'#e75c3d');
  curve('M-35 2Q-15 -25 24 -12L55 81Q17 97 -54 78Z','#f6a149');
  curve('M-35 4L-54 78Q-20 90 2 87Z','#d56a39');
  curve('M-25 4Q-112 20 -166 -26Q-220 -52 -245 -14Q-191 -29 -145 9Q-98 38 -26 25','#f3573d');
  curve('M-30 20L-65 54L-89 45',null,'#ffbc60',20);disk(-90,42,13,'#fff0cf');
  curve('M22 3L81 -37L99 -90',null,'#ffc05b',19);disk(99,-97,15,'#faf4d6');
  disk(-2,-43,54,'#faedc7');disk(8,-48,41,'#143e59');disk(23,-62,12,'#67c6ce');
  curve('M-18 -70 Q-4 -87 20 -78',null,'#d4ffef',4);
  disk(-48,-37,13,'#ff8044');disk(-48,-37,6,'#ffdc9b');
  curve('M-37 -5Q-13 8 27 0',null,'#f05440',13);
  c.restore()
 }
 if(!hasPhotos&&key==='orbit'){
  curve('M0 1015Q251 887 517 951Q718 997 1100 1043V1100H0Z','#0e203e');
  curve('M62 992Q287 894 546 960Q275 907 62 992','#364676');
  traveler(429,799,1.16);
  // A tiny parcel accompanying its courier.
  c.save();c.translate(584,624);c.rotate(.19);
  curve('M-57 -29L0 -60L55 -33L2 -2Z','#ffedbf');
  curve('M-57 -29L2 -2V58L-57 31Z','#df7142');
  curve('M2 -2L55 -33V29L2 58Z','#ffae59');
  curve('M-30 -43L26 -17L26 44M-29 44V-15L29 -46',null,'#fff2bc',11);
  c.restore();
  for(let i=0;i<7;i++)disk(619+16*i,559-11*i,6-i*.6,'#fff8d2');
  disk(762,948,61,'#ffddaa');disk(762,947,56,'#263451');
  curve('M717 954L723 912L747 930Q766 924 778 931L801 912L806 959Q803 999 761 997Q720 996 717 954','#fdab5c');
  disk(742,958,5,dark);disk(781,958,5,dark);disk(762,971,15,'#fff2d1');disk(761,966,4,dark);
  curve('M708 934Q726 890 772 895',null,'#fffbe2',6)
 }
 if(!hasPhotos&&key==='cloud'){
  // Origami wings at different depths, with thin slipstreams.
  curve('M-12 887Q270 823 548 721M24 921Q251 875 430 795M138 944Q267 913 380 869',null,'#fff8df',4);
  curve('M145 740L993 542L499 794L333 734Z','#fffef5');
  curve('M333 734L368 902L993 542Z','#85c9d3');
  traveler(522,615,.85,-.18);
  curve('M368 902L544 812L993 542L416 767Z','#177997');
  curve('M414 765L993 542L707 888Z','#fffae9');
  curve('M417 765L708 888L742 846Z','#f7ca80');
  curve('M608 750L769 688L695 775Z','#f59460')
 }
 if(!hasPhotos&&key==='forest'){
  curve('M185 1110Q131 881 259 769Q268 533 455 490Q646 409 822 597Q883 657 877 784Q1004 838 958 1110Z','#124b47');
  curve('M182 1099Q123 840 292 765Q286 559 467 496Q684 432 822 628Q858 698 833 806Q970 825 947 1020Q885 889 702 901Q574 992 398 901Q251 914 182 1099Z','#2d8061');
  for(let j=0;j<2;j++)for(let i=0;i<31;i++){
   const a=i/30*Math.PI;
   disk(562+250*Math.cos(a),730-(205-j*27)*Math.sin(a)+rnd()*18,30+rnd()*39,j?'#378763':'#98b959')
  }
  curve('M318 740Q362 604 535 645Q757 535 809 722Q843 902 612 929Q351 963 318 740Z','#abd28d');
  curve('M384 765Q411 728 451 752M644 733Q676 704 714 722M518 808Q575 852 620 790',null,'#133732',13);
  disk(407,809,23,'#f7ae68');disk(709,773,23,'#f7ae68');
  for(let i=0;i<24;i++){
   const x=320+rnd()*494,y=509+rnd()*79;
   disk(x,y,5+rnd()*6,i%2?'#fbb455':'#d5ed86')
  }
  traveler(509,388,.72,-.1);
  curve('M625 454Q612 355 729 327Q746 419 625 454','#6caf4a');
  curve('M622 495Q614 421 704 355',null,'#337d4f',7);
  for(let j=0;j<20;j++){
   const x=rnd()*1050,y=780+rnd()*300;disk(x,y,20,'#ffed8124');disk(x,y,6,'#fff1b1')
  }
 }
 if(!hasPhotos&&key==='night'){
  c.save();c.translate(558,724);c.rotate(-.19);
  const strip=c.createLinearGradient(-333,0,223,0);
  strip.addColorStop(0,'#7c4089');strip.addColorStop(1,'#f77766');
  curve('M-332 69L-337 -52Q-338 -111 -278 -117L171 -134L173 90L-276 114Q-333 117 -332 69Z',strip);
  curve('M-309 95L184 67',null,'#ffdf88',9);
  curve('M-116 -123L-185 -179L-92 -214L-41 -137',null,'#c0ceee',9);
  for(let j=0;j<6;j++){
   const x=-302+j*61;
   rounded(x,-69,43,94,9,'#301f55');rounded(x+4,-63,34,66,4,j%3?'#ffd88e':'#fda675');
   disk(x+20,-13,11,'#71416a');rounded(x+6,-3,29,24,8,'#71416a')
  }
  rounded(59,-155,260,246,67,'#ffe3a8');rounded(67,-142,244,219,57,'#ff8664');
  rounded(88,-130,201,147,49,'#171443');rounded(103,-115,169,117,40,'#1e3c67');
  disk(184,-58,52,'#fff1d9');disk(194,-60,39,'#21275c');disk(208,-74,10,'#76ddd5');
  rounded(102,-5,170,18,9,'#ffe3a8');
  for(const x of [113,264]){disk(x,43,25,'#ffe54849');disk(x,43,14,'#fffaac')}
  rounded(143,34,91,18,8,'#79385c');
  c.restore();
  curve('M-6 992Q403 1108 1111 817',null,'#261046',52);
  curve('M-6 969Q403 1085 1111 794',null,'#ff7d86',9);
  for(let i=0;i<4;i++){
   const x=927+53*i;disk(x,704-i*17,15,'#fff1bb25');disk(x,704-i*17,5,'#fffaab')
  }
 }
 for(let i=0;i<13000;i++){
  c.fillStyle=i%2?'#ffffff13':'#00152612';
  c.fillRect(1100*rnd(),1100*rnd(),2,2)
 }
}
function fit(c,img,x,y,w,h,contain=false){
 const iw=img.naturalWidth,ih=img.naturalHeight,s=(contain?Math.min:Math.max)(w/iw,h/ih);
 c.save();c.beginPath();c.rect(x,y,w,h);c.clip();c.drawImage(img,x+(w-iw*s)/2,y+(h-ih*s)/2,iw*s,ih*s);c.restore()
}
function printShots(c,images){
 const slots=images.length===1?[[535,570,620,-.095]]:
  images.length===2?[[351,468,490,-.12],[762,716,483,.105]]:
  [[330,374,486,-.10],[807,588,414,.12],[395,832,393,.088]];
 for(const [i,img] of images.entries()){
  const [x,y,w,r]=slots[i],h=w*img.naturalHeight/img.naturalWidth;
  const height=Math.min(h,w*.85),width=Math.min(w,height*img.naturalWidth/img.naturalHeight);
  c.save();c.translate(x,y);c.rotate(r);
  c.shadowColor='#091b3759';c.shadowOffsetY=15;c.shadowBlur=26;c.fillStyle='#fff8e5';
  c.fillRect(-width/2-14,-height/2-14,width+28,height+68);
  c.shadowColor='transparent';
  fit(c,img,-width/2,-height/2,width,height,true);
  c.fillStyle='#b84c34';c.font='600 23px Georgia';c.fillText('Nº 0'+(i+1),-width/2,height/2+34);
  c.fillStyle='#ffca69eb';c.fillRect(-66,-height/2-29,132,44);
  c.restore()
 }
}
export function paintCard(canvas,{day,theme,title,line,images=[],art=null,salt=0}){
 const c=canvas.getContext('2d',{alpha:false}),seed=Number(day.replaceAll('-',''))+salt;
 c.save();c.fillStyle='#fff9ea';c.fillRect(0,0,1200,1500);
 c.save();c.translate(50,50);c.beginPath();c.roundRect(0,0,1100,1100,18);c.clip();
 if(art){c.fillStyle=palettes[theme][0];c.fillRect(0,0,1100,1100);fit(c,art,0,0,1100,1100,true)}
 else{scene(c,theme,seed,images.length>0);if(images.length)printShots(c,images)}
 c.restore();
 const ink='#163d3d';
 c.fillStyle=ink;c.font='bold 33px "Microsoft YaHei", sans-serif';
 c.fillText('✦  '+title,68,1222);
 c.fillStyle='#4d716a';c.font='bold 29px Georgia';c.fillText(day.replaceAll('-','  /  '),390,1222);
 c.strokeStyle='#b8c6b6';c.lineWidth=2;c.setLineDash([5,8]);c.beginPath();c.moveTo(67,1253);c.lineTo(921,1253);c.stroke();c.setLineDash([]);
 c.fillStyle=ink;
 const letters=Array.from(line.replace(/\s+/gu,' ').trim());
 let lines=[],size=49;
 for(;size>=36;size--){
  c.font=size+'px "STKaiti","KaiTi","Microsoft YaHei", sans-serif';lines=[''];
  for(const ch of letters){
   if(c.measureText(lines.at(-1)+ch).width>850&&!/^[。！？，、…」”]$/u.test(ch))lines.push('');
   lines[lines.length-1]+=ch
  }
  if(lines.length<=2&&lines.every(s=>c.measureText(s).width<=898))break
 }
 lines.forEach((s,i)=>c.fillText(s,66,(lines.length===1?1375:1346)+i*70,890));
 c.save();c.translate(1046,1347);c.rotate(-.15);
 const stamp=theme==='night'?'#8c4174':'#ad472e';c.strokeStyle=stamp;c.lineWidth=3;
 for(const radius of [88,96]){c.beginPath();c.arc(0,0,radius,0,2*Math.PI);c.stroke()}
 c.fillStyle=stamp;c.textAlign='center';c.font='bold 26px "Microsoft YaHei"';c.fillText('今日奇遇',0,12);
 c.font='26px Georgia';c.fillText('✦',0,-32);c.font='bold 19px Georgia';c.fillText('AIR MAIL',0,54);
 c.restore();c.restore()
}
