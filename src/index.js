import "dotenv/config";
import express from "express";
import readline from "node:readline";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomBytes } from "node:crypto";
import {
  sendText, sendDocument, startWhatsApp, resumeWhatsApp, setMessageHandler, getWhatsAppStatus, getWhatsAppQrDataUrl
} from "./whatsapp.js";
import { searchSongs, searchExternalSongs, getSongCatalogPage, sendSongAsFile, testMusicGoogleConnection, warmMusicCatalog } from "./music.js";
import { handleCasino } from "./casino.js";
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

app.get("/luna-api", (_req, res) => {
  res.set("Cache-Control", "no-store");
  res.type("html").send(`<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>NOVA BOT · Prueba Luna API</title><body style="font:16px system-ui;background:#0b111b;color:#f4f7fb;padding:24px"><main style="max-width:440px;margin:auto;background:#172231;padding:22px;border-radius:16px"><h2>NOVA BOT · Luna API</h2><p>Guarda tu API key de Luna de forma privada en este servidor y después prueba la conexión.</p><input id="secret" type="password" placeholder="Clave privada NOVA_CONNECT_SECRET" style="box-sizing:border-box;width:100%;padding:13px;margin:8px 0"><input id="apiKey" type="password" placeholder="API key de Luna" autocomplete="off" style="box-sizing:border-box;width:100%;padding:13px;margin:8px 0"><button id="saveKey" style="padding:13px;width:100%">Guardar API key en Enzonic</button><button id="test" style="padding:13px;width:100%;margin-top:8px">Probar API de Luna</button><pre id="result" style="white-space:pre-wrap;overflow-wrap:anywhere"></pre></main><script>
const $=id=>document.getElementById(id);
$("saveKey").onclick=async()=>{try{$("result").textContent="Guardando clave privada en Enzonic…";const r=await fetch("/luna-api/key",{method:"POST",headers:{"Authorization":"Bearer "+$("secret").value.trim(),"Content-Type":"application/json"},body:JSON.stringify({apiKey:$("apiKey").value.trim()})});const d=await r.json();if(!r.ok)throw Error(d.message||"No se pudo guardar");$("apiKey").value="";$("result").textContent="✅ "+d.message}catch(e){$("result").textContent="❌ "+e.message}};
$("test").onclick=async()=>{try{$("result").textContent="Consultando servidor Luna…";const r=await fetch("/luna-api/test",{method:"POST",headers:{"Authorization":"Bearer "+$("secret").value.trim(),"Content-Type":"application/json"},body:"{}"});const d=await r.json();$("result").textContent=(d.ok?"✅ ":"❌ ")+d.message+"\\nHTTP: "+r.status+" · Código: "+(d.code||"sin código")}catch(e){$("result").textContent="❌ No se pudo completar la prueba: "+e.message}};
</script></body></html>`);
});

async function loadLunaApiKey() {
  const fromEnv = String(process.env.LUNA_DOWNLOAD_API_KEY || "").trim();
  if (fromEnv) return fromEnv;
  const candidates = [path.resolve(process.cwd(), "api-key.json"), path.resolve(process.cwd(), "config", "api-key.json")];
  for (const filePath of candidates) {
    try {
      const parsed = JSON.parse(await readFile(filePath, "utf8"));
      const key = String(parsed?.apiKey || parsed?.api_key || parsed?.key || "").trim();
      if (key) return key;
    } catch (error) {
      if (error?.code !== "ENOENT") console.warn("[LUNA API] No se pudo leer api-key.json:", error.message);
    }
  }
  return "";
}

app.post("/luna-api/key", requireConnectSecret, async (req, res) => {
  res.set("Cache-Control", "no-store");
  const apiKey = String(req.body?.apiKey || "").trim();
  if (apiKey.length < 16 || apiKey.length > 1024) {
    return res.status(400).json({ ok: false, message: "La API key no parece válida. Revisa que esté completa." });
  }
  try {
    const filePath = path.resolve(process.cwd(), "api-key.json");
    await writeFile(filePath, JSON.stringify({ apiKey }, null, 2) + "\n", { encoding: "utf8", mode: 0o600 });
    return res.json({ ok: true, message: "API key guardada en el servidor. No se muestra ni se publica en GitHub." });
  } catch (error) {
    console.error("[LUNA API] No se pudo guardar la clave privada:", String(error?.message || error));
    return res.status(500).json({ ok: false, message: "Enzonic no permitió guardar el archivo privado. Revisa los permisos de archivos del servidor." });
  }
});

app.post("/luna-api/test", requireConnectSecret, async (_req, res) => {
  res.set("Cache-Control", "no-store");
  const apiKey = await loadLunaApiKey();
  if (!apiKey) return res.status(400).json({ ok: false, code: "missing_api_key", message: "No se encontró la clave. Coloca api-key.json en la carpeta principal del servidor, con el campo apiKey." });
  try {
    const response = await fetch("https://apl.boxmine.xyz/api/yt/search?q=prueba", {
      headers: { "X-Client-Name": "luna-bot-v6", "X-API-Key": apiKey, "Accept": "application/json" },
      signal: AbortSignal.timeout(20000)
    });
    const raw = await response.text();
    let data = null;
    try { data = JSON.parse(raw); } catch {}
    if (response.ok) {
      const count = Array.isArray(data) ? data.length
        : Array.isArray(data?.results) ? data.results.length
        : Array.isArray(data?.result) ? data.result.length
        : Array.isArray(data?.videos) ? data.videos.length : null;
      return res.status(200).json({ ok: true, code: "api_key_accepted", message: "El servidor de Luna respondió correctamente. La clave fue aceptada.", httpStatus: response.status, results: count });
    }
    const code = response.status === 401 || response.status === 403 ? "key_rejected"
      : response.status === 404 ? "endpoint_not_found" : "api_http_error";
    const message = code === "key_rejected" ? "Luna rechazó la API key (401/403)."
      : code === "endpoint_not_found" ? "El servidor respondió, pero la ruta de búsqueda no existe."
      : "Luna respondió con HTTP " + response.status + ".";
    return res.status(502).json({ ok: false, code, message, httpStatus: response.status });
  } catch (error) {
    const message = String(error?.message || error);
    const code = /timeout|abort/i.test(message) ? "timeout" : "network_error";
    return res.status(502).json({ ok: false, code, message: code === "timeout" ? "La API de Luna tardó demasiado en responder." : "No se pudo conectar con apl.boxmine.xyz: " + message.slice(0, 140) });
  }
});

function requireConnectSecret(req, res, next) {
  if (!connectSecret) return res.status(503).json({ error: "Falta configurar NOVA_CONNECT_SECRET en Botkeep." });
  const supplied = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (supplied.length !== connectSecret.length || !Buffer.from(supplied).equals(Buffer.from(connectSecret))) {
    return res.status(401).json({ error: "Clave de conexión incorrecta." });
  }
  next();
}

const googleRedirectUri = process.env.GOOGLE_REDIRECT_URI || "https://xhm6r5.bot-keep.xyz/google-drive/callback";
const googleOAuthStates = new Map();
let pendingGoogleRefreshToken = null;

function cleanGoogleEnv(name) {
  let value = String(process.env[name] || "").trim();
  if (value.startsWith(name + "=")) value = value.slice(name.length + 1).trim();
  if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1).trim();
  return value;
}

async function verifyGoogleRefreshToken(clientId, clientSecret, refreshToken) {
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token"
    }),
    signal: AbortSignal.timeout(15000)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.access_token) {
    const code = String(data.error || "unknown");
    const message = code === "invalid_client"
      ? "Google rechazó el ID o secreto del cliente OAuth configurado en Botkeep."
      : code === "invalid_grant"
        ? "Google emitió un token, pero no acepta renovarlo con las credenciales actuales. Esto indica que el cliente OAuth y el token no coinciden, o que Google revocó el permiso."
        : "Google rechazó la validación OAuth: " + code;
    const error = new Error(message);
    error.code = code;
    throw error;
  }
  return true;
}

app.get("/google-drive/diagnostic", requireConnectSecret, (_req, res) => {
  const rawToken = String(process.env.GOOGLE_REFRESH_TOKEN || "");
  const token = cleanGoogleEnv("GOOGLE_REFRESH_TOKEN");
  const clientId = cleanGoogleEnv("GOOGLE_CLIENT_ID");
  const clientSecret = cleanGoogleEnv("GOOGLE_CLIENT_SECRET");
  res.set("Cache-Control", "no-store");
  res.json({
    serviceAccountConfigured: Boolean(process.env.GOOGLE_SERVICE_ACCOUNT_JSON),
    oauth: {
      clientIdConfigured: Boolean(clientId),
      clientIdSuffix: clientId ? clientId.slice(-24) : null,
      clientIdHasWhitespace: /\\s/.test(String(process.env.GOOGLE_CLIENT_ID || "")),
      clientIdHasOuterQuotes: /^(["']).*\\1$/.test(String(process.env.GOOGLE_CLIENT_ID || "").trim()),
      clientSecretConfigured: Boolean(clientSecret),
      clientSecretHasWhitespace: /\\s/.test(String(process.env.GOOGLE_CLIENT_SECRET || "")),
      clientSecretHasOuterQuotes: /^(["']).*\\1$/.test(String(process.env.GOOGLE_CLIENT_SECRET || "").trim()),
      refreshTokenConfigured: Boolean(token),
      refreshTokenLength: token.length,
      refreshTokenHasAssignmentPrefix: /^GOOGLE_REFRESH_TOKEN\s*=/i.test(token),
      refreshTokenHasOuterQuotes: (token.startsWith('"') && token.endsWith('"')) || (token.startsWith("'") && token.endsWith("'")),
      refreshTokenHasWhitespace: /\s/.test(token),
      refreshTokenHasGoogleFormat: /^1\/\//.test(token)
    }
  });
});

app.post("/google-drive/test", requireConnectSecret, async (_req, res) => {
  const clientId = cleanGoogleEnv("GOOGLE_CLIENT_ID");
  const clientSecret = cleanGoogleEnv("GOOGLE_CLIENT_SECRET");
  const refreshToken = cleanGoogleEnv("GOOGLE_REFRESH_TOKEN");
  res.set("Cache-Control", "no-store");
  if (!clientId || !clientSecret || !refreshToken) {
    return res.status(400).json({ ok: false, code: "missing_configuration", message: "Falta una o más variables privadas de Google." });
  }
  try {
    const response = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, refresh_token: refreshToken, grant_type: "refresh_token" }),
      signal: AbortSignal.timeout(15000)
    });
    const data = await response.json().catch(() => ({}));
    if (response.ok && data.access_token) {
      return res.json({ ok: true, code: "token_valid", message: "Google aceptó las credenciales y el token. La conexión OAuth funciona." });
    }
    const code = String(data.error || "unknown");
    const message = code === "invalid_client"
      ? "Google rechazó el ID o secreto del cliente OAuth. El problema está en las credenciales del cliente guardadas en Botkeep."
      : code === "invalid_grant"
        ? "Google rechazó el token de actualización para este cliente. El token está revocado, vencido o fue emitido para otro cliente OAuth."
        : "Google rechazó la conexión OAuth. Código: " + code + (data.error_description ? " · " + String(data.error_description).slice(0, 180) : "");
    return res.status(400).json({ ok: false, code, message });
  } catch (error) {
    return res.status(502).json({ ok: false, code: "network_error", message: "No se pudo contactar a Google: " + String(error.message || error).slice(0, 160) });
  }
});

app.post("/google-drive/music-test", requireConnectSecret, async (_req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    await testMusicGoogleConnection();
    return res.json({
      ok: true,
      code: "music_module_token_valid",
      message: "El módulo musical de NOVA BOT pudo renovar el acceso a Google Drive correctamente."
    });
  } catch (error) {
    const detail = String(error?.message || error);
    const code = /invalid_grant/i.test(detail) ? "invalid_grant"
      : /invalid_client/i.test(detail) ? "invalid_client"
      : /timeout|aborted/i.test(detail) ? "timeout" : "music_auth_error";
    return res.status(502).json({
      ok: false,
      code,
      message: "Falló la autenticación usada por el módulo musical: " + detail.slice(0, 220)
    });
  }
});

app.get("/google-drive", (_req, res) => {
  res.type("html").send(`<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>NOVA BOT · Google Drive</title><body style="font:16px system-ui;background:#0b111b;color:#f4f7fb;padding:24px"><main style="max-width:440px;margin:auto;background:#172231;padding:22px;border-radius:16px"><h2>NOVA BOT · Google Drive</h2><p>Autoriza la cuenta de Google que utilizará NOVA BOT.</p><input id="secret" type="password" placeholder="Clave privada de conexión" style="box-sizing:border-box;width:100%;padding:13px;margin:8px 0"><button id="start" style="padding:13px;width:100%">Conectar Google Drive</button><button id="token" style="padding:13px;width:100%;margin-top:8px">Mostrar token de actualización</button><button id="diagnostic" style="padding:13px;width:100%;margin-top:8px">Revisar configuración (sin mostrar secretos)</button><button id="test" style="padding:13px;width:100%;margin-top:8px">Probar conexión real con Google</button><button id="musicTest" style="padding:13px;width:100%;margin-top:8px">Probar autenticación del módulo musical</button><pre id="result" style="white-space:pre-wrap;overflow-wrap:anywhere"></pre></main><script>
const $=id=>document.getElementById(id);const headers=()=>({"Authorization":"Bearer "+$("secret").value.trim(),"Content-Type":"application/json"});
$("start").onclick=async()=>{try{const r=await fetch("/google-drive/start",{method:"POST",headers:headers(),body:"{}"});const d=await r.json();if(!r.ok)throw Error(d.error||"Error");location.href=d.url}catch(e){$("result").textContent=e.message}};
$("token").onclick=async()=>{try{const r=await fetch("/google-drive/token",{method:"POST",headers:headers(),body:"{}"});const d=await r.json();if(!r.ok)throw Error(d.error||"Error");$("result").textContent="GOOGLE_REFRESH_TOKEN="+d.refreshToken+"\\nCópialo a las variables privadas de Botkeep y después elimina este texto de la pantalla."}catch(e){$("result").textContent=e.message}};
$("diagnostic").onclick=async()=>{try{const r=await fetch("/google-drive/diagnostic",{headers:headers()});const d=await r.json();if(!r.ok)throw Error(d.error||"Error");$("result").textContent=JSON.stringify(d,null,2)}catch(e){$("result").textContent=e.message}};
$("test").onclick=async()=>{try{$("result").textContent="Probando conexión con Google…";const r=await fetch("/google-drive/test",{method:"POST",headers:headers(),body:"{}"});const d=await r.json();$("result").textContent=(d.ok?"✅ ":"❌ ")+d.message}catch(e){$("result").textContent="❌ "+e.message}};\n$("musicTest").onclick=async()=>{try{$("result").textContent="Probando la autenticación exacta del módulo musical…";const r=await fetch("/google-drive/music-test",{method:"POST",headers:headers(),body:"{}"});const d=await r.json();$("result").textContent=(d.ok?"✅ ":"❌ ")+d.message+"\\nCódigo: "+(d.code||r.status)}catch(e){$("result").textContent="❌ "+e.message}};
</script></body></html>`);
});

app.post("/google-drive/start", requireConnectSecret, (_req, res) => {
  const clientId = cleanGoogleEnv("GOOGLE_CLIENT_ID");
  const clientSecret = cleanGoogleEnv("GOOGLE_CLIENT_SECRET");
  if (!clientId || !clientSecret) return res.status(503).json({ error: "Configura GOOGLE_CLIENT_ID y GOOGLE_CLIENT_SECRET en Botkeep." });
  const state = randomBytes(32).toString("hex");
  googleOAuthStates.set(state, Date.now() + 10 * 60 * 1000);
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: googleRedirectUri,
    response_type: "code",
    scope: "https://www.googleapis.com/auth/drive.readonly",
    access_type: "offline",
    prompt: "consent",
    state
  }).toString();
  res.json({ url: url.toString() });
});

app.get("/google-drive/callback", async (req, res) => {
  const { code, state, error } = req.query;
  if (error) return res.status(400).send("Google canceló o rechazó la autorización. Puedes cerrar esta página.");
  const expires = googleOAuthStates.get(String(state || ""));
  if (!expires || expires < Date.now()) return res.status(400).send("La autorización expiró o no es válida. Vuelve a iniciar desde /google-drive.");
  googleOAuthStates.delete(String(state));
  try {
    const response = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code: String(code || ""),
        client_id: cleanGoogleEnv("GOOGLE_CLIENT_ID"),
        client_secret: cleanGoogleEnv("GOOGLE_CLIENT_SECRET"),
        redirect_uri: googleRedirectUri,
        grant_type: "authorization_code"
      })
    });
    const tokens = await response.json();
    if (!response.ok) throw new Error(tokens.error_description || tokens.error || "Google no pudo completar la autorización.");
    if (!tokens.refresh_token) throw new Error("Google no devolvió refresh token. Reinicia la autorización y acepta todos los permisos.");
    // Validar el refresh token recién emitido contra el mismo cliente usado en el callback.
    // Así detectamos invalid_grant antes de que el usuario copie un token a las variables privadas.
    await verifyGoogleRefreshToken(cleanGoogleEnv("GOOGLE_CLIENT_ID"), cleanGoogleEnv("GOOGLE_CLIENT_SECRET"), tokens.refresh_token);
    pendingGoogleRefreshToken = tokens.refresh_token;
    res.set("Cache-Control", "no-store");
    res.type("html").send("<!doctype html><html lang='es'><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><body style='font:16px system-ui;background:#0b111b;color:#f4f7fb;padding:24px'><main style='max-width:440px;margin:auto;background:#172231;padding:22px;border-radius:16px'><h2>✅ Google Drive autorizado y verificado</h2><p>Google aceptó el token recién emitido usando las mismas credenciales privadas de Botkeep. Ahora vuelve a NOVA BOT, pulsa «Mostrar token de actualización» y guarda ese valor como GOOGLE_REFRESH_TOKEN.</p><p>Si la prueba de conexión falla después, el valor guardado en Botkeep no será el mismo token validado aquí.</p><a style='color:#76d9b4' href='/google-drive'>Volver a NOVA BOT</a></main></body></html>");
  } catch (err) {
    res.status(400).send("No se pudo completar OAuth: " + String(err.message || err).replace(/[<>]/g, ""));
  }
});

app.post("/google-drive/token", requireConnectSecret, (_req, res) => {
  if (!pendingGoogleRefreshToken) return res.status(404).json({ error: "Todavía no hay un token pendiente. Primero conecta Google Drive." });
  const refreshToken = pendingGoogleRefreshToken;
  pendingGoogleRefreshToken = null;
  res.json({ refreshToken });
});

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
    const result = await startWhatsApp(mode, phone, { force: req.body?.force === true });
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
<div class="tag">MÚSICA · NOVA MUSIC</div><h1>NOVA BOT</h1><p>Conecta el número exclusivo de WhatsApp. Si detecta una sesión anterior, puedes forzar una vinculación nueva.</p>
<input id="secret" type="password" placeholder="Clave privada de conexión" autocomplete="off">
<button id="save">Entrar al panel</button>
<section id="panel" class="hidden">
<div id="status">Estado: desconectado</div>
<button id="qrBtn">Forzar nueva vinculación con QR</button>
<input id="phone" inputmode="numeric" placeholder="Número con país · México: 52 + 10 dígitos">
<button id="pairBtn" class="secondary">Forzar nueva vinculación con código</button>
<img id="qr" class="hidden" alt="Código QR de WhatsApp">
<div id="code"></div><p id="hint"></p>
</section><small>No compartas esta clave ni el QR/código con nadie.</small>
</main><script>
let secret="";
const $=id=>document.getElementById(id);
async function api(path,method="GET",body){const r=await fetch(path,{method,headers:{"Authorization":"Bearer "+secret,"Content-Type":"application/json"},body:body?JSON.stringify(body):undefined});const d=await r.json();if(!r.ok)throw Error(d.error||"Error de conexión");return d}
$("save").onclick=async()=>{secret=$("secret").value.trim();try{await refresh();$("panel").classList.remove("hidden");$("save").textContent="Actualizar estado"}catch(e){alert(e.message)}};
async function refresh(){const d=await api("/connect/status");$("status").textContent="Estado: "+d.status+(d.lastError?" · "+d.lastError:"");if(d.qr){$("qr").src=d.qr;$("qr").classList.remove("hidden")}if(d.pairingCode){$("code").textContent=d.pairingCode;$("hint").textContent="En WhatsApp: Dispositivos vinculados → Vincular dispositivo → Vincular con número de teléfono."}if(d.linked){$("hint").textContent="¡WhatsApp conectado! La sesión se guardará para próximos reinicios.";$("qr").classList.add("hidden");$("code").textContent=""}}
$("qrBtn").onclick=async()=>{if(!confirm("Esto cerrará la sesión de WhatsApp guardada en este servidor y preparará una vinculación nueva. ¿Continuar?"))return;try{$("code").textContent="";$("qr").classList.add("hidden");$("hint").textContent="Reiniciando sesión y generando QR…";await api("/connect/start","POST",{mode:"qr",force:true});await refresh()}catch(e){alert(e.message)}};
$("pairBtn").onclick=async()=>{const phone=$("phone").value.replace(/\D/g,"");if(!confirm("Esto cerrará la sesión de WhatsApp guardada en este servidor y preparará una vinculación nueva. ¿Continuar?"))return;try{$("qr").classList.add("hidden");$("code").textContent="";$("hint").textContent="Reiniciando sesión y solicitando código…";await api("/connect/start","POST",{mode:"pairing",phone,force:true});await refresh()}catch(e){alert(e.message)}};
setInterval(()=>{if(secret&&!$("panel").classList.contains("hidden"))refresh().catch(()=>{})},3000);
</script></body></html>`;

function helpText(isAdmin) {
  const lines = [
    "🎵 *¡Hola! Soy NOVA BOT*",
    "Puedo buscar canciones del catálogo NOVA MUSIC y enviarlas como archivo por WhatsApp.",
    "",
    "• *buscar artista o título* — buscar en tu catálogo NOVA MUSIC",
    "• *buscarweb artista o título* — buscar en fuentes externas",
    "• *siguiente* / *anterior* — cambiar página de resultados",
    "• *pagina 2* — ir a una página específica",
    "• *enviar 1* — recibir la canción como archivo",
    "• *acceso* — solicitar autorización para recibir música",
    "",
    "🎰 *NOVA CASINO* — escribe *casino* para ver los juegos",
    "• saldo · diario · tragamonedas 100",
    "• Blackjack compartido: blackjack 100 → iniciar → pedir / plantarme",
    "• Ruleta compartida: ruleta abrir → ruleta rojo 100 → ruleta girar",
    "• Mesas compartidas por grupo de WhatsApp"
  ];
  if (isAdmin) lines.push("", "👑 *ADMINISTRACIÓN*", "• dar fichas 521XXXXXXXXXX 5000", "• quitar fichas 521XXXXXXXXXX 500", "• solicitudes", "• aprobar 521XXXXXXXXXX", "• revocar 521XXXXXXXXXX", "• usuarios", "• estado 521XXXXXXXXXX", "• botkeep — estado de recursos", "• botkeep detalles — memoria y actividad del proceso", "• .r — reiniciar NOVA BOT");
  return lines.join("\n");
}

const lastSearch = new Map();
const searchResults = new Map();
const SEARCH_PAGE_SIZE = 25;
function formatSearchPage(chatKey, pageNumber) {
  const result = searchResults.get(chatKey);
  if (!result || !result.songs.length) return null;
  const totalPages = Math.ceil(result.songs.length / SEARCH_PAGE_SIZE);
  const requestedPage = Number(pageNumber) || 1;
  if (requestedPage < 1 || requestedPage > totalPages) return null;
  const page = requestedPage;
  const songs = result.songs.slice((page - 1) * SEARCH_PAGE_SIZE, page * SEARCH_PAGE_SIZE);
  lastSearch.set(chatKey, songs);
  result.page = page;
  const rows = songs.map((song, index) => `${index + 1}. *${song.title || "Sin título"}* — ${song.artist || "Artista desconocido"}${song.album ? " · Álbum: " + song.album : ""}${song.source === "Openverse" ? " · 🌐 Openverse" : ""}`);
  return `🎵 *RESULTADOS NOVA MUSIC*\nBúsqueda: ${result.query}\nPágina ${page} de ${totalPages} · ${result.songs.length} canciones\n\n${rows.join("\n")}\n\nEnvía *enviar 1*, *enviar 2*, etc.\n` + (page < totalPages ? `Siguiente página: *siguiente* o *pagina ${page + 1}*` : "Llegaste al final de los resultados.") + (page > 1 ? `\nPágina anterior: *anterior*` : "");
}
async function denyAndRegister(chat, senderPhone) {
  const result = await requestWhatsAppAccess(senderPhone);
  if (result === "approved") return sendText(chat, "✅ Tu número ya tiene autorización. Escribe *buscar* seguido del título o artista.");
  const contact = adminNumber ? `📲 Contacta al administrador: +${adminNumber}\n\n` : "";
  return sendText(chat, "🔒 *ACCESO NO AUTORIZADO*\n\nPara recibir canciones mediante NOVA BOT necesitas autorización. Tu solicitud quedó registrada y está pendiente de revisión.\n\n" + contact + "Cuando el administrador apruebe tu número podrás pedir canciones por WhatsApp. 🎵\n\n*NOVA MUSIC · NOVA BOT*");
}
async function getBotkeepWorkloadsSummary() {
  const apiKey = String(process.env.BOTKEEP_API_KEY || "").trim();
  if (!apiKey) return "⚠️ Falta BOTKEEP_API_KEY en las variables privadas de Botkeep.";
  let response;
  try {
    response = await fetch("https://api.botkeep.cloud/api/v1/developer/workloads", {
      headers: { Authorization: "Bearer " + apiKey, Accept: "application/json" },
      signal: AbortSignal.timeout(12000)
    });
  } catch (error) {
    return "❌ No se pudo conectar con la API de Botkeep: " + String(error.message || error).slice(0, 140);
  }
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      return "❌ Botkeep rechazó la clave o sus permisos. Revisa que BOTKEEP_API_KEY esté guardada y tenga permiso de lectura de recursos.";
    }
    return "❌ La API de Botkeep respondió HTTP " + response.status + ".";
  }
  let payload;
  try { payload = await response.json(); }
  catch { return "❌ Botkeep respondió con un formato que no es JSON válido."; }
  const list = Array.isArray(payload) ? payload
    : Array.isArray(payload?.workloads) ? payload.workloads
    : Array.isArray(payload?.data) ? payload.data
    : Array.isArray(payload?.items) ? payload.items
    : Array.isArray(payload?.data?.workloads) ? payload.data.workloads
    : null;
  if (!list) {
    const keys = payload && typeof payload === "object" ? Object.keys(payload).slice(0, 12) : [];
    return "✅ API de Botkeep conectada. La respuesta no incluye una lista reconocible de recursos. Campos recibidos: " + (keys.join(", ") || "sin campos");
  }
  if (!list.length) return "✅ API de Botkeep conectada. No aparecen recursos en la cuenta.";
  const rows = list.slice(0, 8).map((item, index) => {
    const safe = (value) => typeof value === "string" || typeof value === "number" ? String(value).slice(0, 70) : "";
    const name = safe(item?.name || item?.identifier || item?.id) || "Recurso " + (index + 1);
    const status = safe(item?.status || item?.state) || "estado no indicado";
    const type = safe(item?.type || item?.runtime);
    return (index + 1) + ". " + name + " — " + status + (type ? " · " + type : "");
  });
  return "🖥️ *BOTKEEP · RECURSOS*\n\n" + rows.join("\n") +
    (list.length > 8 ? "\n… y " + (list.length - 8) + " recursos más." : "") +
    "\n\n✅ Consulta de solo lectura completada.";
}
function formatBytes(value) {
  return (value / 1024 / 1024).toFixed(1) + " MB";
}
function getBotkeepRuntimeDetails() {
  const memory = process.memoryUsage();
  const usage = process.resourceUsage();
  const uptimeSeconds = Math.floor(process.uptime());
  const hours = Math.floor(uptimeSeconds / 3600);
  const minutes = Math.floor((uptimeSeconds % 3600) / 60);
  const seconds = uptimeSeconds % 60;
  return [
    "📊 *NOVA BOT · DETALLES DEL PROCESO*",
    "",
    "*Memoria del proceso Node.js*",
    "• RAM (RSS): " + formatBytes(memory.rss),
    "• Heap usado: " + formatBytes(memory.heapUsed),
    "• Heap reservado: " + formatBytes(memory.heapTotal),
    "• Memoria externa: " + formatBytes(memory.external),
    "",
    "*Actividad desde el último reinicio*",
    "• Tiempo activo: " + hours + " h " + minutes + " min " + seconds + " s",
    "• CPU usuario acumulada: " + (usage.userCPUTime / 1000000).toFixed(1) + " s",
    "• CPU sistema acumulada: " + (usage.systemCPUTime / 1000000).toFixed(1) + " s",
    "• Pico RAM del proceso: " + formatBytes(usage.maxRSS * 1024),
    "",
    "ℹ️ Son métricas del proceso NOVA BOT, no el consumo total ni los límites del servidor Botkeep. La API consultada no ha confirmado un endpoint de telemetría."
  ].join("\\n");
}
async function handleAdminCommand(chat, senderPhone, text) {
  const lower = text.toLowerCase();
  if (lower === "botkeep") return sendText(chat, await getBotkeepWorkloadsSummary());
  if (lower === "botkeep detalles") return sendText(chat, getBotkeepRuntimeDetails());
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
async function handleMessage(chat, rawText, senderPhone, senderName = "") {
  const text = String(rawText || "").trim().replace(/^\\./, "");
  const lower = text.toLowerCase();
  const isAdmin = Boolean(adminNumber && normalizePhone(senderPhone) === adminNumber);
  const searchKey = `${chat}:${normalizePhone(senderPhone)}`;
  // Detectar por el primer término para que errores de formato no silencien los juegos.
  const casinoCommand = /^(casino|casinó|juegos|saldo|monedas|balance|diario|slots|tragamonedas|ruleta|blackjack|pedir|plantarme|iniciar|dar|quitar)(?:\s|$)/.test(lower);
  const isUserCommand = casinoCommand || ["ayuda", "help", "menu", "menú", "acceso"].includes(lower) ||
    /^(lista|lista +[0-9]+)$/.test(lower) || /^(siguiente|anterior|pagina +[0-9]+)$/.test(lower) || lower.startsWith("buscar ") || lower.startsWith("buscarweb ") || lower.startsWith("enviar ");
  const restartCommand = isAdmin && lower === "r";
  const isAdminCommand = isAdmin && (/^(solicitudes|usuarios|botkeep|botkeep detalles)$/.test(lower) ||
    /^(aprobar|revocar|estado) +[+0-9 ()-]+$/.test(lower) || restartCommand);
  // Ignorar desde el inicio cualquier mensaje que no sea un comando reconocido.
  if (!isUserCommand && !isAdminCommand) return;
  if (isAdmin) { const reply = await handleAdminCommand(chat, senderPhone, text); if (reply) return; }
  if (restartCommand) {
    await sendText(chat, "♻️ *NOVA BOT se está reiniciando.*\nEnseguida volverá a conectarse.");
    console.warn("NOVA BOT · reinicio solicitado por el administrador desde WhatsApp.");
    setTimeout(() => process.exit(1), 1500);
    return;
  }
  if (["ayuda","help","menu","menú"].includes(lower)) return sendText(chat, helpText(isAdmin));
  if (casinoCommand) { const casinoReply = await handleCasino(chat, senderPhone, text, sendText, senderName); if (casinoReply !== null) return; }
  if (lower === "acceso" && isAdmin) return sendText(chat, "👑 *ACCESO DE ADMINISTRADOR*\n\nTu número está reconocido como administrador de NOVA BOT. No necesitas solicitar autorización para buscar ni recibir canciones.");
  if (lower === "acceso") return denyAndRegister(chat, senderPhone);
  const listCommand = lower.match(/^lista(?: +([0-9]+))?$/);
  if (listCommand) {
    if (!isAdmin && !(await hasWhatsAppAccess(senderPhone))) return denyAndRegister(chat, senderPhone);
    const page = await getSongCatalogPage(Number(listCommand[1] || 1));
    if (!page.total) return sendText(chat, "📭 Todavía no hay canciones en el catálogo de NOVA MUSIC.");
    lastSearch.set(searchKey, page.songs);
    const rows = page.songs.map((song, i) =>
      `${i + 1}. *${song.title || "Sin título"}* — ${song.artist || "Artista desconocido"}${song.album ? " · " + song.album : ""}`
    );
    return sendText(chat, `🎶 *CATÁLOGO NOVA MUSIC*\nPágina ${page.page} de ${page.totalPages} · ${page.total} canciones\n\n` +
      rows.join("\n") +
      `\n\nPara recibir una canción escribe *enviar 1*, *enviar 2*, etc.\nPara ver otra página: *lista ${Math.min(page.page + 1, page.totalPages)}*.`);
  }
  if (/^(siguiente|anterior|pagina +[0-9]+)$/.test(lower)) {
    if (!isAdmin && !(await hasWhatsAppAccess(senderPhone))) return denyAndRegister(chat, senderPhone);
    const result = searchResults.get(searchKey);
    if (!result) return sendText(chat, "Primero busca un artista o canción con *buscar artista*.");
    const target = lower === "siguiente" ? result.page + 1
      : lower === "anterior" ? result.page - 1
      : Number(lower.match(/^pagina +([0-9]+)$/)[1]);
    const pageText = formatSearchPage(searchKey, target);
    if (!pageText) return sendText(chat, "No hay más páginas en esa dirección.");
    return sendText(chat, pageText);
  }
  const requestsMusic = lower.startsWith("buscar ") || lower.startsWith("buscarweb ") || lower.startsWith("enviar ");
  if (requestsMusic && !isAdmin && !(await hasWhatsAppAccess(senderPhone))) return denyAndRegister(chat, senderPhone);
  if (lower.startsWith("buscarweb ") || lower.startsWith("buscar ")) {
    const isWebSearch = lower.startsWith("buscarweb ");
    const query = text.slice(isWebSearch ? 10 : 7).trim();
    const commandExample = isWebSearch ? "*buscarweb música*" : "*buscar Shakira*";
    if (!query) return sendText(chat, "Escribe qué canción o artista buscas. Ejemplo: " + commandExample);
    const searchStartedAt = Date.now();
    const sourceLabel = isWebSearch ? "fuentes externas" : "catálogo NOVA MUSIC";
    console.info("[NOVA MUSIC] Búsqueda solicitada:", { query, source: sourceLabel, chat: String(chat).endsWith("@g.us") ? "grupo" : "privado" });
    await sendText(chat, "🔎 *NOVA MUSIC*\nBuscando *" + query + "* en " + sourceLabel + "…");
    try {
      const songs = isWebSearch ? await searchExternalSongs(query) : await searchSongs(query);
      console.info("[NOVA MUSIC] Búsqueda terminada:", { query, source: sourceLabel, matches: songs.length, elapsedMs: Date.now() - searchStartedAt });
      if (!songs.length) return sendText(chat, isWebSearch
        ? "No encontré audios disponibles en las fuentes externas para esa búsqueda."
        : "No encontré canciones en tu catálogo NOVA MUSIC. Prueba con otro título o artista.");
      searchResults.set(searchKey, { query, songs, page: 1 });
      return sendText(chat, formatSearchPage(searchKey, 1));
    } catch (error) {
      const errorMessage = String(error?.message || error);
      console.error("[NOVA MUSIC] Error durante la búsqueda:", { query, source: sourceLabel, elapsedMs: Date.now() - searchStartedAt, message: errorMessage, stack: error?.stack || null });
      if (isWebSearch) {
        return sendText(chat, "⚠️ La búsqueda externa no respondió esta vez. Inténtalo de nuevo más tarde. Tu catálogo de Google Drive sigue funcionando con *buscar*.");
      }
      return sendText(chat, "⚠️ No pude consultar tu catálogo NOVA MUSIC. Inténtalo de nuevo en un momento.");
    }
  }
  if (lower.startsWith("enviar ")) {
    const index = Number(text.slice(7).trim()) - 1;
    const songs = lastSearch.get(searchKey) || [];
    if (!Number.isInteger(index) || index < 0 || index >= songs.length) return sendText(chat, "Primero busca una canción con *buscar artista o título*. Después escribe *enviar 1*.");
    await sendText(chat, "⏳ Estoy preparando el archivo de NOVA MUSIC…");
    await sendSongAsFile(songs[index], chat, sendDocument);
    return;
  }
  // Ignorar mensajes que no sean comandos reconocidos.
  return;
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
  // Cargar el catálogo mientras WhatsApp termina de reconectar, sin bloquear el servidor.
  warmMusicCatalog().catch(() => {});
  resumeWhatsApp().then(() => console.log("Revisando sesión guardada de WhatsApp…"))
    .catch((error) => console.log("WhatsApp aún no vinculado:", error.message));
});
