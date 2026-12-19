import { renderCasinoAnimation } from "./casino-animation.js";
import { randomInt } from "node:crypto";
import { mkdir, readFile, writeFile, rename } from "node:fs/promises";
import path from "node:path";

const ADMIN_PHONE="525577527789";
function casinoHeader(title,subtitle=""){
 return "╭━━━━━━━━━━━━━━━━━━╮\n     🎰 *NOVA CASINO*\n╰━━━━━━━━━━━━━━━━━━╯\n\n"+title+(subtitle?"\n"+subtitle:"");
}
async function animateCasino(chat,sendGif,type,data,caption){
 if(!sendGif)return;
 try{const video=await renderCasinoAnimation(type,data);await sendGif(chat,video,caption);}
 catch(error){console.error("NOVA CASINO · animación no disponible:",error?.message||error);}
}
function blackjackAnimationData(table,d,active=null,completed=false){
 const dealerPoints=value(table.dealer||[]);
 const players=table.order.map((id,i)=>{
  const g=table.players[id],p=player(d,id),points=value(g.hand);
  const won=completed&&points<=21&&(dealerPoints>21||points>dealerPoints),draw=completed&&points<=21&&points===dealerPoints;
  return {label:"JUGADOR "+(i+1),bet:g.bet,hand:g.hand,reveal:true,points,active:id===active,outcome:completed?(won?"GANÓ":draw?"EMPATE":"PERDIÓ"):"",net:completed?(won?g.bet:draw?0:-g.bet):0,balance:p.coins};
 });
 return {players,dealer:table.dealer||[],completed,result:completed?"RONDA FINALIZADA":"PARTIDA EN CURSO",status:completed?"RESULTADO FINAL":active?"TURNO DEL JUGADOR":"ESPERANDO JUGADORES",summary:completed?"TODOS LOS RESULTADOS INCLUIDOS":""};
}
function blackjackText(table,d,active=null,completed=false){
 const dealer=table.dealer||[],dealerPoints=dealer.length?value(dealer):"—";
 const lines=[casinoHeader(completed?"🏁 *RESULTADO FINAL*":"🃏 *MESA DE BLACKJACK*","━━━━━━━━━━━━━━━━━━━━"),"🂠 *CRUPIER:* "+(completed?hand(dealer)+"  = *"+dealerPoints+"*":table.started?(hand(dealer.slice(0,1))+"  🂠"):"Esperando inicio…"),""];
 for(const [i,id] of table.order.entries()){
  const g=table.players[id],points=value(g.hand),p=player(d,id);
  const won=completed&&points<=21&&(dealerPoints>21||points>dealerPoints),draw=completed&&points<=21&&points===dealerPoints;
  const prize=completed?(won?g.bet*2:draw?g.bet:0):0;
  lines.push((id===active?"▶️":"👤")+" *JUGADOR "+(i+1)+"* · +"+id);
  lines.push("🃏 "+hand(g.hand)+"  = *"+points+" puntos*");
  lines.push("🪙 Apuesta: "+fmt(g.bet)+" NOVACOINS · Saldo: "+fmt(p.coins));
  if(completed)lines.push(won?"🏆 *GANÓ* · +"+fmt(prize-g.bet):draw?"🤝 *EMPATE* · recupera "+fmt(prize):"💔 *PERDIÓ* · -"+fmt(g.bet));
  else if(g.done)lines.push("✅ Turno terminado");
  else if(id===active)lines.push("🎯 *ES SU TURNO*");
  lines.push("");
 }
 if(completed)lines.push("━━━━━━━━━━━━━━━━━━━━","🎩 Crupier: *"+dealerPoints+" puntos*","🎲 Para otra ronda escribe *blackjack 100*.");
 else if(!table.started)lines.push("👥 Jugadores: *"+table.order.length+"*","Cuando estén listos, escribe *iniciar*.");
 else lines.push("🎯 Turno de: *+"+active+"*","Escribe *pedir* o *plantarme*.");
 return lines.join("\n");
}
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
 const y=value(table.dealer);
 for(const [id,g] of Object.entries(table.players)){
  const p=player(d,id),x=value(g.hand),won=x<=21&&(y>21||x>y),draw=x<=21&&x===y,prize=won?g.bet*2:draw?g.bet:0;
  p.coins+=prize;if(won)p.wins++;else if(!draw)p.losses++;
 }
 await save(d);blackjackTables.delete(chat);const sent=await sendText(chat,blackjackText(table,d,null,true));void animateCasino(chat,sendGif,"blackjack",blackjackAnimationData(table,d,null,true),"🏁 NOVA BLACKJACK · RESULTADO FINAL");return sent;
}
export async function handleCasino(chat,phone,raw,sendText,sendGif){
 const t=String(raw).trim().toLowerCase(),a=t.split(/\s+/),cmd=a[0],k=key(phone),d=await db(),isNewPlayer=!d.players[k],p=player(d,k),say=m=>sendText(chat,m),bet=Number(a[1]);
 if(["casino","casinó","juegos"].includes(cmd)){if(isNewPlayer)await save(d);return say(casinoHeader("✨ *BIENVENIDO A LA MESA*","━━━━━━━━━━━━━━━━━━━━")+"\n\n💳 *saldo* — consulta tus NOVACOINS\n🎁 *diario* — reclama +250\n🎰 *tragamonedas 100* — prueba tu suerte\n🃏 *blackjack 100* — únete a la mesa\n   *iniciar* · *pedir* · *plantarme*\n🎡 *ruleta abrir* — abre una ronda\n   *ruleta rojo 100* · *ruleta girar*\n\n👑 Fichas administradas exclusivamente por el administrador.\n_🪙 NOVACOINS son monedas virtuales sin valor real._");}
 if(["saldo","monedas","balance"].includes(cmd)){if(isNewPlayer)save(d).catch(()=>{});return say(casinoHeader("💳 *TU CARTERA*","━━━━━━━━━━━━━━━━━━━━")+"\n\n🪙 Saldo disponible\n      *"+fmt(p.coins)+" NOVACOINS*\n\n🏆 Victorias: *"+p.wins+"*\n💔 Derrotas: *"+p.losses+"*");}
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
 if(cmd==="diario"){const left=86400000-(Date.now()-p.daily);if(left>0)return say("🎁 *PREMIO DIARIO*\n\nYa reclamaste tus fichas.\n⏳ Vuelve en *"+Math.floor(left/3600000)+" h "+Math.ceil(left%3600000/60000)+" min*.");p.coins+=250;p.daily=Date.now();await save(d);return say(casinoHeader("🎁 *¡RECOMPENSA RECLAMADA!*","━━━━━━━━━━━━━━━━━━━━")+"\n\n✨ Recibiste *+250 NOVACOINS*\n💳 Nuevo saldo: *"+fmt(p.coins)+"*");}
 if(cmd==="tragamonedas"||cmd==="slots"){
  if(!Number.isSafeInteger(bet)||bet<10)return say("🎰 Apuesta mínima 10. Ejemplo: *tragamonedas 100*.");
  if(bet>p.coins)return say("💸 Saldo insuficiente: "+fmt(p.coins));
  p.coins-=bet;const s=["🍒","🍋","🍇","🔔","💎","7️⃣"],r=[s[randomInt(6)],s[randomInt(6)],s[randomInt(6)]],same=r[0]===r[1]&&r[1]===r[2],pair=!same&&(r[0]===r[1]||r[0]===r[2]||r[1]===r[2]),mult=same?(r[0]==="7️⃣"?12:r[0]==="💎"?8:5):pair?2:0,win=bet*mult;
  p.coins+=win;if(win>bet)p.wins++;else p.losses++;await save(d);
  const message=casinoHeader("🎰 *TRAGAMONEDAS*","━━━━━━━━━━━━━━━━━━━━")+"\n\n╭──────────────────╮\n   "+r.join("   ")+"\n╰──────────────────╯\n\n"+(same?"💥 *¡JACKPOT! ¡TRES IGUALES!*":pair?"✨ *¡DOS SÍMBOLOS IGUALES!*":"😵 *Esta vez no hubo premio*")+"\n\n🎯 Apuesta: *"+fmt(bet)+" NOVACOINS*\n"+(win?"🏆 Premio: *+"+fmt(win)+" NOVACOINS*":"💸 Pérdida: *-"+fmt(bet)+" NOVACOINS*")+"\n💳 Saldo: *"+fmt(p.coins)+" NOVACOINS*";
  const sent=await say(message);void animateCasino(chat,sendGif,"slots",{symbols:r,win,bet,balance:p.coins},"🎰 NOVA SLOTS · "+r.join("  ")+" · "+(win>0?"PREMIO +"+fmt(win):"SIN PREMIO"));return sent;
 }
 if(cmd==="ruleta"){
  const sub=a[1];
  if(sub==="abrir"){if(rouletteTables.has(chat))return say("🎡 Ya hay una ruleta abierta. Apuesta con *ruleta rojo 100* o *ruleta negro 100*.");const table={bets:{},opened:Date.now()};rouletteTables.set(chat,table);return say(casinoHeader("🎡 *RULETA ABIERTA*","━━━━━━━━━━━━━━━━━━━━")+"\n\nLa mesa está recibiendo apuestas.\n🔴 *ruleta rojo 100*\n⚫ *ruleta negro 100*\n🟢 *ruleta verde 100*\n\nCuando todos hayan apostado, escribe *ruleta girar*.");}
  if(sub==="girar"){
   const table=rouletteTables.get(chat);if(!table)return say("No hay ruleta abierta. Escribe *ruleta abrir*.");
   const entries=Object.entries(table.bets);if(!entries.length)return say("Todavía nadie ha apostado.");
   const n=randomInt(37),color=rouletteColor(n),rows=[];
   for(const [id,b] of entries){const pp=player(d,id),win=b.choice===color?b.amount*(color==="verde"?14:2):0;pp.coins+=win;if(win)pp.wins++;else pp.losses++;rows.push("+"+id+": "+(win?"🏆 +"+fmt(win):"💔 -"+fmt(b.amount))+" NOVACOINS");}
   await save(d);
   const results=entries.map(([id,b])=>{const pp=player(d,id),prize=b.choice===color?b.amount*(color==="verde"?14:2):0;return {label:"JUGADOR",choice:b.choice,bet:b.amount,win:prize,balance:pp.coins};});
   rouletteTables.delete(chat);
   const message=casinoHeader("🎡 *RESULTADO DE LA RULETA*","━━━━━━━━━━━━━━━━━━━━")+"\n\n╭──────────────────╮\n       🎯 *"+n+" · "+color.toUpperCase()+"*\n╰──────────────────╯\n\n"+rows.join("\n")+"\n\n🏁 *Ronda terminada*\nEscribe *ruleta abrir* para jugar otra vez.";
   const sent=await say(message);const totalWin=results.reduce((sum,row)=>sum+row.win,0);
   void animateCasino(chat,sendGif,"roulette",{phase:"spinning",number:n,color,results,win:totalWin},"🎡 RULETA · "+n+" "+color.toUpperCase());return sent;
  }
  const choice=sub,amount=Number(a[2]),table=rouletteTables.get(chat);
  if(!["rojo","negro","verde"].includes(choice)||!Number.isSafeInteger(amount)||amount<10)return say("Usa *ruleta abrir* y luego *ruleta rojo 100*, *ruleta negro 100* o *ruleta verde 100*.");
  if(!table)return say("Primero abre la mesa con *ruleta abrir*.");
  if(table.bets[k])return say("Ya apostaste en esta ronda. Espera a que gire la ruleta.");
  if(amount>p.coins)return say("💸 Saldo insuficiente: "+fmt(p.coins));
  p.coins-=amount;table.bets[k]={choice,amount};await save(d);return say("✅ *APUESTA REGISTRADA*\n\n🎡 Elección: *"+choice.toUpperCase()+"*\n🪙 Apuesta: *"+fmt(amount)+" NOVACOINS*\n👥 Jugadores en mesa: *"+Object.keys(table.bets).length+"*\n\n_Espera a que el administrador gire la ruleta._");
 }
 if(cmd==="blackjack"){
  if(!Number.isSafeInteger(bet)||bet<10)return say("🃏 Usa *blackjack 100* (mínimo 10) para unirte a la mesa compartida.");
  if(blackjackTables.get(chat)?.started)return say("La mesa ya comenzó. Espera a que termine para unirte a la siguiente ronda.");
  if(blackjackTables.get(chat)?.players[k])return say("Ya estás inscrito en esta mesa.");
  if(bet>p.coins)return say("💸 Saldo insuficiente.");
  let table=blackjackTables.get(chat);if(!table){table={players:{},order:[],started:false,dealer:[]};blackjackTables.set(chat,table);}
  p.coins-=bet;table.players[k]={bet,hand:[card(),card()],done:false};table.order.push(k);await save(d);
  return say(blackjackText(table,d));
 }
 if(cmd==="iniciar"){
  const table=blackjackTables.get(chat);if(!table||!Object.keys(table.players).length)return say("No hay jugadores inscritos. Únete con *blackjack 100*.");
  if(table.started)return say("La mesa ya está en juego.");
  table.started=true;table.dealer=[card(),card()];
  const active=currentTurn(table);const sent=await say(blackjackText(table,d,active,false));void animateCasino(chat,sendGif,"blackjack",blackjackAnimationData(table,d,active,false),"🃏 NOVA BLACKJACK · CARTAS REPARTIDAS");return sent;
 }
 if(cmd==="pedir"||cmd==="plantarme"){
  const table=blackjackTables.get(chat);if(!table||!table.started)return say("No hay una mesa activa. Únete con *blackjack 100*.");
  const g=table.players[k];if(!g)return say("No estás inscrito en esta mesa.");
  const active=currentTurn(table);if(active!==k)return say("Espera tu turno. Ahora juega +"+active+".");
  if(cmd==="pedir"){g.hand.push(card());const v=value(g.hand);if(v<=21){const sent=await say(blackjackText(table,d,k,false));void animateCasino(chat,sendGif,"blackjack",blackjackAnimationData(table,d,k,false),"🃏 NOVA BLACKJACK · NUEVA CARTA");return sent;}g.done=true;}
  else g.done=true;
  const next=currentTurn(table);
  if(next){const sent=await say(blackjackText(table,d,next,false));void animateCasino(chat,sendGif,"blackjack",blackjackAnimationData(table,d,next,false),"🃏 NOVA BLACKJACK · SIGUIENTE TURNO");return sent;}
  return settleBlackjack(chat,table,d,sendText,sendGif);
 }
 return null;
}
