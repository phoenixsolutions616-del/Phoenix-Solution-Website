// List enquiries (quote form submissions) with search, status filter and paging.
import { json, STATUSES } from "../../_lib/util.js";

const PAGE = 25;

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const status = url.searchParams.get("status") || "";
  const q = (url.searchParams.get("q") || "").trim();
  const page = Math.max(1, parseInt(url.searchParams.get("page") || "1", 10) || 1);

  const where = [];
  const args = [];
  if (STATUSES.includes(status)) { where.push("status = ?"); args.push(status); }
  if (q) {
    where.push("(name LIKE ? OR email LIKE ? OR phone LIKE ? OR postcode LIKE ? OR services LIKE ? OR details LIKE ?)");
    const like = `%${q}%`;
    args.push(like, like, like, like, like, like);
  }
  const w = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const total = (await env.DB.prepare(`SELECT COUNT(*) AS n FROM enquiries ${w}`).bind(...args).first()).n;
  const rows = await env.DB.prepare(
    `SELECT id, created_at, name, email, phone, services, postcode, timing, status, files FROM enquiries ${w} ORDER BY id DESC LIMIT ? OFFSET ?`
  ).bind(...args, PAGE, (page - 1) * PAGE).all();
  const counts = await env.DB.prepare("SELECT status, COUNT(*) AS n FROM enquiries GROUP BY status").all();
  return json(200, {
    ok: true,
    total,
    page,
    pages: Math.max(1, Math.ceil(total / PAGE)),
    counts: Object.fromEntries((counts.results || []).map((r) => [r.status, r.n])),
    items: (rows.results || []).map((r) => ({ ...r, files: safeLen(r.files) })),
  });
}

function safeLen(s) {
  try { return JSON.parse(s).length; } catch (e) { return 0; }
}
