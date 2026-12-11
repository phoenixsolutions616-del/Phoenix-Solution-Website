// Team: everyone who can use the dashboard. Only owners (Rabih) can add or remove admins.
import { json, adminEmails } from "../../_lib/util.js";

export async function onRequestGet({ env }) {
  const rows = (await env.DB.prepare("SELECT email, name, pass_hash IS NOT NULL AS has_pw, created_at, last_login, added_by FROM admins").all()).results || [];
  const byEmail = Object.fromEntries(rows.map((r) => [r.email, r]));
  const owners = adminEmails(env).map((e) => ({ ...(byEmail[e] || { email: e, name: "", has_pw: 0 }), role: "owner" }));
  const admins = rows.filter((r) => !adminEmails(env).includes(r.email)).map((r) => ({ ...r, role: "admin" }));
  return json(200, {
    ok: true,
    items: owners.concat(admins).map((r) => ({ email: r.email, name: r.name || "", role: r.role, active: !!r.has_pw, last_login: r.last_login || null, added_by: r.added_by || null })),
  });
}

export async function onRequestPost({ env, request, data }) {
  if (data.admin.role !== "owner") return json(403, { ok: false, error: "Only the account owner can add admins." });
  let b = {};
  try { b = await request.json(); } catch (e) {}
  const email = String(b.email || "").trim().toLowerCase();
  const name = String(b.name || "").trim().slice(0, 80);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json(400, { ok: false, error: "Please enter a valid email address." });
  if (adminEmails(env).includes(email)) return json(400, { ok: false, error: "That person is already an owner." });
  const exists = await env.DB.prepare("SELECT email FROM admins WHERE email = ?").bind(email).first();
  if (exists) return json(400, { ok: false, error: "That person is already an admin." });
  await env.DB.prepare("INSERT INTO admins (email, name, added_by) VALUES (?, ?, ?)").bind(email, name, data.admin.email).run();
  return json(200, { ok: true });
}
