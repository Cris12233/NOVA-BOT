import { randomInt } from "node:crypto";
import { mkdir, readFile, writeFile, rename } from "node:fs/promises";
import path from "node:path";
import { Worker } from "node:worker_threads";

const ADMIN_PHONE="525577527789";
let animationQueue=Promise.resolve(),pendingAnimations=0;
async function renderInWorker(type,data){
 return new Promise((resolve,reject)=>{
  let settled=false,gotMessage=false;
  const worker=new Worker(new URL("./casino-animation-worker.js",import.meta.url),{workerData:{type,data}});
  const timer=setTimeout(()=>{if(settled)return;settled=true;worker.terminate().catch(()=>{});reject(new Error("La generación de la animación superó 45 segundos."));},45000);
  const finish=(fn,value)=>{if(settled)return;settled=true;clearTimeout(timer);fn(value);};
  worker.once("message",result=>{gotMessage=true;if(result?.error)return finish(reject,new Error(result.error));try{return finish(resolve,Buffer.from(result));}catch(error){return finish(reject,error);}});
  worker.once("error",error=>finish(reject,error));
  worker.once("exit",code=>{if(!gotMessage&&code!==0)finish(reject,new Error("El proceso de animación terminó con código "+code+"."));else if(!gotMessage)finish(reject,new Error("El proceso terminó sin devolver el video."));});
 });
}
function animateCasino(chat,sendGif,type,data,label){
 if(typeof sendGif!=="function")return;
 if(pendingAnimations>=4){console.warn("NOVA CASINO · cola llena; se omitió la animación",type);return;}
 pendingAnimations++;
 animationQueue=animationQueue.then(async()=>{const video=await renderInWorker(type,data);await sendGif(chat,video,label);})
 .catch(error=>console.error("NOVA CASINO · animación fallida:",error?.message||error))
 .finally(()=>{pendingAnimations=Math.max(0,pendingAnimations-1);});
}
async function sendCasinoCard(chat,sendImage,sendText,card,caption){return sendText(chat,caption)}
const dir=path.resolve(process.env.NOVA_CASINO_DATA_DIR||"./data"),file=path.join(dir,"casino.json");
const blackjackTables=new Map(),rouletteTables=new Map();
let queue=Promise.resolve();
async function db(){await mkdir(dir,{recursive:true});try{return JSON.parse(await readFile(file,"utf8"));}catch{return {players:{}};}}
async function save(d){queue=queue.then(async()=>{const t=file+".tmp";await writeFile(t,JSON.stringify(d));await rename(t,file);});return queue;}
const fmt=n=>Number(n).toLocaleString("es-MX"),key=p=>String(p||"").replace(/\D/g,"");
function player(d,k){return d.players[k]||(d.players[k]={coins:1000,daily:0,wins:0,losses:0});}
const card=()=>({v:["A","2","3","4","5","6","7","8","9","10","J","Q","K"][randomInt(13)],s:["♠️","♥️","♦️","♣️"][randomInt(4)]});
function value(h){let n=0,a=0;for(const c of h){if(c.v==="A"){n+=11;a++;}else n+=["J","Q","K"].includes(c.v)?10:Number(c.v);}while(n>21&&a-->0)n-=10;return n;}
const hand=h=>h.map(c=>c.v+c.s).join("  ");
const rouletteColor=n=>n===0?"verde":new Set([1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36]).has(n)?"rojo":"negro";
function currentTurn(table){return table.order.find(id=>!table.players[id].done);}
async function settleBlackjack(chat,table,d,sendText,sendGif){
 while(value(table.dealer)<17)table.dealer.push(card());
 const y=value(table.dealer),rows=[];
 for(const [id,g] of Object.entries(table.players)){
  const p=player(d,id),x=value(g.hand),won=x<=21&&(y>21||x>y),draw=x<=21&&x===y,prize=won?g.bet*2:draw?g.bet:0;
  p.coins+=prize;if(won)p.wins++;else if(!draw)p.losses++;
  rows.push("👤 +"+id+"\n"+hand(g.hand)+" = "+x+" · "+(won?"🏆 +"+fmt(prize-g.bet):draw?"🤝 empate":"💔 -"+fmt(g.bet)));
 }
 await save(d);blackjackTables.delete(chat);
 animateCasino(chat,sendGif,"blackjack",{hand:[],dealer:table.dealer,playerValue:0,dealerValue:y,bet:0,completed:true,win:0,result:"CRUPIER"});
 return sendText(chat,"🃏 *MESA BLACKJACK · RESULTADO*\nCrupier: "+hand(table.dealer)+" = *"+y+"*\n\n"+rows.join("\n\n")+"\n\nLa mesa terminó. Para otra ronda: *blackjack 100*.");
}
export async function handleCasino(chat,phone,raw,sendText,sendGif,sendImage){
 const t=String(raw).trim().toLowerCase(),a=t.split(/\s+/),cmd=a[0],k=key(phone),d=await db(),isNewPlayer=!d.players[k],p=player(d,k),say=m=>sendText(chat,m),bet=Number(a[1]);
 if(["casino","casinó","juegos"].includes(cmd)){if(isNewPlayer)await save(d);return sendCasinoCard(chat,sendImage,sendText,{},"🎰 *NOVA CASINO · LAS VEGAS*\n\n💳 saldo · 🎁 diario\n🎰 tragamonedas 100\n🃏 blackjack 100 — mesa compartida\n   *iniciar* para comenzar y *pedir / plantarme* por turnos\n🎡 ruleta abrir → ruleta rojo 100 → ruleta girar\n\n🪙 Solo el administrador puede dar o quitar fichas.\nMonedas virtuales sin valor real.");}
 if(["saldo","monedas","balance"].includes(cmd)){if(isNewPlayer)save(d).catch(()=>{});return say("💳 *NOVA CASINO*\n🪙 Saldo: *"+fmt(p.coins)+" NOVACOINS*\n🏆 Victorias: "+p.wins+" · Derrotas: "+p.losses);}
 if(cmd==="dar"||cmd==="quitar"){
  if(a[1]!=="fichas")return say("Usa *dar fichas 521XXXXXXXXXX 500* o *quitar fichas 521XXXXXXXXXX 500*.");
  if(k!==ADMIN_PHONE)return say("🚫 Solo el administrador autorizado puede modificar fichas.");
  const target=key(a[2]),amount=Number(a[3]);
  if(!/^\d{10,15}$/.test(target)||!Number.isSafeInteger(amount)||amount<1||amount>100000000)return say("Formato: *"+cmd+" fichas 521XXXXXXXXXX 500* (cantidad entre 1 y 100,000,000).");
  const recipient=player(d,target);
  if(cmd==="quitar"&&recipient.coins<amount)return say("Ese jugador solo tiene "+fmt(recipient.coins)+" NOVACOINS.");
  recipient.coins+=cmd==="dar"?amount:-amount;await save(d);
  return say((cmd==="dar"?"🎁":"➖")+" Se "+(cmd==="dar"?"entregaron ":"retiraron ")+fmt(amount)+" NOVACOINS "+(cmd==="dar"?"a ":"de ")+"+"+target+".\nSaldo actual: *"+fmt(recipient.coins)+"*.");
 }
 if(cmd==="diario"){const left=86400000-(Date.now()-p.daily);if(left>0)return say("🎁 Ya reclamaste tu premio. Vuelve en "+Math.floor(left/3600000)+" h "+Math.ceil(left%3600000/60000)+" min.");p.coins+=250;p.daily=Date.now();await save(d);animateCasino(chat,sendGif,"chest",{},"🎁 COFRE ABIERTO · +250 NOVACOINS");return sendCasinoCard(chat,sendImage,sendText,{},"🎁✨ *¡PREMIO DIARIO!*\nSaldo: *"+fmt(p.coins)+" NOVACOINS*");}
 if(cmd==="tragamonedas"||cmd==="slots"){if(!Number.isSafeInteger(bet)||bet<10)return say("🎰 Apuesta mínima 10. Ejemplo: *tragamonedas 100*.");if(bet>p.coins)return say("💸 Saldo insuficiente: "+fmt(p.coins));p.coins-=bet;const s=["🍒","🍋","🍇","🔔","💎","7️⃣"],r=[s[randomInt(6)],s[randomInt(6)],s[randomInt(6)]],same=r[0]===r[1]&&r[1]===r[2],pair=!same&&(r[0]===r[1]||r[0]===r[2]||r[1]===r[2]),mult=same?(r[0]==="7️⃣"?12:r[0]==="💎"?8:5):pair?2:0,win=bet*mult;p.coins+=win;if(win>bet)p.wins++;else p.losses++;await save(d);animateCasino(chat,sendGif,"slots",{symbols:r,win,bet},"🎰 NOVA SLOTS · "+r.join(" "));return sendCasinoCard(chat,sendImage,sendText,{},"🎰 *NOVA SLOTS*\n"+(same?"💥 *¡JACKPOT!*":pair?"✨ ¡Dos iguales!":"😵 Sin premio.")+"\n"+(win?"🏆 Premio: +"+fmt(win)+" NOVACOINS":"📉 Perdiste "+fmt(bet))+"\n💳 Saldo: *"+fmt(p.coins)+"*");}
 if(cmd==="ruleta"){
  const sub=a[1];
  if(sub==="abrir"){if(rouletteTables.has(chat))return say("🎡 Ya hay una ruleta abierta. Apuesta con *ruleta rojo 100* o *ruleta negro 100*.");rouletteTables.set(chat,{bets:{},opened:Date.now()});return say("🎡 *RULETA ABIERTA*\nCada jugador apuesta con *ruleta rojo 100*, *ruleta negro 100* o *ruleta verde 100*.\nCuando estén listos, escribe *ruleta girar*.");}
  if(sub==="girar"){const table=rouletteTables.get(chat);if(!table)return say("No hay ruleta abierta. Escribe *ruleta abrir*.");const entries=Object.entries(table.bets);if(!entries.length)return say("Todavía nadie ha apostado.");const n=randomInt(37),color=rouletteColor(n),rows=[];for(const [id,b] of entries){const pp=player(d,id),win=b.choice===color?b.amount*(color==="verde"?14:2):0;pp.coins+=win;if(win)pp.wins++;else pp.losses++;rows.push("+"+id+": "+(win?"🏆 +"+fmt(win):"💔 -"+fmt(b.amount))+" NOVACOINS");}await save(d);rouletteTables.delete(chat);animateCasino(chat,sendGif,"roulette",{number:n,color,win:0,bet:0},"🎡 RULETA · "+n+" "+color.toUpperCase());return say("🎡 *LA RULETA CAYÓ EN "+n+" · "+color.toUpperCase()+"*\n\n"+rows.join("\n")+"\n\nMesa cerrada. Escribe *ruleta abrir* para otra ronda.");}
  const choice=sub,amount=Number(a[2]),table=rouletteTables.get(chat);
  if(!["rojo","negro","verde"].includes(choice)||!Number.isSafeInteger(amount)||amount<10)return say("Usa *ruleta abrir* y luego *ruleta rojo 100*, *ruleta negro 100* o *ruleta verde 100*.");
  if(!table)return say("Primero abre la mesa con *ruleta abrir*.");
  if(table.bets[k])return say("Ya apostaste en esta ronda. Espera a que gire la ruleta.");
  if(amount>p.coins)return say("💸 Saldo insuficiente: "+fmt(p.coins));
  p.coins-=amount;table.bets[k]={choice,amount};await save(d);return say("✅ Apuesta registrada: *"+choice+" · "+fmt(amount)+" NOVACOINS*.\nEsperando a los demás. El administrador puede escribir *ruleta girar* cuando estén listos.");
 }
 if(cmd==="blackjack"){
  if(!Number.isSafeInteger(bet)||bet<10)return say("🃏 Usa *blackjack 100* (mínimo 10) para unirte a la mesa compartida.");
  if(blackjackTables.get(chat)?.started)return say("La mesa ya comenzó. Espera a que termine para unirte a la siguiente ronda.");
  if(blackjackTables.get(chat)?.players[k])return say("Ya estás inscrito en esta mesa.");
  if(bet>p.coins)return say("💸 Saldo insuficiente.");
  let table=blackjackTables.get(chat);if(!table){table={players:{},order:[],started:false};blackjackTables.set(chat,table);}
  p.coins-=bet;table.players[k]={bet,hand:[card(),card()],done:false};table.order.push(k);await save(d);
  return say("🃏 *TE UNISTE A LA MESA BLACKJACK*\nJugador: +"+k+"\nApuesta: "+fmt(bet)+" NOVACOINS\nCartas: "+hand(table.players[k].hand)+" = *"+value(table.players[k].hand)+"*\nJugadores inscritos: "+table.order.length+"\n\nCuando todos entren, escribe *iniciar*.");
 }
 if(cmd==="iniciar"){
  const table=blackjackTables.get(chat);if(!table||!Object.keys(table.players).length)return say("No hay jugadores inscritos. Únete con *blackjack 100*.");
  if(table.started)return say("La mesa ya está en juego.");
  table.started=true;table.dealer=[card(),card()];table.turn=0;
  const active=currentTurn(table);
  animateCasino(chat,sendGif,"blackjack",{hand:table.players[active].hand,dealer:table.dealer,playerValue:value(table.players[active].hand),dealerValue:value([table.dealer[0]]),bet:table.players[active].bet,completed:false},"🃏 BLACKJACK · MESA ABIERTA");
  return say("🃏 *¡MESA BLACKJACK INICIADA!*\nCrupier muestra: "+hand([table.dealer[0]])+" · 🂠\nTurno de +"+active+" ("+value(table.players[active].hand)+" puntos).\nEse jugador escribe *pedir* o *plantarme*.");
 }
 if(cmd==="pedir"||cmd==="plantarme"){
  const table=blackjackTables.get(chat);if(!table||!table.started)return say("No hay una mesa activa. Únete con *blackjack 100*.");
  const g=table.players[k];if(!g)return say("No estás inscrito en esta mesa.");
  const active=currentTurn(table);if(active!==k)return say("Espera tu turno. Ahora juega +"+active+".");
  if(cmd==="pedir"){g.hand.push(card());const v=value(g.hand);if(v>21)g.done=true;else{animateCasino(chat,sendGif,"blackjack",{hand:g.hand,dealer:table.dealer,playerValue:v,dealerValue:value([table.dealer[0]]),bet:g.bet,completed:false},"🃏 BLACKJACK · NUEVA CARTA");return say("🃏 +"+k+": "+hand(g.hand)+" = *"+v+"*.\nEscribe *pedir* o *plantarme*.");}}
  else g.done=true;
  const next=currentTurn(table);
  if(next){animateCasino(chat,sendGif,"blackjack",{hand:table.players[next].hand,dealer:table.dealer,playerValue:value(table.players[next].hand),dealerValue:value([table.dealer[0]]),bet:table.players[next].bet,completed:false},"🃏 BLACKJACK · SIGUIENTE TURNO");return say((value(g.hand)>21?"💥 Te pasaste de 21. ":"✅ Turno terminado. ")+"Ahora juega +"+next+".");}
  return settleBlackjack(chat,table,d,sendText,sendGif);
 }
 return null;
}
