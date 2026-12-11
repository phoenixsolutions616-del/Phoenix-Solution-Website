// Google Drive backup: status (GET) and "Back up now" (POST, one batch per call).
import { json } from "../../_lib/util.js";
import { backupStatus, runBackup } from "../../_lib/backup.js";

export async function onRequestGet({ env }) {
  return json(200, { ok: true, ...(await backupStatus(env)) });
}

export async function onRequestPost({ env }) {
  const run = await runBackup(env, { budget: 40 });
  const status = await backupStatus(env);
  if (run.reason === "not_configured" || run.reason === "not_connected") return json(400, { ok: false, error: "Google Drive is not connected yet." });
  return json(200, { ok: true, run, ...status });
}
