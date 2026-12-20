import { randomInt } from "node:crypto";
import { mkdir, readFile, writeFile, rename } from "node:fs/promises";
import path from "node:path";

const ADMIN_PHONE="525577527789";
const fmt=n=>Number(n).toLocaleString("es-MX");
const key=p=>String(p||"").replace(/\D/g,"");
const displayName=(name,phone)=>String(name||"").replace(/[\\*_~`]/g,"").trim().slice(0,28)||("+"+phone);
const mention=id=>"@"+key(id);
const dir=path.resolve(process.env.NOVA_CASINO_DATA_DIR||"./data"),file=path.join(dir,"casino.json");
const blackjackTables=new Map(),rouletteTables=new Map();
let queue=Promise.resolve();

function header(title,subtitle=""){
 return "╭━━━━━━━━━━━━━━━━━━━━╮\n     🎰 *NOVA CASINO*\n╰━━━━━━━━━━━━━━━━━━━━╯\n\n"+title+(subtitle?"\n"+subtitle:"");
}
function panel(lines){
 return "╭────────────────────╮\n"+lines.map(x=>"  "+x).join("\n")+"\n╰────────────────────╯";
}
async function db(){await mkdir(dir,{recursive:true});try{return JSON.parse(await readFile(file,"utf8"));}catch{return {players:{}};}}
async function save(d){queue=queue.then(async()=>{const t=file+".tmp";await writeFile(t,JSON.stringify(d));await rename(t,file);});return queue;}
function player(d,k){return d.players[k]||(d.players[k]={coins:1000,daily:0,wins:0,losses:0});}
const card=()=>({v:["A","2","3","4","5","6","7","8","9","10","J","Q","K"][randomInt(13)],s:["♠️","♥️","♦️","♣️"][randomInt(4)]});
function value(h){let n=0,a=0;for(const c of h){if(c.v==="A"){n+=11;a++;}else n+=["J","Q","K"].includes(c.v)?10:Number(c.v);}while(n>21&&a-->0)n-=10;return n;}
const hand=h=>h.map(c=>c.v+c.s).join("  ");
const rouletteColor=n=>n===0?"verde":new Set([1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36]).has(n)?"rojo":"negro";
function currentTurn(table){return table.order.find(id=>!table.players[id].done);}

function blackjackText(table,d,active=null,completed=false){
 const dealer=table.dealer||[],dealerPoints=dealer.length?value(dealer):"—";
 const lines=[header(completed?"🏁 *MESA CERRADA*":"🃏 *BLACKJACK*","✦━━━━━━━━━━━━━━━━━━✦")];
 lines.push("*CRUPIER*");
 lines.push(completed?("🂠 "+hand(dealer)+"  ·  *"+dealerPoints+" puntos*"):table.started?("🂠 "+hand(dealer.slice(0,1))+"  🂠"):"Esperando a que inicie la mesa…");
 lines.push(" ");
 for(const [i,id] of table.order.entries()){
  const g=table.players[id],points=value(g.hand),p=player(d,id);
  const won=completed&&points<=21&&(dealerPoints>21||points>dealerPoints),draw=completed&&points<=21&&points===dealerPoints;
  const prize=completed?(won?g.bet*2:draw?g.bet:0):0;
  lines.push((id===active?"🔸":"👤")+" *"+mention(id)+"*");
  lines.push(panel(["🃏 "+hand(g.hand),"🎯 Puntos: *"+points+"*","🪙 Apuesta: "+fmt(g.bet),"💳 Saldo: "+fmt(p.coins)]));
  if(completed)lines.push(won?"🏆 *VICTORIA*  ·  +"+fmt(prize-g.bet)+" NOVACOINS":draw?"🤝 *EMPATE*  ·  recuperas "+fmt(prize):"💔 *DERROTA*  ·  -"+fmt(g.bet)+" NOVACOINS");
  else if(g.done)lines.push("☑️ Turno terminado");
  else if(id===active)lines.push("👉 *TU TURNO*");
  lines.push(" ");
 }
 if(completed)lines.push("✦ *RONDA FINALIZADA* ✦","Crupier: *"+dealerPoints+" puntos*","Juega otra ronda con *.blackjack 100*.");
 else if(!table.started)lines.push("👥 Participantes: *"+table.order.length+"*","Cuando estén listos, escribe *.iniciar*.");
 else lines.push("🎯 Turno: *"+(active?mention(active):"—")+"*","Usa *.pedir* o *.plantarme*.");
 return lines.join("\n");
}
async function settleBlackjack(chat,table,d,sendText){
 while(value(table.dealer)<17)table.dealer.push(card());
 const y=value(table.dealer);
 for(const [id,g] of Object.entries(table.players)){
  const p=player(d,id),x=value(g.hand),won=x<=21&&(y>21||x>y),draw=x<=21&&x===y,prize=won?g.bet*2:draw?g.bet:0;
  p.coins+=prize;if(won)p.wins++;else if(!draw)p.losses++;
 }
 await save(d);blackjackTables.delete(chat);
 await sendText(chat,blackjackText(table,d,null,true));return true;
}

export async function handleCasino(chat,phone,raw,sendText,senderName=""){
 const t=String(raw).trim().toLowerCase(),a=t.split(/\s+/),cmd=a[0],k=key(phone),d=await db(),isNewPlayer=!d.players[k],p=player(d,k),name=displayName(senderName,k),say=m=>sendText(chat,m,[...String(m).matchAll(/@(\\d{10,15})/g)].map(match=>match[1])),bet=Number(a[1]);
p.name=name;
 if(["casino","casinó","juegos"].includes(cmd)){
  if(isNewPlayer)await save(d);
  return say(header("✨ *BIENVENIDO A LA MESA*","✦━━━━━━━━━━━━━━━━━━✦")+"\n\n💳 *.saldo* — tu cartera\n🎁 *.diario* — reclama +250\n🎰 *.tragamonedas 100* — juega slots\n🃏 *.blackjack 100* — entra a la mesa\n   *.iniciar* · *.pedir* · *.plantarme*\n🎡 *.ruleta abrir* — nueva ronda\n   *.ruleta rojo 100* · *.ruleta girar*\n\n👑 *NOVA CASINO* · Que comience el juego.");
 }
 if(["saldo","monedas","balance"].includes(cmd)){
  if(isNewPlayer)save(d).catch(()=>{});
  return say(header("💳 *TU CARTERA*","✦━━━━━━━━━━━━━━━━━━✦")+"\n\n"+panel(["🪙 NOVACOINS","*"+fmt(p.coins)+"*","🏆 Victorias: "+p.wins,"💔 Derrotas: "+p.losses]));
 }
 if(cmd==="dar"||cmd==="quitar"){
  if(a[1]!=="fichas")return say("Usa *.dar fichas 521XXXXXXXXXX 500* o *.quitar fichas 521XXXXXXXXXX 500*.");
  if(k!==ADMIN_PHONE)return say("🚫 Solo el administrador autorizado puede modificar fichas.");
  const target=key(a[2]),amount=Number(a[3]);
  if(!/^\d{10,15}$/.test(target)||!Number.isSafeInteger(amount)||amount<1||amount>100000000)return say("Formato: *."+cmd+" fichas 521XXXXXXXXXX 500* (cantidad entre 1 y 100,000,000).");
  const recipient=player(d,target);
  if(cmd==="quitar"&&recipient.coins<amount)return say("Ese jugador solo tiene "+fmt(recipient.coins)+" NOVACOINS.");
  recipient.coins+=cmd==="dar"?amount:-amount;await save(d);
  return say(header(cmd==="dar"?"🎁 *FICHAS ENTREGADAS*":"➖ *FICHAS RETIRADAS*")+"\n\n"+fmt(amount)+" NOVACOINS "+(cmd==="dar"?"para ":"retiradas de ")+"+"+target+".\n💳 Saldo: *"+fmt(recipient.coins)+"*");
 }
 if(cmd==="diario"){
  const left=86400000-(Date.now()-p.daily);
  if(left>0)return say(header("🎁 *PREMIO DIARIO*")+"\n\nYa reclamaste tus fichas.\n⏳ Vuelve en *"+Math.floor(left/3600000)+" h "+Math.ceil(left%3600000/60000)+" min*.");
  p.coins+=250;p.daily=Date.now();await save(d);
  return say(header("🎁 *¡RECOMPENSA RECLAMADA!*","✦━━━━━━━━━━━━━━━━━━✦")+"\n\n"+panel(["✨ +250 NOVACOINS","💳 Nuevo saldo: *"+fmt(p.coins)+"*"]));
 }
 if(cmd==="tragamonedas"||cmd==="slots"){
  if(!Number.isSafeInteger(bet)||bet<10)return say("🎰 Apuesta mínima 10. Ejemplo: *.tragamonedas 100*.");
  if(bet>p.coins)return say("💸 Saldo insuficiente: "+fmt(p.coins));
  p.coins-=bet;const s=["🍒","🍋","🍇","🔔","💎","7️⃣"],r=[s[randomInt(6)],s[randomInt(6)],s[randomInt(6)]],same=r[0]===r[1]&&r[1]===r[2],pair=!same&&(r[0]===r[1]||r[0]===r[2]||r[1]===r[2]),mult=same?(r[0]==="7️⃣"?12:r[0]==="💎"?8:5):pair?2:0,win=bet*mult;
  p.coins+=win;if(win>bet)p.wins++;else p.losses++;await save(d);
  return say(header("🎰 *TRAGAMONEDAS*","✦━━━━━━━━━━━━━━━━━━✦")+"\n\n"+panel(["┏━━━━━━━━━━━━━━┓","┃  "+r.join("   ")+"  ┃","┗━━━━━━━━━━━━━━┛"])+"\n\n"+(same?"💥 *¡¡¡ JACKPOT !!!*":pair?"✨ *¡DOS SÍMBOLOS IGUALES!*":"😵 *Esta vez no hubo premio*")+"\n\n🎯 Apuesta: *"+fmt(bet)+" NOVACOINS*\n"+(win?"🏆 Premio: *+"+fmt(win)+" NOVACOINS*":"💸 Pérdida: *-"+fmt(bet)+" NOVACOINS*")+"\n💳 Saldo: *"+fmt(p.coins)+" NOVACOINS*");
 }
 if(cmd==="ruleta"){
  const sub=a[1];
  if(sub==="abrir"){
   if(rouletteTables.has(chat))return say("🎡 Ya hay una ruleta abierta. Apuesta con *.ruleta rojo 100* o *.ruleta negro 100*.");
   rouletteTables.set(chat,{bets:{},opened:Date.now()});
   return say(header("🎡 *RULETA ABIERTA*","✦━━━━━━━━━━━━━━━━━━✦")+"\n\nLa mesa está recibiendo apuestas.\n\n🔴 *.ruleta rojo 100*\n⚫ *.ruleta negro 100*\n🟢 *.ruleta verde 100*\n\nCuando todos hayan apostado, escribe *.ruleta girar*.");
  }
  if(sub==="girar"){
   const table=rouletteTables.get(chat);if(!table)return say("No hay ruleta abierta. Escribe *.ruleta abrir*.");
   const entries=Object.entries(table.bets);if(!entries.length)return say("Todavía nadie ha apostado.");
   const n=randomInt(37),color=rouletteColor(n),rows=[];
   for(const [id,b] of entries){const pp=player(d,id),win=b.choice===color?b.amount*(color==="verde"?14:2):0;pp.coins+=win;if(win)pp.wins++;else pp.losses++;rows.push((win?"🏆":"💔")+" *"+mention(id)+"*  ·  "+(win?"+"+fmt(win):"-"+fmt(b.amount))+" fichas");}
   await save(d);rouletteTables.delete(chat);
   const result=header("🎡 *RESULTADO DE LA RULETA*","✦━━━━━━━━━━━━━━━━━━✦")+"\n\n"+panel(["NÚMERO GANADOR","*"+(color==="rojo"?"🔴":color==="negro"?"⚫":"🟢")+" "+n+" · "+color.toUpperCase()+"*"])+"\n\n"+rows.join("\n")+"\n\n🏁 *RONDA FINALIZADA*\nEscribe *.ruleta abrir* para jugar otra vez.";
   return say(result);
  }
  const choice=sub,amount=Number(a[2]),table=rouletteTables.get(chat);
  if(!["rojo","negro","verde"].includes(choice)||!Number.isSafeInteger(amount)||amount<10)return say("Usa *.ruleta abrir* y luego *.ruleta rojo 100*, *.ruleta negro 100* o *.ruleta verde 100*.");
  if(!table)return say("Primero abre la mesa con *.ruleta abrir*.");
  if(table.bets[k])return say("Ya apostaste en esta ronda. Espera a que gire la ruleta.");
  if(amount>p.coins)return say("💸 Saldo insuficiente: "+fmt(p.coins));
  p.coins-=amount;table.bets[k]={choice,amount,name};await save(d);
  return say(header("✅ *APUESTA REGISTRADA*")+"\n\n🎡 Elección: *"+choice.toUpperCase()+"*\n🪙 Apuesta: *"+fmt(amount)+" NOVACOINS*\n👥 Jugadores: *"+Object.keys(table.bets).length+"*\n\n_Espera a que el administrador gire la ruleta._");
 }
 if(cmd==="blackjack"){
  if(!Number.isSafeInteger(bet)||bet<10)return say("🃏 Usa *.blackjack 100* (mínimo 10) para unirte a la mesa compartida.");
  if(blackjackTables.get(chat)?.started)return say("La mesa ya comenzó. Espera a la siguiente ronda.");
  if(blackjackTables.get(chat)?.players[k])return say("Ya estás inscrito en esta mesa.");
  if(bet>p.coins)return say("💸 Saldo insuficiente.");
  let table=blackjackTables.get(chat);if(!table){table={players:{},order:[],started:false,dealer:[]};blackjackTables.set(chat,table);}
  p.coins-=bet;table.players[k]={bet,name,hand:[card(),card()],done:false};table.order.push(k);await save(d);
  return say(blackjackText(table,d));
 }
 if(cmd==="iniciar"){
  const table=blackjackTables.get(chat);if(!table||!Object.keys(table.players).length)return say("No hay jugadores inscritos. Únete con *.blackjack 100*.");
  if(table.started)return say("La mesa ya está en juego.");
  table.started=true;table.dealer=[card(),card()];
  return say(blackjackText(table,d,currentTurn(table)));
 }
 if(cmd==="pedir"||cmd==="plantarme"){
  const table=blackjackTables.get(chat);if(!table||!table.started)return say("No hay una mesa activa. Únete con *.blackjack 100*.");
  const g=table.players[k];if(!g)return say("No estás inscrito en esta mesa.");
  const active=currentTurn(table);if(active!==k)return say("Espera tu turno. Ahora juega "+mention(active)+".");
  if(cmd==="pedir"){g.hand.push(card());const v=value(g.hand);if(v<=21){await save(d);return say(blackjackText(table,d,k,false));}g.done=true;}
  else g.done=true;
  const next=currentTurn(table);
  if(next){await save(d);return say(blackjackText(table,d,next,false));}
  return settleBlackjack(chat,table,d,sendText);
 }
 return null;
}
