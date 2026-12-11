// Public: visible gallery photos for the Projects page.
import { shape } from "./admin/gallery.js";

export async function onRequestGet({ env }) {
  if (!env.DB) return Response.json({ items: [] });
  const rows = await env.DB.prepare("SELECT * FROM gallery WHERE visible = 1 ORDER BY sort ASC, id DESC LIMIT 200").all();
  const items = (rows.results || []).map(shape).map(({ sort, visible, ...rest }) => rest);
  return new Response(JSON.stringify({ items }), {
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "public, max-age=60" },
  });
}
