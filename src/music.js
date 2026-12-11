const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY;
const MAX_AUDIO_BYTES = Number(process.env.MAX_AUDIO_BYTES || 94371840);

export async function searchSongs(query) {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    throw new Error("Falta configurar SUPABASE_URL o SUPABASE_ANON_KEY en Botkeep.");
  }

  const clean = query.trim().replace(/[,*()]/g, " ").slice(0, 80);
  if (!clean) return [];

  const url = new URL("/rest/v1/songs", SUPABASE_URL);
  url.searchParams.set("select", "title,artist,audio_url,audio_path");
  url.searchParams.set("is_published", "eq.true");
  url.searchParams.set("or", `(title.ilike.*${clean}*,artist.ilike.*${clean}*)`);
  url.searchParams.set("limit", "5");

  const response = await fetch(url, {
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`
    },
    signal: AbortSignal.timeout(15000)
  });

  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`Supabase respondió ${response.status}: ${detail.slice(0, 180)}`);
  }

  const songs = await response.json();
  return songs.filter(song => song.audio_url || song.audio_path);
}

function safeFilename(value) {
  return (value || "NOVA-MUSIC")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9._ -]/g, "")
    .trim().slice(0, 90) || "NOVA-MUSIC";
}

export async function sendSongAsFile(song, recipient, sendWhatsAppDocument) {
  const audioUrl = song.audio_url;
  if (!audioUrl || !/^https:\/\//i.test(audioUrl)) {
    throw new Error("Esta canción no tiene un enlace HTTPS directo disponible.");
  }

  const response = await fetch(audioUrl, {
    redirect: "follow",
    signal: AbortSignal.timeout(60000)
  });
  if (!response.ok) throw new Error(`No se pudo descargar el audio (HTTP ${response.status}).`);

  const declaredLength = Number(response.headers.get("content-length") || 0);
  if (declaredLength > MAX_AUDIO_BYTES) {
    throw new Error("El archivo supera el límite configurado para NOVA BOT.");
  }

  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length > MAX_AUDIO_BYTES) {
    throw new Error("El archivo supera el límite configurado para NOVA BOT.");
  }

  const filename = `${safeFilename(song.artist)} - ${safeFilename(song.title)}.mp3`;
  await sendWhatsAppDocument(recipient, bytes, filename, "audio/mpeg", song.title || "Canción de NOVA MUSIC");
}
