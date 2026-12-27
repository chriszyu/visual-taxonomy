import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  buildTaxonomyIndex,
  createEligibilityPolicy,
  normalizeRef,
  scoreBrief,
} from "../js/data.js";
import { buildEdges, buildGraphNodes, computeLayout } from "../js/layouts.js";
import {
  CATEGORY_KINDS,
  canCategoryTakeZoom,
  clearCategoryHighlight,
  computeCategoryHighlightChain,
  createCategoryHighlightState,
  isCategoryNode,
  resolveHighlightOverlay,
  sanitizeCategoryHighlight,
  setCategoryHover,
  shouldCategoryYieldProximity,
  toggleCategoryHighlight,
} from "../js/category-highlight.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const taxonomy = JSON.parse(fs.readFileSync(path.join(ROOT, "data/taxonomy.json"), "utf8"));
const index = buildTaxonomyIndex(taxonomy);

// Synthetic fixtures covering Reveal, Progress, Connect -> Callback -> Motif Echo,
// secondary technique tags, and excluded saves (no private media).
const syntheticSaves = [
  normalizeRef(index, {
    id: "save-reveal-primary",
    title: "Layer Study",
    creator: "@e-test",
    technique_ids: ["layer-peel", "deep-establishing"],
  }, "local"),
  normalizeRef(index, {
    id: "save-reveal-secondary",
    title: "Watercolor Houses",
    creator: "@e-test",
    technique_ids: ["deep-establishing", "zoom-as-navigation"],
  }, "local"),
  normalizeRef(index, {
    id: "save-progress-primary",
    title: "Morph Study",
    creator: "@e-test",
    technique_ids: ["object-constancy-morph"],
  }, "local"),
  normalizeRef(index, {
    id: "save-progress-secondary",
    title: "Match Cut Poster",
    creator: "@e-test",
    technique_ids: ["scale-dominance", "match-cut"],
  }, "local"),
  normalizeRef(index, {
    id: "save-motif-primary",
    title: "Echo Grid",
    creator: "@e-test",
    technique_ids: ["motif-echo"],
  }, "local"),
  normalizeRef(index, {
    id: "save-motif-secondary",
    title: "Callback Campaign",
    creator: "@e-test",
    technique_ids: ["chromatic-anchor", "motif-echo"],
  }, "local"),
  normalizeRef(index, {
    id: "save-excluded-tiger",
    title: "Year of the Tiger",
    creator: "@e-test",
    technique_ids: ["chromatic-anchor", "scale-dominance"],
  }, "local"),
];

function buildGraph(saves = syntheticSaves) {
  const nodes = buildGraphNodes(index, saves);
  const edges = buildEdges(index, saves);
  const nodeMap = new Map(nodes.map((n) => [n.key, n]));
  const adj = new Map();
  const ensure = (k) => {
    let e = adj.get(k);
    if (!e) {
      e = { out: [], in: [] };
      adj.set(k, e);
    }
    return e;
  };
  for (const e of edges) {
    ensure(e.from).out.push(e);
    ensure(e.to).in.push(e);
  }
  return { nodes, edges, nodeMap, adj };
}

test("category classification covers operation, domain, and technique only", () => {
  assert.deepEqual([...CATEGORY_KINDS].sort(), ["domain", "operation", "technique"]);
  assert.equal(isCategoryNode("operation"), true);
  assert.equal(isCategoryNode("domain"), true);
  assert.equal(isCategoryNode("technique"), true);
  assert.equal(isCategoryNode("save"), false);
  assert.equal(isCategoryNode({ kind: "operation" }), true);
  assert.equal(isCategoryNode({ kind: "domain" }), true);
  assert.equal(isCategoryNode({ kind: "technique" }), true);
  assert.equal(isCategoryNode({ kind: "save" }), false);
  assert.equal(isCategoryNode(null), false);
});

test("Reveal, Progress, and Connect -> Callback -> Motif Echo include secondary-tagged saves without sibling leak", () => {
  const { adj, nodeMap } = buildGraph();

  // Reveal: includes both primary (layer-peel) and secondary (zoom-as-navigation) saves.
  const reveal = computeCategoryHighlightChain("op:reveal", adj, nodeMap);
  assert.ok(reveal.saveKeys.has("save:save-reveal-primary"));
  assert.ok(reveal.saveKeys.has("save:save-reveal-secondary"));
  assert.equal(reveal.saveKeys.size, 2);
  assert.ok(reveal.activeNodes.has("op:reveal"));
  assert.ok(reveal.activeNodes.has("dom:reveal::progressive"));
  assert.ok(reveal.activeNodes.has("dom:reveal::inference"));
  assert.ok(reveal.activeNodes.has("tech:zoom-as-navigation"));
  assert.ok(reveal.activeNodes.has("tech:layer-peel"));
  // Must not leak back into Orient just because secondary save's primary tag is deep-establishing.
  assert.equal(reveal.activeNodes.has("op:orient"), false);
  assert.equal(reveal.activeNodes.has("tech:deep-establishing"), false);
  assert.equal(reveal.saveKeys.has("save:save-excluded-tiger"), false);

  // Verify connecting secondary tech->save edge is included.
  assert.ok(
    [...reveal.activeEdges].some(
      (e) => e.from === "tech:zoom-as-navigation" && e.to === "save:save-reveal-secondary"
    )
  );

  // Progress: includes primary (object-constancy-morph) and secondary (match-cut) saves.
  const progress = computeCategoryHighlightChain("op:progress", adj, nodeMap);
  assert.ok(progress.saveKeys.has("save:save-progress-primary"));
  assert.ok(progress.saveKeys.has("save:save-progress-secondary"));
  assert.equal(progress.saveKeys.size, 2);
  assert.equal(progress.activeNodes.has("op:focus"), false);
  assert.equal(progress.activeNodes.has("tech:scale-dominance"), false);

  // Connect -> Callback -> Motif Echo: ancestor lineage + primary/secondary saves, no sibling techniques.
  const motif = computeCategoryHighlightChain("tech:motif-echo", adj, nodeMap);
  assert.ok(motif.activeNodes.has("op:connect"));
  assert.ok(motif.activeNodes.has("dom:connect::callback"));
  assert.ok(motif.activeNodes.has("tech:motif-echo"));
  assert.equal(motif.activeNodes.has("tech:palette-thread"), false);
  assert.equal(motif.activeNodes.has("tech:parallel-composition"), false);
  assert.equal(motif.activeNodes.has("dom:connect::bridge"), false);
  assert.ok(motif.saveKeys.has("save:save-motif-primary"));
  assert.ok(motif.saveKeys.has("save:save-motif-secondary"));
  assert.equal(motif.saveKeys.size, 2);
  assert.equal(motif.activeNodes.has("tech:chromatic-anchor"), false);

  // Motif Echo connecting edges span full chain: op -> dom -> tech -> both saves.
  const edgePairs = new Set([...motif.activeEdges].map((e) => `${e.from}->${e.to}`));
  assert.ok(edgePairs.has("op:connect->dom:connect::callback"));
  assert.ok(edgePairs.has("dom:connect::callback->tech:motif-echo"));
  assert.ok(edgePairs.has("tech:motif-echo->save:save-motif-primary"));
  assert.ok(edgePairs.has("tech:motif-echo->save:save-motif-secondary"));

  // Save nodes are never treated as category roots.
  const fromSave = computeCategoryHighlightChain("save:save-motif-primary", adj, nodeMap);
  assert.equal(fromSave.activeNodes.size, 0);
  assert.equal(fromSave.activeEdges.size, 0);
});

test("toggle selects, second click clears without dossier/camera move, another label replaces, empty/Escape clears", () => {
  const { nodeMap } = buildGraph();
  let state = createCategoryHighlightState();

  // First click on Reveal highlights it without opening a dossier or moving camera.
  const r1 = toggleCategoryHighlight(state, "op:reveal", nodeMap);
  assert.equal(r1.action, "selected");
  assert.equal(r1.openDossier, false);
  assert.equal(r1.moveCamera, false);
  assert.equal(r1.state.selectedKey, "op:reveal");
  state = r1.state;

  // Second click on Reveal clears without opening a dossier or moving camera.
  const r2 = toggleCategoryHighlight(state, "op:reveal", nodeMap);
  assert.equal(r2.action, "cleared");
  assert.equal(r2.openDossier, false);
  assert.equal(r2.moveCamera, false);
  assert.equal(r2.state.selectedKey, null);
  state = r2.state;

  // Click Progress, then click Motif Echo -> replaces selection without opening dossier.
  const r3 = toggleCategoryHighlight(state, "op:progress", nodeMap);
  assert.equal(r3.action, "selected");
  assert.equal(r3.state.selectedKey, "op:progress");
  const r4 = toggleCategoryHighlight(r3.state, "tech:motif-echo", nodeMap);
  assert.equal(r4.action, "replaced");
  assert.equal(r4.openDossier, false);
  assert.equal(r4.moveCamera, false);
  assert.equal(r4.state.selectedKey, "tech:motif-echo");
  state = r4.state;

  // Hovering Callback keeps selectedKey intact.
  state = setCategoryHover(state, "dom:connect::callback", nodeMap);
  assert.equal(state.selectedKey, "tech:motif-echo");
  assert.equal(state.hoveredKey, "dom:connect::callback");

  // Empty-space click or Escape clears both selection and hover.
  const cleared = clearCategoryHighlight(state);
  assert.equal(cleared.selectedKey, null);
  assert.equal(cleared.hoveredKey, null);

  // Clicking a save node is ignored by category toggle.
  const ignored = toggleCategoryHighlight(cleared, "save:save-motif-primary", nodeMap);
  assert.equal(ignored.action, "ignored");
  assert.equal(ignored.state.selectedKey, null);
});

test("hovering and zooming over a highlighted image keeps category highlight visible while hover cue yields", () => {
  const { adj, nodeMap } = buildGraph();
  let state = createCategoryHighlightState();

  // Case 1: hover without selection gives a restrained cue.
  state = setCategoryHover(state, "op:reveal", nodeMap);
  const cueOnly = resolveHighlightOverlay({ state, adj, nodeMap });
  assert.equal(cueOnly.categoryEmphasis, "cue");
  assert.equal(cueOnly.hasCategoryHighlight, false);
  assert.equal(cueOnly.hasCategoryCue, true);
  assert.equal(cueOnly.hoveredCategoryKey, "op:reveal");
  assert.ok(cueOnly.cueNodes.has("save:save-reveal-secondary"));
  assert.ok(cueOnly.activeNodes.has("save:save-reveal-secondary"));

  // Case 2: hover cue yields when user is actively browsing an image target.
  const imgChain = {
    activeNodes: new Set(["save:save-excluded-tiger", "tech:chromatic-anchor"]),
    activeEdges: new Set([{ from: "tech:chromatic-anchor", to: "save:save-excluded-tiger", opId: "contrast", kind: "tech-save" }]),
  };
  const imageWinsOverCue = resolveHighlightOverlay({
    state,
    imageChain: imgChain,
    adj,
    nodeMap,
    imageTargetKey: "save:save-excluded-tiger",
  });
  assert.equal(imageWinsOverCue.categoryEmphasis, "none");
  assert.equal(imageWinsOverCue.hasCategoryCue, false);
  assert.equal(imageWinsOverCue.hoveredCategoryKey, null);
  assert.equal(imageWinsOverCue.activeNodes.has("save:save-reveal-secondary"), false);
  assert.equal(imageWinsOverCue.activeNodes.has("save:save-excluded-tiger"), true);

  // Case 3: selected category remains visible while hovering/zooming a member image.
  state = toggleCategoryHighlight(state, "tech:motif-echo", nodeMap).state;
  const motifSaveEdge = { from: "tech:motif-echo", to: "save:save-motif-secondary", opId: "connect", kind: "tech-save" };
  const memberImgChain = {
    activeNodes: new Set(["save:save-motif-secondary", "tech:chromatic-anchor", "tech:motif-echo"]),
    activeEdges: new Set([motifSaveEdge]),
  };
  const withSelectedAndImage = resolveHighlightOverlay({
    state,
    imageChain: memberImgChain,
    adj,
    nodeMap,
    imageTargetKey: "save:save-motif-secondary",
  });
  assert.equal(withSelectedAndImage.categoryEmphasis, "selected");
  assert.equal(withSelectedAndImage.hasCategoryHighlight, true);
  assert.equal(withSelectedAndImage.categoryKey, "tech:motif-echo");
  assert.equal(withSelectedAndImage.imageInCategory, true);
  assert.equal(withSelectedAndImage.keepCameraStill, true);
  // Both Motif Echo's saves and its ancestor lineage stay highlighted during image hover/zoom.
  assert.ok(withSelectedAndImage.activeNodes.has("op:connect"));
  assert.ok(withSelectedAndImage.activeNodes.has("dom:connect::callback"));
  assert.ok(withSelectedAndImage.activeNodes.has("tech:motif-echo"));
  assert.ok(withSelectedAndImage.activeNodes.has("save:save-motif-primary"));
  assert.ok(withSelectedAndImage.activeNodes.has("save:save-motif-secondary"));
  // And the image's own active chain stays highlighted too.
  assert.ok(withSelectedAndImage.activeNodes.has("tech:chromatic-anchor"));
  assert.ok(withSelectedAndImage.activeEdges.has(motifSaveEdge));
});

test("active Brief constrains category highlights and keeps ineligible labels inert", () => {
  const { adj, nodeMap } = buildGraph();
  const revealBrief = scoreBrief(index, syntheticSaves, { goalId: "reveal" });
  const policy = createEligibilityPolicy(index, syntheticSaves, "", revealBrief);

  // Eligible label highlights only eligible descendants (including secondary Reveal save).
  const revealChain = computeCategoryHighlightChain("op:reveal", adj, nodeMap, policy.matched);
  assert.ok(revealChain.saveKeys.has("save:save-reveal-primary"));
  assert.ok(revealChain.saveKeys.has("save:save-reveal-secondary"));
  assert.equal(revealChain.saveKeys.has("save:save-excluded-tiger"), false);
  assert.equal(revealChain.saveKeys.has("save:save-motif-primary"), false);

  // Ineligible label is inert for chain, hover, and toggle.
  const contrastChain = computeCategoryHighlightChain("op:contrast", adj, nodeMap, policy.matched);
  assert.equal(contrastChain.activeNodes.size, 0);
  assert.equal(contrastChain.activeEdges.size, 0);

  let state = createCategoryHighlightState({ selectedKey: "op:contrast", hoveredKey: "op:orient" });
  state = sanitizeCategoryHighlight(state, nodeMap, policy.matched);
  assert.equal(state.selectedKey, null);
  assert.equal(state.hoveredKey, null);

  const ignoredToggle = toggleCategoryHighlight(state, "op:orient", nodeMap, policy.matched);
  assert.equal(ignoredToggle.action, "ignored");
  assert.equal(ignoredToggle.state.selectedKey, null);

  const hoveredIneligible = setCategoryHover(state, "tech:deep-establishing", nodeMap, policy.matched);
  assert.equal(hoveredIneligible.hoveredKey, null);

  // Zero-match search within Reveal Brief renders every label inert.
  const emptyPolicy = createEligibilityPolicy(index, syntheticSaves, "nonexistent-zzz-token", revealBrief);
  const emptyToggle = toggleCategoryHighlight(createCategoryHighlightState(), "op:reveal", nodeMap, emptyPolicy.matched);
  assert.equal(emptyToggle.action, "ignored");
});

test("categories are excluded from auto zoom takeover and proximity competition, while explicit Details/jumps/Orbit stay allowed", () => {
  const { nodes, nodeMap } = buildGraph();
  const revealBrief = scoreBrief(index, syntheticSaves, { goalId: "reveal" });
  const policy = createEligibilityPolicy(index, syntheticSaves, "", revealBrief);

  const opNode = nodeMap.get("op:reveal");
  const domNode = nodeMap.get("dom:reveal::progressive");
  const techNode = nodeMap.get("tech:zoom-as-navigation");
  const saveNode = nodeMap.get("save:save-reveal-secondary");
  const excludedSave = nodeMap.get("save:save-excluded-tiger");
  const excludedOp = nodeMap.get("op:contrast");

  // Auto zoom takeover (`explicit: false`): categories denied, eligible saves allowed.
  assert.equal(canCategoryTakeZoom(opNode), false);
  assert.equal(canCategoryTakeZoom(domNode), false);
  assert.equal(canCategoryTakeZoom(techNode), false);
  assert.equal(canCategoryTakeZoom(saveNode), true);
  assert.equal(canCategoryTakeZoom(excludedSave, { filterSet: policy.matched }), false);

  // Proximity competition while browsing: categories always yield to image cards.
  assert.equal(shouldCategoryYieldProximity(opNode), true);
  assert.equal(shouldCategoryYieldProximity(domNode), true);
  assert.equal(shouldCategoryYieldProximity(techNode), true);
  assert.equal(shouldCategoryYieldProximity(saveNode), false);

  // Explicit Details / keyboard Enter / Brief / search / technique jump (`explicit: true`):
  // eligible categories allowed, ineligible categories stay blocked under Brief.
  assert.equal(canCategoryTakeZoom(opNode, { explicit: true, filterSet: policy.matched }), true);
  assert.equal(canCategoryTakeZoom(domNode, { explicit: true, filterSet: policy.matched }), true);
  assert.equal(canCategoryTakeZoom(techNode, { explicit: true, filterSet: policy.matched }), true);
  assert.equal(canCategoryTakeZoom(excludedOp, { explicit: true, filterSet: policy.matched }), false);

  // Explicit Orbit layout around Motif Echo still centers on the requested category.
  const orbitLayout = computeLayout("orbit", index, syntheticSaves, nodes, {
    focusKey: "tech:motif-echo",
    imagesOnly: false,
  });
  const center = orbitLayout.targets.get("tech:motif-echo");
  assert.equal(center.x, 0);
  assert.equal(center.y, 0);
});
