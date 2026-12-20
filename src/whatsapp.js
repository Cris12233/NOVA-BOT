import makeWASocket, { DisconnectReason, useMultiFileAuthState, Browsers, normalizeMessageContent } from "@whiskeysockets/baileys";
import pino from "pino";
import QRCode from "qrcode";
import path from "node:path";
import { rm } from "node:fs/promises";

const authDir = path.resolve(process.env.BOT_AUTH_DIR || "./bot_session_nova");
let sock = null;
let connectionState = "disconnected";
let qrValue = null;
let pairingCode = null;
let lastError = null;
let starting = false;
let pairingRequested = false;
let currentMode = null;
let messageHandler = null;
const processStartedAt = Date.now();

export function setMessageHandler(handler) { messageHandler = handler; }

function getRecognizedCommand(value) {
  const raw = String(value || "").trim();
  // Solo ejecutar comandos escritos con un punto al principio.
  if (!raw.startsWith(".")) return null;
  const text = raw.slice(1).trim();
  if (!text) return null;
  return /^(?:ayuda|help|menu|menú|acceso|casino|casinó|juegos|saldo|monedas|balance|diario|slots(?:\s+\d+)?|tragamonedas|r|ruleta(?:\s+(?:abrir|girar|rojo(?:\s+\d+)?|negro(?:\s+\d+)?|verde(?:\s+\d+)?))?|blackjack(?:\s+\d+)?|pedir|plantarme|iniciar|dar\s+fichas\s+[+0-9 ()-]+\s+\d+|quitar\s+fichas\s+[+0-9 ()-]+\s+\d+|lista(?:\s+\d+)?|siguiente|anterior|pagina\s+\d+|buscar(?:\s+[\s\S]+)?|enviar\s+\d+|solicitudes|usuarios|botkeep(?:\s+detalles)?|aprobar\s+[+0-9 ()-]+|revocar\s+[+0-9 ()-]+|estado\s+[+0-9 ()-]+)$/i.test(text) ? text : null;
}
export async function resumeWhatsApp() {
  const startedAt = Date.now();
  console.info("NOVA BOT · revisando sesión guardada de WhatsApp…");
  const { state } = await useMultiFileAuthState(authDir);
  console.info("NOVA BOT · sesión revisada:", { elapsedMs: Date.now() - startedAt, registered: Boolean(state.creds.registered) });
  if (state.creds.registered) return startWhatsApp("qr");
  return getWhatsAppStatus();
}

export function getWhatsAppStatus() {
  return {
    status: connectionState,
    mode: currentMode,
    linked: connectionState === "connected",
    pairingCode,
    lastError
  };
}

export async function getWhatsAppQrDataUrl() {
  if (!qrValue) return null;
  return QRCode.toDataURL(qrValue, { width: 320, margin: 2 });
}

export async function startWhatsApp(mode = "qr", phone = "", options = {}) {
  const force = options?.force === true;
  if (starting) throw new Error("Hay una conexión iniciándose. Espera unos segundos y vuelve a intentarlo.");
  if (connectionState === "connected" && !force) throw new Error("NOVA BOT ya está conectado a WhatsApp.");
  if (!["qr", "pairing"].includes(mode)) throw new Error("Método de conexión no válido.");
  if (mode === "pairing" && !/^\d{10,15}$/.test(phone)) {
    throw new Error("Escribe el número completo con código de país, solo números. México: 52 + 10 dígitos.");
  }

  starting = true;
  const connectionStartedAt = Date.now();
  console.info("NOVA BOT · iniciando conexión WhatsApp:", { mode, secondsSinceProcessStart: Math.round((connectionStartedAt - processStartedAt) / 1000) });
  currentMode = mode;
  pairingCode = null;
  qrValue = null;
  pairingRequested = false;
  lastError = null;
  connectionState = "connecting";

  try {
    // La opción forzada desconecta cualquier sesión activa y comienza una vinculación limpia.
    if (force || mode === "pairing") {
      const previousSocket = sock;
      sock = null;
      if (previousSocket) {
        try { previousSocket.end(undefined); } catch {}
      }
      await rm(authDir, { recursive: true, force: true });
      console.info("NOVA BOT · vinculación nueva: sesión local anterior reiniciada.");
    }
    const authStartedAt = Date.now();
    const { state, saveCreds } = await useMultiFileAuthState(authDir);
    console.info("NOVA BOT · credenciales listas:", { elapsedMs: Date.now() - authStartedAt, registered: Boolean(state.creds.registered) });
    sock = makeWASocket({
      auth: state,
      logger: pino({ level: "silent" }),
      browser: Browsers.macOS("Chrome"),
      markOnlineOnConnect: false,
      syncFullHistory: false
    });

    const activeSocket = sock;
    console.info("NOVA BOT · socket WhatsApp creado:", { elapsedMs: Date.now() - connectionStartedAt });
    sock.ev.on("creds.update", saveCreds);

    sock.ev.on("connection.update", async (update) => {
      if (sock !== activeSocket) return;
      if (update.qr && mode === "qr") {
        qrValue = update.qr;
        connectionState = "waiting_qr";
        try {
          const terminalQr = await QRCode.toString(update.qr, { type: "utf8" });
          console.log("\n📱 NOVA BOT · ESCANEA ESTE CÓDIGO QR DESDE WHATSAPP\n");
          console.log(terminalQr);
          console.log("Abre WhatsApp → Dispositivos vinculados → Vincular dispositivo.\n");
        } catch (error) {
          console.error("No se pudo mostrar el QR en la terminal:", error.message);
        }
      }
      // En Baileys, el evento "qr" también se emite en modo de código.
      // La documentación oficial indica usarlo como señal para pedir el código,
      // no el evento "connecting" ni una espera manual del WebSocket.
      if (update.qr && mode === "pairing" && !pairingCode && !pairingRequested && !state.creds.registered) {
        pairingRequested = true;
        try {
          const code = await activeSocket.requestPairingCode(phone);
          if (sock !== activeSocket) return;
          pairingCode = code;
          connectionState = "waiting_pairing";
          lastError = null;
          console.log("\n🔢 NOVA BOT · CÓDIGO DE VINCULACIÓN: " + code + "\n");
          console.log("En WhatsApp: Dispositivos vinculados → Vincular dispositivo → Vincular con número de teléfono.\n");
        } catch (error) {
          if (sock !== activeSocket) return;
          lastError = error?.message || "No se pudo solicitar el código de vinculación.";
          connectionState = "error";
          console.error("Error al solicitar código de WhatsApp:", lastError);
        }
      }
      if (update.connection === "connecting") {
        console.info("NOVA BOT · WhatsApp está negociando conexión:", { elapsedMs: Date.now() - connectionStartedAt });
      }
      if (update.connection === "open") {
        connectionState = "connected";
        qrValue = null;
        pairingCode = null;
        lastError = null;
        console.log("NOVA BOT conectado a WhatsApp.", { connectionElapsedMs: Date.now() - connectionStartedAt, processElapsedMs: Date.now() - processStartedAt });
      }
      if (update.connection === "close") {
        const disconnectError = update.lastDisconnect?.error;
        const statusCode = disconnectError?.output?.statusCode;
        const errorMessage = disconnectError?.message || "sin mensaje";
        connectionState = statusCode === DisconnectReason.loggedOut ? "logged_out" : "disconnected";
        qrValue = null;
        pairingCode = null;
        lastError = `Cierre de WhatsApp · código: ${statusCode ?? "desconocido"} · motivo: ${errorMessage}`;
        console.error("NOVA BOT · DETALLE DEL CIERRE:", { elapsedMs: Date.now() - connectionStartedAt,
          statusCode: statusCode ?? null,
          message: errorMessage,
          data: disconnectError?.data ?? null,
          isBoom: disconnectError?.isBoom ?? null,
          mode
        });
        if (statusCode === DisconnectReason.loggedOut) {
          state.creds.registered = false;
          await saveCreds().catch(() => {});
          console.log("🔒 WhatsApp rechazó/cerró esta sesión. Revisa el detalle del cierre arriba.");
        }
        sock = null;
        if (connectionState === "disconnected" && state.creds.registered) {
          setTimeout(() => {
            if (!sock && state.creds.registered) {
              startWhatsApp("qr").catch((error) => {
                lastError = error.message;
                connectionState = "error";
              });
            }
          }, 4000);
        }
      }
    });

    sock.ev.on("messages.upsert", async ({ messages, type }) => {
      if (sock !== activeSocket) return;
      if (type !== "notify" || !messageHandler) return;
      for (const message of messages || []) {
        if (!message.message || message.key?.fromMe) continue;
        const jid = message.key?.remoteJid;
        if (!jid || jid === "status@broadcast" || jid.endsWith("@broadcast")) continue;
        const isGroup = jid.endsWith("@g.us");
        const senderJid = isGroup
          ? (message.key?.participantAlt || message.key?.participant)
          : (message.key?.remoteJidAlt || jid);
        const senderPhone = String(senderJid || "").split("@")[0].replace(/\D/g, "");
        const chat = jid;
        const content = normalizeMessageContent(message.message) || message.message;
        const text = content.conversation ||
          content.extendedTextMessage?.text ||
          content.imageMessage?.caption ||
          content.videoMessage?.caption ||
          content.documentMessage?.caption ||
          "";
        if (!senderPhone || !text) {
          continue;
        }
        const command = getRecognizedCommand(text);
        if (!command) continue;
        console.info("NOVA BOT · mensaje recibido:", { chat: isGroup ? "grupo" : "privado", text: String(command).slice(0, 100) });
        const commandReceivedAt = Date.now();
        Promise.resolve()
          .then(async () => {
            console.info("NOVA BOT · iniciando comando:", { command: String(command).slice(0, 60) });
            await messageHandler(chat, command, senderPhone, message.pushName || message.verifiedBizName || "");
            console.info("NOVA BOT · comando procesado:", { command: String(command).slice(0, 60), elapsedMs: Date.now() - commandReceivedAt });
          })
          .catch(async (error) => {
            console.error("Error procesando comando:", {
              command: String(text).slice(0, 80),
              name: error?.name || "Error",
              message: String(error?.message || error),
              stage: error?.stage || null,
              stack: error?.stack || null
            });
            try { await sendText(chat, "⚠️ No pude completar ese comando. Revisa el registro de NOVA BOT para ver la causa."); } catch {}
          });
      }
    });
    return getWhatsAppStatus();
  } catch (error) {
    starting = false;
    connectionState = "error";
    lastError = error.message;
    throw error;
  } finally {
    starting = false;
  }
}

export async function sendText(to, body, mentions = []) {
  if (!sock || connectionState !== "connected") throw new Error("NOVA BOT todavía no está conectado a WhatsApp.");
  const target = String(to);
  const jid = target.includes("@") ? target : `${target.replace(/\D/g, "")}@s.whatsapp.net`;
  const startedAt = Date.now();
  try {
    const mentionJids = [...new Set((mentions || []).map(value => String(value || "").includes("@") ? String(value) : `${String(value || "").replace(/\\D/g, "")}@s.whatsapp.net`).filter(value => /^\\d{10,15}@s\\.whatsapp\\.net$/.test(value)))];
    const result = await sock.sendMessage(jid, { text: String(body).slice(0, 4000), ...(mentionJids.length ? { mentions: mentionJids } : {}) });
    console.info("NOVA BOT · envío de texto completado:", { elapsedMs: Date.now() - startedAt, characters: String(body).length });
    return result;
  } catch (error) {
    console.error("NOVA BOT · falló el envío de texto:", { elapsedMs: Date.now() - startedAt, message: String(error?.message || error) });
    throw error;
  }
}

export async function sendDocument(to, bytes, filename, mimeType, caption) {
  if (!sock || connectionState !== "connected") throw new Error("NOVA BOT todavía no está conectado a WhatsApp.");
  const target = String(to);
  const jid = target.includes("@") ? target : `${target.replace(/\D/g, "")}@s.whatsapp.net`;
  const startedAt = Date.now();
  try {
    const result = await sock.sendMessage(jid, {
      document: Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes),
      mimetype: mimeType || "application/octet-stream",
      fileName: filename,
      caption: String(caption || "").slice(0, 900)
    });
    console.info("NOVA BOT · envío de documento completado:", { elapsedMs: Date.now() - startedAt, bytes: Buffer.isBuffer(bytes) ? bytes.length : Buffer.byteLength(bytes), filename });
    return result;
  } catch (error) {
    console.error("NOVA BOT · falló el envío de documento:", { elapsedMs: Date.now() - startedAt, filename, message: String(error?.message || error) });
    throw error;
  }
}


export async function sendVideo(to, url, caption = "") {
  if (!sock || connectionState !== "connected") throw new Error("NOVA BOT todavía no está conectado a WhatsApp.");
  const target = String(to);
  const jid = target.includes("@") ? target : `${target.replace(/\D/g, "")}@s.whatsapp.net`;
  let bytes;
  if (Buffer.isBuffer(url)) {
    bytes = url;
  } else if (url) {
    const response = await fetch(url, { signal: AbortSignal.timeout(12000) });
    if (!response.ok) throw new Error("No se pudo cargar la animación del casino.");
    bytes = Buffer.from(await response.arrayBuffer());
  } else {
    throw new Error("No se pudo generar la animación del casino.");
  }
  if (bytes.length > 8 * 1024 * 1024) throw new Error("La animación supera el límite permitido.");
  return sock.sendMessage(jid, {
    video: bytes,
    mimetype: "video/mp4",
        caption: String(caption).slice(0, 300)
  });
}

export async function sendImage(to, bytes, caption = "") {
  if (!sock || connectionState !== "connected") throw new Error("NOVA BOT todavía no está conectado a WhatsApp.");
  const target = String(to);
  const jid = target.includes("@") ? target : `${target.replace(/\\D/g, "")}@s.whatsapp.net`;
  return sock.sendMessage(jid, {
    image: Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes),
    mimetype: "image/png",
    caption: String(caption).slice(0, 900)
  });
}
