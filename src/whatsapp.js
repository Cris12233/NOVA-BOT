const GRAPH_VERSION = process.env.META_GRAPH_API_VERSION || "v23.0";
const TOKEN = process.env.WHATSAPP_TOKEN;
const PHONE_NUMBER_ID = process.env.WHATSAPP_PHONE_NUMBER_ID;

function apiUrl(path) {
  return `https://graph.facebook.com/${GRAPH_VERSION}/${path}`;
}

async function graphRequest(path, options = {}) {
  if (!TOKEN || !PHONE_NUMBER_ID) throw new Error("Faltan las credenciales de WhatsApp Cloud API.");
  const response = await fetch(apiUrl(path), {
    ...options,
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      ...(options.headers || {})
    },
    signal: options.signal || AbortSignal.timeout(30000)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error?.message || `WhatsApp API respondió ${response.status}.`);
  return data;
}

export async function sendText(to, body) {
  return graphRequest(`${PHONE_NUMBER_ID}/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to,
      type: "text",
      text: { preview_url: false, body: String(body).slice(0, 4000) }
    })
  });
}

export async function sendDocument(to, bytes, filename, mimeType, caption) {
  const form = new FormData();
  form.append("messaging_product", "whatsapp");
  form.append("type", mimeType);
  form.append("file", new Blob([bytes], { type: mimeType }), filename);

  const media = await graphRequest(`${PHONE_NUMBER_ID}/media`, {
    method: "POST",
    method: "POST",
    body: form
  });

  return graphRequest(`${PHONE_NUMBER_ID}/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      to,
      type: "document",
      document: {
        id: media.id,
        filename,
        caption: String(caption || "").slice(0, 900)
      }
    })
  });
}

export function extractIncomingMessages(payload) {
  const messages = [];
  for (const entry of payload.entry || []) {
    for (const change of entry.changes || []) {
      for (const message of change.value?.messages || []) {
        if (message.type === "text" && message.text?.body) {
          messages.push({ from: message.from, text: message.text.body.trim() });
        }
      }
    }
  }
  return messages;
}
