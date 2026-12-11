// All enquiries as a CSV spreadsheet.
import { enquiriesCsv } from "../../../_lib/backup.js";

export async function onRequestGet({ env }) {
  const date = new Date().toISOString().slice(0, 10);
  return new Response("\ufeff" + (await enquiriesCsv(env)), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="phoenix-enquiries-${date}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
