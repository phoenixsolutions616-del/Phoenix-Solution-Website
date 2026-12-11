// Sign in with email + password. Five wrong tries locks the account for 15 minutes.
import { json, adminInfo, hashPassword, safeEqual, makeSession, sessionCookie, SESSION_DAYS } from "../../_lib/util.js";

const MAX_FAILS = 5;
const LOCK_MS = 15 * 60 * 1000;

export async function onRequestPost({ request, env }) {
  let body = {};
  try { body = await request.json(); } catch (e) {}
  const email = String(body.email || "").trim().toLowerCase();
  const password = String(body.password || "");
  const fail = json(401, { ok: false, error: "Email or password is wrong." });
  if (!email || !password || !env.SESSION_SECRET) return fail;
  const who = await adminInfo(env, email);
  if (!who) { await hashPassword(password); return fail; } // same timing either way

  const row = await env.DB.prepare("SELECT pass_hash, salt, failed, locked_until FROM admins WHERE email = ?").bind(email).first();
  if (!row || !row.pass_hash) return json(401, { ok: false, error: "No password set yet. Use “Set or reset password” below.", needsReset: true });
  if (row.locked_until > Date.now()) return json(429, { ok: false, error: "Too many wrong tries. Please wait 15 minutes or reset your password." });

  const { hash } = await hashPassword(password, row.salt);
  if (!safeEqual(hash, row.pass_hash)) {
    const failed = row.failed + 1;
    await env.DB.prepare("UPDATE admins SET failed = ?, locked_until = ? WHERE email = ?")
      .bind(failed >= MAX_FAILS ? 0 : failed, failed >= MAX_FAILS ? Date.now() + LOCK_MS : 0, email).run();
    return fail;
  }
  await env.DB.prepare("UPDATE admins SET failed = 0, locked_until = 0, last_login = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE email = ?").bind(email).run();
  const token = await makeSession(env, email);
  return json(200, { ok: true, email }, { "Set-Cookie": sessionCookie(token, SESSION_DAYS * 86400) });
}
