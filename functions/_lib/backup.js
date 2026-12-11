// Google Drive backup: copies every enquiry (form answers + the customer's photos and
// documents) into its own folder, copies gallery photos, and keeps a spreadsheet of all
// enquiries up to date. Runs after each new enquiry / upload / change, and every 30
// minutes from the phoenix-backup worker, picking up anything not yet copied.
//
// Drive layout (in the connected account's My Drive):
//   Phoenix Solutions website/
//     Enquiries/
//       2026-12-11 – John Smith – SW11 2AB/   (Enquiry details [Google Doc] + attachments)
//     Gallery photos/
//     Enquiries list   [Google Sheet]
import { esc } from "./util.js";
import { Drive, OutOfBudget, GDOC, GSHEET, googleConfigured, googleAccessToken, getSettings, setSetting } from "./google.js";

const DASHBOARD = "https://admin.phoenix-solutionsuk.com";
const LOCK_SECONDS = 120;

// ---- CSV (also used by the dashboard's "Export CSV") --------------------------

export const CSV_COLS = ["id", "created_at", "status", "name", "email", "phone", "contact_pref", "services", "property_type", "role", "postcode", "timing", "details", "notes"];
function cell(v) {
  let s = v == null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // stop spreadsheet formula injection
  return `"${s.replace(/"/g, '""')}"`;
}
export async function enquiriesCsv(env) {
  const rows = await env.DB.prepare(`SELECT ${CSV_COLS.join(", ")} FROM enquiries ORDER BY id DESC`).all();
  const lines = [CSV_COLS.join(",")].concat((rows.results || []).map((r) => CSV_COLS.map((c) => cell(r[c])).join(",")));
  return lines.join("\r\n");
}

// ---- what still needs copying -------------------------------------------------

const ENQ_PENDING = "drive_at IS NULL OR drive_at < COALESCE(updated_at, created_at)";

async function sheetStamp(env) {
  const r = await env.DB.prepare("SELECT COUNT(*) AS n, MAX(COALESCE(updated_at, created_at)) AS m FROM enquiries").first();
  return `${r.n}|${r.m || ""}`;
}

export async function backupStatus(env) {
  const configured = googleConfigured(env);
  const s = configured
    ? await getSettings(env, ["g_email", "g_scopes", "g_connected_at", "g_connected_by", "g_error", "b_last_run", "b_last_ok", "b_error", "d_root", "d_sheet", "d_sheet_stamp"])
    : {};
  const connected = !!s.g_email;
  let pending = { enquiries: 0, gallery: 0 };
  if (env.DB) {
    const [e, g] = await Promise.all([
      env.DB.prepare(`SELECT COUNT(*) AS n FROM enquiries WHERE ${ENQ_PENDING}`).first(),
      env.DB.prepare("SELECT COUNT(*) AS n FROM gallery WHERE drive_id IS NULL").first(),
    ]);
    pending = { enquiries: e.n, gallery: g.n };
  }
  const totals = env.DB ? await env.DB.prepare("SELECT (SELECT COUNT(*) FROM enquiries) AS e, (SELECT COUNT(*) FROM gallery) AS g").first() : { e: 0, g: 0 };
  const sheetStale = connected && (!s.d_sheet || s.d_sheet_stamp !== (await sheetStamp(env)));
  return {
    configured, connected,
    email: s.g_email || null,
    analytics: !!(s.g_scopes && s.g_scopes.includes("analytics.readonly")),
    connected_at: s.g_connected_at || null, connected_by: s.g_connected_by || null,
    error: s.g_error || s.b_error || null,
    last_run: s.b_last_run || null, last_ok: s.b_last_ok || null,
    folder: s.d_root ? `https://drive.google.com/drive/folders/${s.d_root}` : null,
    sheet: s.d_sheet ? `https://docs.google.com/spreadsheets/d/${s.d_sheet}` : null,
    pending: { ...pending, sheet: !!sheetStale },
    totals: { enquiries: totals.e, gallery: totals.g },
  };
}

// ---- lock so two runs never copy the same thing twice -------------------------

async function lock(env) {
  const now = Date.now();
  const r = await env.DB.prepare(
    "INSERT INTO settings (key, value) VALUES ('b_lock', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value WHERE CAST(settings.value AS INTEGER) < ?"
  ).bind(String(now + LOCK_SECONDS * 1000), now).run();
  return r.meta.changes === 1;
}
async function unlock(env) {
  await env.DB.prepare("DELETE FROM settings WHERE key = 'b_lock'").run();
}

// ---- the run -----------------------------------------------------------------

// budget = most Google requests this run may make (Cloudflare allows ~50 per request).
export async function runBackup(env, { budget = 40 } = {}) {
  if (!googleConfigured(env)) return { ran: false, reason: "not_configured" };
  const s = await getSettings(env, ["g_email", "g_refresh", "d_root", "d_enq", "d_gal", "d_sheet", "d_sheet_stamp", "d_checked"]);
  if (!s.g_email || !s.g_refresh) return { ran: false, reason: "not_connected" };

  const stamp = await sheetStamp(env);
  const [pe, pg] = await Promise.all([
    env.DB.prepare(`SELECT COUNT(*) AS n FROM enquiries WHERE ${ENQ_PENDING}`).first(),
    env.DB.prepare("SELECT COUNT(*) AS n FROM gallery WHERE drive_id IS NULL").first(),
  ]);
  const sheetStale = !s.d_sheet || s.d_sheet_stamp !== stamp;
  if (!pe.n && !pg.n && !sheetStale) {
    await setSetting(env, "b_last_ok", new Date().toISOString());
    return { ran: false, reason: "up_to_date" };
  }
  if (!(await lock(env))) return { ran: false, reason: "busy" };

  const done = { enquiries: 0, gallery: 0, sheet: false };
  try {
    const drive = new Drive(await googleAccessToken(env), budget);
    const f = await ensureFolders(env, drive, s);

    const enq = (await env.DB.prepare(`SELECT * FROM enquiries WHERE ${ENQ_PENDING} ORDER BY id ASC LIMIT 25`).all()).results || [];
    for (const row of enq) {
      await syncEnquiry(env, drive, row, f.enq);
      done.enquiries++;
    }
    const gal = (await env.DB.prepare("SELECT * FROM gallery WHERE drive_id IS NULL ORDER BY id ASC LIMIT 25").all()).results || [];
    for (const row of gal) {
      await syncPhoto(env, drive, row, f.gal);
      done.gallery++;
    }
    if (sheetStale) {
      await syncSheet(env, drive, f.root, s.d_sheet);
      await setSetting(env, "d_sheet_stamp", stamp);
      done.sheet = true;
    }
    await setSetting(env, "b_error", null);
    await setSetting(env, "b_last_ok", new Date().toISOString());
  } catch (e) {
    if (!(e instanceof OutOfBudget)) {
      console.log("Drive backup error", e.message);
      if (e.status === 404) await setSetting(env, "d_checked", null); // something was deleted in Drive: re-check folders next time
      if (e.code !== "reconnect") await setSetting(env, "b_error", `Backup problem: ${String(e.message).slice(0, 300)}`);
      await setSetting(env, "b_last_run", new Date().toISOString());
      await unlock(env);
      return { ran: true, ok: false, error: e.message, done };
    }
  }
  await setSetting(env, "b_last_run", new Date().toISOString());
  await unlock(env);
  return { ran: true, ok: true, done };
}

// Make sure the three folders exist; if someone deleted them in Drive, start again.
// Checked at most every 6 hours (or straight away after Drive says something is missing).
const CHECK_EVERY = 6 * 3600 * 1000;
async function ensureFolders(env, drive, s) {
  const check = !s.d_checked || Date.now() - Number(s.d_checked) > CHECK_EVERY;
  let root = s.d_root;
  if (root && check && !(await drive.alive(root))) root = null;
  if (!root) {
    root = await drive.folder("Phoenix Solutions website");
    await setSetting(env, "d_root", root);
    await setSetting(env, "d_enq", null);
    await setSetting(env, "d_gal", null);
    await setSetting(env, "d_sheet", null);
    s.d_enq = s.d_gal = s.d_sheet = null;
  }
  let enq = s.d_enq;
  if (enq && check && !(await drive.alive(enq))) enq = null;
  if (!enq) {
    enq = await drive.folder("Enquiries", root);
    await setSetting(env, "d_enq", enq);
    await env.DB.prepare("UPDATE enquiries SET drive = NULL, drive_at = NULL").run();
  }
  let gal = s.d_gal;
  if (gal && check && !(await drive.alive(gal))) gal = null;
  if (!gal) {
    gal = await drive.folder("Gallery photos", root);
    await setSetting(env, "d_gal", gal);
    await env.DB.prepare("UPDATE gallery SET drive_id = NULL").run();
  }
  if (check) await setSetting(env, "d_checked", String(Date.now()));
  return { root, enq, gal };
}

export function folderName(row) {
  const date = String(row.created_at || "").slice(0, 10);
  return [date, row.name, row.postcode].filter((x) => x && String(x).trim()).join(" – ");
}

async function syncEnquiry(env, drive, row, parent) {
  let st = {};
  try { st = JSON.parse(row.drive || "{}") || {}; } catch (e) {}
  st.files = st.files || {};
  const save = () => env.DB.prepare("UPDATE enquiries SET drive = ? WHERE id = ?").bind(JSON.stringify(st), row.id).run();

  if (!st.folder) {
    st.folder = await drive.folder(folderName(row), parent);
    await save();
  }
  const html = summaryHtml(row);
  if (!st.doc) {
    st.doc = await drive.upload({ name: `Enquiry details – ${row.name}`, type: "text/html", data: html, parent: st.folder, convertTo: GDOC });
    await save();
  } else {
    try {
      await drive.replace(st.doc, "text/html", html); // status / notes changed
    } catch (e) {
      if (e.status !== 404) throw e;
      // The document (or the whole folder) was deleted in Drive: make them again.
      if (!(await drive.alive(st.folder))) {
        st = { files: {} };
        st.folder = await drive.folder(folderName(row), parent);
        await save();
      }
      st.doc = await drive.upload({ name: `Enquiry details – ${row.name}`, type: "text/html", data: html, parent: st.folder, convertTo: GDOC });
      await save();
    }
  }
  let files = [];
  try { files = JSON.parse(row.files || "[]"); } catch (e) {}
  for (const f of files) {
    if (st.files[f.key]) continue;
    const data = await env.MEDIA.get(f.key, { type: "arrayBuffer" });
    st.files[f.key] = data ? await drive.upload({ name: f.name, type: f.type, data, parent: st.folder }) : "missing";
    await save();
  }
  await env.DB.prepare("UPDATE enquiries SET drive_at = ? WHERE id = ?").bind(row.updated_at || row.created_at, row.id).run();
}

const CAT = { ev: "EV Charging", solar: "Solar & Battery", smart: "Smart Home", maint: "Compliance" };

async function syncPhoto(env, drive, row, parent) {
  const data = await env.MEDIA.get(row.full_key, { type: "arrayBuffer" });
  if (!data) {
    await env.DB.prepare("UPDATE gallery SET drive_id = 'missing' WHERE id = ?").bind(row.id).run();
    return;
  }
  const ext = (row.full_key.split(".").pop() || "jpg").toLowerCase();
  const type = ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg";
  const description = [CAT[row.category] || row.category, row.area, row.description].filter(Boolean).join(" · ");
  const id = await drive.upload({ name: `${row.title}.${ext}`, type, data, parent, description });
  await env.DB.prepare("UPDATE gallery SET drive_id = ? WHERE id = ?").bind(id, row.id).run();
}

async function syncSheet(env, drive, root, sheetId) {
  const csv = await enquiriesCsv(env);
  if (sheetId) {
    try {
      await drive.replace(sheetId, "text/csv", csv);
      return;
    } catch (e) {
      if (e.status !== 404) throw e;
    }
  }
  const id = await drive.upload({ name: "Enquiries list", type: "text/csv", data: csv, parent: root, convertTo: GSHEET });
  await setSetting(env, "d_sheet", id);
}

function summaryHtml(r) {
  const rows = [
    ["Received", new Date(r.created_at).toLocaleString("en-GB", { timeZone: "Europe/London", dateStyle: "long", timeStyle: "short" })],
    ["Status", r.status],
    ["Name", r.name],
    ["Email", r.email],
    ["Phone", r.phone],
    ["Prefers", r.contact_pref],
    ["Services", r.services],
    ["Property", r.property_type],
    ["They are", r.role],
    ["Postcode", r.postcode],
    ["Timing", r.timing],
  ];
  const td = "border:1px solid #ddd;padding:6px 10px;vertical-align:top";
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Enquiry ${r.id}</title></head><body style="font-family:Arial,sans-serif">
<h1 style="color:#E8481C">Enquiry #${r.id}: ${esc(r.name)}</h1>
<table style="border-collapse:collapse">${rows.map(([k, v]) => `<tr><td style="${td};font-weight:bold;width:140px">${esc(k)}</td><td style="${td}">${esc(v || "-")}</td></tr>`).join("")}</table>
<h2>Job details</h2><p style="white-space:pre-wrap">${esc(r.details || "(none given)").replace(/\n/g, "<br>")}</p>
<h2>Private notes</h2><p>${esc(r.notes || "(none yet)").replace(/\n/g, "<br>")}</p>
<p style="color:#888">Copied from the Phoenix Solutions dashboard: <a href="${DASHBOARD}/#/enquiries/${r.id}">${DASHBOARD}/#/enquiries/${r.id}</a></p>
</body></html>`;
}
