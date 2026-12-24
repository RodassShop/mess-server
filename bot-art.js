'use strict';

// Premium Veygram cover artwork: hand-rendered vector-style PNGs, no stock photos.
const zlib = require('node:zlib');
const W = 960, H = 540;
const cache = new Map();
const palettes = {
  welcome: {a:[125,91,255],b:[76,116,255],title:'YOUR SPACE',sub:'ONE ID. MANY POSSIBILITIES',tag:'WELCOME'},
  catalog: {a:[86,112,255],b:[42,190,190],title:'THE STORE',sub:'A CURATED VEYGRAM COLLECTION',tag:'SHOP'},
  numbers: {a:[65,164,255],b:[108,111,255],title:'+888',sub:'A NUMBER THAT IS YOURS',tag:'COLLECTIBLE NUMBERS'},
  stars: {a:[184,119,255],b:[255,190,112],title:'STAR POWER',sub:'ADD MORE TO YOUR VEYGRAM',tag:'VEYGRAM STARS'},
  verify: {a:[45,202,177],b:[100,137,255],title:'STAND OUT',sub:'MAKE YOUR PROFILE DISTINCT',tag:'PROFILE MARKS'}
};
const FONT = {
 A:'01110/10001/10001/11111/10001/10001/10001',B:'11110/10001/10001/11110/10001/10001/11110',
 C:'01111/10000/10000/10000/10000/10000/01111',D:'11110/10001/10001/10001/10001/10001/11110',
 E:'11111/10000/10000/11110/10000/10000/11111',F:'11111/10000/10000/11110/10000/10000/10000',
 G:'01111/10000/10000/10111/10001/10001/01111',H:'10001/10001/10001/11111/10001/10001/10001',
 I:'11111/00100/00100/00100/00100/00100/11111',J:'00111/00010/00010/00010/10010/10010/01100',
 K:'10001/10010/10100/11000/10100/10010/10001',L:'10000/10000/10000/10000/10000/10000/11111',
 M:'10001/11011/10101/10101/10001/10001/10001',N:'10001/11001/10101/10011/10001/10001/10001',
 O:'01110/10001/10001/10001/10001/10001/01110',P:'11110/10001/10001/11110/10000/10000/10000',
 Q:'01110/10001/10001/10001/10101/10010/01101',R:'11110/10001/10001/11110/10100/10010/10001',
 S:'01111/10000/10000/01110/00001/00001/11110',T:'11111/00100/00100/00100/00100/00100/00100',
 U:'10001/10001/10001/10001/10001/10001/01110',V:'10001/10001/10001/10001/10001/01010/00100',
 W:'10001/10001/10001/10101/10101/10101/01010',X:'10001/10001/01010/00100/01010/10001/10001',
 Y:'10001/10001/01010/00100/00100/00100/00100',Z:'11111/00001/00010/00100/01000/10000/11111',
 '0':'01110/10001/10011/10101/11001/10001/01110','1':'00100/01100/00100/00100/00100/00100/01110',
 '2':'01110/10001/00001/00010/00100/01000/11111','3':'11110/00001/00001/01110/00001/00001/11110',
 '4':'00010/00110/01010/10010/11111/00010/00010','5':'11111/10000/10000/11110/00001/00001/11110',
 '6':'01110/10000/10000/11110/10001/10001/01110','7':'11111/00001/00010/00100/01000/01000/01000',
 '8':'01110/10001/10001/01110/10001/10001/01110','9':'01110/10001/10001/01111/00001/00001/01110',
 '+':'00000/00100/00100/11111/00100/00100/00000','-':'00000/00000/00000/11111/00000/00000/00000',
 '.':'00000/00000/00000/00000/00000/00110/00110'
};
function blend(buf,x,y,c) {
 if(x<0||y<0||x>=W||y>=H)return;
 const i=(y*W+x)*4,a=(c[3]===undefined?255:c[3])/255,ia=1-a;
 buf[i]=Math.round(c[0]*a+buf[i]*ia);buf[i+1]=Math.round(c[1]*a+buf[i+1]*ia);
 buf[i+2]=Math.round(c[2]*a+buf[i+2]*ia);buf[i+3]=255;
}
function rect(buf,x,y,w,h,c) {
 const x0=Math.max(0,Math.floor(x)),x1=Math.min(W,Math.ceil(x+w)),y0=Math.max(0,Math.floor(y)),y1=Math.min(H,Math.ceil(y+h));
 for(let yy=y0;yy<y1;yy++)for(let xx=x0;xx<x1;xx++)blend(buf,xx,yy,c);
}
function rr(buf,x,y,w,h,r,c) {
 for(let yy=Math.max(0,Math.floor(y));yy<Math.min(H,Math.ceil(y+h));yy++)
 for(let xx=Math.max(0,Math.floor(x));xx<Math.min(W,Math.ceil(x+w));xx++){
  const cx=xx<x+r?x+r:xx>x+w-r?x+w-r:xx,cy=yy<y+r?y+r:yy>y+h-r?y+h-r:yy;
  if((xx-cx)**2+(yy-cy)**2<=r*r)blend(buf,xx,yy,c);
 }
}
function circle(buf,cx,cy,r,c,stroke=0) {
 const r2=r*r,inner=(r-stroke)*(r-stroke);
 for(let y=Math.max(0,Math.floor(cy-r));y<=Math.min(H-1,Math.ceil(cy+r));y++)
 for(let x=Math.max(0,Math.floor(cx-r));x<=Math.min(W-1,Math.ceil(cx+r));x++){
  const d=(x-cx)**2+(y-cy)**2;if(d<=r2&&(!stroke||d>=inner))blend(buf,x,y,c);
 }
}
function line(buf,x1,y1,x2,y2,width,c) {
 const steps=Math.ceil(Math.hypot(x2-x1,y2-y1)*1.3);
 for(let i=0;i<=steps;i++){const t=i/Math.max(1,steps);circle(buf,x1+(x2-x1)*t,y1+(y2-y1)*t,width/2,c);}
}
function poly(buf,pts,c) {
 const minX=Math.max(0,Math.floor(Math.min(...pts.map(p=>p[0])))),maxX=Math.min(W-1,Math.ceil(Math.max(...pts.map(p=>p[0]))));
 const minY=Math.max(0,Math.floor(Math.min(...pts.map(p=>p[1])))),maxY=Math.min(H-1,Math.ceil(Math.max(...pts.map(p=>p[1]))));
 for(let y=minY;y<=maxY;y++)for(let x=minX;x<=maxX;x++){let inside=false;for(let i=0,j=pts.length-1;i<pts.length;j=i++){const a=pts[i],b=pts[j];if((a[1]>y)!==(b[1]>y)&&x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0])inside=!inside;}if(inside)blend(buf,x,y,c);}
}
function text(buf,str,x,y,s,c) {
 let at=x;
 for(const ch of String(str).toUpperCase()){
  if(ch===' '){at+=s*4;continue;}
  const rows=(FONT[ch]||FONT['.']).split('/');
  for(let yy=0;yy<7;yy++)for(let xx=0;xx<5;xx++)if(rows[yy][xx]==='1')rr(buf,at+xx*s,y+yy*s,s*.82,s*.82,Math.max(1,s*.18),c);
  at+=s*7;
 }
 return at-x;
}
function star(buf,cx,cy,r,c) {
 const pts=[];for(let i=0;i<10;i++){const a=-Math.PI/2+i*Math.PI/5,rrr=i%2?r*.43:r;pts.push([cx+Math.cos(a)*rrr,cy+Math.sin(a)*rrr]);}poly(buf,pts,c);
}
function shield(buf,cx,cy,scale,c) {
 poly(buf,[[cx,cy-scale],[cx+scale*.78,cy-scale*.68],[cx+scale*.66,cy+scale*.24],[cx,cy+scale],[cx-scale*.66,cy+scale*.24],[cx-scale*.78,cy-scale*.68]],c);
 line(buf,cx-scale*.34,cy,cx-scale*.06,cy+scale*.27,12,[9,23,39,255]);
 line(buf,cx-scale*.06,cy+scale*.27,cx+scale*.4,cy-scale*.25,12,[9,23,39,255]);
}
function drawV(buf,cx,cy,scale,c) {
 line(buf,cx-scale,cy-scale,cx,cy+scale,scale*.27,c);
 line(buf,cx,cy+scale,cx+scale,cy-scale,scale*.27,c);
}
function seven(buf,x,y,s,c) {
 const t=10*s,w=48*s,h=78*s;
 const seg=[[x+t,y,x+w-t,y+t],[x+w-t,y+t,x+w,y+h/2-t/2],[x+w,y+h/2+t/2,x+w-t,y+h-t],
 [x+t,y+h-t,x+w-t,y+h],[x,y+h/2+t/2,x+t,y+h-t],[x,y+t,x+t,y+h/2-t/2],[x+t,y+h/2-t/2,x+w-t,y+h/2+t/2]];
 for(const p of seg)line(buf,p[0],p[1],p[2],p[3],t,c);
}
function png(raw) {
 const scan=Buffer.alloc((W*4+1)*H);
 for(let y=0;y<H;y++){const off=y*(W*4+1);scan[off]=0;raw.copy(scan,off+1,y*W*4,(y+1)*W*4);}
 const ih=Buffer.alloc(13);ih.writeUInt32BE(W,0);ih.writeUInt32BE(H,4);ih[8]=8;ih[9]=6;
 const crc32=b=>{let c=0xffffffff;for(const v of b){c^=v;for(let k=0;k<8;k++)c=(c>>>1)^((c&1)?0xedb88320:0);}return(c^0xffffffff)>>>0;};
 const chunk=(n,d)=>{const t=Buffer.from(n),l=Buffer.alloc(4),c=Buffer.alloc(4);l.writeUInt32BE(d.length);c.writeUInt32BE(crc32(Buffer.concat([t,d])));return Buffer.concat([l,t,d,c]);};
 return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',ih),chunk('IDAT',zlib.deflateSync(scan,{level:9})),chunk('IEND',Buffer.alloc(0))]);
}
function render(kind, variant='') {
 const base=palettes[kind];if(!base)throw new Error('Unknown Veygram artwork');
 const p={...base,a:[...base.a],b:[...base.b]};
 let seed=0;for(const ch of String(variant))seed=(seed*31+ch.charCodeAt(0))>>>0;
 if(variant){const shift=seed%75-37;p.a=p.a.map((v,i)=>Math.max(0,Math.min(255,v+shift+(i===1?18:0))));p.b=p.b.map((v,i)=>Math.max(0,Math.min(255,v-shift+(i===2?22:0))));}
 const b=Buffer.alloc(W*H*4);
 for(let y=0;y<H;y++)for(let x=0;x<W;x++){
  const t=y/H,dx=(x-730)/590,dy=(y-265)/440,g=Math.max(0,1-Math.sqrt(dx*dx+dy*dy));
  const i=(y*W+x)*4,glow=g*g*.52;
  b[i]=Math.round(7+8*t+p.a[0]*glow);b[i+1]=Math.round(10+9*t+p.a[1]*glow);b[i+2]=Math.round(22+25*t+p.a[2]*glow);b[i+3]=255;
 }
 // Quiet grid, editorial framing and a soft accent glow.
 for(let x=36;x<W;x+=48)rect(b,x,0,1,H,[255,255,255,5]);
 for(let y=36;y<H;y+=48)rect(b,0,y,W,1,[255,255,255,5]);
 circle(b,748,265,215,[p.b[0],p.b[1],p.b[2],18],2);
 circle(b,748,265,178,[p.a[0],p.a[1],p.a[2],30],2);
 rr(b,58,56,4,426,2,[p.a[0],p.a[1],p.a[2],190]);
 text(b,'VEYGRAM',86,76,4,[235,238,255,255]);
 rr(b,86,125,94,4,2,[p.a[0],p.a[1],p.a[2],255]);
 text(b,p.tag,86,157,2,[161,174,207,255]);
 text(b,p.title,82,226,kind==='numbers'?8:5,[248,249,255,255]);
 text(b,p.sub,86,300,2,[173,185,211,255]);
 text(b,'PRIVATE  /  PERSONAL  /  YOURS',86,430,1.7,[123,139,172,255]);
 // Product-specific sculptural hero, anchored in a restrained glass panel.
 rr(b,555,92,330,356,38,[255,255,255,12]);
 rr(b,563,100,314,340,31,[255,255,255,9]);
 if(kind==='welcome'){
  circle(b,720,270,135,[p.a[0],p.a[1],p.a[2],28],3);
  rr(b,625,175,190,190,42,[255,255,255,20]);
  drawV(b,720,266,72,[242,239,255,255]);
  circle(b,720,270,158,[p.b[0],p.b[1],p.b[2],90],2);
  circle(b,842,150,13,[255,255,255,230]);
 } else if(kind==='catalog'){
  const cs=[[p.a[0],p.a[1],p.a[2],235],[65,193,186,235],[168,117,255,235],[246,179,101,235]];
  for(let i=0;i<4;i++){const x=604+(i%2)*125,y=145+Math.floor(i/2)*125;rr(b,x,y,102,102,24,[255,255,255,22]);rr(b,x+6,y+6,90,90,19,cs[i]);}
  drawV(b,655,194,20,[255,255,255,255]);star(b,780,194,25,[255,255,255,255]);
  circle(b,655,320,20,[255,255,255,235]);shield(b,780,320,25,[255,255,255,235]);
 } else if(kind==='numbers'){
  rr(b,590,155,260,220,30,[255,255,255,14]);
  seven(b,625,218,1.18,[118,191,255,255]);seven(b,700,218,1.18,[169,157,255,255]);seven(b,775,218,1.18,[118,191,255,255]);
  circle(b,720,390,5,[255,255,255,230]);circle(b,750,390,5,[255,255,255,230]);circle(b,780,390,5,[255,255,255,230]);
 } else if(kind==='stars'){
  circle(b,720,270,145,[p.b[0],p.b[1],p.b[2],28],3);
  star(b,720,270,112,[255,211,143,255]);
  star(b,610,165,22,[255,255,255,235]);star(b,827,190,16,[255,255,255,230]);star(b,824,358,25,[194,167,255,255]);
 } else if(variant==='fake'||variant==='skam'){
  circle(b,720,266,155,[p.b[0],p.b[1],p.b[2],45],12);
  rr(b,590,195,260,145,28,[17,23,48,255]);
  rr(b,600,205,240,125,22,[p.a[0],p.a[1],p.a[2],210]);
  text(b,variant.toUpperCase(),620,255,5,[255,255,255,255]);
  circle(b,720,266,175,[p.b[0],p.b[1],p.b[2],110],3);
 } else {
  shield(b,720,266,124,[89,224,197,255]);
  circle(b,720,266,158,[p.b[0],p.b[1],p.b[2],100],2);
  if(variant==='check')text(b,'OK',690,250,4,[255,255,255,255]);
 }
 const label=String(variant||'01 / VEYGRAM').toUpperCase().replace(/[^A-Z0-9+._ -]/g,'').slice(0,22);
 if(variant){
  rr(b,585,392,270,42,12,[7,12,28,210]);
  text(b,label,602,405,Math.max(1,Math.min(2.4,220/Math.max(1,label.length*7))),[244,246,255,255]);
 } else if(variant){
  const label=String(variant).toUpperCase().replace(/[^A-Z0-9+._ -]/g,'').slice(0,22);
  rr(b,585,392,270,42,12,[7,12,28,210]);
  text(b,label,602,405,Math.max(1,Math.min(2.4,220/Math.max(1,label.length*7))),[244,246,255,255]);
 } else text(b,'01  /  VEYGRAM',594,405,2,[197,207,229,230]);
 return png(b);
}
function getArt(kind){if(!cache.has(kind))cache.set(kind,render(kind));return cache.get(kind);}
function getProductArt(kind,code){
 const key='product:'+kind+':'+String(code);
 if(!cache.has(key)){
  const artKind=kind==='anonymous_number'?'numbers':kind==='profile_decoration'?'verify':kind==='stars'?'stars':null;
  if(!artKind)throw new Error('Unknown Veygram product artwork');
  cache.set(key,render(artKind,String(code)));
 }
 return cache.get(key);
}
module.exports={getArt,getProductArt,artworkNames:Object.keys(palettes)};
