// phoenix-backup: every 30 minutes, copies anything new or changed on the website
// dashboard (enquiries, their photos/documents, gallery photos, enquiries sheet)
// into the connected Google Drive. Same code as the dashboard's "Back up now".
import { runBackup } from "../../functions/_lib/backup.js";

export default {
  async scheduled(event, env) {
    const r = await runBackup(env, { budget: 40 });
    if (r.ran) console.log("backup", JSON.stringify(r));
  },
};
