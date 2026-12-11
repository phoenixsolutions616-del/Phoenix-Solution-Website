// Host routing: admin.<domain> serves the dashboard; the public site never does.
const ADMIN_HOST_PREFIX = "admin.";
const PUBLIC_PROD_HOSTS = ["phoenix-solutionsuk.com", "www.phoenix-solutionsuk.com"];

const ADMIN_HEADERS = {
  "X-Robots-Tag": "noindex, nofollow",
  "Cache-Control": "no-store",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "same-origin",
  "Content-Security-Policy":
    "default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
};

function withHeaders(res, headers) {
  const r = new Response(res.body, res);
  for (const [k, v] of Object.entries(headers)) r.headers.set(k, v);
  return r;
}

export async function onRequest(context) {
  const { request, env, next } = context;
  const url = new URL(request.url);
  const host = url.hostname.toLowerCase();
  const path = url.pathname;
  const isAdminHost = host.startsWith(ADMIN_HOST_PREFIX);

  if (isAdminHost) {
    if (path.startsWith("/api/")) return withHeaders(await next(), ADMIN_HEADERS);
    if (path === "/" || path === "/index.html") {
      const res = await env.ASSETS.fetch(new URL("/admin/", url));
      return withHeaders(res, ADMIN_HEADERS);
    }
    if (path.startsWith("/admin/")) return withHeaders(await next(), ADMIN_HEADERS);
    if (path.startsWith("/media/")) return next();
    return Response.redirect(`${url.origin}/`, 302);
  }

  // Public production site: the dashboard lives on its own subdomain.
  if (PUBLIC_PROD_HOSTS.includes(host) && (path === "/admin" || path.startsWith("/admin/") || path.startsWith("/api/admin/"))) {
    if (path.startsWith("/api/admin/")) return new Response("Not found", { status: 404 });
    return Response.redirect("https://admin.phoenix-solutionsuk.com/", 302);
  }

  // Preview deployments (*.pages.dev) may open /admin/ directly for testing.
  if (path === "/admin" || path.startsWith("/admin/")) return withHeaders(await next(), ADMIN_HEADERS);
  return next();
}
