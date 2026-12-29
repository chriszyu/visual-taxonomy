import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  INTENSITIES,
  MOODS,
  OP_COLORS,
  STORY_AXES,
  STORY_BEATS,
  V1_TO_V2_TECH_MAP,
  buildTaxonomyIndex,
  computeFilterMatches,
  computeStoryVector,
  loadArchiveSaves,
  migrateTechniqueIds,
  normalizeRef,
  normalizeUrl,
  parseCsv,
  parseImportedJson,
  safeHttpUrl,
  scoreBrief,
} from "../js/data.js";
import { isSoundEnabled } from "../js/sound.js";
import { buildPalette } from "../js/canvas-renderer.js";
import { buildGraphNodes, computeLayout } from "../js/layouts.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), "utf8"));

const taxonomy = readJson("data/taxonomy.json");
const referencesJson = readJson("data/references.json");
const index = buildTaxonomyIndex(taxonomy);
const curatedSaves = referencesJson.references.map((r) => normalizeRef(index, r, "seed"));

// Provide minimal fetch backed by local repo files and a synthetic archive fixture
// (personal data/ux-resources.json lives outside Git in private-library/).
const syntheticArchive = {
  resources: [
    ...Array.from({ length: 24 }, (_, i) => ({
      id: `syn-arch-${i + 1}`,
      title: `Synthetic Archive Resource ${i + 1}`,
      external_url: `https://archive-demo-${i + 1}.example/`,
      resource_type: i % 3 === 0 ? "typography" : "pattern",
      notes: i % 4 === 0 ? "grid layout index" : "sample reference",
    })),
    // Internal duplicate URL
    { id: "syn-arch-dup-internal", title: "Internal Dup", external_url: "https://WWW.archive-demo-1.example" },
    // Duplicate of curated public entry
    { id: "syn-arch-dup-curated", title: "Curated Dup", external_url: curatedSaves[0].url },
  ],
};
globalThis.fetch = async (relPath) => {
  if (relPath === "data/ux-resources.json") {
    return { ok: true, status: 200, json: async () => syntheticArchive };
  }
  const full = path.join(ROOT, relPath);
  const text = fs.readFileSync(full, "utf8");
  return { ok: true, status: 200, json: async () => JSON.parse(text) };
};

test("normalizeUrl strips www, lowercases host, and removes trailing slash", () => {
  assert.equal(normalizeUrl("https://WWW.Example.com/path/"), "example.com/path");
  assert.equal(normalizeUrl("http://mobbin.com/"), "mobbin.com");
  assert.equal(normalizeUrl(""), "");
});

test("safeHttpUrl blocks unsafe schemes and validates relative image paths", () => {
  assert.equal(safeHttpUrl("https://example.com/a?b=1"), "https://example.com/a?b=1");
  assert.equal(safeHttpUrl("http://example.com"), "http://example.com/");
  assert.equal(safeHttpUrl("javascript:alert(1)"), "");
  assert.equal(safeHttpUrl("JAVASCRIPT:alert(1)"), "");
  assert.equal(safeHttpUrl("data:text/html,<script>alert(1)</script>"), "");
  assert.equal(safeHttpUrl("vbscript:msgbox(1)"), "");
  assert.equal(safeHttpUrl("assets/thumbs/mobbin.webp", false), "");
  assert.equal(safeHttpUrl("assets/thumbs/mobbin.webp", true), "assets/thumbs/mobbin.webp");
  assert.equal(safeHttpUrl("entries/foo/preview.png", true), "entries/foo/preview.png");
  assert.equal(safeHttpUrl("assets/thumbs/../../etc/passwd", true), "");
});

test("normalizeRef sanitizes url, source_post, and image_url", () => {
  const ref = normalizeRef(index, {
    title: "Bad link",
    url: "javascript:alert(1)",
    source_post: "data:text/html,hi",
    image_url: "assets/thumbs/mobbin.webp",
    technique_ids: ["chromatic-anchor"],
  });
  assert.equal(ref.url, "");
  assert.equal(ref.source_post, "");
  assert.equal(ref.image_url, "assets/thumbs/mobbin.webp");
});

test("parseCsv handles quoted commas, escaped quotes, CRLF, and aliases", () => {
  const csv = [
    'Name,External_URL,Description,Username',
    '"Alpha, ""Pro""",https://alpha.example,"Line 1, cool",@alice',
    'Beta,https://beta.example,Simple note,@bob',
  ].join("\r\n");
  const rows = parseCsv(csv);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].title, 'Alpha, "Pro"');
  assert.equal(rows[0].url, "https://alpha.example");
  assert.equal(rows[0].notes, "Line 1, cool");
  assert.equal(rows[0].creator, "@alice");
  assert.equal(rows[1].title, "Beta");
});

test("parseImportedJson handles Instagram string_list_data, references, and resources", () => {
  const ig = parseImportedJson({
    saved_saved_media: [
      { title: "Saved Reel", string_list_data: [{ href: "https://www.instagram.com/reel/abc/", timestamp: 123 }] },
    ],
  });
  assert.equal(ig.length, 1);
  assert.equal(ig[0].url, "https://www.instagram.com/reel/abc/");

  const refs = parseImportedJson({ references: [{ title: "One", url: "https://one.test" }] });
  assert.equal(refs.length, 1);
  assert.equal(refs[0].title, "One");

  const res = parseImportedJson({ resources: [{ title: "Two", external_url: "https://two.test" }] });
  assert.equal(res.length, 1);
  assert.equal(res[0].url, "https://two.test");
});

test("v2 taxonomy integrity: 6 intents, 12 routes, 36 moves, valid pairings and sequences", () => {
  assert.equal(taxonomy.operations.length, 6);
  assert.equal(index.domMap.size, 12);
  assert.equal(index.flat.length, 36);
  const validBeats = new Set(STORY_BEATS.map((b) => b.id));
  const validIntensities = new Set(INTENSITIES.map((i) => i.id));

  for (const op of taxonomy.operations) {
    assert.ok(OP_COLORS[op.id], `missing OP_COLORS for ${op.id}`);
    assert.ok(op.use_when_brief_needs, `missing use_when_brief_needs on ${op.id}`);
    for (const seq of op.sequences || []) {
      for (const sid of seq.steps) {
        assert.ok(index.techMap.has(sid), `broken op sequence step ${sid} on ${op.id}`);
      }
    }
    for (const dom of op.domains) {
      assert.ok(dom.choose_when, `missing choose_when on ${op.id}::${dom.id}`);
    }
  }

  for (const { technique: t } of index.flat) {
    assert.ok(t.trigger, `missing trigger on ${t.id}`);
    assert.ok(t.avoid_when, `missing avoid_when on ${t.id}`);
    assert.ok(validIntensities.has(t.intensity), `invalid intensity ${t.intensity} on ${t.id}`);
    assert.ok(Array.isArray(t.beats) && t.beats.length > 0, `missing beats on ${t.id}`);
    for (const b of t.beats) assert.ok(validBeats.has(b), `invalid beat ${b} on ${t.id}`);
    for (const p of t.pairs_with || []) {
      assert.ok(index.techMap.has(p.id), `broken pairs_with ${p.id} on ${t.id}`);
      assert.ok(p.why, `missing pairs_with why on ${t.id} -> ${p.id}`);
    }
    if (t.sequence) {
      for (const id of [...(t.sequence.before || []), ...(t.sequence.after || [])]) {
        assert.ok(index.techMap.has(id), `broken sequence link ${id} on ${t.id}`);
      }
    }
  }
});

test("computeStoryVector returns valid 6D profiles across all node kinds", () => {
  assert.equal(STORY_AXES.length, 6);
  const axisIds = STORY_AXES.map((a) => a.id);

  for (const op of taxonomy.operations) {
    const vec = computeStoryVector(index, "operation", op);
    assert.equal(vec.values.length, 6);
    assert.equal(vec.domIdx, axisIds.indexOf(op.id));
    assert.equal(vec.values[vec.domIdx], 1);
    for (const v of vec.values) assert.ok(Number.isFinite(v) && v >= 0.12 && v <= 1);
  }

  for (const domEntry of index.domMap.values()) {
    const vec = computeStoryVector(index, "domain", domEntry);
    assert.equal(vec.values.length, 6);
    assert.equal(vec.domIdx, axisIds.indexOf(domEntry.operation.id));
    assert.ok(vec.values[vec.domIdx] >= 0.94);
    for (const v of vec.values) assert.ok(Number.isFinite(v) && v >= 0.12 && v <= 1);
  }

  for (const f of index.flat) {
    const vec = computeStoryVector(index, "technique", f);
    assert.equal(vec.values.length, 6);
    assert.equal(vec.domIdx, axisIds.indexOf(f.operation.id));
    assert.ok(vec.values[vec.domIdx] >= 0.94);
    for (const v of vec.values) assert.ok(Number.isFinite(v) && v >= 0.12 && v <= 1);
  }

  const multiSave = {
    id: "test-multi",
    title: "Multi-move Save",
    technique_ids: ["chromatic-anchor", "layer-peel"],
  };
  const sv = computeStoryVector(index, "save", multiSave);
  const firstOpIdx = axisIds.indexOf(index.techMap.get("chromatic-anchor").operation.id);
  const secondOpIdx = axisIds.indexOf(index.techMap.get("layer-peel").operation.id);
  assert.equal(sv.values.length, 6);
  assert.ok(sv.values[firstOpIdx] >= 0.92);
  assert.ok(sv.values[secondOpIdx] >= 0.80);
  for (const v of sv.values) assert.ok(Number.isFinite(v) && v >= 0.12 && v <= 1);
});

test("migrateTechniqueIds maps all v1 IDs to valid v2 storytelling moves", () => {
  for (const [oldId, newId] of Object.entries(V1_TO_V2_TECH_MAP)) {
    assert.ok(index.techMap.has(newId), `V1_TO_V2_TECH_MAP target missing: ${oldId} -> ${newId}`);
  }
  const migrated = migrateTechniqueIds(index, ["chromatic-opposition", "material-swap", "unknown-id"]);
  assert.deepEqual(migrated, ["chromatic-anchor", "tactile-friction"]);
});

test("subtle sound starts enabled", () => {
  assert.equal(isSoundEnabled(), true);
});

test("buildPalette uses the dark graph colors without dead keys", () => {
  const palette = buildPalette(OP_COLORS, { ink: "#eceae4", nodeBg: "#0f131a", label: "rgba(236,234,228,0.34)" });
  assert.equal(palette.nodeBg, "#0f131a");
  assert.equal(palette.gridRgb, "236,234,228");
  assert.equal(palette.captionBg, "rgba(15,19,26,0.88)");
  for (const { id } of taxonomy.operations) {
    assert.match(palette.opHex[id], /^#[0-9a-f]{6}$/i);
  }
  assert.equal(palette.opRgb.contrast, "217,79,79");
  assert.equal(palette.defaultHex, OP_COLORS.orient);
  assert.equal(palette.defaultRgb, "74,136,232");
  assert.ok(MOODS.length > 0);
  for (const dead of ["nodeHoverBg", "surface2", "inkMuted", "lensStroke", "lensTick"]) {
    assert.equal(dead in palette, false, `unexpected dead key ${dead}`);
  }
});

test("loadArchiveSaves deduplicates against curated entries AND internal archive duplicates", async () => {
  const { totalRaw, saves } = await loadArchiveSaves(index, curatedSaves);
  assert.equal(totalRaw, syntheticArchive.resources.length);
  assert.equal(saves.length, 24);

  const seenUrls = new Set(curatedSaves.map((r) => normalizeUrl(r.url)).filter(Boolean));
  for (const s of saves) {
    const nu = normalizeUrl(s.url);
    if (!nu) continue;
    assert.ok(!seenUrls.has(nu), `duplicate normalized URL leaked: ${nu}`);
    seenUrls.add(nu);
  }
});

test("public demo catalog excludes Instagram, includes valid thumbnails, and covers all 36 moves", async () => {
  assert.ok(curatedSaves.length >= 100 && curatedSaves.length <= 150, `unexpected demo size: ${curatedSaves.length}`);
  const coveredMoves = new Set();
  const coveredOps = new Set();
  for (const r of curatedSaves) {
    assert.ok(!/instagram\.com/i.test(r.url), `Instagram URL leaked: ${r.id}`);
    assert.ok(!/instagram\.com/i.test(r.source_post), `Instagram source_post leaked: ${r.id}`);
    assert.ok(r.image_url.startsWith("assets/thumbs/"), `missing public thumb path: ${r.id}`);
    assert.ok(fs.existsSync(path.join(ROOT, r.image_url)), `missing thumb file: ${r.image_url}`);
    for (const tid of r.technique_ids) {
      coveredMoves.add(tid);
      coveredOps.add(index.techMap.get(tid).operation.id);
    }
  }
  assert.equal(coveredOps.size, 6);
  assert.equal(coveredMoves.size, 36);

  // Fresh module import verifies 404 fallback without touching module cache above
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: false, status: 404, json: async () => ({}) });
  try {
    const mod = await import("../js/data.js?archive404=1");
    const empty = await mod.loadArchiveSaves(index, curatedSaves);
    assert.deepEqual(empty, { totalRaw: 0, saves: [] });
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("scoreBrief ranks matching intent, story beat, intensity, moods, and keywords first", () => {
  const result = scoreBrief(index, curatedSaves, {
    goalId: "contrast",
    beat: "escalation",
    intensity: "loud",
    moods: new Set(["bold"]),
    briefText: "high contrast color accent",
  });
  assert.ok(result.top.length > 0);
  assert.equal(result.top[0].f.operation.id, "contrast");
  assert.ok(result.top[0].score >= 9.5);
});

test("computeFilterMatches distinguishes no filter from zero matches and intersects search with brief", () => {
  const empty = computeFilterMatches(index, curatedSaves, "", null);
  assert.equal(empty.matched, null);
  assert.equal(empty.countLabel, "");

  const miss = computeFilterMatches(index, curatedSaves, "zzzzz-no-such-match", null);
  assert.ok(miss.matched instanceof Set);
  assert.equal(miss.matched.size, 0);
  assert.equal(miss.countLabel, "0T · 0S");

  const brief = scoreBrief(index, curatedSaves, { goalId: "contrast", beat: "escalation" });
  const both = computeFilterMatches(index, curatedSaves, "a", brief);
  assert.ok(both.matched instanceof Set);
  for (const key of both.matched) {
    if (key.startsWith("tech:")) {
      assert.ok(brief.matchedTechIds.has(key.slice(5)), `tech leaked outside brief: ${key}`);
    }
  }
});

function hasBoxOverlap(a, b) {
  return (
    Math.abs(a.x - b.x) < (a.w + b.w) * 0.5 &&
    Math.abs(a.y - b.y) < (a.h + b.h) * 0.5
  );
}

function angleDiffSigned(a, b) {
  return ((a - b + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
}

test("computeLayout produces finite targets for all 4 views and avoids technique overlap", async () => {
  const { saves: archiveOnly } = await loadArchiveSaves(index, curatedSaves);
  const allSaves = [...curatedSaves, ...archiveOnly];

  for (const [label, saves] of [
    ["curated", curatedSaves],
    ["archive", allSaves],
  ]) {
    const nodes = buildGraphNodes(index, saves);
    for (const view of ["radial", "flow", "orbit", "matrix"]) {
      const res = computeLayout(view, index, saves, nodes, { focusKey: "tech:contrast-sparkline" });
      for (const n of nodes) {
        const t = res.targets.get(n.key);
        assert.ok(t, `${label}/${view} missing target for ${n.key}`);
        assert.ok(Number.isFinite(t.x) && Number.isFinite(t.y), `${label}/${view} non-finite pos for ${n.key}`);
        assert.ok(Number.isFinite(t.w) && t.w > 0 && Number.isFinite(t.h) && t.h > 0, `${label}/${view} bad size for ${n.key}`);
      }

      if (view === "radial" || view === "flow") {
        const techTargets = index.flat.map((f) => ({ id: f.technique.id, ...res.targets.get(`tech:${f.technique.id}`) }));
        for (let i = 0; i < techTargets.length; i++) {
          for (let j = i + 1; j < techTargets.length; j++) {
            assert.ok(
              !hasBoxOverlap(techTargets[i], techTargets[j]),
              `${label}/${view} overlapping techniques: ${techTargets[i].id} & ${techTargets[j].id}`
            );
          }
        }
      }

      if (view === "radial" && label === "archive") {
        const opCount = index.taxonomy.operations.length;
        const opSector = (Math.PI * 2) / opCount;
        const opAngles = new Map(res.meta.opAngles.map((o) => [o.opId, o.angle]));
        for (const ref of saves) {
          const t = res.targets.get(`save:${ref.id}`);
          const primaryOp = index.techMap.get(ref.technique_ids[0])?.operation.id;
          if (!primaryOp) {
            const node = nodes.find((n) => n.key === `save:${ref.id}`);
            assert.equal(node.opId, "unclassified", `unclassified save ${ref.id} assigned to ${node.opId}`);
            assert.ok(Math.hypot(t.x, t.y) > 785, `unclassified save ${ref.id} placed inside classified sectors`);
            continue;
          }
          const oa = opAngles.get(primaryOp);
          const actualA = Math.atan2(t.y, t.x);
          const delta = Math.abs(angleDiffSigned(actualA, oa));
          assert.ok(
            delta <= opSector * 0.45 + 0.01,
            `archive save ${ref.id} drifted outside ${primaryOp} sector (delta=${delta.toFixed(3)})`
          );
        }
      }
    }
  }
});
