// Gallery: list everything (incl. hidden) and upload a new photo.
// The dashboard resizes photos in the browser and sends two JPEGs: full + thumb.
import { json, CATEGORIES, randomId } from "../../_lib/util.js";
import { runBackup } from "../../_lib/backup.js";

const MAX_BYTES = 8 * 1024 * 1024;

export async function onRequestGet({ env }) {
  const rows = await env.DB.prepare("SELECT * FROM gallery ORDER BY sort ASC, id DESC").all();
  return json(200, { ok: true, items: (rows.results || []).map(shape) });
}

export async function onRequestPost({ request, env, waitUntil }) {
  let form;
  try { form = await request.formData(); } catch (e) { return json(400, { ok: false, error: "Could not read the upload." }); }
  const full = form.get("full");
  const thumb = form.get("thumb");
  const title = String(form.get("title") || "").trim().slice(0, 140);
  const category = String(form.get("category") || "");
  if (!title) return json(400, { ok: false, error: "Please add a title." });
  if (!CATEGORIES.includes(category)) return json(400, { ok: false, error: "Please pick a category." });
  for (const f of [full, thumb]) {
    if (!f || typeof f !== "object" || !f.size) return json(400, { ok: false, error: "Photo missing." });
    if (f.size > MAX_BYTES) return json(400, { ok: false, error: "Photo is too large." });
    if (!/^image\/(jpeg|webp|png)$/.test(f.type)) return json(400, { ok: false, error: "Photos must be JPEG, PNG or WebP." });
  }
  const id = randomId(10);
  const ext = (t) => (t === "image/png" ? "png" : t === "image/webp" ? "webp" : "jpg");
  const fullKey = `g/${id}.${ext(full.type)}`;
  const thumbKey = `g/${id}-t.${ext(thumb.type)}`;
  await env.MEDIA.put(fullKey, await full.arrayBuffer(), { metadata: { type: full.type } });
  await env.MEDIA.put(thumbKey, await thumb.arrayBuffer(), { metadata: { type: thumb.type } });

  const minSort = (await env.DB.prepare("SELECT COALESCE(MIN(sort), 0) AS s FROM gallery").first()).s;
  const width = parseInt(form.get("width"), 10) || null;
  const height = parseInt(form.get("height"), 10) || null;
  const res = await env.DB.prepare(
    "INSERT INTO gallery (title, category, area, description, full_key, thumb_key, width, height, sort, visible) VALUES (?,?,?,?,?,?,?,?,?,1)"
  ).bind(
    title, category,
    String(form.get("area") || "").trim().slice(0, 80),
    String(form.get("description") || "").trim().slice(0, 600),
    fullKey, thumbKey, width, height, minSort - 1
  ).run();
  const row = await env.DB.prepare("SELECT * FROM gallery WHERE id = ?").bind(res.meta.last_row_id).first();
  waitUntil(runBackup(env, { budget: 30 }).catch((e) => console.log("Drive backup", e.message)));
  return json(200, { ok: true, item: shape(row) });
}

export function shape(r) {
  return {
    id: r.id, title: r.title, category: r.category, area: r.area, description: r.description,
    full: `/media/${r.full_key}`, thumb: `/media/${r.thumb_key}`,
    width: r.width, height: r.height, sort: r.sort, visible: !!r.visible, created_at: r.created_at,
  };
}
