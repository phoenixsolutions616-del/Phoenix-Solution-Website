// Set or reset a password, step 1: email a 6-digit code to an admin address.
import { json, adminInfo, sha256Hex, esc } from "../../_lib/util.js";

const CODE_MINUTES = 10;
const RESEND_COOLDOWN_MS = 45 * 1000;

export async function onRequestPost({ request, env }) {
  let body = {};
  try { body = await request.json(); } catch (e) {}
  const email = String(body.email || "").trim().toLowerCase();
  // Same answer whether or not the address is allowed, so the form reveals nothing.
  const generic = json(200, { ok: true });
  if (!email || !(await adminInfo(env, email))) return generic;
  if (!env.SESSION_SECRET || (!env.RESEND_API_KEY && env.DEV_LOG_CODES !== "1")) return json(503, { ok: false, error: "Sign-in is not configured." });

  const now = Date.now();
  const prev = await env.DB.prepare("SELECT sent_at FROM login_codes WHERE email = ?").bind(email).first();
  if (prev && now - prev.sent_at < RESEND_COOLDOWN_MS) return generic;

  const n = new Uint32Array(1);
  crypto.getRandomValues(n);
  const code = String(n[0] % 1000000).padStart(6, "0");
  const hash = await sha256Hex(`${email}:${code}:${env.SESSION_SECRET}`);
  await env.DB.prepare(
    "INSERT INTO login_codes (email, code_hash, expires_at, attempts, sent_at) VALUES (?1, ?2, ?3, 0, ?4) " +
      "ON CONFLICT(email) DO UPDATE SET code_hash = ?2, expires_at = ?3, attempts = 0, sent_at = ?4"
  ).bind(email, hash, now + CODE_MINUTES * 60000, now).run();

  // Local development only (.dev.vars): print the code instead of emailing it.
  if (!env.RESEND_API_KEY && env.DEV_LOG_CODES === "1") {
    console.log(`DEV SIGN-IN CODE for ${email}: ${code}`);
    return generic;
  }

  const resp = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: env.ADMIN_FROM_EMAIL || "Phoenix Solutions Admin <admin@phoenix-solutionsuk.com>",
      to: [email],
      subject: `Your Phoenix admin code: ${code}`,
      text: `Your code to set your Phoenix admin password is ${code}\n\nIt expires in ${CODE_MINUTES} minutes. If you didn't ask for this, you can ignore this email.`,
      html: `<div style="font-family:Arial,Helvetica,sans-serif;color:#1A1A1A">
        <p>Your code to set your Phoenix Solutions admin password is:</p>
        <p style="font-size:32px;font-weight:bold;letter-spacing:6px;color:#FF6A00;margin:10px 0">${esc(code)}</p>
        <p style="color:#555">It expires in ${CODE_MINUTES} minutes. If you didn't ask for this, you can ignore this email.</p></div>`,
    }),
  });
  if (!resp.ok) {
    console.log("Admin code email failed", resp.status, await resp.text());
    return json(502, { ok: false, error: "Could not send the code email. Please try again." });
  }
  return generic;
}
