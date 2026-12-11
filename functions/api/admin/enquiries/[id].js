// One enquiry: read, update status/notes, delete (with its attachments).
import { json, STATUSES } from "../../../_lib/util.js";
import { runBackup } from "../../../_lib/backup.js";

async function load(env, id) {
  return env.DB.prepare("SELECT * FROM enquiries WHERE id = ?").bind(id).first();
}

export async function onRequestGet({ params, env }) {
  const row = await load(env, Number(params.id));
  if (!row) return json(404, { ok: false, error: "Not found" });
  let files = [];
  try { files = JSON.parse(row.files); } catch (e) {}
  let drive = null;
  try { drive = JSON.parse(row.drive || "null"); } catch (e) {}
  const { drive: _d, drive_at: _a, ...rest } = row;
  return json(200, { ok: true, item: { ...rest, files, drive_folder: drive && drive.folder ? `https://drive.google.com/drive/folders/${drive.folder}` : null } });
}

export async function onRequestPatch({ params, env, request, waitUntil }) {
  const id = Number(params.id);
  if (!(await load(env, id))) return json(404, { ok: false, error: "Not found" });
  let body = {};
  try { body = await request.json(); } catch (e) {}
  const sets = [];
  const args = [];
  if (body.status !== undefined) {
    if (!STATUSES.includes(body.status)) return json(400, { ok: false, error: "Bad status" });
    sets.push("status = ?"); args.push(body.status);
  }
  if (body.notes !== undefined) { sets.push("notes = ?"); args.push(String(body.notes).slice(0, 20000)); }
  if (!sets.length) return json(400, { ok: false, error: "Nothing to change" });
  sets.push("updated_at = strftime('%Y-%m-%dT%H:%M:%SZ','now')");
  await env.DB.prepare(`UPDATE enquiries SET ${sets.join(", ")} WHERE id = ?`).bind(...args, id).run();
  waitUntil(runBackup(env, { budget: 30 }).catch((e) => console.log("Drive backup", e.message)));
  return json(200, { ok: true });
}

export async function onRequestDelete({ params, env }) {
  const id = Number(params.id);
  const row = await load(env, id);
  if (!row) return json(404, { ok: false, error: "Not found" });
  let files = [];
  try { files = JSON.parse(row.files); } catch (e) {}
  await Promise.all(files.map((f) => env.MEDIA.delete(f.key)));
  await env.DB.prepare("DELETE FROM enquiries WHERE id = ?").bind(id).run();
  return json(200, { ok: true });
}
