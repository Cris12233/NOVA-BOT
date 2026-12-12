import "dotenv/config";
import express from "express";
import readline from "node:readline";
import {
  sendText, sendDocument, startWhatsApp, resumeWhatsApp, setMessageHandler, getWhatsAppStatus, getWhatsAppQrDataUrl
} from "./whatsapp.js";
import { searchSongs, sendSongAsFile } from "./music.js";
import {
  normalizePhone,
  hasWhatsAppAccess,
  requestWhatsAppAccess,
  listPendingAccess,
  approveWhatsAppAccess,
  revokeWhatsAppAccess,
  listApprovedAccess,
  getWhatsAppAccessStatus
} from "./access.js";

const app = express();
const port = Number(process.env.SERVER_PORT || process.env.PORT || 3000);
const adminNumber = normalizePhone(process.env.NOVA_ADMIN_NUMBER);
const connectSecret = process.env.NOVA_CONNECT_SECRET;

app.use(express.json({ limit: "32kb" }));
app.get("/health", (_req, res) => res.json({ name: "NOVA BOT", status: "online", whatsapp: getWhatsAppStatus().status }));

function requireConnectSecret(req, res, next) {
  if (!connectSecret) return res.status(503).json({ error: "Falta configurar NOVA_CONNECT_SECRET en Botkeep." });
  const supplied = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (supplied.length !== connectSecret.length || !Buffer.from(supplied).equals(Buffer.from(connectSecret))) {
    return res.status(401).json({ error: "Clave de conexión incorrecta." });
  }
  next();
}

app.get("/connect", (_req, res) => {
  res.type("html").send(connectPage);
});
app.get("/connect/status", requireConnectSecret, async (_req, res) => {
  res.json({ ...getWhatsAppStatus(), qr: await getWhatsAppQrDataUrl() });
});
app.post("/connect/start", requireConnectSecret, async (req, res) => {
  try {
    const mode = req.body?.mode;
    const phone = String(req.body?.phone || "").replace(/\D/g, "");
    const result = await startWhatsApp(mode, phone);
    res.json(result);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

const connectPage = `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>NOVA BOT · Conexión</title><style>
*{box-sizing:border-box}body{margin:0;background:#090d14;color:#f3f6fb;font:16px system-ui;display:grid;min-height:100vh;place-items:center;padding:20px}
main{width:min(100%,440px);background:#131b27;border:1px solid #263448;border-radius:20px;padding:24px;box-shadow:0 20px 70px #0008}
h1{margin:0 0 6px;font-size:27px}p{color:#aebbd0;line-height:1.45}.tag{color:#55d6a5;font-size:13px;font-weight:700}
input,button{width:100%;padding:14px;border-radius:11px;border:1px solid #34445b;background:#0b121d;color:white;font:inherit;margin:7px 0}
button{background:#167b60;border:0;font-weight:700;cursor:pointer}.secondary{background:#25364b}.hidden{display:none}#qr{display:block;width:min(100%,300px);margin:18px auto;background:white;padding:10px;border-radius:12px}#code{font-size:30px;letter-spacing:5px;text-align:center;font-weight:800;color:#69e0b2}#status{padding:12px;background:#0b121d;border-radius:10px;margin-top:15px;word-break:break-word}
small{color:#91a0b5}
</style></head><body><main>
<div class="tag">MÚSICA · NOVA MUSIC</div><h1>NOVA BOT</h1><p>Conecta el número exclusivo de WhatsApp. Elige cómo vincularlo.</p>
<input id="secret" type="password" placeholder="Clave privada de conexión" autocomplete="off">
<button id="save">Entrar al panel</button>
<section id="panel" class="hidden">
<div id="status">Estado: desconectado</div>
<button id="qrBtn">Vincular con código QR</button>
<input id="phone" inputmode="numeric" placeholder="Número con país · México: 52 + 10 dígitos">
<button id="pairBtn" class="secondary">Obtener código de 8 dígitos</button>
<img id="qr" class="hidden" alt="Código QR de WhatsApp">
<div id="code"></div><p id="hint"></p>
</section><small>No compartas esta clave ni el QR/código con nadie.</small>
</main><script>
let secret="";
const $=id=>document.getElementById(id);
async function api(path,method="GET",body){const r=await fetch(path,{method,headers:{"Authorization":"Bearer "+secret,"Content-Type":"application/json"},body:body?JSON.stringify(body):undefined});const d=await r.json();if(!r.ok)throw Error(d.error||"Error de conexión");return d}
$("save").onclick=async()=>{secret=$("secret").value.trim();try{await refresh();$("panel").classList.remove("hidden");$("save").textContent="Actualizar estado"}catch(e){alert(e.message)}};
async function refresh(){const d=await api("/connect/status");$("status").textContent="Estado: "+d.status+(d.lastError?" · "+d.lastError:"");if(d.qr){$("qr").src=d.qr;$("qr").classList.remove("hidden")}if(d.pairingCode){$("code").textContent=d.pairingCode;$("hint").textContent="En WhatsApp: Dispositivos vinculados → Vincular dispositivo → Vincular con número de teléfono."}if(d.linked){$("hint").textContent="¡WhatsApp conectado! La sesión se guardará para próximos reinicios.";$("qr").classList.add("hidden");$("code").textContent=""}}
$("qrBtn").onclick=async()=>{try{$("code").textContent="";$("hint").textContent="Generando QR…";await api("/connect/start","POST",{mode:"qr"});await refresh()}catch(e){alert(e.message)}};
$("pairBtn").onclick=async()=>{const phone=$("phone").value.replace(/\D/g,"");try{$("qr").classList.add("hidden");$("hint").textContent="Solicitando código…";await api("/connect/start","POST",{mode:"pairing",phone});await refresh()}catch(e){alert(e.message)}};
setInterval(()=>{if(secret&&!$("panel").classList.contains("hidden"))refresh().catch(()=>{})},3000);
</script></body></html>`;

function helpText(isAdmin) {
  const lines = [
    "🎵 *¡Hola! Soy NOVA BOT*",
    "Puedo buscar canciones del catálogo NOVA MUSIC y enviarlas como archivo por WhatsApp.",
    "",
    "• *buscar artista o título* — buscar canciones",
    "• *enviar 1* — recibir la canción como archivo",
    "• *acceso* — solicitar autorización para recibir música"
  ];
  if (isAdmin) lines.push("", "👑 *ADMINISTRACIÓN*", "• solicitudes", "• aprobar 521XXXXXXXXXX", "• revocar 521XXXXXXXXXX", "• usuarios", "• estado 521XXXXXXXXXX");
  return lines.join("\n");
}

const lastSearch = new Map();
async function denyAndRegister(chat, senderPhone) {
  const result = await requestWhatsAppAccess(senderPhone);
  if (result === "approved") return sendText(chat, "✅ Tu número ya tiene autorización. Escribe *buscar* seguido del título o artista.");
  const contact = adminNumber ? `📲 Contacta al administrador: +${adminNumber}\n\n` : "";
  return sendText(chat, "🔒 *ACCESO NO AUTORIZADO*\n\nPara recibir canciones mediante NOVA BOT necesitas autorización. Tu solicitud quedó registrada y está pendiente de revisión.\n\n" + contact + "Cuando el administrador apruebe tu número podrás pedir canciones por WhatsApp. 🎵\n\n*NOVA MUSIC · NOVA BOT*");
}
async function handleAdminCommand(chat, senderPhone, text) {
  const lower = text.toLowerCase();
  if (lower === "solicitudes") {
    const rows = await listPendingAccess();
    return sendText(chat, rows.length ? "📥 *SOLICITUDES PENDIENTES*\n\n" + rows.map((r,i)=>`${i+1}. +${r.phone}`).join("\n") + "\n\nPara autorizar: *aprobar número*" : "📭 No hay solicitudes pendientes.");
  }
  const approve = lower.match(/^aprobar +([+0-9 ()-]+)$/);
  if (approve) { const phone = await approveWhatsAppAccess(approve[1], senderPhone); return sendText(chat, `✅ El número +${phone} ya puede recibir canciones por WhatsApp.`); }
  const revoke = lower.match(/^revocar +([+0-9 ()-]+)$/);
  if (revoke) { const phone = normalizePhone(revoke[1]); const found = await revokeWhatsAppAccess(phone); return sendText(chat, found ? `🚫 Se revocó el acceso de +${phone}.` : `No encontré el número +${phone} en el registro.`); }
  if (lower === "usuarios") { const rows = await listApprovedAccess(); return sendText(chat, rows.length ? "👥 *USUARIOS AUTORIZADOS*\n\n" + rows.map((r,i)=>`${i+1}. +${r.phone}`).join("\n") : "Todavía no hay usuarios autorizados."); }
  const status = lower.match(/^estado +([+0-9 ()-]+)$/);
  if (status) { const phone = normalizePhone(status[1]); const value = await getWhatsAppAccessStatus(phone); const labels = {approved:"✅ Autorizado",pending:"🕓 Pendiente",revoked:"🚫 Revocado",not_found:"No registrado"}; return sendText(chat, `Estado de +${phone}: ${labels[value] || value}.`); }
  return null;
}
async function handleMessage(chat, rawText, senderPhone) {
  const text = String(rawText || "").trim();
  const lower = text.toLowerCase();
  const isAdmin = Boolean(adminNumber && normalizePhone(senderPhone) === adminNumber);
  const searchKey = `${chat}:${normalizePhone(senderPhone)}`;
  if (isAdmin) { const reply = await handleAdminCommand(chat, senderPhone, text); if (reply) return reply; }
  if (["hola","buenas","hey","holi","menu","menú","ayuda","help"].includes(lower)) return sendText(chat, helpText(isAdmin));
  if (lower === "acceso" && isAdmin) return sendText(chat, "👑 *ACCESO DE ADMINISTRADOR*\n\nTu número está reconocido como administrador de NOVA BOT. No necesitas solicitar autorización para buscar ni recibir canciones.");
  if (lower === "acceso") return denyAndRegister(chat, senderPhone);
  const requestsMusic = lower.startsWith("buscar ") || lower.startsWith("enviar ");
  if (requestsMusic && !isAdmin && !(await hasWhatsAppAccess(senderPhone))) return denyAndRegister(chat, senderPhone);
  if (lower.startsWith("buscar ")) {
    const query = text.slice(7).trim();
    if (!query) return sendText(chat, "Escribe qué canción o artista buscas. Ejemplo: *buscar Shakira*");
    const songs = await searchSongs(query);
    if (!songs.length) return sendText(chat, "No encontré canciones publicadas con ese nombre. Prueba con otro título o artista.");
    lastSearch.set(searchKey, songs);
    return sendText(chat, "🎵 *RESULTADOS NOVA MUSIC*\n\n" + songs.map((s,i)=>`${i+1}. *${s.title || "Sin título"}* — ${s.artist || "Artista desconocido"}`).join("\n") + "\n\nPara recibir una canción como archivo, escribe *enviar 1*, *enviar 2*, etc.");
  }
  if (lower.startsWith("enviar ")) {
    const index = Number(text.slice(7).trim()) - 1;
    const songs = lastSearch.get(searchKey) || [];
    if (!Number.isInteger(index) || index < 0 || index >= songs.length) return sendText(chat, "Primero busca una canción con *buscar artista o título*. Después escribe *enviar 1*.");
    await sendText(chat, "⏳ Estoy preparando el archivo de NOVA MUSIC…");
    await sendSongAsFile(songs[index], chat, sendDocument);
    return;
  }
  return sendText(chat, "🎵 Puedo buscar canciones y enviarlas como archivo por WhatsApp. Escribe *ayuda* para ver los comandos.");
}

setMessageHandler(handleMessage);
 
function showTerminalHelp() {
  console.log("\n🎵 NOVA BOT · VINCULACIÓN DESDE BOTKEEP");
  console.log("Escribe uno de estos comandos en la consola:");
  console.log("  codigo 52XXXXXXXXXX → solicitar código de 8 dígitos");
  console.log("  estado              → ver estado de WhatsApp");
  console.log("  ayuda               → mostrar estas opciones\n");
}

const terminal = readline.createInterface({ input: process.stdin, output: process.stdout });
terminal.on("line", async (line) => {
  const command = line.trim();
  if (!command) return;
  if (command.toLowerCase() === "ayuda") return showTerminalHelp();
  if (command.toLowerCase() === "estado") {
    console.log("Estado de WhatsApp:", getWhatsAppStatus());
    return;
  }
  const pairing = command.match(/^codigo\s+([0-9+ ()-]+)$/i);
  if (pairing) {
    const phone = pairing[1].replace(/\D/g, "");
    try {
      await startWhatsApp("pairing", phone);
      console.log("Solicitando código de vinculación…");
    } catch (error) {
      console.log("No se pudo solicitar el código:", error.message);
    }
    return;
  }
  console.log("Comando no reconocido. Escribe ayuda.");
});

app.listen(port, "0.0.0.0", () => {
  console.log("NOVA BOT escuchando en el puerto " + port);
  showTerminalHelp();
  resumeWhatsApp().then(() => console.log("Revisando sesión guardada de WhatsApp…"))
    .catch((error) => console.log("WhatsApp aún no vinculado:", error.message));
});
