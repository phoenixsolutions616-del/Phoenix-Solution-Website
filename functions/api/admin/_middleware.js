// Every /api/admin/* call needs a valid session, except the sign-in steps and Google's return trip.
import { json, readSession } from "../../_lib/util.js";

const OPEN = ["/api/admin/login", "/api/admin/reset-code", "/api/admin/reset", "/api/admin/logout", "/api/admin/google/callback"];

export async function onRequest(context) {
  const { request, env, next, data } = context;
  const url = new URL(request.url);

  // Writes must come from the dashboard page itself (blocks cross-site requests).
  if (request.method !== "GET" && request.method !== "HEAD") {
    const origin = request.headers.get("Origin");
    if (!origin || new URL(origin).host !== url.host || request.headers.get("X-Admin") !== "1") {
      return json(403, { ok: false, error: "Forbidden" });
    }
  }
  if (OPEN.includes(url.pathname)) return next();

  const session = await readSession(request, env);
  if (!session) return json(401, { ok: false, error: "Please sign in." });
  data.admin = session;
  return next();
}
