// Google sends the owner back here after they approve access.
// (Open path: the session cookie is SameSite=Strict so it is not sent on this
// redirect; the signed state + ps_g cookie prove it is the same owner and browser.)
import { adminInfo, b64urlDecode, safeEqual } from "../../../_lib/util.js";
import { googleConfigured, readState, exchangeCode, seal, setSetting, getSetting, cacheAccessToken } from "../../../_lib/google.js";
import { runBackup } from "../../../_lib/backup.js";

export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const home = `${url.origin}${url.hostname.startsWith("admin.") ? "/" : "/admin/"}#/backups/`;
  const done = (result) => new Response(null, {
    status: 302,
    headers: {
      Location: home + result,
      "Set-Cookie": "ps_g=; Path=/api/admin/google; HttpOnly; Secure; SameSite=Lax; Max-Age=0",
      "Cache-Control": "no-store",
    },
  });
  if (!googleConfigured(env)) return done("setup");
  if (url.searchParams.get("error")) return done("cancelled");

  const st = await readState(env, url.searchParams.get("state"));
  const m = (request.headers.get("Cookie") || "").match(/(?:^|;\s*)ps_g=([^;]+)/);
  if (!st || !m || !safeEqual(m[1], st.n)) return done("expired");
  const who = await adminInfo(env, st.e);
  if (!who || who.role !== "owner") return done("owner-only");

  let t;
  try {
    t = await exchangeCode(env, url.searchParams.get("code") || "", `${url.origin}/api/admin/google/callback`);
  } catch (e) {
    console.log("Google code exchange failed", e.message);
    return done("failed");
  }
  if (!t.refresh_token) return done("failed");
  const scopes = String(t.scope || "");
  if (!scopes.includes("drive.file")) return done("no-drive");

  let email = "";
  try { email = JSON.parse(new TextDecoder().decode(b64urlDecode(t.id_token.split(".")[1]))).email || ""; } catch (e) {}

  // A different Google account can't see the old account's folders: start the copies again.
  const previous = (await getSetting(env, "g_email")) || (await getSetting(env, "g_email_was"));
  if (previous && previous !== email) {
    for (const k of ["d_root", "d_enq", "d_gal", "d_sheet", "d_sheet_stamp"]) await setSetting(env, k, null);
    await env.DB.prepare("UPDATE enquiries SET drive = NULL, drive_at = NULL").run();
    await env.DB.prepare("UPDATE gallery SET drive_id = NULL").run();
  }
  await setSetting(env, "g_refresh", await seal(env, t.refresh_token));
  await setSetting(env, "g_email", email || "(unknown)");
  await setSetting(env, "g_email_was", null);
  await setSetting(env, "g_scopes", scopes);
  await setSetting(env, "g_connected_at", new Date().toISOString());
  await setSetting(env, "g_connected_by", who.email);
  await setSetting(env, "g_error", null);
  await setSetting(env, "b_error", null);
  await env.MEDIA.delete("cache/ga-summary");
  await cacheAccessToken(env, t.access_token, t.expires_in);

  context.waitUntil(runBackup(env, { budget: 40 }).catch((e) => console.log("first backup", e.message)));
  return done("connected");
}
