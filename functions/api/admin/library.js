// Every enquiry that has photos/documents attached, newest first (for the file browser).
import { json } from "../../_lib/util.js";

export async function onRequestGet({ env }) {
  const rows = (await env.DB.prepare(
    "SELECT id, created_at, name, postcode, services, status, files, drive FROM enquiries WHERE files IS NOT NULL AND files != '[]' ORDER BY id DESC LIMIT 500"
  ).all()).results || [];
  let count = 0, bytes = 0;
  const items = rows.map((r) => {
    let files = [], drive = null;
    try { files = JSON.parse(r.files) || []; } catch (e) {}
    try { drive = JSON.parse(r.drive || "null"); } catch (e) {}
    count += files.length;
    for (const f of files) bytes += Number(f.size) || 0;
    return {
      id: r.id, created_at: r.created_at, name: r.name, postcode: r.postcode, services: r.services, status: r.status,
      files: files.map((f) => ({ key: f.key, name: f.name, type: f.type, size: f.size })),
      drive_folder: drive && drive.folder ? `https://drive.google.com/drive/folders/${drive.folder}` : null,
    };
  }).filter((r) => r.files.length);
  return json(200, { ok: true, items, count, bytes });
}
