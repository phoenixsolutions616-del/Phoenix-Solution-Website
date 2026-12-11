// Edit, hide/show or delete one gallery photo.
import { json, CATEGORIES } from "../../../_lib/util.js";

export async function onRequestPatch({ params, env, request }) {
  const id = Number(params.id);
  const row = await env.DB.prepare("SELECT id FROM gallery WHERE id = ?").bind(id).first();
  if (!row) return json(404, { ok: false, error: "Not found" });
  let b = {};
  try { b = await request.json(); } catch (e) {}
  const sets = [], args = [];
  if (b.title !== undefined) {
    const t = String(b.title).trim().slice(0, 140);
    if (!t) return json(400, { ok: false, error: "Title can't be empty." });
    sets.push("title = ?"); args.push(t);
  }
  if (b.category !== undefined) {
    if (!CATEGORIES.includes(b.category)) return json(400, { ok: false, error: "Bad category" });
    sets.push("category = ?"); args.push(b.category);
  }
  if (b.area !== undefined) { sets.push("area = ?"); args.push(String(b.area).trim().slice(0, 80)); }
  if (b.description !== undefined) { sets.push("description = ?"); args.push(String(b.description).trim().slice(0, 600)); }
  if (b.visible !== undefined) { sets.push("visible = ?"); args.push(b.visible ? 1 : 0); }
  if (!sets.length) return json(400, { ok: false, error: "Nothing to change" });
  await env.DB.prepare(`UPDATE gallery SET ${sets.join(", ")} WHERE id = ?`).bind(...args, id).run();
  return json(200, { ok: true });
}

export async function onRequestDelete({ params, env }) {
  const id = Number(params.id);
  const row = await env.DB.prepare("SELECT full_key, thumb_key FROM gallery WHERE id = ?").bind(id).first();
  if (!row) return json(404, { ok: false, error: "Not found" });
  await Promise.all([env.MEDIA.delete(row.full_key), env.MEDIA.delete(row.thumb_key)]);
  await env.DB.prepare("DELETE FROM gallery WHERE id = ?").bind(id).run();
  return json(200, { ok: true });
}
