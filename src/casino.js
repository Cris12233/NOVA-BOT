import { randomInt } from "node:crypto";
import { mkdir, readFile, writeFile, rename } from "node:fs/promises";
import path from "node:path";
import { Worker } from "node:worker_threads";
import { renderCasinoAnimation } from "./casino-animation.js";


let animationQueue=Promise.resolve();
let pendingAnimations=0;

async function renderInWorker(type,data){
  return new Promise((resolve,reject)=>{
    let settled=false,gotMessage=false;
    const worker=new Worker(new URL("./casino-animation-worker.js",import.meta.url),{workerData:{type,data}});
    const timer=setTimeout(()=>{
      if(settled)return;
      settled=true;
      worker.terminate().catch(()=>{});
      reject(new Error("La generación de la animación superó 45 segundos."));
    },45000);
    const finish=(fn,value)=>{
      if(settled)return;
      settled=true;
      clearTimeout(timer);
      fn(value);
    };
    worker.once("message",result=>{
      gotMessage=true;
      if(result?.error)return finish(reject,new Error(result.error));
      try{return finish(resolve,Buffer.from(result));}
      catch(error){return finish(reject,error);}
    });
    worker.once("error",error=>finish(reject,error));
    worker.once("exit",code=>{
      if(!gotMessage&&code!==0)finish(reject,new Error("El proceso de animación terminó con código "+code+"."));
      else if(!gotMessage)finish(reject,new Error("El proceso terminó sin devolver el video."));
    });
  });
}

function animateCasino(chat,sendGif,type,data,label){
  if(typeof sendGif!=="function")return;
  if(pendingAnimations>=4){
    console.warn("NOVA CASINO · cola llena; se omitió la animación",type);
    return;
  }
  pendingAnimations++;
  console.info("NOVA CASINO · animación en cola:",type);
  animationQueue=animationQueue.then(async()=>{
    let video;
    try{
      video=await renderInWorker(type,data);
    }catch(workerError){
      console.error("NOVA CASINO · falló el worker; intentando generación de respaldo:",workerError?.message||workerError);
      video=await renderCasinoAnimation(type,data);
    }
    console.info("NOVA CASINO · video generado:",type,video.length,"bytes");
    await sendGif(chat,video,label);
    console.info("NOVA CASINO · video enviado:",type);
  }).catch(error=>{
    console.error("NOVA CASINO · no se pudo enviar la animación:",error?.stack||error?.message||error);
  }).finally(()=>{
    pendingAnimations=Math.max(0,pendingAnimations-1);
  });
}
async function sendCasinoCard(chat,sendImage,sendText,card,caption){return sendText(chat,caption)}

const dir=path.resolve(process.env.NOVA_CASINO_DATA_DIR||"./data"),file=path.join(dir,"casino.json"),games=new Map();
let queue=Promise.resolve();
async function db(){await mkdir(dir,{recursive:true});try{return JSON.parse(await readFile(file,"utf8"))}catch{return {players:{}}}}
async function save(d){queue=queue.then(async()=>{const t=file+".tmp";await writeFile(t,JSON.stringify(d));await rename(t,file)});return queue}
const fmt=n=>Number(n).toLocaleString("es-MX"),key=p=>String(p).replace(/\D/g,"");
function player(d,k){return d.players[k]|| (d.players[k]={coins:1000,daily:0,wins:0,losses:0})}
const card=()=>({v:["A","2","3","4","5","6","7","8","9","10","J","Q","K"][randomInt(13)],s:["♠️","♥️","♦️","♣️"][randomInt(4)]});
function value(h){let n=0,a=0;for(const c of h){if(c.v==="A"){n+=11;a++}else n+=["J","Q","K"].includes(c.v)?10:Number(c.v)}while(n>21&&a-->0)n-=10;return n}
const hand=h=>h.map(c=>c.v+c.s).join("  ");
export async function handleCasino(chat,phone,raw,sendText,sendGif,sendImage){
 const t=String(raw).trim().toLowerCase(),a=t.split(/\s+/),cmd=a[0],k=key(phone),d=await db(),isNewPlayer=!d.players[k],p=player(d,k),say=m=>sendText(chat,m),bet=Number(a[1]);
 if(["casino","casinó","juegos"].includes(cmd)){await save(d);return sendCasinoCard(chat,sendImage,sendText,{title:"BIENVENIDO",subtitle:"TU SALA PRIVADA DE JUEGO",main:"1,000",detail:"NOVACOINS DE BIENVENIDA"},"🎰 *NOVA CASINO · LAS VEGAS*\n\n💳 saldo · 🎁 diario\n🎰 tragamonedas 100\n🎡 ruleta rojo 100\n🃏 blackjack 100\n🃏 pedir / plantarme\n\nMonedas virtuales sin valor real.")}
 if(["saldo","monedas","balance"].includes(cmd)){if(isNewPlayer)save(d).catch(error=>console.error("NOVA CASINO · no se pudo guardar el nuevo jugador:",error?.message||error));return say("💳 *NOVA CASINO*\n🪙 Saldo: *"+fmt(p.coins)+" NOVACOINS*\n🏆 Victorias: "+p.wins+" · Derrotas: "+p.losses)}
 if(cmd==="diario"){const left=86400000-(Date.now()-p.daily);if(left>0)return say("🎁 Ya reclamaste tu premio. Vuelve en "+Math.floor(left/3600000)+" h "+Math.ceil(left%3600000/60000)+" min.");p.coins+=250;p.daily=Date.now();await save(d);await animateCasino(chat,sendGif,"chest",{},"🎁 COFRE ABIERTO · +250 NOVACOINS");return sendCasinoCard(chat,sendImage,sendText,{title:"COFRE DIARIO",subtitle:"RECOMPENSA RECLAMADA",main:"+250",detail:"NOVACOINS AÑADIDAS"},"🎁✨ *¡PREMIO DIARIO!*\nSaldo: *"+fmt(p.coins)+" NOVACOINS*")}
 if(cmd==="tragamonedas"||cmd==="slots"){if(!Number.isSafeInteger(bet)||bet<10)return say("🎰 Apuesta mínima 10. Ejemplo: *tragamonedas 100*.");if(bet>p.coins)return say("💸 Saldo insuficiente: "+fmt(p.coins));p.coins-=bet;const s=["🍒","🍋","🍇","🔔","💎","7️⃣"],r=[s[randomInt(6)],s[randomInt(6)],s[randomInt(6)]],same=r[0]===r[1]&&r[1]===r[2],pair=!same&&(r[0]===r[1]||r[0]===r[2]||r[1]===r[2]),mult=same?(r[0]==="7️⃣"?12:r[0]==="💎"?8:5):pair?2:0,win=bet*mult;p.coins+=win;if(win>bet)p.wins++;else p.losses++;await save(d);await animateCasino(chat,sendGif,"slots",{symbols:r,win,bet},"🎰 NOVA SLOTS · "+r.join(" "));return sendCasinoCard(chat,sendImage,sendText,{title:same?"¡JACKPOT!":"TRAGAMONEDAS",subtitle:"RESULTADO DE TUS RODILLOS",main:r.join("   "),detail:win?"PREMIO +"+fmt(win)+" NOVACOINS":"SIN PREMIO · APUESTA "+fmt(bet)},"🎰 *NOVA SLOTS*\n"+(same?"💥 *¡JACKPOT!*":pair?"✨ ¡Dos iguales!":"😵 Sin premio.")+"\n"+(win?"🏆 Premio: +"+fmt(win)+" NOVACOINS":"📉 Perdiste "+fmt(bet))+"\n💳 Saldo: *"+fmt(p.coins)+"*")}
 if(cmd==="ruleta"){const choice=a[1],w=Number(a[2]);if(!["rojo","negro","verde"].includes(choice)||!Number.isSafeInteger(w)||w<10)return say("🎡 Usa *ruleta rojo 100*, *ruleta negro 100* o *ruleta verde 100*.");if(w>p.coins)return say("💸 Saldo insuficiente: "+fmt(p.coins));p.coins-=w;const n=randomInt(37),red=new Set([1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36]),color=n===0?"verde":red.has(n)?"rojo":"negro",win=color===choice?w*(choice==="verde"?14:2):0;p.coins+=win;if(win)p.wins++;else p.losses++;await save(d);await animateCasino(chat,sendGif,"roulette",{number:n,color,win,bet:w},"🎡 RULETA · "+n+" "+color.toUpperCase());return sendCasinoCard(chat,sendImage,sendText,{title:"RULETA EUROPEA",subtitle:"LA BOLA HA CAÍDO EN",main:String(n),detail:color.toUpperCase()+" · "+(win?"GANASTE "+fmt(win):"SIN PREMIO")},"🎡 *NOVA ROULETTE*\n🎲 Cayó en *"+n+" · "+color.toUpperCase()+"*\n"+(win?"🎉 ¡GANASTE +"+fmt(win)+"!":"💔 Perdiste "+fmt(w))+" NOVACOINS\n💳 Saldo: *"+fmt(p.coins)+"*")}
 if(cmd==="blackjack"){if(!Number.isSafeInteger(bet)||bet<10)return say("🃏 Usa *blackjack 100* (mínimo 10).");if(games.has(k))return say("Ya tienes partida. Usa *pedir* o *plantarme*.");if(bet>p.coins)return say("💸 Saldo insuficiente.");p.coins-=bet;const g={bet,h:[card(),card()],dealer:[card(),card()]};games.set(k,g);await save(d);await animateCasino(chat,sendGif,"blackjack",{hand:g.h,dealer:g.dealer,playerValue:value(g.h),dealerValue:value([g.dealer[0]]),bet:g.bet,completed:false},"🃏 BLACKJACK · CARTAS REPARTIDAS");return sendCasinoCard(chat,sendImage,sendText,{title:"BLACKJACK 21",subtitle:"MESA DEL CRUPIER",main:String(value(g.h))+" PUNTOS",detail:"TUS CARTAS: "+hand(g.h)},"🃏 *NOVA BLACKJACK*\nTus cartas: "+hand(g.h)+" = *"+value(g.h)+"*\nCrupier: "+hand([g.dealer[0]])+"  🂠\nApuesta: "+fmt(bet)+"\nEscribe *pedir* o *plantarme*.")}
 if(cmd==="pedir"||cmd==="plantarme"){const g=games.get(k);if(!g)return say("No tienes partida. Escribe *blackjack 100*.");if(cmd==="pedir"){g.h.push(card());const v=value(g.h);if(v<=21){await animateCasino(chat,sendGif,"blackjack",{hand:g.h,dealer:g.dealer,playerValue:v,dealerValue:value([g.dealer[0]]),bet:g.bet,completed:false},"🃏 BLACKJACK · NUEVA CARTA");return sendCasinoCard(chat,sendImage,sendText,{title:"BLACKJACK 21",subtitle:"NUEVA CARTA",main:String(v)+" PUNTOS",detail:"TUS CARTAS: "+hand(g.h)},"🃏 "+hand(g.h)+" = *"+v+"*\n¿Otra carta? *pedir* o *plantarme*.")}games.delete(k);p.losses++;await save(d);await animateCasino(chat,sendGif,"blackjack",{hand:g.h,dealer:g.dealer,playerValue:v,dealerValue:value(g.dealer),bet:g.bet,completed:true,win:0,result:"TE PASASTE DE 21"},"💥 BLACKJACK · TE PASASTE DE 21");return sendCasinoCard(chat,sendImage,sendText,{title:"TE PASASTE",subtitle:"BLACKJACK 21",main:String(v)+" PUNTOS",detail:"APUESTA PERDIDA · "+fmt(g.bet)},"💥 *TE PASASTE DE 21*\n"+hand(g.h)+" = "+v+"\nPerdiste "+fmt(g.bet)+" monedas.\nSaldo: "+fmt(p.coins))}while(value(g.dealer)<17)g.dealer.push(card());const x=value(g.h),y=value(g.dealer),won=y>21||x>y,draw=x===y,prize=won?g.bet*2:draw?g.bet:0;p.coins+=prize;if(won)p.wins++;else if(!draw)p.losses++;games.delete(k);await save(d);await animateCasino(chat,sendGif,"blackjack",{hand:g.h,dealer:g.dealer,playerValue:x,dealerValue:y,bet:g.bet,completed:true,win:won?prize-g.bet:0,draw,result:won?"GANASTE":draw?"EMPATE":"GANA EL CRUPIER"},"🃏 BLACKJACK · RESULTADO FINAL");return sendCasinoCard(chat,sendImage,sendText,{title:won?"¡GANASTE!":draw?"EMPATE":"GANA EL CRUPIER",subtitle:"RESULTADO BLACKJACK",main:String(x)+"  VS  "+String(y),detail:(won?"PREMIO +"+fmt(prize-g.bet):draw?"APUESTA DEVUELTA":"SIN PREMIO")+" · SALDO "+fmt(p.coins)},"🃏 *RESULTADO BLACKJACK*\nTú: "+hand(g.h)+" = "+x+"\nCrupier: "+hand(g.dealer)+" = "+y+"\n"+(won?"🏆 ¡GANASTE! +"+fmt(prize-g.bet):draw?"🤝 Empate, apuesta devuelta":"💔 Gana el crupier")+" NOVACOINS\nSaldo: *"+fmt(p.coins)+"*")}
 return null;
}