import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fitImage, previewUrl, registerPreviews, withImages } from "../js/previews.js";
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
  registerPreviews([safe, invalid, ordinary], { slugs, sample: [] });
  assert.deepEqual(withImages([safe, invalid, ordinary]), [safe, ordinary]);
  assert.deepEqual(withImages([safe, ordinary], new Set([previewUrl(safe, "small")])), [ordinary]);
  assert.deepEqual(withImages([safe, ordinary], new Set([previewUrl(ordinary)])), [safe]);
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
  test(view + " image filter preserves all targets and distinct thumbnail bounds", () => {
    for (const narrow of [false, true]) {
      for (const count of [1, 40, 47, 48, 55, 56, 59, 60, 61, 90, 127]) {
        const saves = refs.slice(0, count);
        const nodes = buildGraphNodes(index, saves);
        const { targets } = computeLayout(view, index, saves, nodes, { imagesOnly: true, narrow });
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

test("Matrix aligns technique rows and places saves left to right", () => {
  for (const narrow of [false, true]) {
    const columns = (imagesOnly, extra = {}) => {
      const saves = imagesOnly ? withImages(refs) : refs;
      const nodes = buildGraphNodes(index, saves);
      const { targets } = computeLayout("matrix", index, saves, nodes, { imagesOnly, narrow, ...extra });
      assert.equal(targets.size, nodes.length);
      return {
        targets,
        xs: index.taxonomy.operations.map(op => targets.get(`op:${op.id}`).x),
      };
    };
    const all = columns(false);
    assert.equal(new Set(all.xs).size, 6);
    const filtered = columns(true);
    assert.deepEqual(filtered.xs, all.xs);
    // Taxonomy order stays fixed even if legacy sort or Brief score options are passed.
    const briefScores = new Map([[index.flat.at(-1).technique.id, 99]]);
    const ignored = columns(true, { sortMode: "saves", briefScores });
    assert.deepEqual([...ignored.targets.entries()], [...filtered.targets.entries()]);
    const ops = index.taxonomy.operations;
    const ys = index.flat.map(({ technique }) => all.targets.get(`tech:${technique.id}`).y);
    assert.ok(ys.every((y, i) => !i || y > ys[i-1]));
    assert.ok(ops.every(op => all.targets.get(`op:${op.id}`).y === 0));
    for (const ref of withImages(refs)) {
      const id = ref.technique_ids[0];
      const header = filtered.targets.get(`tech:${id}`);
      const save = filtered.targets.get(`save:${ref.id}`);
      const op = filtered.targets.get(`op:${index.techMap.get(id).operation.id}`);
      assert.ok(save.y >= header.y);
      assert.ok(Math.abs(save.x - op.x) < op.w / 2);
    }
  }
});

const secret = "test-only-credential".repeat(2);
const authorization = "Basic " + btoa("preview:" + secret);
const request = (path, auth = authorization, method = "GET") =>
  new Request("https://example.test/" + path, { method, headers: { authorization: auth } });

test("gate fails closed before any static or R2 fetch", async () => {
  for (const path of ["", "media/index.json", "media/saved-index-large.webp", "data/references.json"]) {
    assert.equal((await worker.fetch(request(path), {})).status, 503);
    assert.equal((await worker.fetch(request(path), { PREVIEW_PASSWORD: "é".repeat(32) })).status, 503);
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

test("Story Matrix previews each intersection and expands a technique without duplicating records", () => {
  const [a, b] = index.taxonomy.operations.map(op => op.domains[0].techniques[0].id);
  const saves = Array.from({length: 7}, (_, i) => ({ ...refs[0], id: String(i), technique_ids: [a, b, b] }));
  const nodes = buildGraphNodes(index, saves);
  const matrix = extra => computeLayout("matrix", index, saves, nodes, { imagesOnly: true, compact: true, ...extra });
  const initial = matrix({ matches: new Set(["save:6"]) });
  assert.ok(initial.targets.has("save:6"));
  assert.equal(initial.meta.copies.length, 3 * 3);
  const expanded = matrix({ expandedKey: `tech:${a}` });
  assert.equal(expanded.meta.copies.length, 7 + 2 * 3);
  assert.ok(expanded.targets.get(`tech:${b}`).y > initial.targets.get(`tech:${b}`).y);
  assert.equal(expanded.targets.size, nodes.length);
});
