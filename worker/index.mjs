import { timingSafeEqual } from "node:crypto";

const headers = {
  "Cache-Control": "private, no-store",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
};

const encoder = new TextEncoder();

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const deny = (status, extra) => new Response(null, { status, headers: { ...headers, ...extra } });
    if (url.protocol !== "https:") return deny(403);
    if (!["GET", "HEAD"].includes(request.method)) return deny(405);
    if (!env.PREVIEW_PASSWORD || env.PREVIEW_PASSWORD.length < 32) return deny(503);
    const expected = encoder.encode("Basic " + btoa("preview:" + env.PREVIEW_PASSWORD));
    const actual = encoder.encode(request.headers.get("Authorization") || "");
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
      return deny(401, { "WWW-Authenticate": 'Basic realm="Visual Taxonomy"' });
    }

    const path = url.pathname;
    const head = request.method === "HEAD";
    if (path.startsWith("/media/")) {
      const key = path.slice(7);
      const index = key === "index.json";
      if (!index && !/^[a-z0-9]+(?:-[a-z0-9]+)*-(?:small|large)\.webp$/.test(key)) return deny(404);
      const file = head ? await env.MEDIA.head(key) : await env.MEDIA.get(key);
      if (!file) return deny(404);
      return new Response(head ? null : file.body, {
        headers: { ...headers, "Content-Type": index ? "application/json" : "image/webp" },
      });
    }

    // Serve the same application as GitHub Pages, with the media index enabled.
    const asset = await env.ASSETS.fetch(new Request(url, { method: request.method }));
    const response = new Response(asset.body, asset);
    for (const [name, value] of Object.entries(headers)) response.headers.set(name, value);
    if (path === "/data/references.json") response.headers.set("X-Preview-Media", "1");
    return response;
  },
};
