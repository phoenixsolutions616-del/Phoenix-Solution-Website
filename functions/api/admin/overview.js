// Numbers for the dashboard home screen.
import { json } from "../../_lib/util.js";

export async function onRequestGet({ env }) {
  const q = (sql) => env.DB.prepare(sql).first();
  const [newCount, week, month, total, gallery, latest] = await Promise.all([
    q("SELECT COUNT(*) AS n FROM enquiries WHERE status = 'new'"),
    q("SELECT COUNT(*) AS n FROM enquiries WHERE created_at >= strftime('%Y-%m-%dT%H:%M:%SZ','now','-7 days')"),
    q("SELECT COUNT(*) AS n FROM enquiries WHERE created_at >= strftime('%Y-%m-%dT%H:%M:%SZ','now','-30 days')"),
    q("SELECT COUNT(*) AS n FROM enquiries"),
    q("SELECT COUNT(*) AS n, SUM(visible) AS v FROM gallery"),
    env.DB.prepare("SELECT id, created_at, name, services, postcode, status FROM enquiries ORDER BY id DESC LIMIT 5").all(),
  ]);
  return json(200, {
    ok: true,
    enquiries: { new: newCount.n, week: week.n, month: month.n, total: total.n },
    gallery: { total: gallery.n, visible: gallery.v || 0 },
    latest: latest.results || [],
  });
}
