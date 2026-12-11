// An enquiry attachment (admin only; the session check runs in _middleware).
// ?view=1 shows photos and PDFs in the browser; anything else always downloads.
const VIEWABLE = ["image/jpeg", "image/png", "image/webp", "image/gif", "application/pdf"];

export async function onRequestGet({ params, env, request }) {
  const key = (params.path || []).join("/");
  if (!key.startsWith("enq/")) return new Response("Not found", { status: 404 });
  const { value, metadata } = await env.MEDIA.getWithMetadata(key, { type: "stream" });
  if (!value) return new Response("Not found", { status: 404 });
  const name = ((metadata && metadata.name) || key.split("/").pop()).replace(/["\\\r\n]/g, "_");
  const type = String((metadata && metadata.type) || "application/octet-stream").toLowerCase();
  const inline = new URL(request.url).searchParams.get("view") === "1" && VIEWABLE.includes(type);
  return new Response(value, {
    headers: {
      "Content-Type": VIEWABLE.includes(type) ? type : "application/octet-stream",
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${name}"`,
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
