// Hand-drawn stamp shapes share a 48 x 48 drawing area. No external images.
export const motifs={
 lotus:['荷花','<ellipse cx="25" cy="38" rx="19" ry="5" fill="#80b895"/><path d="M23 39Q6 40 4 21Q21 21 23 39M25 39Q42 40 44 21Q27 21 25 39" fill="#e68580"/><path d="M24 35Q6 31 12 12Q23 18 24 35M24 35Q42 31 36 12Q25 18 24 35" fill="#ffb2ad"/><path d="M24 34Q10 22 24 4Q38 22 24 34" fill="#e65877"/><circle cx="24" cy="32" r="4" fill="#ffe499"/>'],
 fly:['蜻蜓','<g transform="rotate(26 24 24)"><path d="M23 18Q5 1 3 13Q1 21 23 18M25 18Q43 1 45 13Q47 21 25 18" fill="#59bdbf" stroke="#287c83"/><path d="M24 18Q3 19 6 27Q10 35 24 18M24 18Q45 19 42 27Q38 35 24 18" fill="#a6d9bc" stroke="#368783"/><path d="M24 12v29" stroke="#196869" stroke-width="3.7" stroke-linecap="round"/><circle cx="24" cy="10" r="5" fill="#dc762e"/><circle cx="24" cy="20" r="4" fill="#ffba72"/></g>'],
 sail:['小帆','<path d="M3 33L45 33L38 40H12Z" fill="#225b76"/><path d="M23 32V5Q8 16 6 30Z" fill="#e8943f"/><path d="M26 12L41 30H26Z" fill="#ffca7a"/><path d="M24 5V33M4 43Q24 41 43 43" stroke="#3a898d" stroke-width="2" stroke-linecap="round"/><path d="M25 5L37 8L25 11Z" fill="#cf5d4b"/>'],
 fish:['小鱼','<path d="M12 25Q1 15 3 10Q12 11 16 20C22 8 39 14 45 24C37 37 24 37 15 29Q10 39 3 39Q2 31 12 25" fill="#f08054"/><path d="M18 18Q23 8 30 8L32 16M20 32L29 40L32 32" fill="#d4624e"/><path d="M29 15Q23 24 29 34Q19 35 18 22L22 16Z" fill="#ffcf8e"/><circle cx="36" cy="22" r="2.2" fill="#283953"/><circle cx="42" cy="10" r="3" fill="#74bfcb"/>'],
 leaf:['新叶','<path d="M10 36Q-5 7 42 5Q45 48 12 38Q33 31 36 12Q23 34 10 36Z" fill="#57a777"/><path d="M5 43Q26 27 35 14M17 33L14 23M26 23L35 21" fill="none" stroke="#26795f" stroke-width="2.6" stroke-linecap="round"/><path d="M21 26Q4 23 8 9Q21 8 21 26" fill="#a9cb61"/>'],
 moon:['月牙','<path d="M27 4A20 20 0 1 0 44 28Q20 38 27 4" fill="#e4a237"/><path d="M35 6L37 13L44 15L37 17L35 24L33 17L26 15L33 13Z" fill="#f7cb61"/><path d="M6 9L8 14L13 15L8 16L6 21L5 16L1 15L5 14" fill="#9285b0"/>']
};
export function stamp(key){
 return '<svg aria-hidden="true" viewBox="0 0 48 48">'+motifs[key][1]+'</svg>';
}
// Seasonal pigments. Only the civil date changes the scene; an empty day gets the same care.
const paints=[
 ['#a8d6d1','#fff3cd','#ffc27f','#aacbb4','#73b09d','#458d7d','#9bd4bd','#0e6867','#194c46'],
 ['#71c9dc','#fcebc2','#ffb36b','#83bebc','#4e9a97','#31757c','#7ccfc6','#125968','#154852'],
 ['#f1c4a1','#ffe1a1','#fff2c6','#d79978','#b37260','#755366','#eeb181','#795069','#403751'],
 ['#97bdd4','#f8ecd9','#fffce0','#acc4cd','#7c9fb1','#4e7b92','#a7ccd1','#416782','#253d59']
];
const choose=(seed)=>{
 let t=(seed+1517)>>>0;
 return ()=>{t=(Math.imul(t,1664525)+1013904223)>>>0;return t/4294967296};
};
export function drawLandscape(day,num,seal){
 const month=+day.slice(5,7),season=Math.floor(((month+9)%12)/3);
 const [blue,cream,sun,haze,ridge,hill,water,deep,ink]=paints[season];
 const rand=choose(Math.imul(num,1879)),r=(n,m)=>Math.round(n+rand()*(m-n));
 const sx=r(268,478),sy=r(54,114),shore=173,boat=r(104,430),side=r(0,1);
 let parts=['<svg width="600" height="400" viewBox="0 0 600 400" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg">'];
 parts.push('<defs><linearGradient id="skyPigment" x2="0" y2="1"><stop stop-color="'+blue+'"/><stop offset="1" stop-color="'+cream+'"/></linearGradient><linearGradient id="lakePigment" x2=".14" y2=".9"><stop stop-color="'+water+'"/><stop offset=".49" stop-color="'+deep+'"/><stop offset="1" stop-color="'+ink+'"/></linearGradient></defs>');
 parts.push('<rect width="600" height="180" fill="url(#skyPigment)"/><circle cx="'+sx+'" cy="'+sy+'" r="'+r(29,46)+'" fill="'+sun+'"/>');
 for(let i=0;i<5;i++){
  const x=r(-55,495),y=r(30,128);
  parts.push('<path d="M'+x+' '+y+'q12 -6 25 -5q12 -13 31 -9q12 -1 24 10l55 4Z" fill="#ffffef" opacity=".43"/>')
 }
 for(let j=0;j<3;j++){
  const levels=[haze,ridge,hill],scale=6+j;
  const path=['M-60 174'];
  let from=0;
  for(let k=-1;k<scale+1;k++){
   const to=(k+1)*600/scale,x=Math.round(to-300/scale);
   const y=r(88+j*24,142+j*13)+Math.round(17*Math.sin(k*1.2+j));
   if(k===-1)path.push('L-58 '+y);
   path.push('Q'+x+' '+y+' '+Math.round(to)+' '+Math.min(171,Math.round((y+(from||y))/2)+r(-8,10)));
   from=y;
  }
  parts.push('<path d="'+path.join(' ')+' V176H-60Z" fill="'+levels[j]+'"/>')
 }
 parts.push('<rect y="'+shore+'" width="600" height="230" fill="url(#lakePigment)"/>');
 for(let i=0;i<34;i++){
  const x=i<15?sx+r(-42,42):r(0,590),y=i<15?176+i*4:r(177,315),width=r(10,92);
  parts.push('<path d="M'+(x-width/2)+' '+y+'l'+(width*.53)+' -1.8 '+(width*.47)+' 2 -'+(width*.72)+' 2Z" fill="'+(i<15?cream:'#d4f5eb')+'" opacity="'+(i<15?.64:.26)+'"/>')
 }
 parts.push('<g transform="translate('+(side?600:0)+' 0) scale('+(side?-1:1)+' 1)" fill="'+ink+'"><path d="M0 112Q70 130 92 150L172 178H0Z"/>');
 for(let i=0;i<10;i++){
  const x=r(0,110),y=116+x*.39,s=r(35,120)/100;
  parts.push('<path transform="translate('+x+' '+y+') scale('+s+')" d="M0 7V-3H-15L-6 -16H-12L-5 -28H-9L1 -51L11 -28H7L16 -16H9L18 -3H3V7Z"/>')
 }
 parts.push('</g>');
 const group=r(2,5);
 for(let i=0;i<group;i++)parts.push('<path transform="translate('+(r(50,140)+i*24)+' '+r(44,93)+') scale('+(r(56,125)/100)+')" d="M0 0Q9 -1 14 4Q21 -3 30 -3Q21 0 15 7Q8 2 0 0Z" fill="'+ink+'" opacity=".72"/>');
 parts.push('<g transform="translate('+boat+' 195)"><path fill="'+ink+'" d="M-36 -5Q-6 1 35 -7L25 1L-24 3Z"/><path fill="#fff6d8" d="M-4 -6V-60Q-27 -35 -24 -9Z"/><path d="M0 -49V-7L23 -10Z" fill="#ffc184"/><path d="M-38 7h72l-46 2Z" fill="'+ink+'" opacity=".5"/></g>');
 if(season===3)for(let i=0;i<42;i++)parts.push('<circle cx="'+r(0,600)+'" cy="'+r(0,194)+'" r="'+r(1,3)+'" fill="white" opacity=".65"/>');
 if(seal&&Object.hasOwn(motifs,seal))parts.push('<g transform="translate(483 113) rotate(8 44 44)"><circle cx="44" cy="44" r="44" fill="#fffdf0"/><circle cx="44" cy="44" r="39" fill="none" stroke="#65837b" stroke-width="1.6" stroke-dasharray="4 3"/><g transform="translate(13 13) scale(1.3)">'+motifs[seal][1]+'</g></g>');
 return parts.join('')+'</svg>'
}
