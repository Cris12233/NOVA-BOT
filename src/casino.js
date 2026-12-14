import { randomInt } from "node:crypto";
import { mkdir, readFile, writeFile, rename } from "node:fs/promises";
import path from "node:path";


const CASINO_ANIMATIONS = {
  welcome: "https://media.giphy.com/media/0FeAehEIU4IlCmemsO/giphy.mp4",
  chest: "https://media.giphy.com/media/JXsH7nHCfJOHsi1RpT/giphy.mp4",
  slotsJackpot: "https://media.giphy.com/media/Ce18KspdcaxaKuZ1HC/giphy.mp4",
  slotsWin: "https://media.giphy.com/media/qlotpC5nKBnzyBXJea/giphy.mp4",
  slotsLose: "https://media.giphy.com/media/Y8eFQ9mOSevMj40bQ5/giphy.mp4",
  roulette: "https://media.giphy.com/media/l2SqgVwLpAmvIfMCA/giphy.mp4",
  cards: "https://media.giphy.com/media/GaVmsuUNFRI0wqGcF7/giphy.mp4",
  cardsWin: "https://media.giphy.com/media/fuyVJ7L9KK9UlXsomH/giphy.mp4",
  cardsLose: "https://media.giphy.com/media/V3R0dKjf77uahu9qIo/giphy.mp4"
};
async function animateCasino(chat,sendGif,animation,label){
  if(!sendGif)return;
  const url=CASINO_ANIMATIONS[animation];
  if(!url)return;
  try{await sendGif(chat,url,label)}catch(error){console.error("NOVA CASINO · animación no disponible:",error?.message||error)}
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
 const t=String(raw).trim().toLowerCase(),a=t.split(/\s+/),cmd=a[0],k=key(phone),d=await db(),p=player(d,k),say=m=>sendText(chat,m),bet=Number(a[1]);
 if(["casino","casinó","juegos"].includes(cmd)){await save(d);await animateCasino(chat,sendGif,"welcome","🎰 NOVA CASINO · BIENVENIDO");return sendCasinoCard(chat,sendImage,sendText,{title:"BIENVENIDO",subtitle:"TU SALA PRIVADA DE JUEGO",main:"1,000",detail:"NOVACOINS DE BIENVENIDA"},"🎰 *NOVA CASINO · LAS VEGAS*\n\n💳 saldo · 🎁 diario\n🎰 tragamonedas 100\n🎡 ruleta rojo 100\n🃏 blackjack 100\n🃏 pedir / plantarme\n\nMonedas virtuales sin valor real.")}
 if(["saldo","monedas","balance"].includes(cmd)){await save(d);return sendCasinoCard(chat,sendImage,sendText,{title:"TU SALDO",subtitle:"CUENTA NOVA CASINO",main:fmt(p.coins),detail:"NOVACOINS DISPONIBLES"},"💳 *NOVA CASINO*\n🪙 Saldo: *"+fmt(p.coins)+" NOVACOINS*\n🏆 Victorias: "+p.wins+" · Derrotas: "+p.losses)}
 if(cmd==="diario"){const left=86400000-(Date.now()-p.daily);if(left>0)return say("🎁 Ya reclamaste tu premio. Vuelve en "+Math.floor(left/3600000)+" h "+Math.ceil(left%3600000/60000)+" min.");p.coins+=250;p.daily=Date.now();await save(d);await animateCasino(chat,sendGif,"chest","🎁 COFRE ABIERTO · +250 NOVACOINS");return sendCasinoCard(chat,sendImage,sendText,{title:"COFRE DIARIO",subtitle:"RECOMPENSA RECLAMADA",main:"+250",detail:"NOVACOINS AÑADIDAS"},"🎁✨ *¡PREMIO DIARIO!*\nSaldo: *"+fmt(p.coins)+" NOVACOINS*")}
 if(cmd==="tragamonedas"||cmd==="slots"){if(!Number.isSafeInteger(bet)||bet<10)return say("🎰 Apuesta mínima 10. Ejemplo: *tragamonedas 100*.");if(bet>p.coins)return say("💸 Saldo insuficiente: "+fmt(p.coins));p.coins-=bet;const s=["🍒","🍋","🍇","🔔","💎","7️⃣"],r=[s[randomInt(6)],s[randomInt(6)],s[randomInt(6)]],same=r[0]===r[1]&&r[1]===r[2],pair=!same&&(r[0]===r[1]||r[0]===r[2]||r[1]===r[2]),mult=same?(r[0]==="7️⃣"?12:r[0]==="💎"?8:5):pair?2:0,win=bet*mult;p.coins+=win;if(win>bet)p.wins++;else p.losses++;await save(d);await animateCasino(chat,sendGif,same?(r[0]==="7️⃣"?"slotsJackpot":"slotsWin"):pair?"slotsWin":"slotsLose",same?(r[0]==="7️⃣"?"💎 JACKPOT 777 · "+r.join(" "):"🎉 TRES IGUALES · "+r.join(" ")) :pair?"✨ PAR · "+r.join(" ") :"💔 SIN PREMIO · "+r.join(" "));return sendCasinoCard(chat,sendImage,sendText,{title:same?"¡JACKPOT!":"TRAGAMONEDAS",subtitle:"RESULTADO DE TUS RODILLOS",main:r.join("   "),detail:win?"PREMIO +"+fmt(win)+" NOVACOINS":"SIN PREMIO · APUESTA "+fmt(bet)},"🎰 *NOVA SLOTS*\n"+(same?"💥 *¡JACKPOT!*":pair?"✨ ¡Dos iguales!":"😵 Sin premio.")+"\n"+(win?"🏆 Premio: +"+fmt(win)+" NOVACOINS":"📉 Perdiste "+fmt(bet))+"\n💳 Saldo: *"+fmt(p.coins)+"*")}
 if(cmd==="ruleta"){const choice=a[1],w=Number(a[2]);if(!["rojo","negro","verde"].includes(choice)||!Number.isSafeInteger(w)||w<10)return say("🎡 Usa *ruleta rojo 100*, *ruleta negro 100* o *ruleta verde 100*.");if(w>p.coins)return say("💸 Saldo insuficiente: "+fmt(p.coins));p.coins-=w;const n=randomInt(37),red=new Set([1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36]),color=n===0?"verde":red.has(n)?"rojo":"negro",win=color===choice?w*(choice==="verde"?14:2):0;p.coins+=win;if(win)p.wins++;else p.losses++;await save(d);await animateCasino(chat,sendGif,"roulette","🎡 RULETA · "+n+" "+color.toUpperCase()+" · "+(win?"GANASTE +"+fmt(win):"SIN PREMIO"));return sendCasinoCard(chat,sendImage,sendText,{title:"RULETA EUROPEA",subtitle:"LA BOLA HA CAÍDO EN",main:String(n),detail:color.toUpperCase()+" · "+(win?"GANASTE "+fmt(win):"SIN PREMIO")},"🎡 *NOVA ROULETTE*\n🎲 Cayó en *"+n+" · "+color.toUpperCase()+"*\n"+(win?"🎉 ¡GANASTE +"+fmt(win)+"!":"💔 Perdiste "+fmt(w))+" NOVACOINS\n💳 Saldo: *"+fmt(p.coins)+"*")}
 if(cmd==="blackjack"){if(!Number.isSafeInteger(bet)||bet<10)return say("🃏 Usa *blackjack 100* (mínimo 10).");if(games.has(k))return say("Ya tienes partida. Usa *pedir* o *plantarme*.");if(bet>p.coins)return say("💸 Saldo insuficiente.");p.coins-=bet;const g={bet,h:[card(),card()],dealer:[card(),card()]};games.set(k,g);await save(d);await animateCasino(chat,sendGif,"cards","🃏 BLACKJACK · CARTAS REPARTIDAS · "+hand(g.h)+" · "+value(g.h)+" PUNTOS");return sendCasinoCard(chat,sendImage,sendText,{title:"BLACKJACK 21",subtitle:"MESA DEL CRUPIER",main:String(value(g.h))+" PUNTOS",detail:"TUS CARTAS: "+hand(g.h)},"🃏 *NOVA BLACKJACK*\nTus cartas: "+hand(g.h)+" = *"+value(g.h)+"*\nCrupier: "+hand([g.dealer[0]])+"  🂠\nApuesta: "+fmt(bet)+"\nEscribe *pedir* o *plantarme*.")}
 if(cmd==="pedir"||cmd==="plantarme"){const g=games.get(k);if(!g)return say("No tienes partida. Escribe *blackjack 100*.");if(cmd==="pedir"){g.h.push(card());const v=value(g.h);if(v<=21){await animateCasino(chat,sendGif,"cards","🃏 NUEVA CARTA · "+hand(g.h)+" · "+v+" PUNTOS");return sendCasinoCard(chat,sendImage,sendText,{title:"BLACKJACK 21",subtitle:"NUEVA CARTA",main:String(v)+" PUNTOS",detail:"TUS CARTAS: "+hand(g.h)},"🃏 "+hand(g.h)+" = *"+v+"*\n¿Otra carta? *pedir* o *plantarme*.")}games.delete(k);p.losses++;await save(d);await animateCasino(chat,sendGif,"cardsLose","💥 BLACKJACK · TE PASASTE DE 21 · "+v+" PUNTOS");return sendCasinoCard(chat,sendImage,sendText,{title:"TE PASASTE",subtitle:"BLACKJACK 21",main:String(v)+" PUNTOS",detail:"APUESTA PERDIDA · "+fmt(g.bet)},"💥 *TE PASASTE DE 21*\n"+hand(g.h)+" = "+v+"\nPerdiste "+fmt(g.bet)+" monedas.\nSaldo: "+fmt(p.coins))}while(value(g.dealer)<17)g.dealer.push(card());const x=value(g.h),y=value(g.dealer),won=y>21||x>y,draw=x===y,prize=won?g.bet*2:draw?g.bet:0;p.coins+=prize;if(won)p.wins++;else if(!draw)p.losses++;games.delete(k);await save(d);await animateCasino(chat,sendGif,won?"cardsWin":draw?"cards":"cardsLose",won?"🏆 BLACKJACK · GANASTE · "+x+" VS "+y+" · +"+fmt(prize-g.bet):draw?"🤝 BLACKJACK · EMPATE · "+x+" VS "+y:"💔 BLACKJACK · GANA EL CRUPIER · "+x+" VS "+y);return sendCasinoCard(chat,sendImage,sendText,{title:won?"¡GANASTE!":draw?"EMPATE":"GANA EL CRUPIER",subtitle:"RESULTADO BLACKJACK",main:String(x)+"  VS  "+String(y),detail:(won?"PREMIO +"+fmt(prize-g.bet):draw?"APUESTA DEVUELTA":"SIN PREMIO")+" · SALDO "+fmt(p.coins)},"🃏 *RESULTADO BLACKJACK*\nTú: "+hand(g.h)+" = "+x+"\nCrupier: "+hand(g.dealer)+" = "+y+"\n"+(won?"🏆 ¡GANASTE! +"+fmt(prize-g.bet):draw?"🤝 Empate, apuesta devuelta":"💔 Gana el crupier")+" NOVACOINS\nSaldo: *"+fmt(p.coins)+"*")}
 return null;
}