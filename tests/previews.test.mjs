import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fitImage, previewUrl, registerPreviews } from "../js/previews.js";
import { buildTaxonomyIndex } from "../js/data.js";
import { buildGraphNodes, computeLayout } from "../js/layouts.js";
import worker from "../worker/index.mjs";

const read = file => JSON.parse(readFileSync(new URL("../data/" + file, import.meta.url)));
const index = buildTaxonomyIndex(read("taxonomy.json"));
const refs = read("references.json").references;

test("private index maps only known slugs, never serializes or trusts URLs", () => {
  const safe = { slug: "saved-index", image_url: "" };
  const invalid = { slug: "../invalid", image_url: "" };
  const ordinary = { slug: "public", image_url: "assets/thumbs/public.jpg" };
  const slugs = ["saved-index", "../invalid", "unknown"];
  const sample = registerPreviews([safe, invalid, ordinary], { slugs, sample: [...slugs, "public"] });
  assert.deepEqual(sample, [safe, ordinary]);
  assert.equal(previewUrl(safe), "media/saved-index-large.webp");
  assert.equal(previewUrl(safe, "small"), "media/saved-index-small.webp");
  assert.equal(previewUrl(ordinary), ordinary.image_url);
  assert.equal(previewUrl(invalid), "");
  assert.equal(previewUrl(JSON.parse(JSON.stringify(safe))), "");
});

test("overview fits portrait and landscape compositions without clipping", () => {
  assert.deepEqual(fitImage(400, 800, 100, 50), { w: 25, h: 50 });
  assert.deepEqual(fitImage(800, 200, 100, 50), { w: 100, h: 25 });
});

for (const view of ["radial", "matrix"]) {
  test(view + " sample preserves all targets and distinct thumbnail bounds", () => {
    for (const narrow of [false, true]) {
      for (const count of [40, 47, 48, 55, 59, 60]) {
        const saves = refs.slice(0, count);
        const nodes = buildGraphNodes(index, saves);
        const { targets } = computeLayout(view, index, saves, nodes, { sample: true, narrow });
        assert.equal(targets.size, nodes.length);
        for (const node of nodes) {
          const a = targets.get(node.key);
          assert.ok(Number.isFinite(a.x) && Number.isFinite(a.y));
          if (node.kind !== "save") continue;
          for (const b of targets.values()) {
            if (b === a) continue;
            assert.ok(Math.abs(b.x - a.x) >= (a.w + b.w) / 2 || Math.abs(b.y - a.y) >= (a.h + b.h) / 2);
          }
        }
      }
    }
  });
}

const secret = "test-only-credential".repeat(2);
const authorization = "Basic " + btoa("preview:" + secret);
const request = (path, auth = authorization, method = "GET") =>
  new Request("https://example.test/" + path, { method, headers: { authorization: auth } });

test("gate fails closed before any static or R2 fetch", async () => {
  for (const path of ["", "media/index.json", "media/saved-index-large.webp", "data/references.json"]) {
    assert.equal((await worker.fetch(request(path), {})).status, 503);
    for (const auth of ["", authorization.replace(/.$/, "!")]) {
      const res = await worker.fetch(request(path, auth), { PREVIEW_PASSWORD: secret });
      assert.equal(res.status, 401);
      assert.match(res.headers.get("Cache-Control"), /no-store/);
      assert.equal(await res.text(), "");
    }
  }
});

test("only read-only manifest and thumbnail paths reach private objects", async () => {
  const calls = [];
  const get = async key => {
    calls.push(key);
    return key.startsWith("missing") ? null : { body: "fixture" };
  };
  const env = { PREVIEW_PASSWORD: secret, MEDIA: { get, head: get },
    ASSETS: { fetch: async req => {
      assert.equal(req.headers.has("Authorization"), false);
      return new Response("{}");
    } } };
  const send = (path, method) => worker.fetch(request(path, authorization, method), env);
  for (const file of ["raw.mp4", "private/foo-small.webp", "a%2Fb-small.webp", "other.json"]) {
    assert.equal((await send("media/" + file)).status, 404);
  }
  assert.equal((await send("media/index.json", "PUT")).status, 405);
  assert.deepEqual(calls, []);
  assert.equal((await send("data/references.json")).headers.get("X-Preview-Media"), "1");
  assert.equal((await send("media/index.json")).headers.get("Content-Type"), "application/json");
  assert.equal((await send("media/missing-small.webp")).status, 404);
  const img = await send("media/saved-index-large.webp");
  assert.equal(img.headers.get("Content-Type"), "image/webp");
  assert.equal(img.headers.get("Cross-Origin-Resource-Policy"), "same-origin");
  assert.equal(await img.text(), "fixture");
  assert.equal(await (await send("media/saved-index-small.webp", "HEAD")).text(), "");
});
