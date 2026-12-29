/**
 * Visual Taxonomy — Application Controller
 * Connects data layer, graph engine, layouts, Command/Brief Bar,
 * keyboard shortcuts, and Slide-Over Drawer.
 */

import {
  INTENSITIES,
  MOODS,
  opColor,
  STORY_AXES,
  STORY_BEATS,
  createEligibilityPolicy,
  domainFromUrl,
  exportReferencesJson,
  loadArchiveSaves,
  loadCoreData,
  normalizeRef,
  parseCsv,
  parseImportedJson,
  safeHttpUrl,
  readLocalLibrary,
  updateLocalLibrary,
  STORAGE_KEY,
  downloadJson,
  prepareImport,
  libraryReferences,
  scoreBrief,
} from "./data.js";
import { glyphSvg } from "./glyphs.js";
import { previewUrl, withImages } from "./previews.js";
import {
  families, sampleThumbnails, familyName, createVisualFilters, matchesVisual,
  lightNames, lightBand, saturationNames, saturationBand,
} from "./visual.js";
import { GraphEngine } from "./graph-engine.js";
import { buildEdges, buildGraphNodes, computeLayout } from "./layouts.js";
import { isSoundEnabled, playLayout, setSoundEnabled } from "./sound.js";

const $ = (id) => document.getElementById(id);
const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])
  );

const VIEW_ORDER = ["radial", "flow", "orbit", "matrix"];

const appState = {
  index: null,
  seedRefs: [],
  localRefs: [],
  archiveRefs: [],
  archiveSlugs: [],
  excludedIds: new Set(),
  archiveLoaded: false,
  dataset: "images",
  matrixGroup: "story",
  profiles: new Map(),
  sampleRun: 0,
  filters: createVisualFilters(),
  unavailable: new Set(),
  visibleRefs: [],
  view: "radial", // radial | flow | orbit | matrix
  query: "",
  appliedBrief: null,
  briefResult: null,
  eligibility: null,
  focusKey: null,
  engine: null,
};

function allSaves() {
  return libraryReferences(appState);
}

function currentSaves() {
  return appState.visibleRefs;
}

function saveCountsMap(saves) {
  const map = new Map();
  for (const r of saves) {
    for (const tid of r.technique_ids) {
      map.set(tid, (map.get(tid) || 0) + 1);
    }
  }
  return map;
}

const INTENSITY_LABELS = {
  minimal: "Minimal / Calm",
  balanced: "Balanced",
  loud: "Loud / High-Contrast",
};

function isEligibleKey(key) {
  return !appState.eligibility || appState.eligibility.isEligible(key);
}

function firstEligibleBriefMove() {
  return appState.briefResult?.top.find((s) => isEligibleKey(`tech:${s.id}`)) || null;
}

function syncFilterRow() {
  $("activeBrief").hidden = $("graphContext").hidden && !$("briefFilters").childElementCount;
}

function updateContext() {
  const engine = appState.engine;
  if (!engine) return;
  const overlay = engine.highlightOverlay;
  const selected = engine.nodeMap.get(overlay?.categoryKey);
  $("graphContext").hidden = !selected;
  if (selected) {
    const count = overlay.categorySaveKeys.size;
    $("contextLabel").textContent = selected.label + " · " + count + (count === 1 ? " example" : " examples");
  }
  syncFilterRow();
}

function updateStatus() {
  updateContext();
  const engine = appState.engine;
  const policy = appState.eligibility;
  const catNode = engine.categoryState?.selectedKey ? engine.nodeMap.get(engine.categoryState.selectedKey) : null;
  if (catNode && !engine.pinnedKey) {
    $("graphStatus").textContent = `Highlighted ${catNode.label} examples — click again or Esc to clear`;
    return;
  }
  const pin = engine.nodeMap.get(engine.pinnedKey);
  if (pin) {
    if (pin.kind === "save" && policy?.restricted) {
      const qual = policy.getSaveQualification(pin.data);
      if (qual.viaSecondary) {
        const moves = qual.matchedMoves.map((m) => m.name).join(", ");
        const dimNote = qual.primaryGroupDim && qual.primaryOpName ? ` (primary ${qual.primaryOpName} dimmed)` : "";
        $("graphStatus").textContent = `Pinned ${pin.label} — qualifies via ${moves}${dimNote}`;
        return;
      }
    }
    $("graphStatus").textContent = `Pinned ${pin.label}`;
    return;
  }
  if (policy?.restricted) {
    $("graphStatus").textContent = policy.eligibleSaveCount === 0
      ? `${appState.view}, 0 matching saves — clear filters to restore`
      : `${appState.view}, ${policy.eligibleSaveCount} of ${currentSaves().length} saves eligible`;
    return;
  }
  $("graphStatus").textContent = `${appState.view}, ${currentSaves().length} saves`;
}

function refreshGraph(immediate = false, refit = true) {
  const all = allSaves();
  const images = withImages(all, appState.unavailable);
  if (!images.length) appState.dataset = "all";
  const saves = appState.dataset === "images" ? images : all;
  appState.visibleRefs = saves;
  if (appState.appliedBrief) appState.briefResult = scoreBrief(appState.index, saves, appState.appliedBrief);
  for (const button of document.querySelectorAll("[data-dataset]")) {
    const onlyImages = button.dataset.dataset === "images";
    button.dataset.tip = `${onlyImages ? images.length : all.length + (appState.archiveLoaded ? "" : "+")} saves · D`;
    button.disabled = onlyImages && !images.length;
    button.setAttribute("aria-pressed", String(button.dataset.dataset === appState.dataset));
  }
  const nodes = buildGraphNodes(appState.index, saves);
  appState.engine.setGraph(nodes, buildEdges(appState.index, saves), saveCountsMap(saves));
  if (!appState.engine.nodeMap.has(appState.focusKey)) appState.focusKey = null;
  applyFilterHighlight(false);
  applyCurrentLayout(immediate, refit);
  // Resolve new samples together so the field only has to settle once.
  const run = ++appState.sampleRun;
  const missing = images.filter(ref => !appState.profiles.has(ref.id));
  if (missing.length) {
    $("paletteToggle").setAttribute("aria-busy", "true");
    sampleThumbnails(missing, appState.engine).then(samples => {
      for (const [id, profile] of samples) appState.profiles.set(id, profile);
      if (run !== appState.sampleRun) return;
      $("paletteToggle").removeAttribute("aria-busy");
      applyFilterHighlight(false);
      if (!appState.engine.isDetailLocked()) applyCurrentLayout(false, appState.view === "orbit" || isColorMatrix());
    });
  } else $("paletteToggle").removeAttribute("aria-busy");
}

function isColorMatrix() {
  return appState.view === "matrix" && appState.matrixGroup === "color";
}

function applyCurrentLayout(immediate = false, refit = true) {
  const saves = currentSaves();
  const { engine, profiles, view } = appState;
  const focusKey = [appState.focusKey, engine.pinnedKey, engine.categoryState.selectedKey]
    .find(key => key && isEligibleKey(key) && engine.nodeMap.has(key))
    || engine.nodes.find(n => n.kind === "save" && isEligibleKey(n.key) && profiles.get(n.id))?.key
    || engine.nodes.find(n => n.kind === "save" && isEligibleKey(n.key))?.key;
  $("matrixGroup").hidden = view !== "matrix";
  const layout = computeLayout(view, appState.index, saves, engine.nodes, {
    compact: true, expandedKey: engine.categoryState.selectedKey,
    matches: engine.filterSet, pinnedKey: engine.pinnedKey,
    focusKey, profiles, byColor: isColorMatrix(), imagesOnly: appState.dataset === "images",
    narrow: window.innerWidth <= 780,
  });
  appState.engine.applyLayout(layout, immediate);
  for (const button of document.querySelectorAll("[data-view]")) {
    button.setAttribute("aria-pressed", String(button.dataset.view === appState.view));
  }
  if (refit) appState.engine.fitToView(56, immediate);
  updateStatus();
}

function setMatrixGroup(group) {
  closePopover(true);
  appState.matrixGroup = group;
  $("matrixLabel").textContent = group === "color" ? "Color" : "Story";
  for (const button of document.querySelectorAll("[data-group]")) {
    button.setAttribute("aria-pressed", String(button.dataset.group === group));
  }
  const { engine } = appState;
  engine.exitImmersion(false);
  engine.clearTransientTargets();
  if (group === "color" && engine.pinnedKey && !engine.pinnedKey.startsWith("save:")) engine.setPinned(null);
  applyCurrentLayout();
  playLayout();
}

function setView(view) {
  appState.engine.exitImmersion(false);
  closePopover();
  appState.view = view;
  playLayout();
  applyCurrentLayout(false, true);
}

function toggleSound() {
  const enabled = !isSoundEnabled();
  setSoundEnabled(enabled);
  const button = $("soundToggle");
  button.setAttribute("aria-pressed", String(enabled));
  button.dataset.tip = enabled ? "Mute · M" : "Unmute · M";
}

function resetView() {
  appState.filters = createVisualFilters();
  if (appState.matrixGroup === "color") setMatrixGroup("story");
  appState.engine.clearCategorySelection();
  appState.query = "";
  $("searchInput").value = "";
  $("clearSearch").hidden = true;
  clearBriefState();
  appState.engine.exitImmersion(false);
  appState.engine.setHovered(null);
  appState.engine.setPinned(null);
  appState.focusKey = null;
  setView("radial");
}

function showWarning(message) {
  $("loadError").textContent = message;
  $("loadError").hidden = !message;
}

function syncLocalLibrary() {
  const library = readLocalLibrary(appState.index, appState.seedRefs);
  appState.localRefs = library.refs;
  $("recoveryBtn").hidden = library.raw === undefined;
  showWarning(library.error || "");
  return library;
}

async function editLibrary(change) {
  const result = await updateLocalLibrary(appState.index, appState.seedRefs, change);
  appState.localRefs = result.refs;
  showWarning("");
  return result.added;
}

async function ensureArchiveLoaded() {
  if (appState.archiveLoaded) return true;
  try {
    const archive = await loadArchiveSaves(appState.index, appState.seedRefs, appState.archiveSlugs);
    appState.archiveRefs = archive.saves;
    appState.archiveLoaded = true;
    return true;
  } catch {
    showWarning("Archive unavailable. Showing curated and local saves.");
    return false;
  }
}

async function setDataset(mode) {
  closePopover();
  if (mode === appState.dataset && (mode !== "all" || appState.archiveLoaded)) return;
  if (mode === "all") await ensureArchiveLoaded();
  appState.engine.exitImmersion(false);
  appState.engine.setHovered(null);
  appState.dataset = mode;
  refreshGraph();
  playLayout();
}

function closePopover(restoreFocus = false) {
  closeBriefMenu();
  const button = $("commandBar").querySelector('[aria-expanded="true"]');
  if (!button) return;
  $(button.getAttribute("aria-controls")).hidden = true;
  button.setAttribute("aria-expanded", "false");
  if (restoreFocus) button.focus();
}

function setupPopovers() {
  for (const button of $("commandBar").querySelectorAll("[aria-controls]")) {
    const panel = $(button.getAttribute("aria-controls"));
    button.addEventListener("click", () => {
      const open = panel.hidden;
      closePopover();
      if (open) {
        panel.hidden = false;
        button.setAttribute("aria-expanded", "true");
        panel.scrollTop = 0;
        panel.querySelector("button")?.focus({ preventScroll: true });
      }
    });
  }
  const dismiss = (event) => {
    if (openBriefMenu && !openBriefMenu.parentElement.contains(event.target)) closeBriefMenu();
    if (!event.target.closest(".tool-popover, #commandBar [aria-controls]")) closePopover();
  };
  document.addEventListener("pointerdown", dismiss);
  document.addEventListener("focusin", dismiss);
}

/* ---------- Search + Brief Highlighting ---------- */
function applyFilterHighlight(relayout = true) {
  const { filters, profiles } = appState;
  const visualIds = hasVisualFilters()
    ? new Set(currentSaves().filter(ref => matchesVisual(profiles.get(ref.id), filters)).map(ref => ref.id))
    : null;
  const policy = createEligibilityPolicy(
    appState.index,
    currentSaves(),
    appState.query,
    appState.briefResult,
    visualIds,
    appState.engine.categoryState.selectedKey
  );
  appState.eligibility = policy;
  $("searchCount").textContent =
    policy.restricted
      ? `${policy.eligibleSaveCount} ${policy.eligibleSaveCount === 1 ? "save" : "saves"}`
      : policy.countLabel;
  const count = policy.eligibleSaveCount;
  $("paletteCount").textContent = $("paletteToggle").hasAttribute("aria-busy")
    ? "Reading thumbnails…" : count + (count === 1 ? " match" : " matches");
  $("briefOrbit").hidden = !firstEligibleBriefMove();
  if (policy.restricted) {
    if (appState.focusKey && !policy.isEligible(appState.focusKey)) appState.focusKey = null;
    if (appState.engine.hoveredKey && !policy.isEligible(appState.engine.hoveredKey)) {
      appState.engine.setHovered(null);
    }
    if (appState.engine.pinnedKey && !policy.isEligible(appState.engine.pinnedKey)) {
      appState.engine.setPinned(null);
    }
    if (appState.engine.immersionKey && !policy.isEligible(appState.engine.immersionKey)) {
      appState.engine.exitImmersion(false);
    }
  }
  appState.engine.setFilterSet(policy.matched);
  if (relayout && appState.engine.meta.storyRows) applyCurrentLayout(false, false);
  for (const button of $("briefResults").querySelectorAll("[data-jump]")) {
    button.disabled = !isEligibleKey(button.dataset.jump);
  }
  updateStatus();
}

/* ---------- Slide-Over Drawer ---------- */
function openDrawer(tab = "add") {
  closePopover();
  $("drawer").hidden = false;
  $("drawerBackdrop").hidden = false;
  $("commandWrap").inert = true;
  $("stage").inert = true;
  document.querySelectorAll(".dtab").forEach((b) => {
    b.classList.toggle("is-active", b.dataset.dtab === tab);
    b.setAttribute("aria-selected", String(b.dataset.dtab === tab));
  });
  ["add", "import"].forEach((name) => {
    $(`dpanel-${name}`).hidden = name !== tab;
  });
  document.querySelector(".dtab.is-active").focus();
}

function closeDrawer() {
  $("drawer").hidden = true;
  $("drawerBackdrop").hidden = true;
  $("commandWrap").inert = false;
  $("stage").inert = false;
  $("shareToggle").focus();
}

function jumpToNode(key, orbit = false) {
  closePopover();
  if (!isEligibleKey(key)) return false;
  if (isColorMatrix() && !key.startsWith("save:")) setMatrixGroup("story");
  const n = appState.engine.nodeMap.get(key);
  if (!n) return false;
  appState.focusKey = key;
  if (n.kind !== "save") {
    appState.engine.setPinned(null);
    appState.engine.selectCategory(key);
    if (orbit) setView("orbit");
    return true;
  }
  if (orbit || appState.view === "orbit") {
    appState.engine.exitImmersion(false);
    appState.engine.setPinned(key);
    setView("orbit");
  } else {
    if (n.layoutHidden && appState.engine.meta.storyRows) {
      appState.engine.selectCategory(`tech:${n.data.technique_ids[0]}`);
    }
    appState.engine.focusNode(key, 1.2);
  }
  updateStatus();
  return true;
}

function movePillHtml(id) {
  const f = appState.index.techMap.get(id);
  if (!f) return "";
  if (appState.eligibility?.restricted && !isEligibleKey(`tech:${id}`)) {
    return `<span class="tag-pill muted">${esc(f.technique.name)}</span>`;
  }
  return `<button type="button" class="tag-pill is-op" style="--op-color:${opColor(f.operation.id)}" data-jump="tech:${id}">${esc(f.technique.name)}</button>`;
}

function categoryJumpPillHtml(key, label, color) {
  if (appState.eligibility?.restricted && !isEligibleKey(key)) {
    return `<span class="tag-pill muted">${esc(label)}</span>`;
  }
  return `<button type="button" class="tag-pill is-op" style="--op-color:${color}" data-jump="${esc(key)}">${esc(label)}</button>`;
}

function buildRadarSvg(storyVec, color, compact = false) {
  const values = storyVec?.values || [0.2, 0.2, 0.2, 0.2, 0.2, 0.2];
  const domIdx = storyVec?.domIdx ?? -1;
  const cx = 72;
  const cy = 72;
  const R = 48;
  const pt = (idx, mag) => {
    const ang = -Math.PI / 2 + (idx * Math.PI * 2) / 6;
    return [cx + Math.cos(ang) * R * mag, cy + Math.sin(ang) * R * mag];
  };
  const ringPoly = (m) =>
    Array.from({ length: 6 }, (_, i) => pt(i, m).map((v) => v.toFixed(1)).join(",")).join(" ");
  const spokes = Array.from({ length: 6 }, (_, i) => {
    const [x, y] = pt(i, 1);
    return `<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="var(--line-strong)" stroke-width="0.75" opacity="0.7"/>`;
  }).join("");
  const dataPts = values.map((val, i) => pt(i, val));
  const dataPoly = dataPts.map((p) => p.map((v) => v.toFixed(1)).join(",")).join(" ");
  const dots = dataPts
    .map(([x, y], i) => {
      const axis = STORY_AXES[i];
      const r = i === domIdx ? 3.2 : 2.1;
      const fill = i === domIdx ? color : "var(--ink)";
      return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r}" fill="${fill}"><title>${esc(axis.label)}: ${values[i].toFixed(2)}</title></circle>`;
    })
    .join("");
  const labels = STORY_AXES.map((axis, i) => {
    const [x, y] = pt(i, 1.24);
    const fill = i === domIdx ? color : "var(--ink-muted)";
    return `<text x="${x.toFixed(1)}" y="${(y + 3).toFixed(1)}" text-anchor="middle" font-family="IBM Plex Mono, monospace" font-size="8.5" font-weight="${i === domIdx ? 600 : 500}" fill="${fill}">${axis.code}</text>`;
  }).join("");
  return `<svg class="radar-svg" viewBox="${compact ? "16 16 112 112" : "0 0 144 144"}" role="img" aria-label="6D storytelling profile radar chart">
    <polygon points="${ringPoly(0.33)}" fill="none" stroke="var(--line)" stroke-width="0.75"/>
    <polygon points="${ringPoly(0.66)}" fill="none" stroke="var(--line)" stroke-width="0.75"/>
    <polygon points="${ringPoly(1.0)}" fill="none" stroke="var(--line-strong)" stroke-width="0.85"/>
    ${spokes}
    <polygon points="${dataPoly}" fill="color-mix(in srgb, ${color} 20%, transparent)" stroke="${color}" stroke-width="1.5"/>
    ${dots}
    ${compact ? "" : labels}
  </svg>`;
}

function buildStoryProfileHtml(storyVec, color) {
  if (!storyVec?.values) return "";
  const domIdx = storyVec.domIdx ?? -1;
  const rows = storyVec.values
    .map((val, i) => {
      const axis = STORY_AXES[i];
      const axisColor = opColor(axis.id);
      return `
        <div class="fb-row${i === domIdx ? " is-dom" : ""}" style="--axis-color:${axisColor}">
          <span class="fb-sym">${axis.code}</span>
          <span class="fb-name">${esc(axis.label)}</span>
          <span class="fb-track"><i style="width:${Math.round(val * 100)}%"></i></span>
          <span class="fb-val">${val.toFixed(2)}</span>
        </div>`;
    })
    .join("");
  return `
    <div class="inspect-section story-profile-section">
      <h3>Storytelling profile (6D)</h3>
      <div class="full-vec-grid">
        ${buildRadarSvg(storyVec, color)}
        <div class="full-basis-rows">${rows}</div>
      </div>
    </div>`;
}

function buildDossierParts(node) {
  const color = opColor(node.opId);
  const saves = currentSaves();
  const profileHtml = buildStoryProfileHtml(node.storyVec, color);

  if (node.kind === "operation") {
    const op = node.data;
    const routesHtml = op.domains
      .map(
        (d) => `
      <div class="route-card">
        <div class="route-card-head">
          ${categoryJumpPillHtml(`dom:${op.id}::${d.id}`, d.name, color)}
          <span class="mono-tag">${d.techniques.length} MOVES</span>
        </div>
        <p>${esc(d.choose_when || d.description)}</p>
      </div>`
      )
      .join("");
    const seqHtml = (op.sequences || [])
      .map(
        (seq) => `
      <div class="seq-card">
        <div class="seq-title">${esc(seq.name)} <span class="muted">— ${esc(seq.when)}</span></div>
        <div class="seq-chain">${seq.steps.map((id) => movePillHtml(id)).filter(Boolean).join('<span class="seq-arrow">→</span>')}</div>
      </div>`
      )
      .join("");
    const beatsHtml = (op.story_beats || []).map((b) => `<span class="tag-pill">${esc(b)}</span>`).join("");
    const intensityLabel = INTENSITY_LABELS[op.intensity] || op.intensity || "";
    return {
      eyebrow: `${glyphSvg("operation", op.id)} 01 Storytelling Intent${intensityLabel ? ` · ${esc(intensityLabel)}` : ""}`,
      title: op.name,
      sub: op.question,
      left: `
        <div class="inspect-section"><h3>When to reach for ${esc(op.name)}</h3><p>${esc(op.use_when_brief_needs || op.description)}</p></div>
        <div class="inspect-section"><h3>Core mechanism</h3><p>${esc(op.description)}</p></div>
        ${profileHtml}
        ${beatsHtml ? `<div class="inspect-section"><h3>Typical story beats</h3><div class="inspect-tags">${beatsHtml}</div></div>` : ""}`,
      right: `
        <div class="inspect-section"><h3>Decision fork (02 Routes)</h3><div class="route-list">${routesHtml}</div></div>
        ${seqHtml ? `<div class="inspect-section"><h3>Frequent storytelling sequences</h3><div class="seq-list">${seqHtml}</div></div>` : ""}`,
      foot: `${appState.index.taxonomy.operations.length} Intents · ${appState.index.domMap.size} Routes · ${appState.index.flat.length} Moves`,
      color,
    };
  }

  if (node.kind === "domain") {
    const { operation: op, domain: dom } = node.data;
    const sibling = op.domains.find((d) => d.id !== dom.id);
    const movesHtml = dom.techniques
      .map(
        (t) => `
      <div class="route-card">
        <div class="route-card-head">
          ${categoryJumpPillHtml(`tech:${t.id}`, t.name, color)}
          <span class="mono-tag">${esc(INTENSITY_LABELS[t.intensity] || t.intensity || "")}</span>
        </div>
        <p>${esc(t.trigger || t.definition)}</p>
      </div>`
      )
      .join("");
    return {
      eyebrow: `${glyphSvg("domain", dom.id)} ${esc(op.name)} → 02 Decision Route`,
      title: dom.name,
      sub: `Intent: ${op.name}`,
      left: `
        <div class="inspect-section"><h3>Choose this route when</h3><p>${esc(dom.choose_when || dom.description)}</p></div>
        ${profileHtml}
        <div class="inspect-section"><h3>Overview</h3><p>${esc(dom.description)}</p></div>
        ${sibling ? `<div class="inspect-section"><h3>Alternative route under ${esc(op.name)}</h3><p>${categoryJumpPillHtml(`dom:${op.id}::${sibling.id}`, sibling.name, color)} — ${esc(sibling.choose_when || sibling.description)}</p></div>` : ""}`,
      right: `<div class="inspect-section"><h3>Moves on this route (${dom.techniques.length})</h3><div class="route-list">${movesHtml}</div></div>`,
      foot: `Click any move to inspect triggers, pairings, and sequences`,
      color,
    };
  }

  if (node.kind === "technique") {
    const { operation: op, domain: dom, technique: t } = node.data;
    const linked = saves.filter((r) => r.technique_ids.includes(t.id));
    const eligibleLinked = appState.eligibility?.restricted
      ? linked.filter((r) => isEligibleKey(`save:${r.id}`))
      : linked;
    const hiddenCount = linked.length - eligibleLinked.length;
    const intensityLabel = INTENSITY_LABELS[t.intensity] || t.intensity || "";
    const pairsHtml = (t.pairs_with || [])
      .map((pair) => {
        const pill = movePillHtml(pair.id);
        return pill ? `<div class="pair-row">${pill}<span>${esc(pair.why)}</span></div>` : "";
      })
      .filter(Boolean)
      .join("");
    const seq = t.sequence;
    const seqHtml = seq
      ? `
      <div class="seq-card">
        <div class="seq-chain">
          ${(seq.before || []).map((id) => movePillHtml(id)).filter(Boolean).join('<span class="seq-arrow">/</span>')}
          <span class="seq-arrow">→</span>
          <span class="tag-pill is-op is-current" style="--op-color:${color}">${esc(t.name)}</span>
          <span class="seq-arrow">→</span>
          ${(seq.after || []).map((id) => movePillHtml(id)).filter(Boolean).join('<span class="seq-arrow">/</span>')}
        </div>
        <p class="seq-note">${esc(seq.note)}</p>
      </div>`
      : "";

    return {
      eyebrow: `${glyphSvg("technique", t.id)} ${esc(op.name)} → ${esc(dom.name)}`,
      title: t.name,
      sub: `03 Move · ${intensityLabel}${t.beats?.length ? ` · Beats: ${t.beats.join(", ")}` : ""} · ${linked.length} linked save${linked.length === 1 ? "" : "s"}`,
      left: `
        <div class="inspect-section"><h3>What it is</h3><p>${esc(t.definition)}</p></div>
        <div class="inspect-section"><h3>Trigger — use when</h3><p>${esc(t.trigger || t.use_when)}</p></div>
        <div class="inspect-section"><h3>Avoid when (and use instead)</h3><p>${esc(t.avoid_when || t.watch_out)}</p></div>
        <div class="inspect-section"><h3>Try it — brief to visual</h3><p class="inspect-prompt" style="--op-color:${color}">${esc(t.example_prompt)}</p></div>`,
      right: `
        <div class="inspect-section"><h3>What it communicates</h3><p>${esc(t.communicates)}</p></div>
        ${profileHtml}
        ${pairsHtml ? `<div class="inspect-section"><h3>Complementary pairings</h3><div class="pair-list">${pairsHtml}</div></div>` : ""}
        ${seqHtml ? `<div class="inspect-section"><h3>Typical storytelling sequence</h3>${seqHtml}</div>` : ""}
        <div class="inspect-section">
          <h3>Story beats &amp; moods</h3>
          <div class="inspect-tags">
            ${intensityLabel ? `<span class="tag-pill is-op" style="--op-color:${color}">${esc(intensityLabel)}</span>` : ""}
            ${(t.beats || []).map((b) => `<span class="tag-pill">${esc(b)}</span>`).join("")}
            ${(t.moods || []).map((m) => `<span class="tag-pill">${esc(m)}</span>`).join("")}
          </div>
        </div>
        <div class="inspect-section">
          <h3>Linked saves (${eligibleLinked.length}${hiddenCount ? ` of ${linked.length}` : ""})</h3>
          ${(() => {
            if (!eligibleLinked.length) {
              return `<p class="muted">${hiddenCount ? "No eligible saves match the active filter." : "No saves mapped to this move yet."}</p>`;
            }
            const hasPreview = (r) => {
              const u = previewUrl(r);
              return Boolean(u && !appState.unavailable.has(u));
            };
            const ordered = [...eligibleLinked].sort((a, b) => Number(hasPreview(b)) - Number(hasPreview(a)));
            const shown = ordered.slice(0, 24);
            const extra = eligibleLinked.length - shown.length;
            return `<div class="inspect-tags">${shown.map((r) => `<button type="button" class="tag-pill" data-jump="save:${esc(r.id)}">${esc(r.title)}</button>`).join("")}${extra > 0 ? `<span class="tag-pill muted">+${extra} more · use Orbit or Search</span>` : ""}${hiddenCount > 0 ? `<span class="tag-pill muted">${hiddenCount} hidden by filter</span>` : ""}</div>`;
          })()}
        </div>
        <div class="inspect-links">
          <button type="button" class="rail-btn is-accent" data-orbit="tech:${esc(t.id)}">Orbit connections</button>
        </div>`,
      foot: `01 ${op.name} → 02 ${dom.name} → 03 ${t.name}`,
      color,
    };
  }

  const ref = node.data;
  const safeUrl = safeHttpUrl(ref.url, false);
  const safeSource = safeHttpUrl(ref.source_post, false);
  const rawSmall = previewUrl(ref, "small");
  const rawLarge = previewUrl(ref, "large");
  const safeSmall = rawSmall && !appState.unavailable.has(rawSmall) ? rawSmall : "";
  const safeLarge = rawLarge && !appState.unavailable.has(rawLarge) ? rawLarge : "";
  const dom = domainFromUrl(safeUrl || safeSource);
  const hasMoves = ref.technique_ids.length > 0;
  const techs = hasMoves
    ? ref.technique_ids.map((id) => movePillHtml(id)).join("")
    : `<span class="tag-pill muted">Unclassified</span>`;
  const suggestedHtml = ref.suggested_technique_ids?.length
    ? `<div class="inspect-section">
        <h3>Suggested moves (unconfirmed)</h3>
        <div class="inspect-tags">${ref.suggested_technique_ids.map((id) => movePillHtml(id)).join("")}</div>
        ${ref.matched_keywords?.length ? `<p class="rail-note">Matched keywords: ${esc(ref.matched_keywords.join(", "))}</p>` : ""}
      </div>`
    : "";
  const profile = appState.profiles.get(ref.id);
  const shadows = profile && Math.round(100 * (profile.tones[0] + profile.tones[1]));
  const highlights = profile && 100 - Math.round(100 * (profile.tones[0] + profile.tones[1] + profile.tones[2]));
  const toneSummary = profile ? `
    <div class="inspect-section">
      <h3>Color &amp; lightness</h3>
      <p>${familyName(profile)} · ${lightNames[lightBand(profile.light)]} · ${saturationNames[saturationBand(profile.saturation)]}</p>
      <div class="tone-strip" aria-label="Distribution of thumbnail brightness">
        ${profile.tones.map((fraction, i) => `<span style="flex:${fraction}" title="${lightNames[i]} · ${Math.round(fraction * 100)}%"></span>`).join("")}
      </div>
      <p class="muted">Shadows ${shadows}% · Midtones ${100 - shadows - highlights}% · Highlights ${highlights}%</p>
    </div>` : "";
  const qual = appState.eligibility?.getSaveQualification(ref) || null;
  const qualHtml =
    qual?.restricted && qual.eligible && qual.matchedMoves.length
      ? `<div class="inspect-section">
          <h3>${qual.viaSecondary ? "Qualifies via secondary move" : "Matches active brief"}</h3>
          <p>${qual.matchedMoves
            .map((m) => `${esc(m.opName)} → ${esc(m.name)}${m.reasons.length ? ` (${esc(m.reasons.join(", "))})` : ""}`)
            .join(" · ")}${qual.primaryGroupDim && qual.primaryOpName ? ` <span class="muted">— primary heading ${esc(qual.primaryOpName)} is outside this brief</span>` : ""}</p>
        </div>`
      : "";
  const qualSub =
    qual?.viaSecondary && qual.matchedMoves.length
      ? `via ${qual.matchedMoves.map((m) => m.name).join(", ")}`
      : "";
  const placeholderHtml = `<div class="node-full-placeholder" style="--op-color:${color}">${glyphSvg("technique", ref.technique_ids[0] || "", "glyph glyph-lg")}<span class="mono-tag">${esc(dom || ref.medium || "reference")}</span></div>`;
  let media = placeholderHtml;
  if (safeLarge && safeSmall && safeLarge !== safeSmall) {
    media = `<div class="node-full-stage-media">
      <img class="node-full-media node-full-media-small" src="${esc(safeSmall)}" alt="" aria-hidden="true" decoding="async">
      <img class="node-full-media node-full-media-large" src="${esc(safeLarge)}" alt="${esc(ref.title)}" decoding="async">
      ${placeholderHtml}
    </div>`;
  } else if (safeLarge || safeSmall) {
    const src = safeLarge || safeSmall;
    media = `<div class="node-full-stage-media">
      <img class="node-full-media is-loaded" src="${esc(src)}" alt="${esc(ref.title)}" decoding="async">
      ${placeholderHtml}
    </div>`;
  }

  return {
    eyebrow: `04 Execution · ${esc(ref.origin === "seed" ? "Curated" : ref.origin === "archive" ? (hasMoves ? "Archive" : "Archive (unclassified)") : "Local")}`,
    title: ref.title,
    sub: [ref.creator, dom, ref.medium, qualSub].filter(Boolean).join(" · "),
    media,
    details: `
      ${hasMoves ? profileHtml : ""}
      ${qualHtml}
      ${toneSummary}
      ${ref.what_it_is ? `<div class="inspect-section"><h3>What it is</h3><p>${esc(ref.what_it_is)}</p></div>` : ""}
      ${ref.why_it_works ? `<div class="inspect-section"><h3>Why it works</h3><p>${esc(ref.why_it_works)}</p></div>` : ""}
      ${ref.when_to_use ? `<div class="inspect-section"><h3>When to reference / avoid</h3><p>${esc(ref.when_to_use)}</p></div>` : ""}
      <div class="inspect-section">
        <h3>Storytelling moves</h3>
        <div class="inspect-tags">${techs}</div>
        ${hasMoves && ref.auto_tagged && ref.matched_keywords.length ? `<p class="rail-note">Matched keywords: ${esc(ref.matched_keywords.join(", "))}</p>` : ""}
      </div>
      ${suggestedHtml}
      ${ref.tags?.length ? `<div class="inspect-section"><h3>Tags</h3><div class="inspect-tags">${ref.tags.map((t) => `<span class="tag-pill">${esc(t)}</span>`).join("")}</div></div>` : ""}
      ${ref.entry_path ? `<div class="inspect-section"><h3>Repository entry</h3><p><code>${esc(ref.entry_path)}</code></p></div>` : ""}
      <div class="inspect-links">
        ${safeUrl ? `<a class="rail-btn is-accent" href="${esc(safeUrl)}" target="_blank" rel="noopener noreferrer">Open resource ↗</a>` : ""}
        ${safeSource && safeSource !== safeUrl ? `<a class="rail-btn" href="${esc(safeSource)}" target="_blank" rel="noopener noreferrer">Source post ↗</a>` : ""}
        <button type="button" class="rail-btn" data-orbit="save:${esc(ref.id)}">Orbit</button>
        ${ref.origin === "local" ? `<button type="button" class="rail-btn is-danger" data-delete="${esc(ref.id)}">Delete local save</button>` : ""}
      </div>`,
    foot: ref.entry_path || ref.saved_context || "Visual Taxonomy Reference",
    color,
  };
}

function buildFullHtml(node) {
  const p = buildDossierParts(node);
  if (node.kind === "save") {
    return `
      <div class="node-full-save-layout" style="--op-color:${p.color}">
        <div class="node-full-stage">
          ${p.media}
          <aside class="node-full-details node-full-scroll" aria-label="Reference details">
            <div class="node-full-details-head">
              <div class="inspect-eyebrow" style="--op-color:${p.color}">${p.eyebrow}</div>
              <p class="inspect-creator">${esc(p.foot)}</p>
            </div>
            ${p.details}
          </aside>
        </div>
        <div class="node-full-caption">
          <div class="node-full-caption-copy">
            <h2 class="node-full-caption-title">${esc(p.title)}</h2>
            ${p.sub ? `<p class="node-full-caption-sub">${esc(p.sub)}</p>` : ""}
          </div>
          <div class="node-full-caption-actions">
            <button type="button" class="node-full-exit" data-exit-full>← Field [Esc]</button>
          </div>
        </div>
      </div>`;
  }
  return `
    <div class="node-full-head" style="--op-color:${p.color}">
      <div>
        <div class="inspect-eyebrow" style="--op-color:${p.color}">${p.eyebrow}</div>
        <h2 class="inspect-title">${esc(p.title)}</h2>
        ${p.sub ? `<p class="inspect-creator">${esc(p.sub)}</p>` : ""}
      </div>
      <button type="button" class="node-full-exit" data-exit-full>← FIELD [ESC]</button>
    </div>
    <div class="node-full-scroll">
      <div class="node-full-grid">
        <div>${p.left}</div>
        <div>${p.right}</div>
      </div>
    </div>
    <div class="node-full-foot">
      <span>${esc(p.foot)}</span>
      <span>SCROLL OUT OR PRESS ESC TO RETURN</span>
    </div>`;
}

async function deleteLocalSave(id) {
  try {
    await editLibrary({ removeId: id });
  } catch (error) {
    showWarning(error.message);
    return;
  }
  appState.engine.exitImmersion(true);
  appState.engine.setPinned(null);
  appState.focusKey = null;
  refreshGraph(false, false);
  $("stage").focus();
}

/* ---------- Brief translator ---------- */
let openBriefMenu = null;

function closeBriefMenu() {
  if (!openBriefMenu) return;
  $(openBriefMenu.getAttribute("aria-controls")).hidden = true;
  openBriefMenu.setAttribute("aria-expanded", "false");
  openBriefMenu.removeAttribute("aria-activedescendant");
  openBriefMenu = null;
}

// Keep focus on the combobox. Arrow keys preview a choice, Enter commits it.
function setupBriefField(id, placeholder, choices) {
  const field = $(id);
  const list = $(id + "Options");
  const items = [{ id: "", label: placeholder }, ...choices];
  let cursor = 0;
  let prefix = "";
  let lastTyped = 0;
  const options = items.map((item, index) => {
    const option = document.createElement("div");
    option.id = id + "Option" + index;
    option.setAttribute("role", "option");
    option.textContent = item.label;
    option.addEventListener("click", () => {
      select(index);
      field.focus({ preventScroll: true });
    });
    list.append(option);
    return option;
  });

  function select(index) {
    const item = items[index];
    field.value = item.id;
    field.textContent = item.short || item.label;
    options.forEach((option, i) => option.setAttribute("aria-selected", String(index === i)));
    closeBriefMenu();
  }

  function highlight(index) {
    cursor = Math.max(0, Math.min(items.length - 1, index));
    options.forEach((option, i) => option.classList.toggle("is-active", cursor === i));
    field.setAttribute("aria-activedescendant", options[cursor].id);
    options[cursor].scrollIntoView({ block: "nearest" });
  }

  function open() {
    closeBriefMenu();
    openBriefMenu = field;
    list.hidden = false;
    field.setAttribute("aria-expanded", "true");
    field.focus({ preventScroll: true });
    highlight(items.findIndex(item => item.id === field.value));
  }

  field.addEventListener("click", () => list.hidden ? open() : closeBriefMenu());
  field.addEventListener("keydown", event => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key;
    if (key === "Tab") return closeBriefMenu();
    if (key === "Escape" && list.hidden) return;
    event.stopPropagation();
    if (key === "Escape") closeBriefMenu();
    else if (key === "Enter" || key === " ") list.hidden ? open() : select(cursor);
    else if (["ArrowDown", "ArrowUp", "Home", "End"].includes(key)) {
      if (list.hidden) open();
      if (key === "Home") highlight(0);
      else if (key === "End") highlight(items.length - 1);
      else highlight(cursor + (key === "ArrowDown" ? 1 : -1));
    } else if (key.length === 1) {
      prefix = (event.timeStamp - lastTyped < 600 ? prefix : "") + key.toLowerCase();
      lastTyped = event.timeStamp;
      const index = items.findIndex(item => item.label.toLowerCase().startsWith(prefix));
      if (index !== -1) {
        if (list.hidden) open();
        highlight(index);
      }
    } else return;
    event.preventDefault();
  });
  select(0);
  return value => select(items.findIndex(item => item.id === value));
}

const briefFields = {};

function syncBriefForm(brief) {
  for (const [key, select] of Object.entries(briefFields)) select(brief?.[key] || "");
  for (const button of $("briefMoods").children) {
    button.setAttribute("aria-pressed", String(brief?.moods.has(button.dataset.mood) ?? false));
  }
  $("briefText").value = brief?.briefText || "";
}

function hasVisualFilters() {
  return Object.values(appState.filters).some(values => values.size);
}

const paletteOptions = {
  color: families.slice(0, -1).map(([label]) => label),
  light: lightNames,
  saturation: saturationNames,
};

function setupPalette() {
  for (const [key, labels] of Object.entries(paletteOptions)) {
    labels.forEach((label, i) => {
      const button = document.createElement("button");
      button.type = "button";
      button.title = label;
      button.setAttribute("aria-label", label);
      button.setAttribute("aria-pressed", "false");
      button.dataset.dimension = key;
      button.dataset.index = i;
      if (key === "color") button.style.setProperty("--swatch", families[i][1]);
      else button.textContent = label;
      if (key === "light") button.style.setProperty("--swatch", ["#242628", "#595b5e", "#8f9296", "#c3c6c9", "#f3f4f5"][i]);
      button.addEventListener("click", () => {
        const values = appState.filters[key];
        if (!values.delete(i)) values.add(i);
        renderFilters();
        applyFilterHighlight();
      });
      $(key + "Options").append(button);
    });
  }
  $("paletteReset").addEventListener("click", () => {
    appState.filters = createVisualFilters();
    renderFilters();
    applyFilterHighlight();
  });
  $("paletteDone").addEventListener("click", () => closePopover(true));
}

function clearBriefState() {
  appState.appliedBrief = null;
  appState.briefResult = null;
  syncBriefForm(null);
  renderFilters();
  $("briefResults").replaceChildren();
  $("briefOrbit").hidden = true;
  $("briefClear").hidden = true;
  applyFilterHighlight();
}

function renderFilters(brief = appState.appliedBrief) {
  const filters = $("briefFilters");
  filters.replaceChildren();
  function add(label, remove, visual = false) {
    const button = document.createElement("button");
    button.type = "button";
    button.setAttribute("aria-label", "Remove " + label);
    button.title = label;
    const text = document.createElement("span");
    text.textContent = label;
    button.append(text);
    button.addEventListener("click", () => {
      const index = [...filters.children].indexOf(button);
      remove();
      if (visual) {
        renderFilters();
        applyFilterHighlight();
      } else {
        syncBriefForm(brief);
        applyBrief(brief);
      }
      (filters.children[index] || filters.lastElementChild || $("briefToggle")).focus();
    });
    filters.append(button);
  }
  if (brief) {
    for (const key of Object.keys(briefFields)) {
      if (brief[key]) add(brief.labels[key], () => { brief[key] = ""; });
    }
    for (const mood of brief.moods) add(mood, () => brief.moods.delete(mood));
    if (brief.briefText) add(brief.briefText, () => { brief.briefText = ""; });
  }
  const hasBrief = Boolean(filters.childElementCount);
  $("briefToggle").classList.toggle("has-filters", hasBrief);
  $("paletteToggle").classList.toggle("has-filters", hasVisualFilters());
  for (const button of $("palettePopover").querySelectorAll("[data-dimension]")) {
    const key = button.dataset.dimension;
    const i = Number(button.dataset.index);
    const values = appState.filters[key];
    const active = values.has(i);
    button.setAttribute("aria-pressed", String(active));
    if (active) add(paletteOptions[key][i], () => values.delete(i), true);
  }
  syncFilterRow();
  return hasBrief;
}

function applyBrief(brief) {
  if (!renderFilters(brief)) {
    clearBriefState();
    if (!$("briefPopover").hidden) $("briefResults").textContent = "Choose a filter or enter a brief to highlight matches.";
    return;
  }
  appState.appliedBrief = brief;
  const result = scoreBrief(appState.index, currentSaves(), brief);
  appState.briefResult = result;
  $("briefOrbit").hidden = !result.top.length;
  $("briefClear").hidden = false;
  $("briefResults").innerHTML = result.top.length
    ? result.top
        .map(
          (s) => `
        <button type="button" class="brief-hit" style="--op-color:${opColor(s.f.operation.id)}" data-jump="tech:${s.id}">
          <div class="brief-hit-top"><span>${esc(s.f.technique.name)}</span><span class="mono-tag">${s.score.toFixed(1)}</span></div>
          <div class="brief-hit-why">${esc(s.f.operation.name)} · ${esc(s.f.domain.name)} · ${esc(s.reasons.join(" · "))}</div>
        </button>`
        )
        .join("")
    : `<p class="rail-note">No matching moves or saves — clear or broaden your brief.</p>`;
  $("briefResults").querySelectorAll("[data-jump]").forEach((b) =>
    b.addEventListener("click", () => jumpToNode(b.dataset.jump, false))
  );
  applyFilterHighlight();
}

function setupBriefTranslator() {
  new ResizeObserver(() => {
    $("commandWrap").style.setProperty("--filter-height", ($("activeBrief").offsetHeight + 7) + "px");
  }).observe($("activeBrief"));
  briefFields.goalId = setupBriefField("briefGoal", "Any storytelling intent",
    appState.index.taxonomy.operations.map(op => ({ id: op.id, label: op.name + " — " + op.question, short: op.name })));
  briefFields.beat = setupBriefField("briefBeat", "Any beat",
    STORY_BEATS.map(beat => ({ ...beat, short: beat.label.split(" — ")[0] })));
  briefFields.intensity = setupBriefField("briefIntensity", "Any intensity",
    INTENSITIES.map(level => ({ ...level, short: INTENSITY_LABELS[level.id] })));
  $("briefMoods").innerHTML = MOODS.map(
    m => `<button type="button" class="mood-chip" data-mood="${m}" aria-pressed="false">${m}</button>`
  ).join("");
  for (const button of $("briefMoods").children) {
    button.addEventListener("click", () => {
      button.setAttribute("aria-pressed", String(button.getAttribute("aria-pressed") !== "true"));
    });
  }
  $("briefRun").addEventListener("click", () => {
    applyBrief({
      goalId: $("briefGoal").value,
      beat: $("briefBeat").value,
      intensity: $("briefIntensity").value,
      labels: { goalId: $("briefGoal").textContent, beat: $("briefBeat").textContent, intensity: $("briefIntensity").textContent },
      moods: new Set([...$("briefMoods").querySelectorAll('[aria-pressed="true"]')].map(b => b.dataset.mood)),
      briefText: $("briefText").value.trim(),
    });
    if (appState.briefResult?.top.length) closePopover(true);
  });
  $("clearFilters").addEventListener("click", () => {
    appState.engine.clearCategorySelection();
    appState.filters = createVisualFilters();
    appState.query = $("searchInput").value = "";
    $("clearSearch").hidden = true;
    clearBriefState();
    $("briefToggle").focus();
  });

  $("briefOrbit").addEventListener("click", () => {
    const top = firstEligibleBriefMove();
    if (!top) return;
    jumpToNode(`tech:${top.id}`, true);
  });

  $("briefClear").addEventListener("click", () => {
    clearBriefState();
    $("briefGoal").focus();
  });
}

/* ---------- Classify & Import ---------- */
function setupAddAndImport() {
  $("refTechniques").innerHTML = appState.index.taxonomy.operations
    .map((op) =>
      op.domains
        .map(
          (dom) =>
            `<optgroup label="${esc(op.name)} → ${esc(dom.name)}">${dom.techniques
              .map((t) => `<option value="${t.id}">${esc(t.name)}</option>`)
              .join("")}</optgroup>`
        )
        .join("")
    )
    .join("");

  $("classifyForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const title = $("refTitle").value.trim();
    const techniqueIds = [...$("refTechniques").selectedOptions].map((o) => o.value);
    const err = $("classifyError");
    if (!title || !techniqueIds.length) {
      err.textContent = "Add a title and select at least one technique.";
      err.hidden = false;
      return;
    }
    err.hidden = true;
    const ref = normalizeRef(
      appState.index,
      {
        title,
        url: $("refUrl").value.trim(),
        source_post: $("refSource").value.trim(),
        creator: $("refCreator").value.trim(),
        notes: $("refNotes").value.trim(),
        technique_ids: techniqueIds,
        provenance: "classified locally",
      },
      "local"
    );
    const submit = e.target.querySelector('[type="submit"]');
    submit.disabled = true;
    try {
      const added = await editLibrary({ add: [ref] });
      if (!added.length) throw new Error("That ID already exists. Please retry.");
    } catch (error) {
      err.textContent = error.message;
      err.hidden = false;
      return;
    } finally {
      submit.disabled = false;
    }
    e.target.reset();
    if (appState.dataset === "images") await setDataset("all");
    else refreshGraph(false, false);
    closeDrawer();
    if (!jumpToNode(`save:${ref.id}`, false) && appState.eligibility?.restricted) {
      $("graphStatus").textContent = `Saved ${ref.title} (outside active filter)`;
    }
  });

  setupImport();
}

function setupImport() {
  const input = $("importFile");
  const status = $("importStatus");
  const box = $("importReview");
  const pageSize = 60;
  let request = 0;
  input.addEventListener("change", async () => {
    const file = input.files[0];
    if (!file) return;
    const ticket = ++request;
    input.value = "";
    $("dpanel-import").scrollTop = 0;
    box.replaceChildren();
    showImportReport([]);
    status.textContent = "Reading file…";
    try {
      const text = await file.text();
      if (ticket !== request) return;
      const rows = /\.csv$/i.test(file.name) ? parseCsv(text) : parseImportedJson(JSON.parse(text));
      // A library backup can include archive IDs even in Images only.
      if (rows.some(row => row?.id) && !await ensureArchiveLoaded()) {
        throw new Error("Could not check archive IDs. Retry when the archive is available.");
      }
      if (ticket !== request) return;
      const { items, skipped } = prepareImport(appState.index, rows, allSaves());
      status.textContent = rows.length
        ? `${file.name} · ${items.length} ready for review · ${skipped.length} skipped`
        : "No references found in that file.";
      showImportReport(skipped);
      if (items.length) renderPage(items, skipped, 0);
    } catch (error) {
      if (ticket === request) status.textContent = `Could not import ${file.name}. ${error.message}`;
    }
  });

  function renderPage(items, skipped, page) {
    const start = page * pageSize;
    const pages = Math.ceil(items.length / pageSize);
    box.innerHTML = `
      <div class="import-controls">
        <div class="brief-actions">
          <button type="button" class="rail-btn is-accent" id="acceptImport"></button>
          <button type="button" class="rail-btn" id="discardImport">Discard</button>
        </div>
        ${pages > 1 ? `<div class="brief-actions">
          <button type="button" class="rail-btn" id="prevPage" ${page ? "" : "disabled"}>Previous</button>
          Page ${page + 1} of ${pages}
          <button type="button" class="rail-btn" id="nextPage" ${page + 1 === pages ? "disabled" : ""}>Next</button>
        </div>` : ""}
      </div>
      ${items.slice(start, start + pageSize).map((item, i) => {
        const confirmed = item.ref.technique_ids;
        const suggested = item.suggestions.filter(({ id }) => !confirmed.includes(id));
        const pill = (id) => `
          <label class="tag-pill"><input type="checkbox" data-tid="${esc(id)}" ${item.tags.has(id) ? "checked" : ""}>
          ${esc(appState.index.techMap.get(id)?.technique.name || id)}</label>`;
        return `
        <div class="import-card" data-idx="${start + i}">
          <h4><label><input type="checkbox" data-inc ${item.include ? "checked" : ""}> ${esc(item.ref.title)}</label></h4>
          <div class="inspect-tags">
            ${confirmed.map(pill).join("")}
            ${suggested.length ? `<span class="muted">Suggested:</span>${suggested.map(({ id }) => pill(id)).join("")}` : ""}
            ${!confirmed.length && !suggested.length ? `<span class="tag-pill muted">Unclassified</span>` : ""}
          </div>
        </div>`;
      }).join("")}`;
    const save = $("acceptImport");
    function updateCount() {
      const count = items.filter(item => item.include).length;
      save.textContent = `Save selected (${count})`;
      save.disabled = !count;
    }
    updateCount();
    for (const card of box.querySelectorAll("[data-idx]")) {
      const item = items[card.dataset.idx];
      card.onchange = ({ target }) => {
        const id = target.dataset.tid;
        if (!id) item.include = target.checked;
        else if (target.checked) item.tags.add(id);
        else item.tags.delete(id);
        updateCount();
      };
    }
    if (pages > 1) {
      $("prevPage").onclick = () => renderPage(items, skipped, page - 1);
      $("nextPage").onclick = () => renderPage(items, skipped, page + 1);
    }
    $("discardImport").onclick = () => {
      box.replaceChildren();
      showImportReport([]);
      status.textContent = "Import discarded.";
    };
    save.onclick = async () => {
      const add = items.filter(item => item.include).map(({ ref, tags }) =>
        normalizeRef(appState.index, { ...ref, technique_ids: [...tags] })
      );
      input.disabled = true;
      box.inert = true;
      let added;
      try {
        added = await editLibrary({ add });
      } catch (error) {
        $("dpanel-import").scrollTop = 0;
        status.textContent = error.message;
        return;
      } finally {
        input.disabled = false;
        box.inert = false;
      }
      const saved = new Set(added.map(ref => ref.id));
      showImportReport(skipped.concat(items.map(({ row, ref, include }) => ({
        row, title: ref.title, reason: !include ? "Deselected" : saved.has(ref.id) ? "Saved" : "Duplicate ID",
      }))));
      box.replaceChildren();
      status.textContent = `Saved ${added.length} locally · ${items.length + skipped.length - added.length} skipped`;
      $("dpanel-import").scrollTop = 0;
      if (appState.dataset === "images" && added.some(ref => !previewUrl(ref))) await setDataset("all");
      else refreshGraph(false, false);
    };
    $("dpanel-import").scrollTop = 0;
  }
}

function showImportReport(rows) {
  const report = $("importReport");
  report.hidden = !rows.length;
  report.open = false;
  report.querySelector("ol").replaceChildren(...rows.sort((a, b) => a.row - b.row).map(row => {
    const li = document.createElement("li");
    li.value = row.row;
    li.textContent = [row.reason, row.title].filter(Boolean).join(" — ");
    return li;
  }));
}

// Browser pinch can magnify and pan the page independently of graph zoom.
// Keep the lens and toolbar in screen coordinates while the content magnifies.
function trackVisualViewport() {
  const viewport = window.visualViewport;
  if (!viewport) return;
  const toolbar = $("commandWrap");
  const reticle = $("reticle");
  function sync() {
    const ratio = 1 / viewport.scale;
    const x = viewport.offsetLeft + (viewport.width - window.innerWidth) / 2;
    const y = viewport.offsetTop + viewport.height - window.innerHeight;
    toolbar.style.transform = ratio === 1 && !x && !y ? "" :
      `translate(${x}px, calc(${y}px + var(--toolbar-bottom) * ${1 - ratio})) scale(${ratio})`;
    reticle.style.setProperty("--cursor-scale", ratio);
  }
  viewport.addEventListener("resize", sync);
  viewport.addEventListener("scroll", sync);
  sync();
}

/* ---------- Boot ---------- */
async function init() {
  trackVisualViewport();
  const { index, seedRefs, archiveSlugs, excludedIds } = await loadCoreData();
  const params = new URLSearchParams(location.search);
  if (params.has("all")) appState.dataset = "all";
  if (VIEW_ORDER.includes(params.get("view"))) appState.view = params.get("view");
  appState.index = index;
  appState.seedRefs = seedRefs;
  appState.excludedIds = new Set(excludedIds);
  const { refs: localRefs } = syncLocalLibrary();
  window.addEventListener("storage", event => {
    if (event.key !== STORAGE_KEY && event.key !== null) return;
    syncLocalLibrary();
    if (appState.engine) refreshGraph(false, false);
  });
  appState.archiveSlugs = archiveSlugs;
  const startupRefs = libraryReferences({
    localRefs, seedRefs, archiveRefs: [], excludedIds: appState.excludedIds,
  });
  if (archiveSlugs.length || appState.dataset === "all" || !withImages(startupRefs).length) {
    await ensureArchiveLoaded();
  }

  // Batch staggered missing thumbnail reports before rebuilding the filtered graph.
  const FAILURE_BATCH_MS = 80;
  let pendingFailureTimer = null;
  function previewFailed(url) {
    if (!url || appState.unavailable.has(url)) return;
    appState.unavailable.add(url);
    clearTimeout(pendingFailureTimer);
    pendingFailureTimer = setTimeout(() => {
      pendingFailureTimer = null;
      const wasImmersed = Boolean(appState.engine.immersionKey);
      refreshGraph(false, !wasImmersed);
      if (wasImmersed && !appState.engine.immersionKey) {
        appState.engine.fitToView(56, false);
      }
    }, FAILURE_BATCH_MS);
  }
  // Hide a failed preview without displacing the card or its text.
  document.addEventListener("error", event => {
    if (event.target.matches?.(".save-thumb, .node-full-media")) {
      previewFailed(event.target.getAttribute("src"));
      event.target.remove();
    }
  }, true);

  appState.engine = new GraphEngine(
    {
      stage: $("stage"),
      toolbar: $("commandWrap"),
      bgCanvas: $("bg-canvas"),
      edgeCanvas: $("edge-canvas"),
      lensCanvas: $("lens-canvas"),
      reticle: $("reticle"),
      nodeLayer: $("node-layer"),
    },
    {
      onResize: () => {
        if (!appState.engine.isDetailLocked()) applyCurrentLayout(false, true);
      },
      onPreviewError: previewFailed,
      isPreviewUnavailable: (url) => appState.unavailable.has(url),
      isNodeEligible: (n) => isEligibleKey(n?.key),
      allowCategorySelection: true,
      buildPreviewRadar: (n) => n.storyVec ? buildRadarSvg(n.storyVec, "var(--op-color)", true) : "",
      buildFullHtml: (n) => buildFullHtml(n),
      onPin: (n) => {
        if (n && !isEligibleKey(n.key)) {
          appState.engine.setPinned(null);
          appState.focusKey = null;
          updateStatus();
          return;
        }
        appState.focusKey = n?.key ?? null;
        const { engine, view } = appState;
        if (view === "orbit" && n?.kind === "save" && !engine.isDetailLocked() && engine.meta.focusKey !== n.key) {
          applyCurrentLayout(false, false);
          engine.fitToView(56, false, engine.cam.tz);
          return;
        }
        updateStatus();
      },
      onImmersionChange: (n) => {
        if (n && !isEligibleKey(n.key)) {
          appState.engine.exitImmersion(false);
          updateStatus();
          return;
        }
        if (n && appState.engine.isDetailLocked()) closePopover();
        updateStatus();
      },
      onOrbit: (key) => jumpToNode(key, true),
      onFocusChange: updateContext,
      onCategoryCue: updateContext,
      onStoryJump: (key) => jumpToNode(key),
      onCategoryHighlight: (node) => {
        const { engine } = appState;
        applyFilterHighlight(false);
        if (engine.meta.storyRows) {
          // Keep the clicked row under the pointer when a taller row above it closes.
          const before = node?.ty;
          applyCurrentLayout(false, false);
          if (node?.kind === "technique") engine.cam.ty += node.ty - before;
        }
        if (node && appState.view === "orbit") {
          appState.focusKey = node.key;
          applyCurrentLayout(false, true);
        }
        updateStatus();
      },
      onDelete: (id) => deleteLocalSave(id),
    }
  );
  setupPopovers();
  setupPalette();
  refreshGraph(true, true);
  setupBriefTranslator();
  setupAddAndImport();

  // Search
  $("searchInput").addEventListener("input", (e) => {
    appState.query = e.target.value.trim();
    $("clearSearch").hidden = !appState.query;
    applyFilterHighlight();
  });
  $("clearSearch").addEventListener("click", () => {
    $("searchInput").value = "";
    appState.query = "";
    $("clearSearch").hidden = true;
    applyFilterHighlight();
  });

  // Toolbar controls
  $("categoryDetails").addEventListener("click", () => {
    if (isColorMatrix()) setMatrixGroup("story");
    appState.engine.expandNode(appState.engine.categoryState.selectedKey, { triggerEl: $("categoryDetails") });
  });
  $("categoryClear").addEventListener("click", () => {
    appState.engine.clearCategorySelection();
    $("stage").focus({ preventScroll: true });
  });
  for (const button of document.querySelectorAll("[data-group]")) {
    button.addEventListener("click", () => setMatrixGroup(button.dataset.group));
  }
  document.querySelectorAll("[data-view]").forEach((button) =>
    button.addEventListener("click", () => setView(button.dataset.view))
  );
  document.querySelectorAll("[data-dataset]").forEach((button) =>
    button.addEventListener("click", () => setDataset(button.dataset.dataset))
  );
  $("soundToggle").addEventListener("click", toggleSound);
  $("addDrawerBtn").addEventListener("click", () => openDrawer("add"));
  $("importDrawerBtn").addEventListener("click", () => openDrawer("import"));
  $("exportBtn").addEventListener("click", async () => {
    closePopover(true);
    if (!await ensureArchiveLoaded()) {
      showWarning("Library export stopped. The archive could not load. Retry when available.");
      return;
    }
    if (!syncLocalLibrary().error) exportReferencesJson(appState.index, allSaves());
  });
  $("exportViewBtn").addEventListener("click", () => {
    closePopover(true);
    const results = currentSaves().filter(ref => isEligibleKey(`save:${ref.id}`));
    exportReferencesJson(appState.index, results, "visual-taxonomy-results.json");
  });
  $("recoveryBtn").addEventListener("click", () => {
    closePopover(true);
    const { raw } = syncLocalLibrary();
    if (raw !== undefined) downloadJson(raw, "visual-taxonomy-recovery.json");
  });
  $("drawerClose").addEventListener("click", closeDrawer);
  $("drawerBackdrop").addEventListener("click", closeDrawer);
  document.querySelectorAll(".dtab").forEach((b) =>
    b.addEventListener("click", () => openDrawer(b.dataset.dtab))
  );

  // Keyboard shortcuts
  window.addEventListener("keydown", (e) => {
    const typing = /INPUT|TEXTAREA|SELECT/.test(e.target.tagName);
    if (e.key === "Escape") {
      if (!$("drawer").hidden) {
        closeDrawer();
      } else if ($("commandBar").querySelector('[aria-expanded="true"]')) {
        closePopover(true);
      } else if (appState.engine?.isDetailLocked()) {
        appState.engine.exitImmersion(true);
      } else if (appState.engine?.clearCategorySelection?.()) {
        updateStatus();
      } else {
        appState.engine.setHovered(null);
        appState.engine.setPinned(null);
        appState.focusKey = null;
        updateStatus();
      }
      return;
    }
    if (appState.engine.isDetailLocked()) return;
    if (typing || !$("drawer").hidden || e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === "v") setView(VIEW_ORDER[(VIEW_ORDER.indexOf(appState.view) + 1) % VIEW_ORDER.length]);
    else if (k === "1") setView("radial");
    else if (k === "2") setView("flow");
    else if (k === "3") setView("orbit");
    else if (k === "4") setView("matrix");
    else if (k === "d") setDataset(appState.dataset === "images" ? "all" : "images");
    else if (k === "r") resetView();
    else if (k === "f") {
      e.preventDefault();
      $("searchInput").focus();
    } else if (k === "m") toggleSound();
  });
}

init().catch((err) => {
  $("loadError").hidden = false;
  $("loadError").textContent = `Load error: ${err.message}`;
  console.error(err);
});
