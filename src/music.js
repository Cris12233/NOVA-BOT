const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY;
const GOOGLE_FOLDER_ID = process.env.NOVA_DRIVE_FOLDER_ID;
const MAX_AUDIO_BYTES = Number(process.env.MAX_AUDIO_BYTES || 94371840);

let cachedGoogleAccessToken = null;
let googleTokenExpiresAt = 0;

async function getGoogleAccessToken() {
  if (cachedGoogleAccessToken && Date.now() < googleTokenExpiresAt - 60000) {
    return cachedGoogleAccessToken;
  }

  const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REFRESH_TOKEN } = process.env;
  if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET || !GOOGLE_REFRESH_TOKEN) {
    throw new Error("Faltan GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET o GOOGLE_REFRESH_TOKEN en las variables privadas de Botkeep.");
  }

  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: GOOGLE_CLIENT_ID,
      client_secret: GOOGLE_CLIENT_SECRET,
      refresh_token: GOOGLE_REFRESH_TOKEN,
      grant_type: "refresh_token"
    }),
    signal: AbortSignal.timeout(15000)
  });

  const data = await response.json();
  if (!response.ok || !data.access_token) {
    throw new Error("Google Drive no pudo renovar el acceso: " + (data.error_description || data.error || response.status));
  }

  cachedGoogleAccessToken = data.access_token;
  googleTokenExpiresAt = Date.now() + Number(data.expires_in || 3600) * 1000;
  return cachedGoogleAccessToken;
}

function isAudioFile(file) {
  const name = String(file.name || "").toLowerCase();
  const mime = String(file.mimeType || "").toLowerCase();
  return mime.startsWith("audio/") || /\\.(mp3|m4a|mp4|wav|aac|ogg|flac|opus)$/i.test(name);
}

function songFromDriveFile(file) {
  const originalName = String(file.name || "Cancion");
  const extension = originalName.match(/\\.[^.]+$/)?.[0] || "";
  const base = extension ? originalName.slice(0, -extension.length) : originalName;
  const parts = base.split(" - ");
  const hasArtist = parts.length >= 2;
  return {
    driveFileId: file.id,
    driveFileName: originalName,
    driveMimeType: file.mimeType || "audio/mpeg",
    title: hasArtist ? parts.slice(1).join(" - ").trim() : base.trim(),
    artist: hasArtist ? parts[0].trim() : "Artista desconocido",
    size: Number(file.size || 0)
  };
}

async function searchDriveSongs(query) {
  const token = await getGoogleAccessToken();
  const files = [];
  let pageToken = "";

  for (let page = 0; page < 10; page++) {
    const url = new URL("https://www.googleapis.com/drive/v3/files");
    url.searchParams.set("q", "'" + GOOGLE_FOLDER_ID.replace(/'/g, "\\'") + "' in parents and trashed = false");
    url.searchParams.set("pageSize", "1000");
    url.searchParams.set("orderBy", "name");
    url.searchParams.set("fields", "nextPageToken,files(id,name,mimeType,size)");
    if (pageToken) url.searchParams.set("pageToken", pageToken);

    const response = await fetch(url, {
      headers: { Authorization: "Bearer " + token },
      signal: AbortSignal.timeout(20000)
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error("No se pudo consultar la carpeta de Google Drive: " + (data.error?.message || response.status));
    }

    files.push(...(data.files || []));
    pageToken = data.nextPageToken || "";
    if (!pageToken) break;
  }

  const terms = query.toLocaleLowerCase().trim().split(/\\s+/).filter(Boolean);
  return files
    .filter(isAudioFile)
    .map(songFromDriveFile)
    .filter(song => {
      const haystack = (song.artist + " " + song.title + " " + song.driveFileName).toLocaleLowerCase();
      return terms.every(term => haystack.includes(term));
    })
    .slice(0, 5);
}

async function searchSupabaseSongs(query) {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    throw new Error("Configura NOVA_DRIVE_FOLDER_ID para usar Google Drive o SUPABASE_URL y SUPABASE_ANON_KEY para el catálogo anterior.");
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
  return songs.filter(song => song.audio_url);
}

export async function searchSongs(query) {
  const clean = String(query || "").trim().slice(0, 100);
  if (!clean) return [];
  if (GOOGLE_FOLDER_ID) return searchDriveSongs(clean);
  return searchSupabaseSongs(clean);
}

function safeFilename(value) {
  return (value || "NOVA-MUSIC")
    .normalize("NFD").replace(/[\\u0300-\\u036f]/g, "")
    .replace(/[^a-zA-Z0-9._ -]/g, "")
    .trim().slice(0, 90) || "NOVA-MUSIC";
}

function audioMimeType(song) {
  if (song.driveMimeType && song.driveMimeType.startsWith("audio/")) return song.driveMimeType;
  const ext = String(song.driveFileName || "").split(".").pop().toLowerCase();
  return ({ mp3: "audio/mpeg", m4a: "audio/mp4", mp4: "audio/mp4", wav: "audio/wav", aac: "audio/aac", ogg: "audio/ogg", flac: "audio/flac", opus: "audio/ogg" })[ext] || "application/octet-stream";
}

export async function sendSongAsFile(song, recipient, sendWhatsAppDocument) {
  let response;
  let filename;
  let mimeType;

  if (song.driveFileId) {
    const token = await getGoogleAccessToken();
    response = await fetch("https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(song.driveFileId) + "?alt=media", {
      headers: { Authorization: "Bearer " + token },
      signal: AbortSignal.timeout(90000)
    });
    filename = song.driveFileName || (safeFilename(song.title) + ".mp3");
    mimeType = audioMimeType(song);
  } else {
    const audioUrl = song.audio_url;
    if (!audioUrl || !/^https:\\/\\//i.test(audioUrl)) {
      throw new Error("Esta canción no tiene un enlace HTTPS directo disponible.");
    }
    response = await fetch(audioUrl, {
      redirect: "follow",
      signal: AbortSignal.timeout(60000)
    });
    filename = `${safeFilename(song.artist)} - ${safeFilename(song.title)}.mp3`;
    mimeType = "audio/mpeg";
  }

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`No se pudo descargar el audio (HTTP ${response.status}). ${detail.slice(0, 140)}`);
  }

  const declaredLength = Number(response.headers.get("content-length") || song.size || 0);
  if (declaredLength > MAX_AUDIO_BYTES) {
    throw new Error("El archivo supera el límite configurado para NOVA BOT.");
  }

  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length > MAX_AUDIO_BYTES) {
    throw new Error("El archivo supera el límite configurado para NOVA BOT.");
  }

  await sendWhatsAppDocument(recipient, bytes, filename, mimeType, song.title || "Canción de NOVA MUSIC");
}
