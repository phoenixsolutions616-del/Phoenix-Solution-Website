// Set or reset a password, step 2: check the emailed code, save the new password, sign in.
import { json, adminInfo, sha256Hex, safeEqual, makeSession, sessionCookie, SESSION_DAYS, hashPassword, passwordProblem } from "../../_lib/util.js";

const MAX_ATTEMPTS = 5;

export async function onRequestPost({ request, env }) {
  let body = {};
  try { body = await request.json(); } catch (e) {}
  const email = String(body.email || "").trim().toLowerCase();
  const code = String(body.code || "").replace(/\D/g, "");
  const fail = json(401, { ok: false, error: "That code is wrong or has expired." });
  if (!email || code.length !== 6) return fail;
  const who = await adminInfo(env, email);
  if (!who) return fail;
  const problem = passwordProblem(body.password);
  if (problem) return json(400, { ok: false, error: problem });

  const row = await env.DB.prepare("SELECT code_hash, expires_at, attempts FROM login_codes WHERE email = ?").bind(email).first();
  if (!row || row.expires_at < Date.now() || row.attempts >= MAX_ATTEMPTS) return fail;
  const hash = await sha256Hex(`${email}:${code}:${env.SESSION_SECRET}`);
  if (!safeEqual(hash, row.code_hash)) {
    await env.DB.prepare("UPDATE login_codes SET attempts = attempts + 1 WHERE email = ?").bind(email).run();
    return fail;
  }
  await env.DB.prepare("DELETE FROM login_codes WHERE email = ?").bind(email).run();

  const pw = await hashPassword(String(body.password));
  await env.DB.prepare(
    "INSERT INTO admins (email, pass_hash, salt, failed, locked_until, last_login) VALUES (?1, ?2, ?3, 0, 0, strftime('%Y-%m-%dT%H:%M:%SZ','now')) " +
      "ON CONFLICT(email) DO UPDATE SET pass_hash = ?2, salt = ?3, failed = 0, locked_until = 0, last_login = strftime('%Y-%m-%dT%H:%M:%SZ','now')"
  ).bind(email, pw.hash, pw.salt).run();

  const token = await makeSession(env, email);
  return json(200, { ok: true, email }, { "Set-Cookie": sessionCookie(token, SESSION_DAYS * 86400) });
}
