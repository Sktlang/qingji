// Original lake illustrations. Normalised time lets the app, PiP and the
// transparent Windows companion share the same poses without live capture.
export const cueStyles={fox:'星汐挥爪',heron:'白鹭点水',kitten:'小猫探头',ring:'柔光圆环'};
export const cueDuration=1680;
const TAU=Math.PI*2, clamp=x=>Math.min(1,Math.max(0,x));
function ease(x){x=clamp(x);return x*x*(3-2*x)}
const crest=(t,a,b,c)=>ease((t-a)/(b-a))*(1-ease((t-b)/(c-b)));
function paint(c){
 const oval=(x,y,rx,ry,color,width=0,tilt=0)=>{
  c.beginPath();c.ellipse(x,y,rx,ry,tilt,0,TAU);
  if(width){c.strokeStyle=color;c.lineWidth=width;c.stroke()}else{c.fillStyle=color;c.fill()}
 };
 const path=(data,color,width=0)=>{
  const p=new Path2D(data);
  if(width){c.strokeStyle=color;c.lineWidth=width;c.stroke(p)}
  else{c.fillStyle=color;c.fill(p)}
 };
 const gradient=(y,a,b)=>{const grad=c.createLinearGradient(0,16,0,y);grad.addColorStop(0,a);grad.addColorStop(1,b);return grad};
 const star=(x,y,size,color)=>{
  c.save();c.translate(x,y);c.scale(size,size);
  path('M0 -1 Q.05 -.1 .76 0 Q.05 .1 0 1 Q-.05 .1 -.76 0 Q-.05 -.1 0 -1',color);
  c.restore()
 };
 return {oval,path,gradient,star}
}
function medallion(c,p,t){
 const {oval,path,gradient}=p;
 c.save();
 c.shadowBlur=9;c.shadowColor='#002e3950';c.shadowOffsetY=3;
 oval(100,76,61,61,'#fcffed');c.restore();
 oval(100,76,58.7,58.7,gradient(140,'#327f79','#043e43'));
 c.save();
 c.beginPath();c.arc(100,76,58.4,0,TAU);c.clip();
 oval(122,51,18.5,18.5,'#ffcf81');
 path('M38 72 Q57 57 74 69 T124 73 Q137 62 164 65 L164 114 H38Z','#57978b');
 path('M37 71 Q60 78 83 85 Q126 92 164 70 L164 112H37Z','#31746d');
 path('M39 91H161V141H39Z',gradient(137,'#83c4b3','#105955'));
 path('M42 92 H158 M61 98 H79 M120 119 H150 M101 126 H112','#fffad56b',1.4);
 c.translate(-8+13*t,0);
 path('M117 51 H158 M126 47 H141 M60 60 H76','#fffae694',1.6);
 c.restore()
}
function egret(c,p,t){
 const {oval,path,star}=p;
 const dip=crest(t,.14,.48,.86),rise=Math.sin(Math.PI*t);
 for(const start of [.18,.38]){
  const a=clamp((t-start)/.64);
  if(a>0&&a<1){
   c.save();c.globalAlpha*=Math.sin(Math.PI*a)**.6;
   oval(98,107,18+61*a,3+10*a,'#fcffe8',1.9-a*.7);
   oval(98,107,16+52*a,1+8*a,'#b2f9e6',1.2-a*.55);c.restore()
  }
 }
 oval(97,106,22,3.4,'#043e4360');
 oval(97,106,27,4.7,'#b5f1dd',1.2);
 c.save();c.translate(0,-4+4*dip);
 path('M87 86 L85 97 L88 '+(110-dip*4)+' h4 M99 86 L99 '+(109-dip*4)+' h5','#153e41',2.8);
 // Far wing and primary feathers rotate around the shoulder.
 c.save();c.translate(99,83);c.rotate(-.32+.97*rise);
 path('M0 0 Q-6 -20 -35 -26 Q-37 -22 -29 -16 L-34 -16 Q-29 1 -6 3Z','#c2e4da');c.restore();
 path('M65 90 Q81 71 98 77 C112 81 111 72 108 65 C101 50 106 40 116 40 L119 47 C108 50 116 62 119 70 C123 89 105 94 92 93 Q78 93 65 90','#fffef1');
 c.save();c.translate(116,44);c.rotate(-.06+.39*dip);
 path('M-1 -4 Q-14 -8 -21 1 Q-10 -3 0 1','#fffff7');
 oval(1,0,9.1,6.3,'#fffef1');path('M8 -1 L33 4 L8 3Z','#e79435');
 oval(5,-1,1.9,1.9,'#143d39');c.restore();
 c.save();c.translate(96,83);c.rotate(-.44+1.21*rise);
 path('M4 1 Q-9 -19 -41 -15 Q-37 -8 -28 -7 L-38 -6 Q-32 0 -22 1 L-32 3 Q-24 10 -5 7 Q4 7 4 1','#fffef6');
 path('M-31 -10 Q-16 -1 -7 0 M-26 -3 Q-16 4 -7 4','#c4e5de',1.6);c.restore();
 c.restore();
 star(66,49,5.5+2.4*rise,'#ffea9a');star(76,41,3,'#fff8e1');
 star(151,88,5.6*crest(t,.3,.54,.86),'#ffe9a9')
}
function kitten(c,p,t){
 const {oval,path,star,gradient}=p,up=ease(t/.31)-ease((t-.76)/.24);
 const blink=crest(t,.44,.50,.56),wave=Math.sin(clamp((t-.22)/.57)*TAU*1.6);
 c.save();c.beginPath();c.arc(100,76,58,0,TAU);c.clip();
 c.translate(0,48*(1-up));
 c.translate(96,76);c.rotate(-.095+.13*Math.sin(TAU*t));c.translate(-96,-76);
 const ink='#673e2b',cream='#fff8df',ginger=gradient(96,'#ffe09f','#ef984d');
 oval(95,116,31,36,'#e48b4b');
 const head='M60 66 Q55 42 61 37 Q65 33 83 48 Q96 45 107 48 Q127 32 130 37 Q135 41 131 65 C147 90 126 104 96 104 C68 104 46 93 60 66Z';
 path(head,cream,4.2);path(head,ginger);
 path('M64 57 L64 43 Q71 46 76 52Z M114 52 Q121 45 127 43 L126 57Z','#ed8e73');
 path('M85 48 l3 9 q2 4 3 -10 M95 47 l2 12 q3 5 4 -12 M104 48 l2 8 q3 4 4 -7','#cc7037');
 path('M56 74 L67 76 Q68 79 56 79 M56 83 L67 83 Q66 86 57 88 M135 75 L124 77 Q122 79 135 80 M135 83 L123 84 L133 88','#da7945');
 path('M95 65 Q103 81 111 82 C135 84 122 101 96 103 C70 103 55 86 77 83 Q89 81 95 65',cream);
 for(const x of [78,112]){
  if(blink<.88){
   oval(x,72,4.4,5.9*(1-blink),ink);
   oval(x-1,70,1.6,1.65*(1-blink),'white')
  }else path('M'+(x-4)+' 73 q4 -4 8 0',ink,2);
  oval(x+(x>95?6:-6),81,5.5,2.4,'#f2826e')
 }
 path('M91 80 Q95 78 99 80 L95 84Z','#a55042');
 path('M95 84 q-3 6 -7 1 M95 84 q3 6 7 1',ink,1.7);
 path('M67 86 L48 83 M67 90 L51 93 M121 86 l18 -3 M122 90 l17 3','#fffce5',1.35);
 c.restore();
 path('M47 103 Q98 98 153 103 Q138 135 100 135 Q63 134 47 103','#19756b');
 path('M47 103 Q98 98 153 103','#9fe6ce',2.3);
 c.save();c.translate(0,10*(1-up));
 oval(76,104,12,8.7,cream);
 path('M72 107 v4 M78 107 v5','#d19b69',1.4);
 c.translate(121,106);c.rotate(.5+.31*wave);
 path('M-11 0 L-12 -14 A12 12 0 0 1 12 -14 L11 0 Q0 10 -11 0',cream);
 oval(0,-10,5.9,4.9,'#ed9c88');for(const x of [-6,0,6])oval(x,-18+Math.abs(x)*.31,2.1,2.6,'#ed9c88');
 c.restore();
 star(152,58,4+4*up,'#fff3a6');star(150,44,3*up,'#ffe7a2');
 star(55,54,4*up,'#fffce9')
}
function ring(c,p,t){
 const {oval}=p;
 const r=27+13*Math.sin(Math.PI*t),shade=c.createLinearGradient(62,40,145,119);
 shade.addColorStop(0,'#24beaa');shade.addColorStop(.57,'#006962');shade.addColorStop(1,'#56bca3');
 c.save();c.shadowColor='#023b4236';c.shadowBlur=8;
 oval(100,76,r,r,'#fffeee',9);c.restore();
 oval(100,76,r,r,shade,5.8);
 oval(100,76,r-7,r-7,'#edfff5ba',1.5);
 oval(100,76,r+7+6*t,r+7+6*t,'#52d5bf9c',1.65);
 c.save();c.translate(100,76);c.rotate(-Math.PI*1.15+.94*Math.PI*ease(t));
 oval(r,0,5.9,5.9,'#fffbe5');oval(r,0,4.1,4.1,'#f4ad4b');
 c.restore()
}
// 星汐 • a little fox on a crescent skiff. Same rig for the quiet lake,
// live preview and the native transparent notification. All movement is local.
function fox(c,p,t,idle=false){
 const {oval,path,star,gradient}=p,shine='#ffe69a',ink='#193852';
 const beat=idle?Math.sin(t*TAU):Math.sin(Math.PI*t);
 const hello=idle?0:crest(t,.04,.3,.89);
 const swish=idle?Math.cos(t*TAU):Math.sin(t*TAU*2);
 const blink=idle?crest(t,.65,.674,.699):crest(t,.65,.692,.735);
 const fur=gradient(127,'#fffdf3','#b6e7ed'),coat=gradient(100,'#fffcf4','#ddf5ed');
 c.save();
 c.translate(100,90);c.rotate(.029*swish);c.translate(-100,-90+(idle?1.2:3)*beat);
 // A milky comet tail with a blue underside
 c.save();c.translate(123,109);c.rotate(.16*swish-.04);c.translate(-123,-109);
 path('M113 111 C133 80 158 95 161 55 C177 94 154 124 115 115Z','#448eae');
 path('M114 111 C151 107 147 84 161 55 Q162 62 171 66 L169 55 Q180 78 169 94 C157 115 140 120 114 115Z',fur);
 path('M150 88 Q168 94 173 76 Q166 108 134 111 Q152 107 154 98 L146 100Z','#80c8dc');
 path('M162 66 Q165 76 158 83 Q170 78 168 67 Q161 73 162 66Z','#fff');
 c.restore();
 // Body, little feet, silk scarf
 path('M74 113 Q67 94 81 76 Q97 67 116 80 Q140 94 124 115 Q93 128 74 113Z',fur);
 oval(99,108,18,13,'#fffdf4');
 path('M120 83 Q136 72 151 80 Q143 81 141 85 L148 89 Q136 95 119 88Z','#169894');
 path('M116 84 Q132 81 137 97 L127 93 L127 101 Q118 96 116 84Z','#0d716f');
 oval(88,114,10,6,'#fffef2');oval(112,114,10,6,'#fffef2');
 oval(99,83,26,10,'#147588');
 path('M76 80 Q105 91 124 79 Q114 95 85 91Z','#21b8aa');
 // Head pitch and ear flick
 c.save();c.translate(100,69);c.rotate(-.125*hello+.025*swish);c.translate(-100,-69-3*hello);
 for(const side of [1,-1]){
  c.save();c.translate(100,0);c.scale(side,1);
  c.translate(24,48);c.rotate((.14*swish-.1*hello)*side);c.translate(-24,-48);
  path('M9 40 Q21 22 37 15 Q42 16 40 32 Q40 50 33 61Z',coat);
  path('M16 40 Q24 27 35 22 Q36 39 31 46 L27 40 L23 44Z','#f2aa96');
  path('M20 41 Q27 33 34 27 Q33 40 31 45 L27 40 L23 44Z','#ffd3b9');
  c.restore()
 }
 path('M65 54 C65 24 132 24 135 54 Q136 62 143 64 L137 67 L140 70 Q121 90 100 87 Q75 89 60 70 L64 67 L57 64 Q64 62 65 54Z',coat);
 path('M94 35 Q91 31 89 30 Q96 28 100 31 Q103 26 108 26 L106 31 Q116 31 119 36 L105 42Z','#fffdf3');
 path('M62 63 Q68 53 87 63 Q99 71 100 66 Q122 54 138 63 L137 67 L140 70 Q122 86 100 86 Q76 86 61 70 L65 67Z','#fffef7');
 for(const x of [83,117]){
  const side=x<100?-1:1;
  oval(x+side*6,68,6.3,2.9,'#ffb29a9c');
  if(blink>.78)path('M'+(x-4.3)+' 60 q4 -4 8.6 0',ink,2);
  else{
   c.save();c.translate(x,59);c.scale(1,1-.96*blink);
   oval(0,0,4.3,5.7,ink);oval(.5,2,2.8,2.6,'#297c8c');
   oval(-1,-2,1.7,1.9,'white');oval(1.5,1.3,.88,.88,'#fffad3');c.restore()
  }
  path('M'+(x-3.5)+' 49 q3 -2 7 -.3','#77aab2',1.4)
 }
 path('M96 65 Q100 63 104 65 Q104 68 100 69 Q96 68 96 65',ink);
 path('M100 69 Q98 75 94 71 M100 69 Q102 75 106 71',ink,1.55);
 star(100,47,5.3,'#ebac51');star(100,46,2,'#ffefb2');
 c.restore();
 oval(100,94,5,5.2,'#c88835');oval(100,93,4.3,4.3,shine);star(100,93,3,'#bd7728');
 oval(119,101,7,10,'#fffdf2',0,-.27);
 // Wave from the shoulder, show the paw pad
 c.save();c.translate(81,96);c.rotate(.45+hello*(1.92+swish*.44));
 oval(0,5,7,11,'#cdebed');oval(0,10,8.3,8.3,'#fffef4');
 if(hello>.14){
  oval(0,9,3.7,2.9,'#f4ac9b');for(const a of [-1,0,1])oval(a*4,14-Math.abs(a),1.35,1.6,'#f4ac9b')
 }
 c.restore();
 // Crescent skiff, gold rail and cold reflected light
 path('M34 79 C49 122 143 136 165 84 C166 140 58 161 34 79Z',gradient(138,'#eefebd','#eaa14a'));
 path('M34 79 C51 123 144 135 165 84 C144 121 62 118 34 79Z','#fff6d2');
 path('M54 112 Q104 151 150 112 Q104 154 54 112Z','#ffd88b');
 star(38,83,5,shine);star(163,88,4,shine);star(97,124,6,'#fffce4');
 c.restore();
 for(const [x,y,s,offset] of [[47,44,7,.1],[151,33,5,.67],[55,22,3,.32],[139,102,4,.7],[34,62,3,.11]]){
  const pulse=.83+.23*Math.cos((t+offset)*TAU);
  star(x+beat*2,y+swish*1.4,s*pulse,shine);
  if(!idle&&hello>.1)star(x-7,y-5*beat,s*.37*hello,'white')
 }
}
export function drawSkiff(canvas,progress,hello=false){
 const c=canvas.getContext('2d');
 c.clearRect(0,0,canvas.width,canvas.height);c.save();
 c.scale(canvas.width/200,canvas.height/152);c.lineJoin='round';c.lineCap='round';
 fox(c,paint(c),progress,!hello);c.restore()
}

export function drawCue(canvas,name,progress,still=false){
 const c=canvas.getContext('2d'),t=still?.42:clamp(progress);
 c.clearRect(0,0,canvas.width,canvas.height);
 c.save();c.scale(canvas.width/200,canvas.height/152);c.lineJoin='round';c.lineCap='round';
 c.globalAlpha=still?1:(.34+.66*ease(t/.13))*(1-ease((t-.77)/.23));
 const p=paint(c);
 if(name==='ring')ring(c,p,t);
 else{
  if(!still){c.translate(100,76);c.scale(.86+.14*ease(t/.19),.86+.14*ease(t/.19));c.translate(-100,-76)}
  if(name==='fox')fox(c,p,t);
  else{medallion(c,p,t);if(name==='kitten')kitten(c,p,t);else egret(c,p,t)}
 }
 c.restore()
}
