/**
 * Category label highlight controller (Ticket E).
 *
 * Pure, zero-DOM controller that treats Intent (`operation`), Route (`domain`),
 * and Move (`technique`) nodes as labels while browsing:
 *   - Hover yields a restrained path cue without hijacking image browsing.
 *   - Click toggles highlighting related saves (including secondary tags via adj)
 *     and connecting edges without moving the camera or opening a dossier.
 *   - Categories stay excluded from automatic zoom takeover and proximity fights.
 *   - Active Brief/search filtering is enforced via `isKeyEligible`.
 */

import { isKeyEligible } from "./data.js";

export const CATEGORY_KINDS = Object.freeze(new Set(["operation", "domain", "technique"]));

export function isCategoryNode(nodeOrKind) {
  const kind = typeof nodeOrKind === "string" ? nodeOrKind : nodeOrKind?.kind;
  return CATEGORY_KINDS.has(kind);
}

export function createCategoryHighlightState(initial = null) {
  return {
    selectedKey: initial?.selectedKey ?? null,
    hoveredKey: initial?.hoveredKey ?? null,
  };
}

function emptyChain() {
  return {
    activeNodes: new Set(),
    activeEdges: new Set(),
    saveKeys: new Set(),
    techniqueKeys: new Set(),
  };
}

/**
 * Traverse `adj` outward (op -> dom -> tech -> save, including secondary tags)
 * and inward (tech -> dom -> op) for an eligible category node.
 */
export function computeCategoryHighlightChain(categoryKey, adj, nodeMap, filterSet = null) {
  if (!categoryKey || !nodeMap || !adj) return emptyChain();
  const root = nodeMap.get(categoryKey);
  if (!root || !isCategoryNode(root) || !isKeyEligible(filterSet, categoryKey)) {
    return emptyChain();
  }

  const activeNodes = new Set([categoryKey]);
  const activeEdges = new Set();
  const saveKeys = new Set();
  const techniqueKeys = new Set();

  if (root.kind === "technique") techniqueKeys.add(categoryKey);

  const walk = (key, dir) => {
    const entry = adj.get(key);
    if (!entry) return;
    for (const e of entry[dir]) {
      if (activeEdges.has(e)) continue;
      const nextKey = dir === "out" ? e.to : e.from;
      const nextNode = nodeMap.get(nextKey);
      if (!nextNode || !isKeyEligible(filterSet, nextKey)) continue;
      activeEdges.add(e);
      if (activeNodes.has(nextKey)) continue;
      activeNodes.add(nextKey);
      if (dir === "out") {
        if (nextNode.kind === "save") {
          saveKeys.add(nextKey);
          // Do not continue outward or bounce back into unrelated techniques from a save.
          continue;
        }
        if (nextNode.kind === "technique") techniqueKeys.add(nextKey);
        walk(nextKey, "out");
      } else if (isCategoryNode(nextNode)) {
        walk(nextKey, "in");
      }
    }
  };

  walk(categoryKey, "in");
  walk(categoryKey, "out");
  return { activeNodes, activeEdges, saveKeys, techniqueKeys };
}

function isEligibleCategoryKey(key, nodeMap, filterSet) {
  if (!key || !nodeMap) return false;
  const node = nodeMap.get(key);
  return Boolean(node && isCategoryNode(node) && isKeyEligible(filterSet, key));
}

export function setCategoryHover(state, key, nodeMap, filterSet = null) {
  const nextKey = isEligibleCategoryKey(key, nodeMap, filterSet) ? key : null;
  if (state.hoveredKey === nextKey) return state;
  return { ...state, hoveredKey: nextKey };
}

export function toggleCategoryHighlight(state, key, nodeMap, filterSet = null) {
  if (!isEligibleCategoryKey(key, nodeMap, filterSet)) {
    return {
      state,
      action: "ignored",
      openDossier: false,
      moveCamera: false,
    };
  }
  if (state.selectedKey === key) {
    return {
      state: { ...state, selectedKey: null },
      action: "cleared",
      openDossier: false,
      moveCamera: false,
    };
  }
  return {
    state: { ...state, selectedKey: key },
    action: state.selectedKey ? "replaced" : "selected",
    openDossier: false,
    moveCamera: false,
  };
}

export function clearCategoryHighlight(state, { preserveHover = false } = {}) {
  const nextHovered = preserveHover ? state.hoveredKey : null;
  if (state.selectedKey === null && state.hoveredKey === nextHovered) return state;
  return {
    selectedKey: null,
    hoveredKey: nextHovered,
  };
}

export function sanitizeCategoryHighlight(state, nodeMap, filterSet = null) {
  const selectedKey = isEligibleCategoryKey(state.selectedKey, nodeMap, filterSet)
    ? state.selectedKey
    : null;
  const hoveredKey = isEligibleCategoryKey(state.hoveredKey, nodeMap, filterSet)
    ? state.hoveredKey
    : null;
  if (selectedKey === state.selectedKey && hoveredKey === state.hoveredKey) return state;
  return { selectedKey, hoveredKey };
}

export function canCategoryTakeZoom(node, { explicit = false, filterSet = null } = {}) {
  if (!node || !isKeyEligible(filterSet, node.key)) return false;
  if (isCategoryNode(node)) return Boolean(explicit);
  return true;
}

export function shouldCategoryYieldProximity(node) {
  return isCategoryNode(node);
}

/**
 * Merge persistent category selection, restrained hover cue, and transient image
 * browsing chain so hovering/zooming an image keeps the category highlight visible.
 */
export function resolveHighlightOverlay({
  state,
  imageChain = null,
  adj,
  nodeMap,
  filterSet = null,
  imageTargetKey = null,
}) {
  const selectedKey = isEligibleCategoryKey(state?.selectedKey, nodeMap, filterSet)
    ? state.selectedKey
    : null;
  const hoveredRaw = isEligibleCategoryKey(state?.hoveredKey, nodeMap, filterSet)
    ? state.hoveredKey
    : null;
  // Suppress category hover cue while actively browsing an image target so labels never hijack focus.
  const hoveredCategoryKey =
    !imageTargetKey && hoveredRaw && hoveredRaw !== selectedKey ? hoveredRaw : null;

  const selectedChain = selectedKey
    ? computeCategoryHighlightChain(selectedKey, adj, nodeMap, filterSet)
    : emptyChain();
  const cueChain = hoveredCategoryKey
    ? computeCategoryHighlightChain(hoveredCategoryKey, adj, nodeMap, filterSet)
    : emptyChain();

  const imgNodes = imageChain?.activeNodes || new Set();
  const imgEdges = imageChain?.activeEdges || new Set();

  const activeNodes = new Set(selectedChain.activeNodes);
  const activeEdges = new Set(selectedChain.activeEdges);
  for (const n of cueChain.activeNodes) activeNodes.add(n);
  for (const e of cueChain.activeEdges) activeEdges.add(e);
  for (const n of imgNodes) activeNodes.add(n);
  for (const e of imgEdges) activeEdges.add(e);

  const hasCategoryHighlight = Boolean(selectedKey && selectedChain.activeNodes.size);
  const hasCategoryCue = Boolean(hoveredCategoryKey && cueChain.activeNodes.size);
  const categoryEmphasis = hasCategoryHighlight ? "selected" : hasCategoryCue ? "cue" : "none";

  return {
    categoryKey: selectedKey,
    hoveredCategoryKey,
    categoryNodes: selectedChain.activeNodes,
    categoryEdges: selectedChain.activeEdges,
    categorySaveKeys: selectedChain.saveKeys,
    categoryTechniqueKeys: selectedChain.techniqueKeys,
    cueNodes: cueChain.activeNodes,
    cueEdges: cueChain.activeEdges,
    hasCategoryHighlight,
    hasCategoryCue,
    activeNodes,
    activeEdges,
    hasFocus: Boolean(imageTargetKey || hasCategoryHighlight || hasCategoryCue),
    imageInCategory: Boolean(imageTargetKey && selectedChain.activeNodes.has(imageTargetKey)),
    categoryEmphasis,
    keepCameraStill: true,
  };
}
