import { parseStream } from "music-metadata";
import { Readable } from "node:stream";
import { createSign } from "node:crypto";

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY;
const GOOGLE_FOLDER_ID = process.env.NOVA_DRIVE_FOLDER_ID;
const MAX_AUDIO_BYTES = Number(process.env.MAX_AUDIO_BYTES || 94371840);
const CATALOG_CACHE_MS = Number(process.env.NOVA_CATALOG_CACHE_MS || 30000);
const CATALOG_SCAN_LIMIT = Number(process.env.NOVA_CATALOG_SCAN_LIMIT || 2000);

let cachedGoogleAccessToken = null;
let googleTokenExpiresAt = 0;
let cachedDriveCatalog = [];
let catalogScannedAt = 0;
let catalogRefreshPromise = null;
const driveTagCache = new Map();
let metadataScanPromise = null;
const METADATA_CONCURRENCY = 1;

async function getGoogleAccessToken() {
  if (cachedGoogleAccessToken && Date.now() < googleTokenExpiresAt - 60000) return cachedGoogleAccessToken;

  const serviceAccountJson = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  let response;

  if (serviceAccountJson) {
    let account;
    try { account = JSON.parse(serviceAccountJson); }
    catch { throw new Error("GOOGLE_SERVICE_ACCOUNT_JSON no contiene un JSON válido."); }
    if (!account.client_email || !account.private_key) {
      throw new Error("La clave de cuenta de servicio no incluye client_email o private_key.");
    }
    const now = Math.floor(Date.now() / 1000);
    const encode = value => Buffer.from(JSON.stringify(value)).toString("base64url");
    const unsigned = encode({ alg: "RS256", typ: "JWT" }) + "." + encode({
      iss: account.client_email,
      scope: "https://www.googleapis.com/auth/drive.readonly",
      aud: "https://oauth2.googleapis.com/token",
      iat: now,
      exp: now + 3600
    });
    const signer = createSign("RSA-SHA256");
    signer.update(unsigned);
    signer.end();
    const assertion = unsigned + "." + signer.sign(account.private_key).toString("base64url");
    response = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion
      }),
      signal: AbortSignal.timeout(15000)
    });
  } else {
    const cleanEnv = (name) => {
      let value = String(process.env[name] || "").trim();
      if (value.startsWith(name + "=")) value = value.slice(name.length + 1).trim();
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1).trim();
      }
      return value;
    };
    const clientId = cleanEnv("GOOGLE_CLIENT_ID");
    const clientSecret = cleanEnv("GOOGLE_CLIENT_SECRET");
    const refreshToken = cleanEnv("GOOGLE_REFRESH_TOKEN");
    if (!clientId || !clientSecret || !refreshToken) {
      throw new Error("Configura GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET y GOOGLE_REFRESH_TOKEN en las variables privadas de Botkeep.");
    }
    response = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, refresh_token: refreshToken, grant_type: "refresh_token" }),
      signal: AbortSignal.timeout(15000)
    });
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.access_token) {
    const detail = [data.error, data.error_description, data.error_uri, `HTTP ${response.status}`].filter(Boolean).join(" | ");
    throw new Error("Google Drive no pudo autenticar la cuenta de servicio/OAuth: " + (detail || "respuesta no válida de Google"));
  }
  cachedGoogleAccessToken = data.access_token;
  googleTokenExpiresAt = Date.now() + Number(data.expires_in || 3600) * 1000;
  return cachedGoogleAccessToken;
}

// Ejecuta exactamente la autenticación utilizada por búsqueda y envío, sin exponer el token.
export async function testMusicGoogleConnection() {
  await getGoogleAccessToken();
  return true;
}

function isAudioFile(file) {
  const name = String(file.name || "").toLowerCase();
  const mime = String(file.mimeType || "").toLowerCase();
  return mime.startsWith("audio/") || /\.(mp3|m4a|mp4|wav|aac|ogg|flac|opus)$/i.test(name);
}

function fallbackSongFromFile(file) {
  const originalName = String(file.name || "Cancion");
  const extension = originalName.match(/\.[^.]+$/)?.[0] || "";
  const base = extension ? originalName.slice(0, -extension.length) : originalName;
  const parts = base.split(" - ");
  const hasArtist = parts.length >= 2;
  return {
    driveFileId: file.id, driveFileName: originalName, driveMimeType: file.mimeType || "audio/mpeg",
    modifiedTime: file.modifiedTime || "",
    title: hasArtist ? parts.slice(1).join(" - ").trim() : base.trim(),
    artist: hasArtist ? parts[0].trim() : "Artista desconocido",
    album: "", hasMetadata: false, size: Number(file.size || 0)
  };
}

async function readDriveTags(file, token) {
  const fallback = fallbackSongFromFile(file);
  try {
    const response = await fetch("https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(file.id) + "?alt=media", {
      headers: { Authorization: "Bearer " + token },
      signal: AbortSignal.timeout(30000)
    });
    if (!response.ok || !response.body) return fallback;
    const declaredLength = Number(response.headers.get("content-length") || file.size || 0);
    if (declaredLength > MAX_AUDIO_BYTES) return fallback;
    const stream = Readable.fromWeb(response.body);
    // Maneja abortos de Google Drive para que un archivo lento no derribe Node.
    stream.on("error", error => {
      console.warn("[NOVA MUSIC] Flujo de metadatos interrumpido; se usará el nombre del archivo.", {
        file: fallback.driveFileName,
        error: String(error?.message || error).slice(0, 160)
      });
    });
    const metadata = await parseStream(stream, { mimeType: file.mimeType || undefined, size: declaredLength || undefined }, { duration: false, skipCovers: true });
    const tags = metadata.common || {};
    const title = String(tags.title || "").trim();
    const artist = String(tags.artist || tags.albumartist || "").trim();
    const album = String(tags.album || "").trim();
    const picture = Array.isArray(tags.picture) && tags.picture.length ? tags.picture[0] : null;
    return {
      ...fallback,
      title: title || fallback.title,
      artist: artist || fallback.artist,
      album,
      hasMetadata: Boolean(title || artist || album),
      hasCover: Boolean(picture),
      coverMimeType: picture?.format || null
    };
  } catch {
    return fallback;
  }
}

async function listDriveFiles(token) {
  const files = [];
  let pageToken = "";
  for (let page = 0; page < 10; page++) {
    const url = new URL("https://www.googleapis.com/drive/v3/files");
    url.searchParams.set("q", "'" + GOOGLE_FOLDER_ID.replace(/'/g, "\\'") + "' in parents and trashed = false");
    url.searchParams.set("pageSize", "1000");
    url.searchParams.set("orderBy", "name");
    url.searchParams.set("fields", "nextPageToken,files(id,name,mimeType,size,modifiedTime)");
    if (pageToken) url.searchParams.set("pageToken", pageToken);
    const pageStartedAt = Date.now();
    console.info("[NOVA MUSIC] Consultando página de Google Drive.", { page: page + 1 });
    const response = await fetch(url, { headers: { Authorization: "Bearer " + token }, signal: AbortSignal.timeout(15000) });
    console.info("[NOVA MUSIC] Google Drive respondió listado.", { page: page + 1, status: response.status, elapsedMs: Date.now() - pageStartedAt });
    const data = await response.json();
    if (!response.ok) throw new Error("No se pudo consultar la carpeta de Google Drive: " + (data.error?.message || response.status));
    files.push(...(data.files || []));
    console.info("[NOVA MUSIC] Página de Drive procesada.", { page: page + 1, files: (data.files || []).length, totalFiles: files.length, elapsedMs: Date.now() - pageStartedAt });
    pageToken = data.nextPageToken || "";
    if (!pageToken) break;
  }
  return files.filter(isAudioFile).slice(0, CATALOG_SCAN_LIMIT);
}

async function indexDriveMetadata(songs, token) {
  if (metadataScanPromise) return metadataScanPromise;
  const pending = songs.filter(song => {
    const cacheKey = song.driveFileId + ":" + String(song.modifiedTime || "");
    return !driveTagCache.has(cacheKey);
  });
  if (!pending.length) return;
  metadataScanPromise = (async () => {
    let cursor = 0, completed = 0, tagged = 0;
    console.info("[NOVA MUSIC] Iniciando lectura progresiva de metadatos.", { pending: pending.length, concurrency: METADATA_CONCURRENCY });
    async function worker() {
      while (true) {
        const index = cursor++;
        if (index >= pending.length) return;
        const song = pending[index];
        const cacheKey = song.driveFileId + ":" + String(song.modifiedTime || "");
        const file = { id: song.driveFileId, name: song.driveFileName, mimeType: song.driveMimeType, size: song.size };
        const taggedSong = await readDriveTags(file, token);
        driveTagCache.set(cacheKey, taggedSong);
        const current = cachedDriveCatalog.find(item => item.driveFileId === song.driveFileId);
        if (current && String(current.modifiedTime || "") === String(song.modifiedTime || "")) {
          Object.assign(current, taggedSong);
        }
        completed++;
        if (taggedSong.hasMetadata) tagged++;
        if (completed % 10 === 0 || completed === pending.length) {
          console.info("[NOVA MUSIC] Progreso de metadatos.", { completed, total: pending.length, tagged, concurrency: 1 });
        }
        // Pequeña pausa para evitar picos de CPU y memoria en el hosting gratuito.
        await new Promise(resolve => setTimeout(resolve, 300));
      }
    }
    await Promise.all(Array.from({ length: Math.min(METADATA_CONCURRENCY, pending.length) }, () => worker()));
    console.info("[NOVA MUSIC] Índice de metadatos completado.", { scanned: completed, tagged });
  })().catch(error => {
    console.error("[NOVA MUSIC] Falló la lectura progresiva de metadatos:", String(error?.message || error));
  }).finally(() => {
    metadataScanPromise = null;
    const latestPending = cachedDriveCatalog.filter(song => !driveTagCache.has(song.driveFileId + ":" + String(song.modifiedTime || "")));
    if (latestPending.length) queueMicrotask(() => getGoogleAccessToken().then(token => indexDriveMetadata(cachedDriveCatalog, token)).catch(error => {
      console.error("[NOVA MUSIC] No se pudo continuar el índice de metadatos:", String(error?.message || error));
    }));
  });
  return metadataScanPromise;
}

async function buildDriveCatalog() {
  const startedAt = Date.now();
  console.info("[NOVA MUSIC] Actualizando catálogo desde Google Drive.");
  const authStartedAt = Date.now();
  const token = await getGoogleAccessToken();
  console.info("[NOVA MUSIC] Acceso para catálogo listo.", { elapsedMs: Date.now() - authStartedAt });
  const listStartedAt = Date.now();
  const files = await listDriveFiles(token);
  console.info("[NOVA MUSIC] Catálogo leído desde Drive.", { files: files.length, elapsedMs: Date.now() - listStartedAt, totalElapsedMs: Date.now() - startedAt });
  const songs = files.map(file => {
    const fallback = fallbackSongFromFile(file);
    const cacheKey = file.id + ":" + String(file.modifiedTime || "");
    const cached = driveTagCache.get(cacheKey);
    return { ...fallback, ...(cached || {}), modifiedTime: file.modifiedTime || "" };
  });
  // El catálogo queda disponible inmediatamente; el indexado comienza después
  // de publicarlo en memoria para que cada etiqueta actualice la entrada correcta.
  return songs;
}

function refreshDriveCatalog() {
  if (!catalogRefreshPromise) {
    catalogRefreshPromise = buildDriveCatalog().then(songs => {
      cachedDriveCatalog = songs;
      catalogScannedAt = Date.now();
      console.info("[NOVA MUSIC] Catálogo actualizado en memoria.", { files: songs.length });
      getGoogleAccessToken().then(token => indexDriveMetadata(songs, token)).catch(error => {
        console.error("[NOVA MUSIC] No se pudo iniciar el índice de metadatos:", String(error?.message || error));
      });
      return songs;
    }).catch(error => {
      console.error("[NOVA MUSIC] No se pudo actualizar el catálogo:", String(error?.message || error));
      throw error;
    }).finally(() => { catalogRefreshPromise = null; });
  }
  return catalogRefreshPromise;
}

async function getDriveCatalog() {
  const hasCache = cachedDriveCatalog.length > 0;
  const isFresh = hasCache && Date.now() - catalogScannedAt < CATALOG_CACHE_MS;
  if (isFresh) return cachedDriveCatalog;

  // Cuando vence la caché, esperamos la actualización para que la búsqueda
  // incluya las canciones recién subidas a Google Drive.
  return refreshDriveCatalog();
}

// Precarga opcional al arrancar. No bloquea el inicio de WhatsApp ni el servidor.
export async function warmMusicCatalog() {
  if (!GOOGLE_FOLDER_ID) return;
  const startedAt = Date.now();
  try {
    const songs = await getDriveCatalog();
    console.info("[NOVA MUSIC] Precarga del catálogo lista.", { files: songs.length, elapsedMs: Date.now() - startedAt });
  } catch (error) {
    console.error("[NOVA MUSIC] La precarga falló; se intentará de nuevo al buscar:", String(error?.message || error));
  }
}

function normalizeSearchText(value) {
  return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase().trim();
}

async function searchDriveSongs(query) {
  const searchStartedAt = Date.now();
  console.info("[NOVA MUSIC] Esperando catálogo para búsqueda.", { query, cacheFiles: cachedDriveCatalog.length, refreshInProgress: Boolean(catalogRefreshPromise) });
  const catalog = await getDriveCatalog();
  console.info("[NOVA MUSIC] Catálogo disponible para búsqueda.", { query, files: catalog.length, elapsedMs: Date.now() - searchStartedAt });
  const terms = normalizeSearchText(query).split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  // Devolver todas las coincidencias; WhatsApp las mostrará en páginas de 25.
  return catalog.filter(song => {
    const haystack = normalizeSearchText([song.artist, song.title, song.album, song.driveFileName].join(" "));
    return terms.every(term => haystack.includes(term));
  });
}

async function searchSupabaseSongs(query) {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) throw new Error("Configura NOVA_DRIVE_FOLDER_ID para usar Google Drive o SUPABASE_URL y SUPABASE_ANON_KEY para el catálogo anterior.");
  const clean = query.trim().replace(/[,*()]/g, " ").slice(0, 80);
  if (!clean) return [];
  const url = new URL("/rest/v1/songs", SUPABASE_URL);
  url.searchParams.set("select", "title,artist,audio_url,audio_path");
  url.searchParams.set("is_published", "eq.true");
  url.searchParams.set("or", `(title.ilike.*${clean}*,artist.ilike.*${clean}*)`);
  url.searchParams.set("limit", "5");
  const response = await fetch(url, { headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` }, signal: AbortSignal.timeout(15000) });
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`Supabase respondió ${response.status}: ${detail.slice(0, 180)}`);
  }
  return (await response.json()).filter(song => song.audio_url);
}


export async function getSongCatalogPage(page = 1, pageSize = 15) {
  const catalog = GOOGLE_FOLDER_ID ? await getDriveCatalog() : await searchSupabaseSongs("");
  const safePage = Math.max(1, Math.floor(Number(page) || 1));
  const start = (safePage - 1) * pageSize;
  return {
    songs: catalog.slice(start, start + pageSize),
    page: safePage,
    pageSize,
    total: catalog.length,
    totalPages: Math.max(1, Math.ceil(catalog.length / pageSize))
  };
}

async function searchOpenverseSongs(query) {
  const clean = String(query || "").trim().slice(0, 180);
  if (!clean) return [];
  const url = new URL("https://api.openverse.org/v1/audio/");
  url.searchParams.set("q", clean);
  url.searchParams.set("page_size", "10");
  url.searchParams.set("extension", "mp3");
  url.searchParams.set("license", "cc0,by,by-sa");
  url.searchParams.set("filter_dead", "true");
  const response = await fetch(url, {
    headers: { Accept: "application/json", "User-Agent": "NOVA-BOT/1.0 (open audio search)" },
    signal: AbortSignal.timeout(12000)
  });
  if (!response.ok) throw new Error("Openverse respondió HTTP " + response.status);
  const data = await response.json();
  return (Array.isArray(data.results) ? data.results : [])
    .filter(item => item && item.url && /^https:\/\//i.test(item.url) && ["cc0", "by", "by-sa"].includes(String(item.license || "").toLowerCase()))
    .map(item => ({
      title: String(item.title || "Audio sin título").slice(0, 180),
      artist: String(item.creator || "Artista desconocido").slice(0, 120),
      album: "",
      audio_url: item.url,
      source: "Openverse",
      license: item.license,
      licenseUrl: item.license_url || "",
      landingUrl: item.foreign_landing_url || "",
      attribution: item.attribution || "",
      size: Number(item.filesize || 0)
    }));
}

export async function searchSongs(query) {
  const clean = String(query || "").trim().slice(0, 100);
  if (!clean) return [];
  const failures = [];
  if (GOOGLE_FOLDER_ID) {
    try {
      const driveSongs = await searchDriveSongs(clean);
      if (driveSongs.length) return driveSongs;
      console.info("[NOVA MUSIC] Google Drive no encontró coincidencias; probando catálogo alternativo.");
    } catch (error) {
      failures.push("Google Drive: " + String(error?.message || error).slice(0, 120));
      console.warn("[NOVA MUSIC] Google Drive no disponible; se probarán fuentes alternativas.", failures.at(-1));
    }
  }
  if (SUPABASE_URL && SUPABASE_ANON_KEY) {
    try {
      const legacySongs = await searchSupabaseSongs(clean);
      if (legacySongs.length) {
        console.info("[NOVA MUSIC] Coincidencias encontradas en el catálogo Supabase.", { matches: legacySongs.length });
        return legacySongs.map(song => ({ ...song, source: "NOVA MUSIC" }));
      }
    } catch (error) {
      failures.push("Supabase: " + String(error?.message || error).slice(0, 120));
      console.warn("[NOVA MUSIC] Supabase no disponible; se probará Openverse.", failures.at(-1));
    }
  }
  try {
    const openSongs = await searchOpenverseSongs(clean);
    console.info("[NOVA MUSIC] Búsqueda alternativa Openverse completada.", { matches: openSongs.length });
    return openSongs;
  } catch (error) {
    failures.push("Openverse: " + String(error?.message || error).slice(0, 120));
    console.error("[NOVA MUSIC] Todas las fuentes de búsqueda fallaron.", failures);
    if (failures.length) throw new Error("No se pudo consultar ninguna fuente musical. " + failures.join(" | "));
    return [];
  }
}

function safeFilename(value) {
  return (value || "NOVA-MUSIC").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9._ -]/g, "").trim().slice(0, 90) || "NOVA-MUSIC";
}

function audioMimeType(song) {
  if (song.driveMimeType && song.driveMimeType.startsWith("audio/")) return song.driveMimeType;
  const ext = String(song.driveFileName || "").split(".").pop().toLowerCase();
  return ({ mp3: "audio/mpeg", m4a: "audio/mp4", mp4: "audio/mp4", wav: "audio/wav", aac: "audio/aac", ogg: "audio/ogg", flac: "audio/flac", opus: "audio/ogg" })[ext] || "application/octet-stream";
}

export async function sendSongAsFile(song, recipient, sendWhatsAppDocument) {
  const startedAt = Date.now();
  let stage = "autenticacion_google";
  let filename = song.driveFileName || `${safeFilename(song.artist)} - ${safeFilename(song.title)}.mp3`;
  try {
    let response;
    let mimeType;
    let token;
    let driveMediaUrl;
    if (song.driveFileId) {
      console.log("[NOVA MUSIC] Iniciando renovación de acceso a Google Drive.");
      const authStartedAt = Date.now();
      token = await getGoogleAccessToken();
      console.log("[NOVA MUSIC] Autenticación de Google completada.", { elapsedMs: Date.now() - authStartedAt });
      stage = "descarga_google_drive";
      console.log("[NOVA MUSIC] Acceso válido; iniciando descarga desde Google Drive:", filename);
      const downloadStartedAt = Date.now();
      driveMediaUrl = "https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(song.driveFileId) + "?alt=media";
      response = await fetch(driveMediaUrl, {
        headers: { Authorization: "Bearer " + token, Range: "bytes=0-1048575" },
        signal: AbortSignal.timeout(300000)
      });
      console.log("[NOVA MUSIC] Google Drive respondió a la solicitud inicial.", { httpStatus: response.status, elapsedMs: Date.now() - downloadStartedAt, contentRange: response.headers.get("content-range"), declaredBytes: Number(response.headers.get("content-length") || song.size || 0) || null });
      mimeType = audioMimeType(song);
    } else {
      const audioUrl = song.audio_url;
      if (!audioUrl || !/^https:\/\//i.test(audioUrl)) throw new Error("Esta canción no tiene un enlace HTTPS directo disponible.");
      stage = "descarga_audio";
      console.log("[NOVA MUSIC] Iniciando descarga desde el almacenamiento de audio:", filename);
      response = await fetch(audioUrl, { redirect: "follow", signal: AbortSignal.timeout(60000) });
      mimeType = "audio/mpeg";
    }
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new Error(`No se pudo descargar el audio (HTTP ${response.status}). ${detail.slice(0, 140)}`);
    }
    const declaredLength = Number(response.headers.get("content-length") || song.size || 0);
    if (declaredLength > MAX_AUDIO_BYTES) throw new Error("El archivo supera el límite configurado para NOVA BOT.");
    stage = "lectura_del_archivo";
    console.log("[NOVA MUSIC] Descarga iniciada correctamente; leyendo el archivo.", {
      declaredBytes: declaredLength || null
    });
    // Google Drive admite solicitudes HTTP Range. Si las acepta, descargamos bloques
    // en paralelo con concurrencia limitada; si no, usamos la respuesta completa normal.
    if (!response.body) throw new Error("Google Drive no devolvió el contenido del archivo.");
    const audioChunks = [];
    let receivedBytes = 0;
    const rangeHeader = response.headers.get("content-range") || "";
    const rangeMatch = rangeHeader.match(/^bytes\s+(\d+)-(\d+)\/(\d+)$/i);
    if (response.status === 206 && rangeMatch && Number(rangeMatch[1]) === 0) {
      const totalBytes = Number(rangeMatch[3]);
      if (!Number.isSafeInteger(totalBytes) || totalBytes <= 0 || totalBytes > MAX_AUDIO_BYTES) {
        await response.body.cancel().catch(() => {});
        throw new Error("El tamaño anunciado por Google Drive no es válido o supera el límite.");
      }
      const firstBodyStartedAt = Date.now();
      const firstChunk = Buffer.from(await response.arrayBuffer());
      console.info("[NOVA MUSIC] Primer bloque recibido.", { bytes: firstChunk.length, elapsedMs: Date.now() - firstBodyStartedAt, totalBytes });
      const firstEnd = Number(rangeMatch[2]);
      if (firstChunk.length !== firstEnd + 1) throw new Error("Google Drive entregó incompleto el primer bloque de audio.");
      audioChunks.push(firstChunk);
      receivedBytes = firstChunk.length;
      const chunkSize = 1024 * 1024;
      const ranges = [];
      for (let offset = receivedBytes; offset < totalBytes; offset += chunkSize) {
        ranges.push({ start: offset, end: Math.min(offset + chunkSize - 1, totalBytes - 1) });
      }
      let nextRange = 0;
      async function rangeWorker() {
        while (true) {
          const index = nextRange++;
          if (index >= ranges.length) return;
          const part = ranges[index];
          const partStartedAt = Date.now();
          const partResponse = await fetch(driveMediaUrl, {
            headers: { Authorization: "Bearer " + token, Range: `bytes=${part.start}-${part.end}` },
            signal: AbortSignal.timeout(300000)
          });
          if (partResponse.status !== 206) {
            await partResponse.body?.cancel().catch(() => {});
            throw new Error(`Google Drive no aceptó el bloque ${part.start}-${part.end} (HTTP ${partResponse.status}).`);
          }
          const partRange = partResponse.headers.get("content-range") || "";
          if (partRange !== `bytes ${part.start}-${part.end}/${totalBytes}`) {
            await partResponse.body?.cancel().catch(() => {});
            throw new Error("Google Drive devolvió un rango de audio inesperado.");
          }
          const partBytes = Buffer.from(await partResponse.arrayBuffer());
          console.info("[NOVA MUSIC] Bloque adicional recibido.", { range: `${part.start}-${part.end}`, bytes: partBytes.length, elapsedMs: Date.now() - partStartedAt });
          if (partBytes.length !== part.end - part.start + 1) {
            throw new Error("Google Drive entregó incompleto un bloque de audio.");
          }
          audioChunks[index + 1] = partBytes;
        }
      }
      await Promise.all(Array.from({ length: Math.min(4, ranges.length) }, () => rangeWorker()));
      receivedBytes = audioChunks.reduce((sum, chunk) => sum + chunk.length, 0);
      console.log("[NOVA MUSIC] Descarga por bloques completada.", { chunks: audioChunks.length, concurrency: Math.min(4, ranges.length), bytes: receivedBytes });
    } else {
      // Compatibilidad: si el servidor ignora Range, consumimos la respuesta completa.
      const reader = response.body.getReader();
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (!value || !value.byteLength) continue;
          receivedBytes += value.byteLength;
          if (receivedBytes > MAX_AUDIO_BYTES) {
            await reader.cancel("Archivo superior al límite configurado").catch(() => {});
            throw new Error("El archivo supera el límite configurado para NOVA BOT.");
          }
          audioChunks.push(Buffer.from(value));
        }
      } finally {
        reader.releaseLock();
      }
    }
    if (!receivedBytes) throw new Error("Google Drive devolvió un archivo vacío.");
    if (declaredLength && receivedBytes !== declaredLength) {
      console.warn("[NOVA MUSIC] El tamaño recibido difiere del anunciado por Google Drive.", {
        declaredBytes: declaredLength, receivedBytes
      });
    }
    const bytes = Buffer.concat(audioChunks, receivedBytes);
    stage = "envio_whatsapp";
    console.log("[NOVA MUSIC] Archivo descargado; enviando por WhatsApp.", {
      bytes: bytes.length, elapsedMs: Date.now() - startedAt
    });
    const whatsappStartedAt = Date.now();
    await sendWhatsAppDocument(recipient, bytes, filename, mimeType, [song.title || "Canción de NOVA MUSIC", song.attribution || (song.license ? `Licencia ${song.license}${song.licenseUrl ? " · " + song.licenseUrl : ""}` : "")].filter(Boolean).join("\n"));
    console.log("[NOVA MUSIC] WhatsApp terminó de enviar el documento.", { whatsappElapsedMs: Date.now() - whatsappStartedAt });
    console.log("[NOVA MUSIC] Envío completado.", {
      bytes: bytes.length, elapsedMs: Date.now() - startedAt
    });
  } catch (error) {
    // Si la descarga desde Drive/Supabase falla antes de enviar a WhatsApp,
    // intenta una alternativa con licencia abierta en Openverse una sola vez.
    if (stage !== "envio_whatsapp" && !song._fallbackAttempted && song.source !== "Openverse") {
      try {
        const fallbackQuery = [song.artist, song.title].filter(Boolean).join(" ").slice(0, 100);
        if (fallbackQuery) {
          const alternatives = await searchOpenverseSongs(fallbackQuery);
          if (alternatives.length) {
            console.warn("[NOVA MUSIC] Falló la fuente original; se intentará Openverse.", {
              originalSource: song.source || (song.driveFileId ? "Google Drive" : "NOVA MUSIC"),
              fallbackTitle: alternatives[0].title
            });
            return await sendSongAsFile({ ...alternatives[0], _fallbackAttempted: true }, recipient, sendWhatsAppDocument);
          }
        }
      } catch (fallbackError) {
        console.error("[NOVA MUSIC] También falló la fuente alternativa Openverse:", String(fallbackError?.message || fallbackError).slice(0, 180));
      }
    }
    const detail = {
      stage,
      filename,
      elapsedMs: Date.now() - startedAt,
      errorName: error?.name || "Error",
      errorMessage: String(error?.message || error).slice(0, 240),
      errorCode: error?.code || null
    };
    console.error("[NOVA MUSIC] Falló el envío de la canción:", detail);
    const wrapped = new Error(`Fallo en etapa ${stage}: ${detail.errorMessage}`);
    wrapped.cause = error;
    wrapped.stage = stage;
    throw wrapped;
  }
}
