import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  buildTaxonomyIndex,
  computeFilterMatches,
  createEligibilityPolicy,
  isKeyEligible,
  normalizeRef,
  scoreBrief,
} from "../js/data.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const taxonomy = JSON.parse(fs.readFileSync(path.join(ROOT, "data/taxonomy.json"), "utf8"));
const index = buildTaxonomyIndex(taxonomy);

// Synthetic fixtures mirroring primary, secondary-move, and excluded cases
// without depending on private media or local manifests.
const syntheticSaves = [
  normalizeRef(index, {
    id: "synth-reveal-primary",
    title: "Synthetic Layer Study",
    creator: "@studio-alpha",
    notes: "Peels back editorial layers to expose structure.",
    technique_ids: ["layer-peel", "deep-establishing"],
  }, "local"),
  normalizeRef(index, {
    id: "synth-watercolor-houses",
    title: "Synthetic Watercolor Houses",
    creator: "@studio-beta",
    notes: "Calm miniature architecture with zoom reveal.",
    technique_ids: ["deep-establishing", "zoom-as-navigation"],
  }, "local"),
  normalizeRef(index, {
    id: "synth-reveal-other",
    title: "Synthetic Blueprint Cutaway",
    creator: "@studio-gamma",
    notes: "Process diagram and silhouette hint.",
    technique_ids: ["process-as-proof"],
  }, "local"),
  normalizeRef(index, {
    id: "synth-excluded-tiger",
    title: "Synthetic Excluded Tiger",
    creator: "@studio-delta",
    notes: "High contrast poster color accent.",
    technique_ids: ["chromatic-anchor", "scale-dominance"],
  }, "local"),
  normalizeRef(index, {
    id: "synth-orient-only",
    title: "Synthetic Grid Map",
    creator: "@studio-epsilon",
    notes: "Spatial directory overview.",
    technique_ids: ["spatial-index"],
  }, "local"),
];

const revealBrief = () => scoreBrief(index, syntheticSaves, { goalId: "reveal" });

test("isKeyEligible distinguishes unrestricted null from restricted Set and empty Set", () => {
  assert.equal(isKeyEligible(null, "save:synth-excluded-tiger"), true);
  assert.equal(isKeyEligible(undefined, "op:orient"), true);
  assert.equal(isKeyEligible(new Set(), "save:synth-excluded-tiger"), false);
  assert.equal(isKeyEligible(new Set(["save:a"]), "save:a"), true);
  assert.equal(isKeyEligible(new Set(["save:a"]), "save:b"), false);
  assert.equal(isKeyEligible(new Set(["save:a"]), ""), false);
  assert.equal(isKeyEligible(new Set(["save:a"]), null), false);
});

test("unrestricted policy admits all saves, categories, and keys with null matched set", () => {
  const policy = createEligibilityPolicy(index, syntheticSaves, "", null);
  assert.equal(policy.matched, null);
  assert.equal(policy.restricted, false);
  assert.equal(policy.briefActive, false);
  assert.equal(policy.searchActive, false);
  assert.equal(policy.countLabel, "");
  assert.equal(policy.eligibleSaveCount, syntheticSaves.length);
  assert.equal(policy.eligibleTechCount, index.flat.length);
  assert.equal(policy.isEligible("save:synth-excluded-tiger"), true);
  assert.equal(policy.isEligible("op:contrast"), true);

  const qual = policy.getSaveQualification("synth-excluded-tiger");
  assert.equal(qual.eligible, true);
  assert.equal(qual.restricted, false);
  assert.equal(qual.viaSecondary, false);
});

test("active Reveal Brief keeps scoring unchanged, admits primary + secondary, excludes tiger", () => {
  const brief = revealBrief();
  assert.equal(brief.top.length, 6);
  assert.ok(brief.top.every((entry) => entry.f.operation.id === "reveal"));

  const policy = createEligibilityPolicy(index, syntheticSaves, "", brief);
  assert.ok(policy.matched instanceof Set);
  assert.equal(policy.restricted, true);
  assert.equal(policy.briefActive, true);
  assert.equal(policy.searchActive, false);
  assert.equal(policy.eligibleTechCount, 6);
  assert.equal(policy.eligibleSaveCount, 3);

  assert.equal(policy.isEligible("save:synth-reveal-primary"), true);
  assert.equal(policy.isEligible("save:synth-watercolor-houses"), true);
  assert.equal(policy.isEligible("save:synth-reveal-other"), true);
  assert.equal(policy.isEligible("save:synth-excluded-tiger"), false);
  assert.equal(policy.isEligible("save:synth-orient-only"), false);

  assert.equal(policy.isEligible("op:reveal"), true);
  assert.equal(policy.isEligible("op:orient"), false);
  assert.equal(policy.isEligible("op:contrast"), false);
  assert.equal(policy.isEligible("tech:zoom-as-navigation"), true);
  assert.equal(policy.isEligible("tech:deep-establishing"), false);

  const primaryQual = policy.getSaveQualification("synth-reveal-primary");
  assert.equal(primaryQual.eligible, true);
  assert.equal(primaryQual.viaPrimary, true);
  assert.equal(primaryQual.viaSecondary, false);
  assert.equal(primaryQual.primaryGroupDim, false);
  assert.deepEqual(
    primaryQual.matchedMoves.map((m) => m.id),
    ["layer-peel"]
  );

  const secondaryQual = policy.getSaveQualification("synth-watercolor-houses");
  assert.equal(secondaryQual.eligible, true);
  assert.equal(secondaryQual.viaPrimary, false);
  assert.equal(secondaryQual.viaSecondary, true);
  assert.equal(secondaryQual.primaryOpId, "orient");
  assert.equal(secondaryQual.primaryOpName, "Orient");
  assert.equal(secondaryQual.primaryGroupDim, true);
  assert.deepEqual(
    secondaryQual.matchedMoves.map((m) => m.id),
    ["zoom-as-navigation"]
  );
  assert.ok(secondaryQual.matchedMoves[0].reasons.includes("reveal intent"));

  const excludedQual = policy.getSaveQualification("synth-excluded-tiger");
  assert.equal(excludedQual.eligible, false);
  assert.equal(excludedQual.matchedMoves.length, 0);

  const missingQual = policy.getSaveQualification("does-not-exist");
  assert.equal(missingQual.eligible, false);
  assert.equal(missingQual.primaryTechId, "");

  assert.deepEqual(
    policy.filterEligibleKeys([
      "save:synth-excluded-tiger",
      "save:synth-watercolor-houses",
      "tech:deep-establishing",
      "tech:zoom-as-navigation",
    ]),
    ["save:synth-watercolor-houses", "tech:zoom-as-navigation"]
  );
});

test("zero-match Brief produces empty Set distinct from unrestricted null", () => {
  const emptyBrief = scoreBrief(index, syntheticSaves, { briefText: "qqqnonexistenttoken" });
  assert.equal(emptyBrief.top.length, 0);
  assert.equal(emptyBrief.matchedTechIds.size, 0);

  const policy = createEligibilityPolicy(index, syntheticSaves, "", emptyBrief);
  assert.ok(policy.matched instanceof Set);
  assert.equal(policy.matched.size, 0);
  assert.equal(policy.restricted, true);
  assert.equal(policy.briefActive, true);
  assert.equal(policy.eligibleSaveCount, 0);
  assert.equal(policy.eligibleTechCount, 0);
  assert.equal(policy.isEligible("save:synth-reveal-primary"), false);
  assert.equal(policy.isEligible("op:reveal"), false);
});

test("search within active Brief intersects results, supports 0 matches, and recovers on Clear", () => {
  const brief = revealBrief();

  // Matches secondary-tagged Reveal save only; must not pull in primary Orient group.
  const narrowed = createEligibilityPolicy(index, syntheticSaves, "watercolor", brief);
  assert.equal(narrowed.restricted, true);
  assert.equal(narrowed.briefActive, true);
  assert.equal(narrowed.searchActive, true);
  assert.equal(narrowed.eligibleSaveCount, 1);
  assert.equal(narrowed.isEligible("save:synth-watercolor-houses"), true);
  assert.equal(narrowed.isEligible("save:synth-reveal-primary"), false);
  assert.equal(narrowed.isEligible("save:synth-excluded-tiger"), false);
  assert.equal(narrowed.isEligible("op:reveal"), true);
  assert.equal(narrowed.isEligible("tech:zoom-as-navigation"), true);
  assert.equal(narrowed.isEligible("op:orient"), false);
  assert.equal(narrowed.isEligible("tech:deep-establishing"), false);

  const narrowedQual = narrowed.getSaveQualification("synth-watercolor-houses");
  assert.equal(narrowedQual.eligible, true);
  assert.equal(narrowedQual.viaSecondary, true);
  assert.equal(narrowedQual.searchMatched, true);
  assert.equal(narrowedQual.primaryGroupDim, true);

  // Query matching only an excluded save must yield 0 matches under Reveal.
  const excludedHit = createEligibilityPolicy(index, syntheticSaves, "tiger", brief);
  assert.ok(excludedHit.matched instanceof Set);
  assert.equal(excludedHit.matched.size, 0);
  assert.equal(excludedHit.eligibleSaveCount, 0);
  assert.equal(excludedHit.eligibleTechCount, 0);
  assert.equal(excludedHit.countLabel, "0T · 0S");
  assert.equal(excludedHit.isEligible("save:synth-excluded-tiger"), false);

  // Clearing search restores active Brief matches.
  const restoredBrief = createEligibilityPolicy(index, syntheticSaves, "", brief);
  assert.equal(restoredBrief.eligibleSaveCount, 3);
  assert.equal(restoredBrief.isEligible("save:synth-reveal-primary"), true);

  // Clearing Brief too restores unrestricted null.
  const clearedAll = createEligibilityPolicy(index, syntheticSaves, "", null);
  assert.equal(clearedAll.matched, null);
  assert.equal(clearedAll.restricted, false);
  assert.equal(clearedAll.eligibleSaveCount, syntheticSaves.length);
});

test("search-only mode preserves existing behavior including linked primary groups", () => {
  const { matched: rawMatched, countLabel } = computeFilterMatches(
    index,
    syntheticSaves,
    "watercolor",
    null
  );
  const policy = createEligibilityPolicy(index, syntheticSaves, "watercolor", null);
  assert.deepEqual(policy.matched, rawMatched);
  assert.equal(policy.countLabel, countLabel);
  assert.equal(policy.briefActive, false);
  assert.equal(policy.searchActive, true);
  assert.equal(policy.eligibleSaveCount, 1);
  assert.equal(policy.isEligible("save:synth-watercolor-houses"), true);
  assert.equal(policy.isEligible("op:orient"), true);
  assert.equal(policy.isEligible("op:reveal"), true);
  assert.equal(policy.isEligible("tech:deep-establishing"), true);
  assert.equal(policy.isEligible("tech:zoom-as-navigation"), true);
  assert.equal(policy.isEligible("save:synth-excluded-tiger"), false);

  const qual = policy.getSaveQualification("synth-watercolor-houses");
  assert.equal(qual.eligible, true);
  assert.equal(qual.viaPrimary, true);
  assert.equal(qual.viaSecondary, false);
  assert.equal(qual.searchMatched, true);
});

test("a chosen technique survives an empty intersection and combines with a secondary Brief match", () => {
  const key = "tech:deep-establishing";
  const filter = (visualIds, query = "") =>
    createEligibilityPolicy(index, syntheticSaves, query, revealBrief(), visualIds, key);
  const visualIds = new Set(["synth-watercolor-houses", "synth-reveal-other"]);
  const combined = filter(visualIds);
  assert.deepEqual(combined.getEligibleDescendants(key).saveIds, ["synth-watercolor-houses"]);
  assert.equal(combined.getSaveQualification("synth-watercolor-houses").viaSecondary, true);
  assert.equal(combined.eligibleSaveCount, 1);
  for (const empty of [filter(new Set()), filter(visualIds, "no-such-title")]) {
    assert.equal(empty.eligibleSaveCount, 0);
    assert.ok(empty.isEligible(key));
    assert.deepEqual(empty.getEligibleDescendants(key).saveIds, []);
  }
});

test("eligible category labels retain only eligible descendants", () => {
  const brief = revealBrief();

  const briefPolicy = createEligibilityPolicy(index, syntheticSaves, "", brief);
  const revealDesc = briefPolicy.getEligibleDescendants("op:reveal");
  assert.equal(revealDesc.techIds.length, 6);
  assert.deepEqual(revealDesc.saveIds.sort(), [
    "synth-reveal-other",
    "synth-reveal-primary",
    "synth-watercolor-houses",
  ]);
  assert.ok(revealDesc.keys.includes("save:synth-watercolor-houses"));
  assert.ok(!revealDesc.keys.includes("save:synth-excluded-tiger"));
  assert.ok(!revealDesc.keys.includes("tech:deep-establishing"));

  const orientDesc = briefPolicy.getEligibleDescendants("op:orient");
  assert.deepEqual(orientDesc, { techIds: [], saveIds: [], keys: [] });

  const zoomDesc = briefPolicy.getEligibleDescendants("tech:zoom-as-navigation");
  assert.deepEqual(zoomDesc.techIds, ["zoom-as-navigation"]);
  assert.deepEqual(zoomDesc.saveIds, ["synth-watercolor-houses"]);

  // Search matching the move "layer" directly without matching the save title/notes
  // keeps tech:layer-peel eligible, while filtering out saves that do not match the query.
  const moveOnly = createEligibilityPolicy(index, syntheticSaves, "cutaway", brief);
  assert.equal(moveOnly.isEligible("tech:layer-peel"), true);
  assert.equal(moveOnly.isEligible("save:synth-reveal-other"), true);
  assert.equal(moveOnly.isEligible("save:synth-reveal-primary"), false);
  const layerDesc = moveOnly.getEligibleDescendants("tech:layer-peel");
  assert.deepEqual(layerDesc.techIds, ["layer-peel"]);
  assert.deepEqual(layerDesc.saveIds, []);

  // Excluded save key is not a taxonomy category label.
  assert.deepEqual(briefPolicy.getEligibleDescendants("save:synth-reveal-primary"), {
    techIds: [],
    saveIds: [],
    keys: [],
  });
});
