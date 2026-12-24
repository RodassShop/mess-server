'use strict';

// Procedural Veygram artwork. Generated as optimized PNGs at runtime so the
// Telegram bot can use first-party branded covers without external stock URLs.
const zlib = require('node:zlib');
const W = 960, H = 540;
const cache = new Map();
const themes = {
  welcome: { glow:[112,63,255], accent:[170,135,255], motif:'v' },
  catalog: { glow:[80,91,255], accent:[133,159,255], motif:'tiles' },
  numbers: { glow:[35,150,255], accent:[100,205,255], motif:'digits' },
  stars: { glow:[178,105,255], accent:[255,205,130], motif:'stars' },
  verify: { glow:[43,196,177], accent:[128,255,225], motif:'shield' }
};
function crc32(buf) {
 let c=0xffffffff;
 for (const b of buf) { c^=b; for(let k=0;k<8;k++) c=(c>>>1)^((c&1)?0xedb88320:0); }
 return (c^0xffffffff)>>>0;
}
function chunk(type,data) {
 const name=Buffer.from(type), len=Buffer.alloc(4), crc=Buffer.alloc(4);
 len.writeUInt32BE(data.length); crc.writeUInt32BE(crc32(Buffer.concat([name,data])));
 return Buffer.concat([len,name,data,crc]);
}
function polygon(ctx, pts, color) {
 const minX=Math.max(0,Math.floor(Math.min(...pts.map(p=>p[0]))));
 const maxX=Math.min(W-1,Math.ceil(Math.max(...pts.map(p=>p[0]))));
 const minY=Math.max(0,Math.floor(Math.min(...pts.map(p=>p[1]))));
 const maxY=Math.min(H-1,Math.ceil(Math.max(...pts.map(p=>p[1]))));
 for(let y=minY;y<=maxY;y++) for(let x=minX;x<=maxX;x++) {
  let inside=false;
  for(let i=0,j=pts.length-1;i<pts.length;j=i++) {
   const a=pts[i],b=pts[j];
   if(((a[1]>y)!==(b[1]>y))&&(x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0]))inside=!inside;
  }
  if(inside) pixel(ctx,x,y,color);
 }
}
function pixel(ctx,x,y,c) {
 if(x<0||y<0||x>=W||y>=H)return;
 const i=(y*W+x)*4,a=(c[3]===undefined?255:c[3])/255,ia=1-a;
 ctx[i]=Math.round(c[0]*a+ctx[i]*ia);ctx[i+1]=Math.round(c[1]*a+ctx[i+1]*ia);
 ctx[i+2]=Math.round(c[2]*a+ctx[i+2]*ia);ctx[i+3]=255;
}
function line(ctx,x1,y1,x2,y2,width,color) {
 const minX=Math.max(0,Math.floor(Math.min(x1,x2)-width)),maxX=Math.min(W-1,Math.ceil(Math.max(x1,x2)+width));
 const minY=Math.max(0,Math.floor(Math.min(y1,y2)-width)),maxY=Math.min(H-1,Math.ceil(Math.max(y1,y2)+width));
 const dx=x2-x1,dy=y2-y1,l=dx*dx+dy*dy||1;
 for(let y=minY;y<=maxY;y++)for(let x=minX;x<=maxX;x++){
  const t=Math.max(0,Math.min(1,((x-x1)*dx+(y-y1)*dy)/l));
  if(Math.hypot(x-(x1+t*dx),y-(y1+t*dy))<=width/2)pixel(ctx,x,y,color);
 }
}
function circle(ctx,cx,cy,r,color,stroke=0) {
 const r2=r*r,inner=(r-stroke)*(r-stroke);
 for(let y=Math.max(0,Math.floor(cy-r));y<=Math.min(H-1,Math.ceil(cy+r));y++)
 for(let x=Math.max(0,Math.floor(cx-r));x<=Math.min(W-1,Math.ceil(cx+r));x++){
  const d=(x-cx)*(x-cx)+(y-cy)*(y-cy);if(d<=r2&&(!stroke||d>=inner))pixel(ctx,x,y,color);
 }
}
function roundRect(ctx,x,y,w,h,r,color) {
 for(let yy=Math.floor(y);yy<y+h;yy++)for(let xx=Math.floor(x);xx<x+w;xx++){
  const cx=xx<x+r?x+r:xx>x+w-r?x+w-r:xx,cy=yy<y+r?y+r:yy>y+h-r?y+h-r:yy;
  if((xx-cx)**2+(yy-cy)**2<=r*r)pixel(ctx,xx,yy,color);
 }
}
function star(ctx,cx,cy,r,color) {
 const pts=[];for(let i=0;i<10;i++){const a=-Math.PI/2+i*Math.PI/5,rr=i%2?r*.43:r;pts.push([cx+Math.cos(a)*rr,cy+Math.sin(a)*rr]);}
 polygon(ctx,pts,color);
}
function seven(ctx,x,y,s,color) {
 const t=13*s,w=56*s,h=92*s;
 const seg=[[x+t,y,x+w-t,y+t],[x+w-t,y+t,x+w,y+h/2-t/2],[x+w,y+h/2+t/2,x+w-t,y+h-t],
 [x+t,y+h-t,x+w-t,y+h],[x,y+h/2+t/2,x+t,y+h-t],[x,y+t,x+t,y+h/2-t/2],[x+t,y+h/2-t/2,x+w-t,y+h/2+t/2]];
 // All segments lit for an abstract digital 8.
 for(const p of seg)line(ctx,p[0],p[1],p[2],p[3],t,color);
}
function png(raw) {
 const scan=Buffer.alloc((W*4+1)*H);
 for(let y=0;y<H;y++){const off=y*(W*4+1);scan[off]=0;raw.copy(scan,off+1,y*W*4,(y+1)*W*4);}
 const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(W,0);ihdr.writeUInt32BE(H,4);ihdr[8]=8;ihdr[9]=6;
 return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',ihdr),chunk('IDAT',zlib.deflateSync(scan,{level:8})),chunk('IEND',Buffer.alloc(0))]);
}
function render(kind) {
 const theme=themes[kind];if(!theme)throw new Error('Unknown Veygram artwork');
 const raw=Buffer.alloc(W*H*4);
 const gx=kind==='welcome'?650:700,gy=kind==='stars'?270:230;
 for(let y=0;y<H;y++)for(let x=0;x<W;x++){
  const k=y/(H-1),d=Math.max(0,1-Math.hypot((x-gx)/620,(y-gy)/420));
  const glow=d*d*.52;
  const i=(y*W+x)*4;
  raw[i]=Math.round(7+10*k+theme.glow[0]*glow);
  raw[i+1]=Math.round(11+8*k+theme.glow[1]*glow);
  raw[i+2]=Math.round(29+25*k+theme.glow[2]*glow);raw[i+3]=255;
 }
 // Subtle orbital rings and a fine dot constellation.
 for(let r=150;r<=330;r+=60)circle(raw,690,265,r,[theme.accent[0],theme.accent[1],theme.accent[2],22],2);
 for(let y=44;y<H;y+=38)for(let x=42;x<W;x+=38)if(((x*7+y*3)%5)===0)circle(raw,x,y,1.5,[190,185,255,80]);
 if(theme.motif==='v'){
  roundRect(raw,635,120,225,225,58,[255,255,255,13]);
  polygon(raw,[[674,175],[713,175],[752,270],[792,175],[831,175],[766,315],[741,315]],[220,208,255,245]);
  circle(raw,746,245,145,[theme.glow[0],theme.glow[1],theme.glow[2],38],3);
  circle(raw,746,245,174,[theme.accent[0],theme.accent[1],theme.accent[2],70],2);
 } else if(theme.motif==='tiles'){
  const cols=[[104,89,255,210],[62,148,255,210],[167,95,255,210],[70,206,190,210]];
  for(let i=0;i<4;i++){const x=575+(i%2)*145,y=105+Math.floor(i/2)*145;roundRect(raw,x,y,112,112,25,[255,255,255,22]);roundRect(raw,x+5,y+5,102,102,21,cols[i]);circle(raw,x+56,y+56,23,[255,255,255,190]);}
 } else if(theme.motif==='digits'){
  seven(raw,550,180,1.35,[113,194,255,220]);seven(raw,655,180,1.35,[157,147,255,235]);seven(raw,760,180,1.35,[113,194,255,220]);
  circle(raw,720,385,6,[255,255,255,230]);circle(raw,755,385,6,[255,255,255,230]);circle(raw,790,385,6,[255,255,255,230]);
 } else if(theme.motif==='stars'){
  star(raw,700,245,125,[255,207,137,235]);star(raw,565,125,32,[255,255,255,220]);star(raw,845,125,24,[255,255,255,200]);star(raw,850,360,38,[199,162,255,230]);star(raw,580,390,22,[255,220,160,220]);
  circle(raw,700,245,170,[theme.accent[0],theme.accent[1],theme.accent[2],70],3);
 } else {
  polygon(raw,[[710,105],[850,155],[830,300],[710,405],[590,300],[570,155]],[65,210,190,45]);
  polygon(raw,[[710,125],[830,168],[812,292],[710,380],[608,292],[590,168]],[94,245,218,215]);
  line(raw,650,250,695,295,23,[8,36,55,255]);line(raw,695,295,778,205,23,[8,36,55,255]);
 }
 return png(raw);
}
function getArt(kind) {if(!cache.has(kind))cache.set(kind,render(kind));return cache.get(kind);}
module.exports={getArt,artworkNames:Object.keys(themes)};
