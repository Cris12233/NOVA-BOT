import { Resvg } from "@resvg/resvg-js";
import ffmpegPath from "ffmpeg-static";
import { spawn } from "node:child_process";
import { mkdtemp, writeFile, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
const W=480,FRAMES=30,FPS=20,GOLD="#f4ca70",CREAM="#fff3d2",MUTED="#b5a58a";
const FINAL_FRAME=FRAMES-4;
const easeOut=t=>1-Math.pow(1-t,3);
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;"}[c]));
const money=n=>Number(n||0).toLocaleString("es-MX");
const tx=(x,y,v,size=28,fill=CREAM,weight=700,anchor="middle")=>'<text x="'+x+'" y="'+y+'" fill="'+fill+'" font-family="Arial,sans-serif" font-size="'+size+'" font-weight="'+weight+'" text-anchor="'+anchor+'">'+esc(v)+'</text>';
function base(title,subtitle,body){return '<svg xmlns="http://www.w3.org/2000/svg" width="720" height="900" viewBox="0 0 720 900"><defs><linearGradient id="bg" x2="0" y2="1"><stop stop-color="#191126"/><stop offset=".55" stop-color="#090a13"/><stop offset="1" stop-color="#21152a"/></linearGradient><linearGradient id="gold" x2="0" y2="1"><stop stop-color="#fff0ae"/><stop offset=".5" stop-color="#dcae4f"/><stop offset="1" stop-color="#8b5a20"/></linearGradient><linearGradient id="panel" x2="0" y2="1"><stop stop-color="#30213a"/><stop offset="1" stop-color="#110f1b"/></linearGradient></defs><rect width="720" height="900" fill="url(#bg)"/><circle cx="360" cy="440" r="330" fill="#b88a42" opacity=".08"/><rect x="28" y="38" width="664" height="824" rx="28" fill="none" stroke="#8f6b36" stroke-width="2"/>'+tx(360,112,"NOVA",58,GOLD,900)+tx(360,151,"L U X U R Y   C A S I N O",17,MUTED,700)+'<path d="M120 181H600" stroke="url(#gold)" stroke-width="2"/>'+tx(360,235,title,38,CREAM,900)+tx(360,275,subtitle,18,MUTED,600)+body+'<path d="M150 820H570" stroke="#8f6b36" opacity=".6"/>'+tx(360,852,"NOVA CASINO",15,MUTED,600)+'</svg>';}
function slotArt(cx,cy,s){
 if(s==="🍒")return '<g><path d="M'+(cx-8)+' '+(cy-6)+'Q'+(cx-20)+' '+(cy-54)+' '+(cx-33)+' '+(cy-61)+'M'+(cx+8)+' '+(cy-6)+'Q'+(cx+18)+' '+(cy-52)+' '+(cx+34)+' '+(cy-60)+'" fill="none" stroke="#4c8a4d" stroke-width="8"/><circle cx="'+(cx-18)+'" cy="'+(cy+13)+'" r="27" fill="#d8344b" stroke="#8f142b" stroke-width="4"/><circle cx="'+(cx+22)+'" cy="'+(cy+15)+'" r="27" fill="#ef4d5d" stroke="#8f142b" stroke-width="4"/><ellipse cx="'+(cx-26)+'" cy="'+(cy+3)+'" rx="7" ry="11" fill="#fff" opacity=".7"/></g>';
 if(s==="🍋")return '<g transform="rotate(-18 '+cx+' '+cy+')"><ellipse cx="'+cx+'" cy="'+cy+'" rx="53" ry="30" fill="#f4d23f" stroke="#b88a24" stroke-width="5"/><path d="M'+(cx-50)+' '+cy+'l-15 -9 0 18zM'+(cx+50)+' '+cy+'l15 -9 0 18z" fill="#d4a82c"/><path d="M'+(cx+5)+' '+(cy-27)+'q18 -24 34 -12q-10 20 -34 12" fill="#5b9a52"/></g>';
 if(s==="🍇")return '<g>'+[[-22,-17],[0,-27],[22,-17],[-31,8],[-9,4],[14,8],[0,29]].map(p=>'<circle cx="'+(cx+p[0])+'" cy="'+(cy+p[1])+'" r="18" fill="#7846b5" stroke="#4b267e" stroke-width="3"/>').join("")+'<path d="M'+cx+' '+(cy-39)+'q-4 -20 15 -25" fill="none" stroke="#57934e" stroke-width="7"/></g>';
 if(s==="🔔")return '<g><path d="M'+(cx-42)+' '+(cy+24)+'q12 -12 12 -42q0 -34 30 -34q30 0 30 34q0 30 12 42z" fill="#e6b94f" stroke="#8e6427" stroke-width="5"/><path d="M'+(cx-48)+' '+(cy+26)+'h96" stroke="#8e6427" stroke-width="8" stroke-linecap="round"/><circle cx="'+cx+'" cy="'+(cy+39)+'" r="10" fill="#e6b94f"/></g>';
 if(s==="💎")return '<polygon points="'+cx+','+(cy-54)+' '+(cx+47)+','+(cy-8)+' '+cx+','+(cy+54)+' '+(cx-47)+','+(cy-8)+'" fill="#58d5e4" stroke="#187d99" stroke-width="5"/><path d="M'+(cx-47)+' '+(cy-8)+'h94M'+cx+' '+(cy-54)+'v108" stroke="#c8fbff" stroke-width="4" opacity=".8"/>';
 if(s==="7️⃣"||s==="7")return tx(cx,cy+27,"777",68,"#b88a42",900);
 return tx(cx,cy+25,s,74,"#8b3151",900);
}
function slotsSvg(d,f){const sy=d.symbols||["🍒","🍋","🍇"],roll=["7","♦","♣","♥","★","🍒","🍋","🍇"],done=f>=FINAL_FRAME;let reels="";for(let i=0;i<3;i++){let stopped=f>=13+i*4;let s=stopped?sy[i]:roll[(f*3+i*5+Math.floor(f/3))%roll.length];reels+='<rect x="'+(119+i*164)+'" y="382" width="146" height="206" rx="18" fill="#f8edda" stroke="#d5a84d" stroke-width="5"/>'+slotArt(192+i*164,485,s);}const body='<rect x="76" y="320" width="568" height="330" rx="34" fill="#080810" stroke="url(#gold)" stroke-width="9"/><rect x="96" y="340" width="528" height="290" rx="22" fill="url(#panel)" stroke="#a87935" stroke-width="2"/>'+reels+tx(360,700,done?(d.win>0?"¡PREMIO!":"SIN PREMIO"):"RODILLOS EN MOVIMIENTO",28,done&&d.win>0?GOLD:CREAM,900)+(done?tx(360,750,d.win>0?"+"+money(d.win)+" NOVACOINS":"-"+money(d.bet)+" NOVACOINS",30,d.win>0?GOLD:"#ef8d91",900)+tx(360,790,"APUESTA "+money(d.bet)+" · SALDO "+money(d.balance),18,CREAM,700):"");return base("TRAGAMONEDAS",done?"RESULTADO REAL DE TUS RODILLOS":"GIRA · GIRA · GIRA",body);}
const order=[0,32,15,19,4,21,2,25,17,34,6,27,13,36,11,30,8,23,10,5,24,16,33,1,20,14,31,9,22,18,29,7,28,12,35,3,26],reds=new Set([1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36]);
function polar(cx,cy,r,a){let q=(a-90)*Math.PI/180;return [cx+r*Math.cos(q),cy+r*Math.sin(q)];}
function sector(cx,cy,r,a,b){let p=polar(cx,cy,r,a),q=polar(cx,cy,r,b);return "M"+cx+" "+cy+"L"+p[0]+" "+p[1]+"A"+r+" "+r+" 0 0 1 "+q[0]+" "+q[1]+"Z";}
function rouletteSvg(d,f,finalFrame=FRAMES-4,frameCount=FRAMES){
 const step=360/37,idx=order.indexOf(d.number),targetRotation=-(idx*step+step/2)-1800;
 const t=Math.min(1,f/finalFrame),progress=1-Math.pow(1-t,5),rot=targetRotation*progress;
 const ballAngle=1800*(1-progress),ball=polar(360,505,214,ballAngle),finished=f>=finalFrame,results=d.results||[],pageSize=8,pageCount=Math.max(1,Math.ceil(results.length/pageSize));
 const page=finished?Math.min(pageCount-1,Math.floor((f-finalFrame)/24)):0;
 let wheel="";
 for(let i=0;i<37;i++){
  const n=order[i],a=i*step,p=polar(360,505,174,a+step/2),color=n===0?"#16845b":reds.has(n)?"#a52c3a":"#171923";
  wheel+='<path d="'+sector(360,505,205,a,a+step)+'" fill="'+color+'" stroke="#e5bd6b" stroke-width="2.5"/>'+tx(p[0],p[1]+6,n,17,"#fff7df",900);
 }
 let body='<circle cx="360" cy="505" r="218" fill="#9b7137" stroke="'+GOLD+'" stroke-width="9"/><g transform="rotate('+rot+' 360 505)">'+wheel+'<circle cx="360" cy="505" r="62" fill="url(#gold)" stroke="#fff0ae" stroke-width="6"/><circle cx="360" cy="505" r="39" fill="#21152a" stroke="#8f6b36" stroke-width="3"/></g><path d="M360 270l-17 35h34z" fill="#fff0ae" stroke="#6c4b21" stroke-width="4"/><circle cx="'+ball[0]+'" cy="'+ball[1]+'" r="12" fill="#fffdf1" stroke="#8d672f" stroke-width="4"/>';
 if(finished){
  const colorFill=d.color==="rojo"?"#ff9b9b":d.color==="negro"?"#e3e3ed":"#72e2ae";
  body+='<rect x="38" y="730" width="644" height="108" rx="16" fill="#100d18" stroke="url(#gold)" stroke-width="3"/>'+tx(360,758,d.number+" · "+String(d.color).toUpperCase(),24,colorFill,900);
  results.slice(page*pageSize,(page+1)*pageSize).forEach((r,i)=>{
   const y=780+i*12;
   body+=tx(55,y,(r.label||"JUGADOR")+" · "+String(r.choice||"").toUpperCase()+" · "+money(r.bet),9,CREAM,700,"start");
   body+=tx(665,y,(r.win>0?"GANÓ +"+money(r.win):"PERDIÓ")+" · SALDO "+money(r.balance),9,r.win>0?GOLD:CREAM,700,"end");
  });
  if(pageCount>1)body+=tx(360,825,"PÁGINA "+(page+1)+" / "+pageCount+" · "+results.length+" JUGADORES",10,MUTED,700);
 }else{
  body+=tx(360,758,"LA RULETA ESTÁ GIRANDO",22,MUTED,800);
 }
 return base("RULETA EUROPEA",finished?"RESULTADOS · "+results.length+" PARTICIPANTES":"LA BOLA DESACELERA PROGRESIVAMENTE",body);
}
function suitArt(s,x,y,size=1){
 const fill=["♥️","♦️"].includes(s)?"#bd3447":"#171923";
 let shape="";
 if(s==="♥️")shape='<path d="M0 18C-42 -8 -34 -42 -12 -42C0 -42 8 -34 0 -24C12 -44 38 -40 40 -18C42 0 20 12 0 18Z"/>';
 else if(s==="♦️")shape='<path d="M0 -44L34 0 0 44 -34 0Z"/>';
 else if(s==="♣️")shape='<path d="M0 40L-7 8C-34 18 -43 -8 -26 -22C-15 -32 -4 -25 0 -16C4 -34 23 -35 32 -20C44 0 26 17 8 8Z"/>';
 else shape='<path d="M0 -44C-8 -22 -36 -2 -34 16C-32 32 -12 35 -3 20L-8 44H10L5 20C16 36 36 30 35 14C34 -4 8 -24 0 -44Z"/>';
 return '<g transform="translate('+x+' '+y+') scale('+size+')" fill="'+fill+'">'+shape+'</g>';
}
function cardSvg(x,y,c,visible,w=96,h=142){
 if(!visible)return '<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="11" fill="#241d36" stroke="'+GOLD+'" stroke-width="3"/><rect x="'+(x+7)+'" y="'+(y+7)+'" width="'+(w-14)+'" height="'+(h-14)+'" rx="7" fill="none" stroke="#d5a84d" stroke-width="1.5"/><path d="M'+(x+13)+' '+(y+13)+'L'+(x+w-13)+' '+(y+h-13)+'M'+(x+w-13)+' '+(y+13)+'L'+(x+13)+' '+(y+h-13)+'" stroke="#9a7745" stroke-width="2"/>'+tx(x+w/2,y+h/2+12,"N",38,GOLD,900);
 const rank=String(c.v),suit=c.s;
 return '<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="8" fill="#fff8e9" stroke="'+GOLD+'" stroke-width="2"/>'+tx(x+5,y+Math.min(20,h*.38),rank,Math.max(13,Math.min(25,w*.52)),["♥️","♦️"].includes(suit)?"#bd3447":"#171923",900,"start")+suitArt(suit,x+w/2,y+h/2+2,Math.min(.30,w/120))+'<rect x="'+(x+3)+'" y="'+(y+h-15)+'" width="'+(w-6)+'" height="12" rx="3" fill="#fff8e9"/>'+tx(x+w/2,y+h-5,rank+" "+suit,Math.max(8,Math.min(12,w*.28)),["♥️","♦️"].includes(suit)?"#bd3447":"#171923",900);
}
function handValue(cards){let total=0,aces=0;for(const card of cards||[]){if(card.v==="A"){total+=11;aces++;}else total+=["J","Q","K"].includes(card.v)?10:Number(card.v)||0;}while(total>21&&aces-->0)total-=10;return total;}
function blackjackSvg(d,f){
 const done=!!d.completed&&f>=FINAL_FRAME,players=Array.isArray(d.players)?d.players:[];
 let body=tx(76,318,"CRUPIER",19,MUTED,800,"start");
 const dealer=d.dealer||[],dealerCount=done?dealer.length:Math.min(1,dealer.length);
 const dw=68,dh=100,dg=8,ds=(720-(dealer.length*dw+(dealer.length-1)*dg))/2;
 for(let i=0;i<dealer.length;i++)body+=cardSvg(ds+i*(dw+dg),332,dealer[i],i<dealerCount,dw,dh);
 body+=tx(640,318,"PUNTOS: "+(done?handValue(dealer):"—"),16,GOLD,900,"end");
 body+=tx(76,465,done?"RESULTADOS DE LA MESA":"JUGADORES · CARTAS · PUNTOS",19,MUTED,800,"start");
 if(players.length){
  const pageSize=5,pageCount=Math.max(1,Math.ceil(players.length/pageSize));
  const page=Math.min(pageCount-1,Math.floor(f/(FRAMES/pageCount)));
  const visible=players.slice(page*pageSize,(page+1)*pageSize),rowH=Math.min(66,260/Math.max(1,visible.length));
  visible.forEach((p,i)=>{
   const y=490+i*rowH,active=p.active&&!done;
   body+='<rect x="62" y="'+(y-17)+'" width="596" height="'+(rowH-3)+'" rx="10" fill="'+(active?"#3b2b32":"#100d18")+'" stroke="'+(active?GOLD:"#49354a")+'" stroke-width="1.5"/>';
   body+=tx(76,y+4,(p.label||("JUGADOR "+(i+1)))+" · "+(p.bet||0)+" NC",14,active?GOLD:CREAM,800,"start");
   const cards=p.hand||[],cw=39,ch=53,gap=3,left=365;
   for(let j=0;j<Math.min(cards.length,5);j++)body+=cardSvg(left+j*(cw+gap),y-12,cards[j],!!p.reveal,cw,ch);
   if(cards.length>5)body+=tx(left+5*(cw+gap),y+18,"+"+(cards.length-5),13,CREAM,700,"start");
   const points=p.points??0;
   body+=tx(640,y+4,p.reveal?String(points)+" pts":"?? pts",14,CREAM,900,"end");
   if(done)body+=tx(640,y+25,(p.outcome||"")+" · "+(p.net>0?"+"+p.net:p.net)+" · SALDO "+(p.balance??0),11,p.net>0?GOLD:CREAM,800,"end");
   else if(active)body+=tx(640,y+25,"TU TURNO",11,GOLD,800,"end");
  });
  if(pageCount>1)body+=tx(360,770,"PÁGINA "+(page+1)+" / "+pageCount+" · "+players.length+" JUGADORES",13,MUTED,700);
 }else{
  const cards=d.hand||[],cw=72,ch=106,gap=8,left=(720-(cards.length*cw+(cards.length-1)*gap))/2;
  for(let i=0;i<cards.length;i++)body+=cardSvg(left+i*(cw+gap),500,cards[i],true,cw,ch);
 }
 body+='<rect x="76" y="790" width="568" height="42" rx="12" fill="#100d18" stroke="#8f6b36" stroke-width="2"/>';
 body+=tx(360,817,done?(d.result||"PARTIDA TERMINADA").toUpperCase():(d.status||"ESPERANDO JUGADORES").toUpperCase(),17,done&&d.win>0?GOLD:CREAM,900);
 if(d.summary)body+=tx(360,755,d.summary,15,CREAM,800);
 return base("BLACKJACK 21",done?"RESULTADO REAL DE LA MESA":"MESA COMPARTIDA · CARTAS REALES",body);
}
function chestSvg(f){let open=Math.min(1,Math.max(0,(f-4)/7)),ang=-open*36,coins="";for(let i=0;i<12;i++){let a=i*Math.PI/6,t=f/(FRAMES-1),dist=20+t*170,x=360+Math.cos(a)*dist,y=550+Math.sin(a)*dist-70*t;coins+='<circle cx="'+x+'" cy="'+y+'" r="'+(7+(i%3)*2)+'" fill="url(#gold)" stroke="#fff0ae" opacity="'+Math.min(1,t*2)+'"/>';}let body=coins+'<ellipse cx="360" cy="650" rx="220" ry="35" fill="#000" opacity=".35"/><path d="M180 520Q180 440 250 420H470Q540 440 540 520V650H180Z" fill="#7a3f22" stroke="url(#gold)" stroke-width="12"/><path d="M180 520H540V650H180Z" fill="#a45b2c" stroke="#e5bd6b" stroke-width="5"/><g transform="rotate('+ang+' 360 520)"><path d="M180 520V440Q180 340 280 340H440Q540 340 540 440V520Z" fill="#8b4a25" stroke="url(#gold)" stroke-width="12"/></g>'+tx(360,740,f>=FINAL_FRAME?"+"+money(d.reward||250)+" NOVACOINS":"ABRIENDO TU RECOMPENSA…",f>=FINAL_FRAME?38:23,GOLD,900)+tx(360,780,f>=FINAL_FRAME?"SALDO "+money(d.balance||0):"EL COFRE SE ESTÁ ABRIENDO",18,CREAM,700);return base("COFRE DIARIO",f>=FINAL_FRAME?"¡RECOMPENSA DESBLOQUEADA!":"UNA SORPRESA TE ESPERA",body);}
async function encodeFrames(svgs,fps=FPS){if(!ffmpegPath)throw new Error("El codificador de video no está disponible en este servidor.");const dir=await mkdtemp(path.join(os.tmpdir(),"nova-casino-"));try{for(let i=0;i<svgs.length;i++){let png=new Resvg(svgs[i],{fitTo:{mode:"width",value:W}}).render().asPng();await writeFile(path.join(dir,"frame-"+String(i).padStart(3,"0")+".png"),png);}const output=path.join(dir,"casino.mp4");await new Promise((resolve,reject)=>{const proc=spawn(ffmpegPath,["-hide_banner","-loglevel","error","-y","-filter_threads","1","-framerate",String(fps),"-i",path.join(dir,"frame-%03d.png"),"-frames:v",String(svgs.length),"-c:v","libx264","-threads","1","-preset","ultrafast","-tune","animation","-crf","25","-pix_fmt","yuv420p","-movflags","+faststart","-an",output],{stdio:["ignore","ignore","pipe"]});let err="";proc.stderr.on("data",x=>{err+=x.toString().slice(-2000);});proc.on("error",reject);proc.on("close",code=>code===0?resolve():reject(new Error("No se pudo crear el video: "+err.slice(-500))));});let video=await readFile(output);if(video.length>8*1024*1024)throw new Error("La animación supera el límite de envío.");return video;}finally{await rm(dir,{recursive:true,force:true}).catch(()=>{});}}
export async function renderCasinoAnimation(type,data={}){
 let frames=[];
 if(type==="roulette"){
  const pageCount=Math.max(1,Math.ceil((data.results||[]).length/8)),spinFrames=100,holdFrames=pageCount*24,totalFrames=spinFrames+holdFrames;
  for(let i=0;i<totalFrames;i++)frames.push(rouletteSvg(data,i,spinFrames,totalFrames));
  return encodeFrames(frames,24);
 }
 const totalFrames=type==="slots"?48:FRAMES;
 for(let i=0;i<totalFrames;i++){
  if(type==="slots")frames.push(slotsSvg(data,Math.round(i*(FRAMES-1)/(totalFrames-1))));
  else if(type==="blackjack")frames.push(blackjackSvg(data,i));
  else if(type==="chest")frames.push(chestSvg(i));
  else throw new Error("Animación de casino desconocida: "+type);
 }
 return encodeFrames(frames,FPS);
}
