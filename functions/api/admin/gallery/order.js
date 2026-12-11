// Save a new display order: body { ids: [3, 1, 2, ...] } top to bottom.
import { json } from "../../../_lib/util.js";

export async function onRequestPost({ env, request }) {
  let b = {};
  try { b = await request.json(); } catch (e) {}
  const ids = Array.isArray(b.ids) ? b.ids.map(Number).filter(Number.isInteger).slice(0, 1000) : [];
  if (!ids.length) return json(400, { ok: false, error: "No order given" });
  await env.DB.batch(ids.map((id, i) => env.DB.prepare("UPDATE gallery SET sort = ? WHERE id = ?").bind(i, id)));
  return json(200, { ok: true });
}
