// All enquiries as a CSV spreadsheet.
const COLS = ["id", "created_at", "status", "name", "email", "phone", "contact_pref", "services", "property_type", "role", "postcode", "timing", "details", "notes"];

function cell(v) {
  let s = v == null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // stop spreadsheet formula injection
  return `"${s.replace(/"/g, '""')}"`;
}

export async function onRequestGet({ env }) {
  const rows = await env.DB.prepare(`SELECT ${COLS.join(", ")} FROM enquiries ORDER BY id DESC`).all();
  const lines = [COLS.join(",")].concat((rows.results || []).map((r) => COLS.map((c) => cell(r[c])).join(",")));
  const date = new Date().toISOString().slice(0, 10);
  return new Response("﻿" + lines.join("\r\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="phoenix-enquiries-${date}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
