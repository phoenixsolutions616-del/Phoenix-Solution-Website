// Public: serve gallery photos from KV (keys are random, so they cache forever).
export async function onRequestGet({ params, env, request }) {
  const key = (params.path || []).join("/");
  if (!/^g\/[a-f0-9]+(-t)?\.(jpg|png|webp)$/.test(key)) return new Response("Not found", { status: 404 });
  const cache = caches.default;
  const hit = await cache.match(request);
  if (hit) return hit;
  const { value, metadata } = await env.MEDIA.getWithMetadata(key, { type: "arrayBuffer" });
  if (!value) return new Response("Not found", { status: 404 });
  const res = new Response(value, {
    headers: {
      "Content-Type": (metadata && metadata.type) || "image/jpeg",
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
  await cache.put(request, res.clone());
  return res;
}
