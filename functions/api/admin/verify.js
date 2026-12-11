// Step 2 of sign-in: check the code and set the session cookie.
import { json, adminEmails, sha256Hex, safeEqual, makeSession, sessionCookie, SESSION_DAYS } from "../../_lib/util.js";

const MAX_ATTEMPTS = 5;

export async function onRequestPost({ request, env }) {
  let body = {};
  try { body = await request.json(); } catch (e) {}
  const email = String(body.email || "").trim().toLowerCase();
  const code = String(body.code || "").replace(/\D/g, "");
  const fail = json(401, { ok: false, error: "That code is wrong or has expired." });
  if (!email || code.length !== 6 || !adminEmails(env).includes(email)) return fail;

  const row = await env.DB.prepare("SELECT code_hash, expires_at, attempts FROM login_codes WHERE email = ?").bind(email).first();
  if (!row || row.expires_at < Date.now() || row.attempts >= MAX_ATTEMPTS) return fail;

  const hash = await sha256Hex(`${email}:${code}:${env.SESSION_SECRET}`);
  if (!safeEqual(hash, row.code_hash)) {
    await env.DB.prepare("UPDATE login_codes SET attempts = attempts + 1 WHERE email = ?").bind(email).run();
    return fail;
  }
  await env.DB.prepare("DELETE FROM login_codes WHERE email = ?").bind(email).run();
  const token = await makeSession(env, email);
  return json(200, { ok: true, email }, { "Set-Cookie": sessionCookie(token, SESSION_DAYS * 86400) });
}
