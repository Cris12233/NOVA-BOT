import "dotenv/config";
import crypto from "node:crypto";
import express from "express";
import { sendText, sendDocument, extractIncomingMessages } from "./whatsapp.js";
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
const verifyToken = process.env.WHATSAPP_VERIFY_TOKEN;
const appSecret = process.env.META_APP_SECRET;
const adminNumber = normalizePhone(process.env.NOVA_ADMIN_NUMBER);

app.get("/health", (_req, res) => res.json({ name: "NOVA BOT", status: "online" }));

app.get("/webhook", (req, res) => {
  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];

  if (mode === "subscribe" && verifyToken && token === verifyToken) {
    return res.status(200).send(challenge);
  }
  return res.sendStatus(403);
});

app.post("/webhook", express.raw({ type: "application/json", limit: `${Number(process.env.WEBHOOK_MAX_BODY_MB || 2)}mb` }), async (req, res) => {
  if (appSecret) {
    const signature = req.get("x-hub-signature-256") || "";
    const expected = "sha256=" + crypto.createHmac("sha256", appSecret).update(req.body).digest("hex");
    const a = Buffer.from(signature);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return res.sendStatus(401);
  }

  let payload;
  try {
    payload = JSON.parse(req.body.toString("utf8"));
  } catch {
    return res.sendStatus(400);
  }

  res.sendStatus(200);
  const messages = extractIncomingMessages(payload);
  for (const message of messages) {
    try {
      await handleMessage(message.from, message.text);
    } catch (error) {
      console.error("Error procesando mensaje:", error.message);
      try {
        await sendText(message.from, "Ups, tuve un problema procesando eso. Intenta de nuevo en un momento. 🛠️");
      } catch (sendError) {
        console.error("No se pudo enviar respuesta:", sendError.message);
      }
    }
  }
});

function helpText(isAdmin) {
  const lines = [
    "🎵 *¡Hola! Soy NOVA BOT*",
    "Puedo buscar canciones del catálogo NOVA MUSIC y enviarlas como archivo por WhatsApp.",
    "",
    "• *buscar artista o título* — buscar canciones",
    "• *enviar 1* — recibir la canción como archivo",
    "• *acceso* — solicitar autorización para recibir música"
  ];
  if (isAdmin) {
    lines.push(
      "",
      "👑 *ADMINISTRACIÓN*",
      "• solicitudes",
      "• aprobar 521XXXXXXXXXX",
      "• revocar 521XXXXXXXXXX",
      "• usuarios",
      "• estado 521XXXXXXXXXX"
    );
  }
  return lines.join("\n");
}

const lastSearch = new Map();

async function denyAndRegister(from) {
  const result = await requestWhatsAppAccess(from);
  if (result === "approved") {
    return sendText(from, "✅ Tu número ya tiene autorización. Escribe *buscar* seguido del título o artista.");
  }
  const contact = adminNumber ? `📲 Contacta al administrador: +${adminNumber}\n\n` : "";
  return sendText(from,
    "🔒 *ACCESO NO AUTORIZADO*\n\n" +
    "Para recibir canciones mediante NOVA BOT necesitas autorización. " +
    "Tu solicitud quedó registrada y está pendiente de revisión.\n\n" +
    contact +
    "Cuando el administrador apruebe tu número podrás pedir canciones por WhatsApp. 🎵\n\n" +
    "*NOVA MUSIC · NOVA BOT*"
  );
}

async function handleAdminCommand(from, text) {
  const lower = text.toLowerCase();
  if (lower === "solicitudes") {
    const rows = await listPendingAccess();
    if (!rows.length) return sendText(from, "📭 No hay solicitudes pendientes.");
    return sendText(from, "📥 *SOLICITUDES PENDIENTES*\n\n" +
      rows.map((row, i) => `${i + 1}. +${row.phone}`).join("\n") +
      "\n\nPara autorizar: *aprobar número*");
  }

  const approve = lower.match(/^aprobar\\s+([+\\d\\s()-]+)$/);
  if (approve) {
    const phone = await approveWhatsAppAccess(approve[1], from);
    return sendText(from, `✅ El número +${phone} ya puede recibir canciones por WhatsApp.`);
  }

  const revoke = lower.match(/^revocar\\s+([+\\d\\s()-]+)$/);
  if (revoke) {
    const phone = normalizePhone(revoke[1]);
    const found = await revokeWhatsAppAccess(phone);
    return sendText(from, found
      ? `🚫 Se revocó el acceso de +${phone}.`
      : `No encontré el número +${phone} en el registro.`);
  }

  if (lower === "usuarios") {
    const rows = await listApprovedAccess();
    if (!rows.length) return sendText(from, "Todavía no hay usuarios autorizados.");
    return sendText(from, "👥 *USUARIOS AUTORIZADOS*\n\n" +
      rows.map((row, i) => `${i + 1}. +${row.phone}`).join("\n"));
  }

  const status = lower.match(/^estado\\s+([+\\d\\s()-]+)$/);
  if (status) {
    const phone = normalizePhone(status[1]);
    const value = await getWhatsAppAccessStatus(phone);
    const labels = { approved: "✅ Autorizado", pending: "🕓 Pendiente", revoked: "🚫 Revocado", not_found: "No registrado" };
    return sendText(from, `Estado de +${phone}: ${labels[value] || value}.`);
  }
  return null;
}

async function handleMessage(from, rawText) {
  const text = String(rawText || "").trim();
  const lower = text.toLowerCase();
  const isAdmin = Boolean(adminNumber && normalizePhone(from) === adminNumber);

  if (isAdmin) {
    const adminReply = await handleAdminCommand(from, text);
    if (adminReply) return adminReply;
  }

  if (["hola", "buenas", "hey", "holi", "menu", "menú", "ayuda", "help"].includes(lower)) {
    return sendText(from, helpText(isAdmin));
  }

  if (lower === "acceso") return denyAndRegister(from);

  const requestsMusic = lower.startsWith("buscar ") || lower.startsWith("enviar ");
  if (requestsMusic && !isAdmin && !(await hasWhatsAppAccess(from))) {
    return denyAndRegister(from);
  }

  if (lower.startsWith("buscar ")) {
    const query = text.slice(7).trim();
    if (!query) return sendText(from, "Escribe qué canción o artista buscas. Ejemplo: *buscar Shakira*");
    const songs = await searchSongs(query);
    if (!songs.length) return sendText(from, "No encontré canciones publicadas con ese nombre. Prueba con otro título o artista.");
    lastSearch.set(from, songs);
    const list = songs.map((song, index) => `${index + 1}. *${song.title || "Sin título"}* — ${song.artist || "Artista desconocido"}`).join("\n");
    return sendText(from, `🎵 *RESULTADOS NOVA MUSIC*\n\n${list}\n\nPara recibir una canción como archivo, escribe *enviar 1*, *enviar 2*, etc.`);
  }

  if (lower.startsWith("enviar ")) {
    const index = Number(text.slice(7).trim()) - 1;
    const songs = lastSearch.get(from) || [];
    if (!Number.isInteger(index) || index < 0 || index >= songs.length) {
      return sendText(from, "Primero busca una canción con *buscar artista o título*. Después escribe *enviar 1*.");
    }
    await sendText(from, "⏳ Estoy preparando el archivo de NOVA MUSIC…");
    await sendSongAsFile(songs[index], from, sendDocument);
    return;
  }

  return sendText(from, "🎵 Puedo buscar canciones y enviarlas como archivo por WhatsApp. Escribe *ayuda* para ver los comandos.");
}

app.listen(port, "0.0.0.0", () => {
  console.log(`NOVA BOT escuchando en el puerto ${port}`);
});
