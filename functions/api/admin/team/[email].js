import { json, adminEmails } from "../../../_lib/util.js";

export async function onRequestDelete({ env, params, data }) {
  if (data.admin.role !== "owner") return json(403, { ok: false, error: "Only the account owner can remove admins." });
  const email = decodeURIComponent(String(params.email || "")).toLowerCase();
  if (adminEmails(env).includes(email)) return json(400, { ok: false, error: "Owners can't be removed here." });
  await env.DB.prepare("DELETE FROM admins WHERE email = ?").bind(email).run();
  await env.DB.prepare("DELETE FROM login_codes WHERE email = ?").bind(email).run();
  return json(200, { ok: true });
}
