// Google sign-in (OAuth) for the dashboard: one owner connects a Google account once,
// and the site keeps a refresh token (encrypted with DRIVE_KEY) to use Google Drive
// and Google Analytics on their behalf.
//
// Needs: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, DRIVE_KEY, and the D1 "settings" table.
import { b64url, b64urlDecode } from "./util.js";

const enc = new TextEncoder();
const dec = new TextDecoder();

export const SCOPE_DRIVE = "https://www.googleapis.com/auth/drive.file";
export const SCOPE_ANALYTICS = "https://www.googleapis.com/auth/analytics.readonly";
export const SCOPES = ["openid", "email", SCOPE_DRIVE, SCOPE_ANALYTICS];

const TOKEN_CACHE = "cache/g-at";

export function googleConfigured(env) {
  return !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.DRIVE_KEY && env.DB);
}

// ---- settings table ---------------------------------------------------------

export async function getSettings(env, keys) {
  const marks = keys.map(() => "?").join(",");
  const rows = (await env.DB.prepare(`SELECT key, value FROM settings WHERE key IN (${marks})`).bind(...keys).all()).results || [];
  const out = {};
  for (const r of rows) out[r.key] = r.value;
  return out;
}
export async function getSetting(env, key) {
  const r = await env.DB.prepare("SELECT value FROM settings WHERE key = ?").bind(key).first();
  return r ? r.value : null;
}
export async function setSetting(env, key, value) {
  if (value === null || value === undefined) return env.DB.prepare("DELETE FROM settings WHERE key = ?").bind(key).run();
  return env.DB.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .bind(key, String(value)).run();
}

// ---- encryption for stored tokens ------------------------------------------

async function aesKey(env) {
  const raw = await crypto.subtle.digest("SHA-256", enc.encode("phoenix-google-token:" + env.DRIVE_KEY));
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}
export async function seal(env, text) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aesKey(env), enc.encode(text));
  return `${b64url(iv)}.${b64url(ct)}`;
}
export async function unseal(env, sealed) {
  const [iv, ct] = String(sealed || "").split(".");
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64urlDecode(iv) }, await aesKey(env), b64urlDecode(ct));
  return dec.decode(pt);
}

// ---- signed OAuth state ------------------------------------------------------

async function hmac(env) {
  return crypto.subtle.importKey("raw", enc.encode("phoenix-google-state:" + env.DRIVE_KEY), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}
export async function signState(env, obj) {
  const body = b64url(enc.encode(JSON.stringify(obj)));
  const sig = await crypto.subtle.sign("HMAC", await hmac(env), enc.encode(body));
  return `${body}.${b64url(sig)}`;
}
export async function readState(env, state) {
  const [body, sig] = String(state || "").split(".");
  if (!body || !sig) return null;
  try {
    const ok = await crypto.subtle.verify("HMAC", await hmac(env), b64urlDecode(sig), enc.encode(body));
    if (!ok) return null;
    const p = JSON.parse(dec.decode(b64urlDecode(body)));
    return p.exp && p.exp > Date.now() ? p : null;
  } catch (e) {
    return null;
  }
}

// ---- tokens ------------------------------------------------------------------

export async function exchangeCode(env, code, redirectUri) {
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code, redirect_uri: redirectUri, grant_type: "authorization_code",
      client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET,
    }),
  });
  const d = await r.json();
  if (!r.ok) throw new Error(d.error_description || d.error || "Google sign-in failed");
  return d;
}

export async function cacheAccessToken(env, token, expiresIn) {
  if (!env.MEDIA) return;
  const ttl = Math.max(60, Number(expiresIn || 3600) - 300);
  await env.MEDIA.put(TOKEN_CACHE, await seal(env, token), { expirationTtl: ttl });
}
export async function clearAccessToken(env) {
  if (env.MEDIA) await env.MEDIA.delete(TOKEN_CACHE);
}

// A current access token for the connected Google account (cached for ~55 min).
export async function googleAccessToken(env) {
  if (env.MEDIA) {
    const cached = await env.MEDIA.get(TOKEN_CACHE);
    if (cached) {
      try { return await unseal(env, cached); } catch (e) { /* key changed: refresh below */ }
    }
  }
  const sealed = await getSetting(env, "g_refresh");
  if (!sealed) throw Object.assign(new Error("Google is not connected."), { code: "not_connected" });
  const refresh = await unseal(env, sealed);
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      refresh_token: refresh, grant_type: "refresh_token",
      client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET,
    }),
  });
  const d = await r.json();
  if (!r.ok || !d.access_token) {
    if (d.error === "invalid_grant") {
      await setSetting(env, "g_error", "Google access was removed or has expired. Please reconnect Google.");
      throw Object.assign(new Error("Google access was removed. Please reconnect."), { code: "reconnect" });
    }
    throw new Error(d.error_description || d.error || "Could not reach Google");
  }
  await cacheAccessToken(env, d.access_token, d.expires_in);
  return d.access_token;
}

export async function hasScope(env, scope) {
  const s = await getSetting(env, "g_scopes");
  return !!s && s.split(" ").includes(scope);
}

// ---- Drive -------------------------------------------------------------------

export const FOLDER = "application/vnd.google-apps.folder";
export const GDOC = "application/vnd.google-apps.document";
export const GSHEET = "application/vnd.google-apps.spreadsheet";

export class OutOfBudget extends Error {}

// Small Drive client that counts its requests, so one run stays inside
// Cloudflare's per-request subrequest limit and simply continues next time.
export class Drive {
  constructor(token, budget = 40) {
    this.token = token;
    this.budget = budget;
    this.used = 0;
  }
  left() { return this.budget - this.used; }
  async call(url, init = {}) {
    if (this.used >= this.budget) throw new OutOfBudget("budget");
    this.used++;
    const r = await fetch(url, { ...init, headers: { ...(init.headers || {}), Authorization: `Bearer ${this.token}` } });
    if (!r.ok) {
      const t = await r.text();
      throw Object.assign(new Error(`Google Drive ${r.status}: ${t.slice(0, 300)}`), { status: r.status });
    }
    return r.status === 204 ? {} : r.json();
  }
  // Is this file/folder still there (and not in the bin)?
  async alive(id) {
    try {
      const f = await this.call(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?fields=id,trashed`);
      return !f.trashed;
    } catch (e) {
      if (e.status === 404 || e.status === 403) return false;
      throw e;
    }
  }
  async folder(name, parent) {
    const meta = { name: clean(name), mimeType: FOLDER };
    if (parent) meta.parents = [parent];
    const f = await this.call("https://www.googleapis.com/drive/v3/files?fields=id", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(meta),
    });
    return f.id;
  }
  // Upload bytes/text as a new file. convertTo turns HTML/CSV into a Google Doc/Sheet.
  async upload({ name, type, data, parent, convertTo, description }) {
    const meta = { name: clean(name), parents: [parent] };
    if (convertTo) meta.mimeType = convertTo;
    if (description) meta.description = String(description).slice(0, 4000);
    const boundary = "phoenix" + crypto.randomUUID().replace(/-/g, "");
    const body = new Blob([
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n`,
      `--${boundary}\r\nContent-Type: ${type || "application/octet-stream"}\r\n\r\n`,
      data,
      `\r\n--${boundary}--`,
    ]);
    const f = await this.call("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id", {
      method: "POST", headers: { "Content-Type": `multipart/related; boundary=${boundary}` }, body,
    });
    return f.id;
  }
  // Replace a file's contents (a Google Doc/Sheet is re-converted from the HTML/CSV).
  async replace(id, type, data) {
    await this.call(`https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(id)}?uploadType=media&fields=id`, {
      method: "PATCH", headers: { "Content-Type": type }, body: data,
    });
  }
}

// Drive allows almost anything in names; keep them tidy and short.
function clean(name) {
  return String(name || "untitled").replace(/[\u0000-\u001f\/\\]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 200) || "untitled";
}
