// Download an enquiry attachment (admin only; the session check runs in _middleware).
export async function onRequestGet({ params, env }) {
  const key = (params.path || []).join("/");
  if (!key.startsWith("enq/")) return new Response("Not found", { status: 404 });
  const { value, metadata } = await env.MEDIA.getWithMetadata(key, { type: "stream" });
  if (!value) return new Response("Not found", { status: 404 });
  const name = (metadata && metadata.name) || key.split("/").pop();
  return new Response(value, {
    headers: {
      "Content-Type": (metadata && metadata.type) || "application/octet-stream",
      "Content-Disposition": `attachment; filename="${name.replace(/["\\\r\n]/g, "_")}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
