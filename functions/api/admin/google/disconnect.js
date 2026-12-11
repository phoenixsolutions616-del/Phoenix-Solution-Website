// Owner removes the Google connection (copies already in Drive stay there).
import { json } from "../../../_lib/util.js";
import { getSetting, setSetting, unseal, clearAccessToken } from "../../../_lib/google.js";

export async function onRequestPost({ env, data }) {
  if (data.admin.role !== "owner") return json(403, { ok: false, error: "Only the account owner can change the Google connection." });
  const sealed = await getSetting(env, "g_refresh");
  if (sealed) {
    try {
      const token = await unseal(env, sealed);
      await fetch("https://oauth2.googleapis.com/revoke", {
        method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token }),
      });
    } catch (e) { /* still forget it locally */ }
  }
  for (const k of ["g_refresh", "g_scopes", "g_connected_at", "g_connected_by", "g_error", "b_error", "ga_property"]) await setSetting(env, k, null);
  // g_email is kept so reconnecting the same account carries on with the same folders.
  await setSetting(env, "g_email_was", await getSetting(env, "g_email"));
  await setSetting(env, "g_email", null);
  await clearAccessToken(env);
  await env.MEDIA.delete("cache/ga-summary");
  return json(200, { ok: true });
}
