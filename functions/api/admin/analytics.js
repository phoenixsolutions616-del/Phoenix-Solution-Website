// Google Analytics (GA4) summary via the Analytics Data API. Uses the Google account
// connected on the Backups page (read-only Analytics access), or a service account
// key in GA_SA_KEY if one is set. The property is the one whose web stream has the
// site's measurement ID (or GA_PROPERTY_ID if set).
import { json, b64url } from "../../_lib/util.js";
import { googleConfigured, googleAccessToken, hasScope, getSetting, setSetting, SCOPE_ANALYTICS } from "../../_lib/google.js";

const MEASUREMENT_ID = "G-F1EZWZX7YB";

const CACHE_KEY = "cache/ga-summary";
const CACHE_SECONDS = 3600;

export async function onRequestGet({ env, request }) {
  const viaGoogle = !env.GA_SA_KEY && googleConfigured(env) && (await hasScope(env, SCOPE_ANALYTICS));
  if (!env.GA_SA_KEY && !viaGoogle) return json(200, { ok: true, connected: false, reason: "not_configured" });
  const fresh = new URL(request.url).searchParams.get("fresh") === "1";
  if (!fresh) {
    const cached = await env.MEDIA.get(CACHE_KEY, { type: "json" });
    if (cached) return json(200, cached);
  }
  let token;
  try {
    if (viaGoogle) token = await googleAccessToken(env);
    else token = await accessToken(JSON.parse(env.GA_SA_KEY));
  } catch (e) {
    console.log("GA token error", e.message);
    return json(200, { ok: true, connected: false, reason: "auth_failed" });
  }

  let property = env.GA_PROPERTY_ID || (viaGoogle ? await getSetting(env, "ga_property") : null);
  if (!property) {
    property = await findProperty(token);
    if (!property) return json(200, { ok: true, connected: false, reason: "no_access" });
    if (viaGoogle) await setSetting(env, "ga_property", property);
  }

  const ranges = [{ startDate: "27daysAgo", endDate: "today", name: "current" }, { startDate: "55daysAgo", endDate: "28daysAgo", name: "previous" }];
  const last28 = [{ startDate: "27daysAgo", endDate: "today" }];
  const body = {
    requests: [
      { dateRanges: ranges, metrics: [{ name: "activeUsers" }, { name: "sessions" }, { name: "screenPageViews" }, { name: "keyEvents" }] },
      { dateRanges: last28, dimensions: [{ name: "date" }], metrics: [{ name: "activeUsers" }], orderBys: [{ dimension: { dimensionName: "date" } }] },
      { dateRanges: last28, dimensions: [{ name: "pagePath" }], metrics: [{ name: "screenPageViews" }], orderBys: [{ metric: { metricName: "screenPageViews" }, desc: true }], limit: 8 },
      { dateRanges: last28, dimensions: [{ name: "sessionDefaultChannelGroup" }], metrics: [{ name: "sessions" }], orderBys: [{ metric: { metricName: "sessions" }, desc: true }], limit: 6 },
      { dateRanges: last28, dimensions: [{ name: "deviceCategory" }], metrics: [{ name: "activeUsers" }], orderBys: [{ metric: { metricName: "activeUsers" }, desc: true }] },
    ],
  };
  const r = await fetch(`https://analyticsdata.googleapis.com/v1beta/properties/${property}:batchRunReports`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const d = await r.json();
  if (!r.ok) {
    console.log("GA report error", r.status, JSON.stringify(d).slice(0, 500));
    return json(200, { ok: true, connected: false, reason: r.status === 403 ? "no_access" : "report_failed" });
  }
  const [totals, daily, pages, channels, devices] = d.reports;

  const tot = { current: [0, 0, 0, 0], previous: [0, 0, 0, 0] };
  for (const row of totals.rows || []) {
    const which = (row.dimensionValues || []).find((v) => v.value === "previous") ? "previous" : "current";
    tot[which] = row.metricValues.map((m) => Number(m.value));
  }
  const names = ["users", "sessions", "views", "keyEvents"];
  const summary = Object.fromEntries(names.map((n, i) => [n, { current: tot.current[i], previous: tot.previous[i] }]));
  const rows = (rep) => (rep.rows || []).map((x) => ({ label: x.dimensionValues[0].value, value: Number(x.metricValues[0].value) }));

  const out = {
    ok: true, connected: true, property, updated: new Date().toISOString(),
    summary,
    daily: rows(daily),
    pages: rows(pages),
    channels: rows(channels),
    devices: rows(devices),
  };
  await env.MEDIA.put(CACHE_KEY, JSON.stringify(out), { expirationTtl: CACHE_SECONDS });
  return json(200, out);
}

// The GA4 property whose web stream is this site's measurement ID (else the first one).
async function findProperty(token) {
  const h = { headers: { Authorization: `Bearer ${token}` } };
  const r = await fetch("https://analyticsadmin.googleapis.com/v1beta/accountSummaries?pageSize=50", h);
  const d = await r.json();
  const props = (d.accountSummaries || []).flatMap((a) => a.propertySummaries || []).map((p) => p.property.replace("properties/", ""));
  for (const id of props.slice(0, 10)) {
    const s = await (await fetch(`https://analyticsadmin.googleapis.com/v1beta/properties/${id}/dataStreams`, h)).json();
    if ((s.dataStreams || []).some((x) => x.webStreamData && x.webStreamData.measurementId === MEASUREMENT_ID)) return id;
  }
  return props[0] || null;
}

async function accessToken(key) {
  const now = Math.floor(Date.now() / 1000);
  const enc = new TextEncoder();
  const header = b64url(enc.encode(JSON.stringify({ alg: "RS256", typ: "JWT" })));
  const claims = b64url(enc.encode(JSON.stringify({
    iss: key.client_email,
    scope: "https://www.googleapis.com/auth/analytics.readonly",
    aud: "https://oauth2.googleapis.com/token",
    iat: now, exp: now + 3600,
  })));
  const pem = key.private_key.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const k = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", k, enc.encode(`${header}.${claims}`));
  const jwt = `${header}.${claims}.${b64url(sig)}`;
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: `grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=${jwt}`,
  });
  const d = await r.json();
  if (!d.access_token) throw new Error(d.error_description || d.error || "no token");
  return d.access_token;
}
