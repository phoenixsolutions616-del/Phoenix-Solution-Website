// Owner clicks "Connect Google": send them to Google's consent screen.
import { randomId } from "../../../_lib/util.js";
import { googleConfigured, signState, SCOPES } from "../../../_lib/google.js";

export async function onRequestGet({ request, env, data }) {
  const url = new URL(request.url);
  const home = url.hostname.startsWith("admin.") ? "/" : "/admin/";
  if (data.admin.role !== "owner") return Response.redirect(`${url.origin}${home}#/backups/owner-only`, 302);
  if (!googleConfigured(env)) return Response.redirect(`${url.origin}${home}#/backups/setup`, 302);

  const nonce = randomId(16);
  const state = await signState(env, { e: data.admin.email, n: nonce, exp: Date.now() + 10 * 60 * 1000 });
  const q = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: `${url.origin}/api/admin/google/callback`,
    response_type: "code",
    scope: SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    login_hint: data.admin.email,
    state,
  });
  return new Response(null, {
    status: 302,
    headers: {
      Location: `https://accounts.google.com/o/oauth2/v2/auth?${q}`,
      // Ties the reply from Google to this browser (Lax so it comes back on Google's redirect).
      "Set-Cookie": `ps_g=${nonce}; Path=/api/admin/google; HttpOnly; Secure; SameSite=Lax; Max-Age=600`,
      "Cache-Control": "no-store",
    },
  });
}
