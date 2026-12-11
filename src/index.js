import "dotenv/config";
import crypto from "node:crypto";
import express from "express";
import { sendText, sendDocument, extractIncomingMessages } from "./whatsapp.js";
import { startTrivia, startRiddle, answerGame, randomJoke, getScore, leaderboard } from "./games.js";
import { searchSongs, sendSongAsFile } from "./music.js";
import { askAI } from "./ai.js";

const app = express();
const port = Number(process.env.SERVER_PORT || process.env.PORT || 3000);
const verifyToken = process.env.WHATSAPP_VERIFY_TOKEN;
const appSecret = process.env.META_APP_SECRET;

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

function helpText() {
  return [
    "🌟 *¡Hola! Soy NOVA BOT*",
    "Tu espacio de música, juegos y entretenimiento.",
    "",
    "🎮 *JUEGOS*",
    "• trivia — pregunta de cultura general",
    "• acertijo — resuelve un enigma",
    "• chiste — un poco de humor",
    "• puntos — consulta tus puntos",
    "• ranking — tabla de posiciones",
    "",
    "🎵 *NOVA MUSIC*",
    "• buscar [canción o artista] — buscar en el catálogo",
    "• enviar [número] — enviar la canción como archivo",
    "",
    "💬 También puedes escribirme libremente para conversar.",
    "Escribe *ayuda* cuando quieras ver estos comandos."
  ].join("\n");
}

const lastSearch = new Map();

async function handleMessage(from, rawText) {
  const text = rawText.trim();
  const lower = text.toLowerCase();

  const gameAnswer = answerGame(from, text);
  if (gameAnswer) return sendText(from, gameAnswer);

  if (["hola", "buenas", "hey", "holi", "menu", "menú", "ayuda", "help"].includes(lower)) {
    return sendText(from, helpText());
  }
  if (lower === "trivia") return sendText(from, startTrivia(from));
  if (lower === "acertijo") return sendText(from, startRiddle(from));
  if (lower === "chiste") return sendText(from, randomJoke());
  if (lower === "puntos") return sendText(from, `⭐ Tienes *${getScore(from)} puntos*.`);

  if (lower === "ranking") {
    const board = leaderboard();
    if (!board.length) return sendText(from, "Todavía no hay puntuaciones. ¡Juega una trivia para estrenar el ranking!");
    return sendText(from, "🏆 *RANKING NOVA*\n\n" + board.map(([user, points], i) => `${i + 1}. ${user.slice(-4)} — ${points} pts`).join("\n"));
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

  const aiReply = await askAI(from, text);
  if (aiReply) return sendText(from, aiReply);
  return sendText(from, "¡Qué gusto leerte! 😄 Puedo jugar, contar chistes o buscar música. Escribe *ayuda* para ver todo lo que sé hacer.");
}

app.listen(port, "0.0.0.0", () => {
  console.log(`NOVA BOT escuchando en el puerto ${port}`);
});
