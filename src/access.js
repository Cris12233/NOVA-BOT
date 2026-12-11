const SUPABASE_URL = process.env.SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const TABLE = "nova_bot_access";

function endpoint(params = {}) {
  if (!SUPABASE_URL || !SERVICE_KEY) {
    throw new Error("Falta SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY para el control de accesos.");
  }
  const url = new URL(`/rest/v1/${TABLE}`, SUPABASE_URL);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return url;
}

async function dbRequest(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
      "Content-Type": "application/json",
      ...(options.headers || {})
    },
    signal: options.signal || AbortSignal.timeout(15000)
  });
  const body = await response.text();
  if (!response.ok) throw new Error(`Supabase accesos respondió ${response.status}: ${body.slice(0, 220)}`);
  return body ? JSON.parse(body) : [];
}

export function normalizePhone(value) {
  let phone = String(value || "").replace(/[^0-9]/g, "").slice(0, 20);
  // WhatsApp puede entregar números móviles mexicanos con el prefijo antiguo 521.
  // NOVA_ADMIN_NUMBER y el formato actual usan 52 + 10 dígitos.
  if (phone.length === 13 && phone.startsWith("521")) phone = "52" + phone.slice(3);
  return phone;
}

async function findRecord(phone) {
  const url = endpoint({ select: "phone,status,requested_at,approved_at", phone: `eq.${phone}`, limit: "1" });
  const rows = await dbRequest(url);
  return rows[0] || null;
}

export async function hasWhatsAppAccess(phone) {
  const row = await findRecord(normalizePhone(phone));
  return row?.status === "approved";
}

export async function requestWhatsAppAccess(phone) {
  const clean = normalizePhone(phone);
  if (clean.length < 8) throw new Error("El número de WhatsApp no es válido.");
  const current = await findRecord(clean);
  if (current?.status === "approved") return "approved";
  if (current?.status === "pending") return "pending";

  const payload = {
    phone: clean,
    status: "pending",
    requested_at: new Date().toISOString(),
    approved_at: null,
    approved_by: null
  };

  if (current) {
    await dbRequest(endpoint({ phone: `eq.${clean}` }), {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify(payload)
    });
  } else {
    await dbRequest(endpoint(), {
      method: "POST",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify(payload)
    });
  }
  return "pending";
}

export async function listPendingAccess() {
  return dbRequest(endpoint({
    select: "phone,requested_at",
    status: "eq.pending",
    order: "requested_at.asc",
    limit: "50"
  }));
}

export async function approveWhatsAppAccess(phone, adminPhone) {
  const clean = normalizePhone(phone);
  if (clean.length < 8) throw new Error("Escribe un número válido con código de país.");
  const current = await findRecord(clean);
  const payload = {
    phone: clean,
    status: "approved",
    approved_at: new Date().toISOString(),
    approved_by: normalizePhone(adminPhone)
  };
  if (current) {
    await dbRequest(endpoint({ phone: `eq.${clean}` }), {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify(payload)
    });
  } else {
    payload.requested_at = new Date().toISOString();
    await dbRequest(endpoint(), {
      method: "POST",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify(payload)
    });
  }
  return clean;
}

export async function revokeWhatsAppAccess(phone) {
  const clean = normalizePhone(phone);
  if (clean.length < 8) throw new Error("Escribe un número válido con código de país.");
  const current = await findRecord(clean);
  if (!current) return false;
  await dbRequest(endpoint({ phone: `eq.${clean}` }), {
    method: "PATCH",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify({ status: "revoked", approved_at: null, approved_by: null })
  });
  return true;
}

export async function listApprovedAccess() {
  return dbRequest(endpoint({
    select: "phone,approved_at",
    status: "eq.approved",
    order: "approved_at.desc",
    limit: "100"
  }));
}

export async function getWhatsAppAccessStatus(phone) {
  const row = await findRecord(normalizePhone(phone));
  return row?.status || "not_found";
}
