import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  MOODS,
  OP_COLORS,
  buildTaxonomyIndex,
  loadArchiveSaves,
  normalizeRef,
  normalizeUrl,
  parseCsv,
  parseImportedJson,
  safeHttpUrl,
  scoreBrief,
} from "../js/data.js";
import { buildThemePalette } from "../js/canvas-renderer.js";
import { buildGraphNodes, computeLayout } from "../js/layouts.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), "utf8"));

const taxonomy = readJson("data/taxonomy.json");
const referencesJson = readJson("data/references.json");
const index = buildTaxonomyIndex(taxonomy);
const curatedSaves = referencesJson.references.map((r) => normalizeRef(index, r, "seed"));

// Provide minimal fetch backed by local repo files for loadArchiveSaves
globalThis.fetch = async (relPath) => {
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
    technique_ids: ["chromatic-opposition"],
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

test("buildThemePalette returns obsidian and paper tokens without dead keys", () => {
  const obsidian = buildThemePalette("obsidian", OP_COLORS);
  const paper = buildThemePalette("paper", OP_COLORS);
  assert.equal(obsidian.isPaper, false);
  assert.equal(paper.isPaper, true);
  assert.equal(obsidian.opRgb.differentiate, "217,79,79");
  assert.equal(paper.opRgb.differentiate, "184,50,50");
  assert.ok(MOODS.length > 0);
  for (const dead of ["nodeHoverBg", "surface2", "inkMuted", "lensStroke", "lensTick"]) {
    assert.equal(dead in obsidian, false, `unexpected dead key ${dead}`);
    assert.equal(dead in paper, false, `unexpected dead key ${dead}`);
  }
});

test("loadArchiveSaves deduplicates against curated entries AND internal archive duplicates", async () => {
  const { totalRaw, saves } = await loadArchiveSaves(index, curatedSaves);
  assert.equal(totalRaw, 275);
  assert.ok(saves.length > 180 && saves.length < 230, `unexpected unique count: ${saves.length}`);

  const seenUrls = new Set(curatedSaves.map((r) => normalizeUrl(r.url)).filter(Boolean));
  for (const s of saves) {
    const nu = normalizeUrl(s.url);
    if (!nu) continue;
    assert.ok(!seenUrls.has(nu), `duplicate normalized URL leaked: ${nu}`);
    seenUrls.add(nu);
  }
});

test("scoreBrief ranks matching operation, moods, and keywords first", () => {
  const result = scoreBrief(index, curatedSaves, {
    goalId: "differentiate",
    moods: new Set(["bold"]),
    briefText: "high contrast color palette",
  });
  assert.ok(result.top.length > 0);
  assert.equal(result.top[0].f.operation.id, "differentiate");
  assert.ok(result.top[0].score >= 4);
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
      const res = computeLayout(view, index, saves, nodes, { focusKey: "tech:chromatic-opposition" });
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
          const primaryOp = index.techMap.get(ref.technique_ids[0])?.operation.id || index.taxonomy.operations[0].id;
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
