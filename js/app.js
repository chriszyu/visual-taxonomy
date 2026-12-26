/**
 * Visual Taxonomy — Application Controller
 * Connects data layer, graph engine, layouts, Path HUD, Command/Brief Bar,
 * Director Rail, keyboard shortcuts, and Slide-Over Drawer.
 */

import {
  INTENSITIES,
  MOODS,
  OP_COLORS,
  STORY_AXES,
  STORY_BEATS,
  domainFromUrl,
  exportReferencesJson,
  loadArchiveSaves,
  loadCoreData,
  normalizeRef,
  parseCsv,
  parseImportedJson,
  safeHttpUrl,
  saveLocalReferences,
  scoreBrief,
  suggestTechniques,
} from "./data.js";
import { glyphSvg } from "./glyphs.js";
import { previewUrl } from "./previews.js";
import { GraphEngine } from "./graph-engine.js";
import { buildEdges, buildGraphNodes, computeLayout } from "./layouts.js";
import { isSoundEnabled, playLayout, playToggle, setSoundEnabled } from "./sound.js";

const $ = (id) => document.getElementById(id);
const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])
  );

const VIEW_ORDER = ["radial", "flow", "orbit", "matrix"];
const THEME_KEY = "visual-taxonomy-theme";

const appState = {
  index: null,
  seedRefs: [],
  localRefs: [],
  archiveRefs: [],
  archiveTotalRaw: 275,
  sampleRefs: [],
  dataset: "curated", // curated | archive | sample
  view: "radial", // radial | flow | orbit | matrix
  sortMode: "taxonomy", // taxonomy | saves | brief
  theme: localStorage.getItem(THEME_KEY) || "obsidian",
  railOpen: window.innerWidth > 960,
  query: "",
  briefMoods: new Set(),
  briefResult: null,
  pendingImport: [],
  focusKey: null,
  activeNode: null,
  engine: null,
};

function currentSaves() {
  if (appState.dataset === "sample") return appState.sampleRefs;
  const curated = [...appState.localRefs, ...appState.seedRefs];
  if (appState.dataset === "archive") return [...curated, ...appState.archiveRefs];
  return curated;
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

function opColor(opId) {
  const first = Object.values(OP_COLORS)[0];
  const pair = OP_COLORS[opId] || first;
  return appState.theme === "paper" ? pair.paper : pair.obsidian;
}

const INTENSITY_LABELS = {
  minimal: "Minimal / Calm",
  balanced: "Balanced",
  loud: "Loud / High-Contrast",
};

function rightInsetPx() {
  return appState.railOpen && window.innerWidth > 780 ? 286 : 16;
}

function updateTelemetry() {
  const saves = currentSaves();
  $("teleView").textContent = appState.view.toUpperCase();
  const autoTag = appState.dataset === "archive" ? " · AUTO-MAPPED" : "";
  $("teleStats").textContent = `${appState.index.flat.length} moves · ${saves.length} saves${autoTag}`;
  const pinEl = $("telePin");
  if (appState.engine?.pinnedKey) {
    const n = appState.engine.nodeMap.get(appState.engine.pinnedKey);
    pinEl.textContent = `PIN · ${n ? n.label : appState.engine.pinnedKey}`;
    pinEl.hidden = false;
  } else {
    pinEl.hidden = true;
  }
  const curatedCount = appState.localRefs.length + appState.seedRefs.length;
  $("btnCurated").textContent = `Curated (${curatedCount})`;
  $("btnArchive").textContent = appState.archiveRefs.length
    ? `All (${curatedCount + appState.archiveRefs.length})`
    : `All (${appState.archiveTotalRaw})`;
  const hudDef = $("hudSaveDefault");
  if (hudDef && appState.dataset !== "sample") {
    hudDef.textContent =
      appState.dataset === "archive"
        ? `${saves.length} archive saves`
        : `${curatedCount} curated saves`;
  }
}

function refreshGraph(immediate = false, refit = true) {
  const saves = currentSaves();
  const nodes = buildGraphNodes(appState.index, saves);
  const edges = buildEdges(appState.index, saves);
  const counts = saveCountsMap(saves);
  appState.engine.setGraph(nodes, edges, counts);
  applyCurrentLayout(immediate, refit);
  updateTelemetry();
}

function applyCurrentLayout(immediate = false, refit = true) {
  const saves = currentSaves();
  const focusKey =
    appState.focusKey ||
    appState.engine.pinnedKey ||
    (appState.index.techMap.has("contrast-sparkline")
      ? "tech:contrast-sparkline"
      : `tech:${appState.index.flat[0]?.technique.id || ""}`);
  const layout = computeLayout(appState.view, appState.index, saves, appState.engine.nodes, {
    focusKey,
    sample: appState.dataset === "sample",
    narrow: window.innerWidth <= 780,
    sortMode: appState.sortMode,
    briefScores: appState.briefResult?.scoreMap,
  });
  appState.engine.applyLayout(layout, immediate);
  $("sortSection").hidden = appState.view !== "matrix";
  if (refit) appState.engine.fitToView(56, rightInsetPx(), immediate);
  updateTelemetry();
}

function updatePathHud(node, isPinned = false) {
  const body = $("hudBody");
  const status = $("hudStatus");
  const actions = $("hudActions");
  const saves = currentSaves();

  if (!node) {
    status.textContent = "HOVER OR PIN";
    actions.hidden = true;
    appState.activeNode = null;
    const opCount = appState.index.taxonomy.operations.length;
    const domCount = appState.index.domMap.size;
    const moveCount = appState.index.flat.length;
    body.innerHTML = `
      <div class="hud-step">
        <span class="hud-step-idx">01</span>
        <span class="hud-step-label">Intent</span>
        <span class="hud-step-val muted">${opCount} storytelling verbs</span>
      </div>
      <div class="hud-step">
        <span class="hud-step-idx">02</span>
        <span class="hud-step-label">Route</span>
        <span class="hud-step-val muted">${domCount} decision forks</span>
      </div>
      <div class="hud-step">
        <span class="hud-step-idx">03</span>
        <span class="hud-step-label">Move</span>
        <span class="hud-step-val muted">${moveCount} storytelling moves</span>
      </div>
      <div class="hud-step">
        <span class="hud-step-idx">04</span>
        <span class="hud-step-label">Execution</span>
        <span class="hud-step-val muted" id="hudSaveDefault">${saves.length} ${appState.dataset} saves</span>
      </div>`;
    return;
  }

  appState.activeNode = node;
  const color = opColor(node.opId);
  status.textContent = isPinned ? "PINNED" : "CLICK TO PIN";
  actions.hidden = !isPinned;

  let op = null;
  let dom = null;
  let tech = null;
  let save = null;

  if (node.kind === "operation") {
    op = node.data;
  } else if (node.kind === "domain") {
    op = node.data.operation;
    dom = node.data.domain;
  } else if (node.kind === "technique") {
    op = node.data.operation;
    dom = node.data.domain;
    tech = node.data.technique;
  } else if (node.kind === "save") {
    save = node.data;
    const f = appState.index.techMap.get(save.technique_ids[0]);
    if (f) {
      op = f.operation;
      dom = f.domain;
      tech = f.technique;
    }
  }

  const execText = save
    ? save.title
    : tech
    ? `${saves.filter((s) => s.technique_ids.includes(tech.id)).length} linked save${saves.filter((s) => s.technique_ids.includes(tech.id)).length === 1 ? "" : "s"}`
    : op
    ? `${saves.filter((s) => s.technique_ids.some((id) => appState.index.techMap.get(id)?.operation.id === op.id)).length} saves in sector`
    : `${saves.length} ${appState.dataset} saves`;

  body.innerHTML = `
    <div class="hud-step" style="--hud-color:${color}">
      <span class="hud-step-idx">01</span>
      <span class="hud-step-label">Intent</span>
      <span class="hud-step-val">${op ? `${glyphSvg("operation", op.id)}<span>${esc(op.name)}</span>` : "—"}</span>
    </div>
    <div class="hud-step" style="--hud-color:${color}">
      <span class="hud-step-idx">02</span>
      <span class="hud-step-label">Route</span>
      <span class="hud-step-val">${dom ? `${glyphSvg("domain", dom.id)}<span>${esc(dom.name)}</span>` : `<span class="muted">2 decision routes</span>`}</span>
    </div>
    <div class="hud-step" style="--hud-color:${color}">
      <span class="hud-step-idx">03</span>
      <span class="hud-step-label">Move</span>
      <span class="hud-step-val">${tech ? `${glyphSvg("technique", tech.id)}<span>${esc(tech.name)}</span>` : `<span class="muted">3–6 moves</span>`}</span>
    </div>
    <div class="hud-step" style="--hud-color:${color}">
      <span class="hud-step-idx">04</span>
      <span class="hud-step-label">Execution</span>
      <span class="hud-step-val">${esc(execText)}</span>
    </div>
    ${save && previewUrl(save) ? `<img class="hud-thumb" src="${esc(previewUrl(save))}" alt="${esc(save.title)}">` : ""}`;
}

function setView(view) {
  if (!VIEW_ORDER.includes(view)) return;
  appState.view = view;
  document.querySelectorAll("#viewButtons [data-view]").forEach((b) => {
    b.classList.toggle("is-active", b.dataset.view === view);
  });
  playLayout();
  applyCurrentLayout(false, true);
}

function setTheme(theme) {
  appState.theme = theme === "paper" ? "paper" : "obsidian";
  document.documentElement.dataset.theme = appState.theme;
  localStorage.setItem(THEME_KEY, appState.theme);
  document.querySelectorAll("#themeButtons [data-theme]").forEach((b) => {
    b.classList.toggle("is-active", b.dataset.theme === appState.theme);
  });
  appState.engine?.setTheme(appState.theme);
  updatePathHud(
    appState.engine?.nodeMap.get(appState.engine.hoveredKey || appState.engine.pinnedKey) || null,
    Boolean(appState.engine?.pinnedKey)
  );
  playToggle();
}

function setRailOpen(open) {
  appState.railOpen = Boolean(open);
  $("directorRail").classList.toggle("is-collapsed", !appState.railOpen);
  $("railToggle").setAttribute("aria-expanded", String(appState.railOpen));
  appState.engine?.markDirty();
}

async function setDataset(mode) {
  if (mode === "archive" && !appState.archiveRefs.length) {
    $("datasetNote").textContent = "Loading archive saves…";
    try {
      const { totalRaw, saves } = await loadArchiveSaves(appState.index, [
        ...appState.localRefs,
        ...appState.seedRefs,
      ]);
      appState.archiveTotalRaw = totalRaw;
      appState.archiveRefs = saves;
    } catch (err) {
      $("datasetNote").textContent = `Could not load archive: ${err.message}`;
      return;
    }
  }
  if (mode === "sample" || appState.dataset === "sample") {
    appState.engine.exitImmersion(false);
    appState.engine.setHovered(null);
    appState.engine.setPinned(null);
    appState.focusKey = null;
    if (appState.briefResult) clearBriefState();
  }
  appState.dataset = mode;
  document.querySelectorAll("#datasetButtons [data-dataset]").forEach((b) => {
    b.classList.toggle("is-active", b.dataset.dataset === mode);
  });
  $("datasetNote").innerHTML =
    mode === "archive"
      ? `Curated + deduped <code>ux-resources.json</code> (${appState.archiveRefs.length} auto-tagged).`
      : mode === "sample"
      ? "Selected previews across the library."
      : `Hand-curated entries from <code>entries/</code>.`;
  refreshGraph(false, true);
  if (!appState.engine.pinnedKey) updatePathHud(null);
  applyFilterHighlight();
  playLayout();
}

/* ---------- Search + Brief Highlighting ---------- */
function applyFilterHighlight() {
  const q = appState.query.toLowerCase();
  const briefSet = appState.briefResult ? appState.briefResult.matchedTechIds : null;

  if (!q && !briefSet) {
    appState.engine.setFilterSet(null);
    $("searchCount").textContent = "";
    return;
  }

  const matched = new Set();
  const saves = currentSaves();
  let countLabel = "";

  if (q) {
    const words = q.split(/\s+/).filter(Boolean);
    let techHits = 0;
    let saveHits = 0;
    for (const f of appState.index.flat) {
      const hay = [
        f.technique.name,
        f.technique.definition,
        f.technique.communicates,
        f.technique.trigger || f.technique.use_when,
        f.technique.avoid_when || f.technique.watch_out,
        f.operation.name,
        f.domain.name,
        f.domain.choose_when,
        f.technique.intensity,
        ...(f.technique.beats || []),
        ...(f.technique.moods || []),
      ]
        .join(" ")
        .toLowerCase();
      if (words.every((w) => hay.includes(w))) {
        matched.add(`tech:${f.technique.id}`);
        matched.add(`dom:${f.domainKey}`);
        matched.add(`op:${f.operation.id}`);
        techHits++;
      }
    }
    for (const s of saves) {
      const hay = [s.title, s.creator, s.notes, s.url, ...(s.tags || [])].join(" ").toLowerCase();
      if (words.every((w) => hay.includes(w))) {
        matched.add(`save:${s.id}`);
        saveHits++;
        for (const tid of s.technique_ids) {
          const f = appState.index.techMap.get(tid);
          if (f) {
            matched.add(`tech:${tid}`);
            matched.add(`dom:${f.domainKey}`);
            matched.add(`op:${f.operation.id}`);
          }
        }
      }
    }
    countLabel = `${techHits}T · ${saveHits}S`;
  } else if (briefSet) {
    for (const tid of briefSet) {
      const f = appState.index.techMap.get(tid);
      if (!f) continue;
      matched.add(`tech:${tid}`);
      matched.add(`dom:${f.domainKey}`);
      matched.add(`op:${f.operation.id}`);
    }
    for (const { ref } of appState.briefResult.matchedSaves) {
      matched.add(`save:${ref.id}`);
    }
    countLabel = `${briefSet.size} paths`;
  }

  $("searchCount").textContent = countLabel;
  appState.engine.setFilterSet(matched);
}

/* ---------- Slide-Over Drawer ---------- */
function openDrawer(tab = "add") {
  $("drawer").hidden = false;
  $("drawerBackdrop").hidden = false;
  document.querySelectorAll(".dtab").forEach((b) => {
    b.classList.toggle("is-active", b.dataset.dtab === tab);
  });
  ["add", "import"].forEach((name) => {
    $(`dpanel-${name}`).hidden = name !== tab;
  });
}

function closeDrawer() {
  $("drawer").hidden = true;
  $("drawerBackdrop").hidden = true;
}

function jumpToNode(key, orbit = false) {
  const n = appState.engine.nodeMap.get(key);
  if (!n) return;
  appState.focusKey = key;
  updatePathHud(n, true);
  if (orbit) {
    appState.engine.exitImmersion(false);
    appState.engine.setPinned(key);
    setView("orbit");
  } else {
    appState.engine.focusNode(key, 1.2);
  }
  updateTelemetry();
}

function movePillHtml(id) {
  const f = appState.index.techMap.get(id);
  if (!f) return "";
  return `<button type="button" class="tag-pill is-op" style="--op-color:${opColor(f.operation.id)}" data-jump="tech:${id}">${esc(f.technique.name)}</button>`;
}

function buildRadarSvg(storyVec, color) {
  const values = storyVec?.values || [0.2, 0.2, 0.2, 0.2, 0.2, 0.2];
  const domIdx = storyVec?.domIdx ?? 0;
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
  return `<svg class="radar-svg" viewBox="0 0 144 144" role="img" aria-label="6D storytelling profile radar chart">
    <polygon points="${ringPoly(0.33)}" fill="none" stroke="var(--line)" stroke-width="0.75"/>
    <polygon points="${ringPoly(0.66)}" fill="none" stroke="var(--line)" stroke-width="0.75"/>
    <polygon points="${ringPoly(1.0)}" fill="none" stroke="var(--line-strong)" stroke-width="0.85"/>
    ${spokes}
    <polygon points="${dataPoly}" fill="color-mix(in srgb, ${color} 20%, transparent)" stroke="${color}" stroke-width="1.5"/>
    ${dots}
    ${labels}
  </svg>`;
}

function buildStoryProfileHtml(storyVec, color) {
  if (!storyVec?.values) return "";
  const domIdx = storyVec.domIdx ?? 0;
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
          <button type="button" class="tag-pill is-op" style="--op-color:${color}" data-jump="dom:${op.id}::${d.id}">${esc(d.name)}</button>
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
          <button type="button" class="tag-pill is-op" style="--op-color:${color}" data-jump="tech:${t.id}">${esc(t.name)}</button>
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
        ${sibling ? `<div class="inspect-section"><h3>Alternative route under ${esc(op.name)}</h3><p><button type="button" class="tag-pill is-op" style="--op-color:${color}" data-jump="dom:${op.id}::${sibling.id}">${esc(sibling.name)}</button> — ${esc(sibling.choose_when || sibling.description)}</p></div>` : ""}`,
      right: `<div class="inspect-section"><h3>Moves on this route (${dom.techniques.length})</h3><div class="route-list">${movesHtml}</div></div>`,
      foot: `Click any move to inspect triggers, pairings, and sequences`,
      color,
    };
  }

  if (node.kind === "technique") {
    const { operation: op, domain: dom, technique: t } = node.data;
    const linked = saves.filter((r) => r.technique_ids.includes(t.id));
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
          <h3>Linked saves (${linked.length})</h3>
          ${linked.length ? `<div class="inspect-tags">${linked.map((r) => `<button type="button" class="tag-pill" data-jump="save:${esc(r.id)}">${esc(r.title)}</button>`).join("")}</div>` : `<p class="muted">No saves mapped to this move yet.</p>`}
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
  const safeImg = previewUrl(ref);
  const dom = domainFromUrl(safeUrl || safeSource);
  const techs = ref.technique_ids.map((id) => movePillHtml(id)).join("");
  const media = safeImg
    ? `<img class="node-full-media" src="${esc(safeImg)}" alt="${esc(ref.title)}">`
    : `<div class="node-full-placeholder" style="--op-color:${color}">${glyphSvg("technique", ref.technique_ids[0] || "", "glyph glyph-lg")}<span class="mono-tag">${esc(dom || ref.medium || "reference")}</span></div>`;

  return {
    eyebrow: `04 Execution · ${esc(ref.origin === "seed" ? "Curated" : ref.origin === "archive" ? "Archive (auto-tagged)" : "Local")}`,
    title: ref.title,
    sub: [ref.creator, dom, ref.medium].filter(Boolean).join(" · "),
    left: `
      ${media}
      ${ref.what_it_is ? `<div class="inspect-section"><h3>What it is</h3><p>${esc(ref.what_it_is)}</p></div>` : ""}
      ${profileHtml}`,
    right: `
      ${ref.why_it_works ? `<div class="inspect-section"><h3>Why it works</h3><p>${esc(ref.why_it_works)}</p></div>` : ""}
      ${ref.when_to_use ? `<div class="inspect-section"><h3>When to reference / avoid</h3><p>${esc(ref.when_to_use)}</p></div>` : ""}
      <div class="inspect-section">
        <h3>Storytelling moves</h3>
        <div class="inspect-tags">${techs}</div>
        ${ref.auto_tagged && ref.matched_keywords.length ? `<p class="rail-note">Matched keywords: ${esc(ref.matched_keywords.join(", "))}</p>` : ""}
      </div>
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

function deleteLocalSave(id) {
  appState.localRefs = appState.localRefs.filter((r) => r.id !== id);
  saveLocalReferences(appState.localRefs);
  appState.engine.exitImmersion(true);
  appState.engine.setPinned(null);
  appState.focusKey = null;
  updatePathHud(null, false);
  refreshGraph(false, false);
  closeDrawer();
}

function clearBriefState() {
  appState.briefResult = null;
  appState.briefMoods.clear();
  $("briefGoal").value = "";
  $("briefBeat").value = "";
  $("briefIntensity").value = "";
  $("briefMoods").querySelectorAll(".mood-chip").forEach((c) => c.setAttribute("aria-pressed", "false"));
  $("briefText").value = "";
  $("briefResults").innerHTML = "";
  $("briefOrbit").hidden = true;
  $("briefClear").hidden = true;
  applyFilterHighlight();
}

/* ---------- Brief Translator ---------- */
function setupBriefTranslator() {
  $("briefGoal").innerHTML =
    `<option value="">Any storytelling intent</option>` +
    appState.index.taxonomy.operations
      .map((op) => `<option value="${op.id}">${esc(op.name)} — ${esc(op.question)}</option>`)
      .join("");
  $("briefBeat").innerHTML =
    `<option value="">Any beat</option>` +
    STORY_BEATS.map((b) => `<option value="${b.id}">${esc(b.label)}</option>`).join("");
  $("briefIntensity").innerHTML =
    `<option value="">Any intensity</option>` +
    INTENSITIES.map((i) => `<option value="${i.id}">${esc(i.label)}</option>`).join("");
  $("briefMoods").innerHTML = MOODS.map(
    (m) => `<button type="button" class="mood-chip" data-mood="${m}" aria-pressed="false">${m}</button>`
  ).join("");
  $("briefMoods").querySelectorAll("[data-mood]").forEach((btn) =>
    btn.addEventListener("click", () => {
      const m = btn.dataset.mood;
      appState.briefMoods.has(m) ? appState.briefMoods.delete(m) : appState.briefMoods.add(m);
      btn.setAttribute("aria-pressed", String(appState.briefMoods.has(m)));
    })
  );

  $("briefToggle").addEventListener("click", () => {
    const pop = $("briefPopover");
    const open = pop.hidden;
    pop.hidden = !open;
    $("briefToggle").setAttribute("aria-expanded", String(open));
  });

  $("briefRun").addEventListener("click", () => {
    const result = scoreBrief(appState.index, currentSaves(), {
      goalId: $("briefGoal").value,
      beat: $("briefBeat").value,
      intensity: $("briefIntensity").value,
      moods: appState.briefMoods,
      briefText: $("briefText").value,
    });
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
      : `<p class="rail-note">No matches yet — pick an intent, story beat, intensity, or keyword.</p>`;
    $("briefResults").querySelectorAll("[data-jump]").forEach((b) =>
      b.addEventListener("click", () => jumpToNode(b.dataset.jump, false))
    );
    appState.engine.setPinned(null);
    updatePathHud(null, false);
    applyFilterHighlight();
    if (appState.view === "matrix") applyCurrentLayout(false, false);
  });

  $("briefOrbit").addEventListener("click", () => {
    const top = appState.briefResult?.top[0];
    if (!top) return;
    $("briefPopover").hidden = true;
    $("briefToggle").setAttribute("aria-expanded", "false");
    jumpToNode(`tech:${top.id}`, true);
  });

  $("briefClear").addEventListener("click", clearBriefState);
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

  $("classifyForm").addEventListener("submit", (e) => {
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
        id: "ref-" + Date.now().toString(36),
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
    appState.localRefs = [ref, ...appState.localRefs];
    saveLocalReferences(appState.localRefs);
    e.target.reset();
    refreshGraph(false, false);
    closeDrawer();
    jumpToNode(`save:${ref.id}`, false);
  });

  $("importFile").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    const status = $("importStatus");
    if (!file) return;
    try {
      const text = await file.text();
      const rawRefs = /\.csv$/i.test(file.name) ? parseCsv(text) : parseImportedJson(JSON.parse(text));
      const valid = rawRefs.filter((r) => r && (r.title || r.url));
      if (!valid.length) {
        status.textContent = "No references found in that file.";
        return;
      }
      appState.pendingImport = valid.slice(0, 60).map((raw) => {
        const ref = normalizeRef(appState.index, raw, "local");
        const suggestions = ref.technique_ids.length
          ? ref.technique_ids.map((id) => ({ id, matched: ["from file"] }))
          : suggestTechniques(appState.index, [ref.title, ref.notes, ref.url].join(" "), 3);
        return { ref, suggestions };
      });
      status.textContent = `Parsed ${appState.pendingImport.length} reference(s)${valid.length > 60 ? " (showing first 60)" : ""}. Review tags below.`;
      renderImportReview();
    } catch (err) {
      status.textContent = `Could not parse ${file.name}: ${err.message}`;
    } finally {
      e.target.value = "";
    }
  });
}

function renderImportReview() {
  const box = $("importReview");
  if (!appState.pendingImport.length) {
    box.innerHTML = "";
    return;
  }
  box.innerHTML =
    `<div class="brief-actions">
       <button type="button" class="rail-btn is-accent" id="acceptImport">Save ticked</button>
       <button type="button" class="rail-btn" id="discardImport">Discard</button>
     </div>` +
    appState.pendingImport
      .map(
        (item, i) => `
      <div class="import-card" data-idx="${i}">
        <h4><label><input type="checkbox" data-inc checked> ${esc(item.ref.title)}</label></h4>
        <div class="inspect-tags">
          ${item.suggestions
            .map(
              (s) =>
                `<label class="tag-pill"><input type="checkbox" data-tid="${s.id}" checked> ${esc(appState.index.techMap.get(s.id)?.technique.name || s.id)}</label>`
            )
            .join("")}
        </div>
      </div>`
      )
      .join("");

  $("discardImport").addEventListener("click", () => {
    appState.pendingImport = [];
    renderImportReview();
  });
  $("acceptImport").addEventListener("click", () => {
    const existing = new Set(currentSaves().map((r) => r.id));
    const added = [];
    box.querySelectorAll("[data-idx]").forEach((card) => {
      if (!card.querySelector("[data-inc]").checked) return;
      const item = appState.pendingImport[Number(card.dataset.idx)];
      const tids = [...card.querySelectorAll("[data-tid]:checked")].map((c) => c.dataset.tid);
      if (!tids.length) tids.push("spatial-index");
      const ref = normalizeRef(appState.index, { ...item.ref, technique_ids: tids }, "local");
      if (!existing.has(ref.id)) {
        added.push(ref);
        existing.add(ref.id);
      }
    });
    appState.localRefs = [...added, ...appState.localRefs];
    saveLocalReferences(appState.localRefs);
    appState.pendingImport = [];
    renderImportReview();
    $("importStatus").textContent = `Saved ${added.length} reference(s) locally.`;
    refreshGraph(false, true);
    if (added.length) closeDrawer();
  });
}

/* ---------- Boot ---------- */
async function init() {
  document.documentElement.dataset.theme = appState.theme;
  setRailOpen(appState.railOpen);
  document.querySelectorAll("#themeButtons [data-theme]").forEach((b) => {
    b.classList.toggle("is-active", b.dataset.theme === appState.theme);
  });

  const { index, seedRefs, localRefs, sampleRefs } = await loadCoreData();
  appState.sampleRefs = sampleRefs;
  if (sampleRefs.length) {
    $("btnSample").hidden = false;
    $("btnSample").textContent = `Visual sample (${sampleRefs.length})`;
    const params = new URLSearchParams(location.search);
    if (params.has("sample")) appState.dataset = "sample";
    if (params.get("view") === "matrix") appState.view = "matrix";
  }
  // Hide a failed preview without displacing the card or its text.
  document.addEventListener("error", event => {
    if (event.target.matches?.(".save-thumb, .hud-thumb, .node-full-media")) event.target.remove();
  }, true);
  appState.index = index;
  appState.seedRefs = seedRefs;
  appState.localRefs = localRefs;

  appState.engine = new GraphEngine(
    {
      stage: $("stage"),
      bgCanvas: $("bg-canvas"),
      edgeCanvas: $("edge-canvas"),
      lensCanvas: $("lens-canvas"),
      nodeLayer: $("node-layer"),
    },
    {
      rightInset: rightInsetPx,
      buildFullHtml: (n) => buildFullHtml(n),
      onHover: (n) => {
        if (n) updatePathHud(n, n.key === appState.engine.pinnedKey);
        else {
          const pin = appState.engine.pinnedKey
            ? appState.engine.nodeMap.get(appState.engine.pinnedKey)
            : null;
          updatePathHud(pin, Boolean(pin));
        }
      },
      onPin: (n) => {
        if (n) {
          appState.focusKey = n.key;
          updatePathHud(n, true);
          if (appState.view === "orbit") applyCurrentLayout(false, true);
        } else {
          appState.focusKey = null;
          updatePathHud(null, false);
        }
        updateTelemetry();
      },
      onImmersionChange: (n) => {
        if (n) {
          $("briefPopover").hidden = true;
          $("briefToggle").setAttribute("aria-expanded", "false");
          appState.focusKey = n.key;
          updatePathHud(n, true);
        }
        updateTelemetry();
      },
      onOrbit: (key) => jumpToNode(key, true),
      onDelete: (id) => deleteLocalSave(id),
      onZoomChange: (z) => {
        const pct = Math.round(z * 100);
        $("zoomSlider").min = String(Math.min(20, pct));
        $("zoomSlider").value = String(Math.min(360, pct));
        $("zoomVal").textContent = `${pct}%`;
        $("zoomReadout").textContent = `${pct}%`;
      },
    }
  );
  appState.engine.setTheme(appState.theme);
  window.matchMedia("(max-width: 780px)").addEventListener("change", () => {
    if (appState.dataset === "sample") requestAnimationFrame(() => applyCurrentLayout(false, true));
  });
  if (appState.dataset === "sample") {
    $("btnSample").classList.add("is-active");
    $("btnCurated").classList.remove("is-active");
    $("datasetNote").textContent = "Selected previews across the library.";
  }
  document.querySelectorAll("[data-view]").forEach(b => b.classList.toggle("is-active", b.dataset.view === appState.view));
  refreshGraph(true, true);
  updatePathHud(null, false);
  setupBriefTranslator();
  setupAddAndImport();

  // HUD action buttons (Inspect expands continuously into full-page view)
  $("hudInspectBtn").addEventListener("click", () => {
    if (appState.activeNode) {
      $("briefPopover").hidden = true;
      $("briefToggle").setAttribute("aria-expanded", "false");
      appState.engine.expandNode(appState.activeNode.key);
    }
  });
  $("hudOrbitBtn").addEventListener("click", () => {
    if (appState.activeNode) jumpToNode(appState.activeNode.key, true);
  });
  $("hudClearBtn").addEventListener("click", () => {
    appState.engine.exitImmersion(true);
    appState.engine.setHovered(null);
    appState.engine.setPinned(null);
    appState.focusKey = null;
    updatePathHud(null, false);
    updateTelemetry();
  });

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

  // Rail controls
  $("railToggle").addEventListener("click", () => setRailOpen(!appState.railOpen));
  document.querySelectorAll("#viewButtons [data-view]").forEach((b) =>
    b.addEventListener("click", () => setView(b.dataset.view))
  );
  document.querySelectorAll("#sortButtons [data-sort]").forEach((b) =>
    b.addEventListener("click", () => {
      appState.sortMode = b.dataset.sort;
      document.querySelectorAll("#sortButtons [data-sort]").forEach((x) =>
        x.classList.toggle("is-active", x.dataset.sort === appState.sortMode)
      );
      applyCurrentLayout(false, false);
    })
  );
  document.querySelectorAll("#datasetButtons [data-dataset]").forEach((b) =>
    b.addEventListener("click", () => setDataset(b.dataset.dataset))
  );
  document.querySelectorAll("#themeButtons [data-theme]").forEach((b) =>
    b.addEventListener("click", () => setTheme(b.dataset.theme))
  );
  document.querySelectorAll("#soundButtons [data-sound]").forEach((b) =>
    b.addEventListener("click", () => {
      const on = b.dataset.sound === "on";
      setSoundEnabled(on);
      document.querySelectorAll("#soundButtons [data-sound]").forEach((x) =>
        x.classList.toggle("is-active", (x.dataset.sound === "on") === on)
      );
    })
  );

  // Optics sliders
  $("zoomSlider").addEventListener("input", (e) => {
    appState.engine.setZoom(Number(e.target.value) / 100);
  });
  $("lensSlider").addEventListener("input", (e) => {
    const val = Number(e.target.value);
    $("lensVal").textContent = val === 0 ? "Off" : `${val}px`;
    appState.engine.setLensRadius(val);
  });
  $("speedSlider").addEventListener("input", (e) => {
    const val = Number(e.target.value);
    $("speedVal").textContent = val >= 22 ? "Snappy" : val >= 14 ? "Crisp" : "Soft";
    appState.engine.setResponseSpeed(val);
  });
  $("fitBtn").addEventListener("click", () => appState.engine.fitToView(56, rightInsetPx(), false));
  $("resetBtn").addEventListener("click", () => {
    appState.query = "";
    $("searchInput").value = "";
    $("clearSearch").hidden = true;
    appState.sortMode = "taxonomy";
    document.querySelectorAll("#sortButtons [data-sort]").forEach((x) =>
      x.classList.toggle("is-active", x.dataset.sort === "taxonomy")
    );
    clearBriefState();
    appState.engine.exitImmersion(false);
    appState.engine.setHovered(null);
    appState.engine.setPinned(null);
    appState.focusKey = null;
    updatePathHud(null, false);
    setView("radial");
  });

  // Library drawer
  $("addDrawerBtn").addEventListener("click", () => openDrawer("add"));
  $("exportBtn").addEventListener("click", () => exportReferencesJson(appState.index, currentSaves()));
  $("drawerClose").addEventListener("click", closeDrawer);
  $("drawerBackdrop").addEventListener("click", closeDrawer);
  document.querySelectorAll(".dtab").forEach((b) =>
    b.addEventListener("click", () => openDrawer(b.dataset.dtab))
  );

  // Keyboard shortcuts
  window.addEventListener("keydown", (e) => {
    const typing = /INPUT|TEXTAREA|SELECT/.test(e.target.tagName);
    if (e.key === "Escape") {
      if (appState.engine?.immersionKey) {
        appState.engine.exitImmersion(true);
      } else if (!$("drawer").hidden) {
        closeDrawer();
      } else if (!$("briefPopover").hidden) {
        $("briefPopover").hidden = true;
        $("briefToggle").setAttribute("aria-expanded", "false");
      } else {
        appState.engine.setHovered(null);
        appState.engine.setPinned(null);
        appState.focusKey = null;
        updatePathHud(null, false);
        updateTelemetry();
      }
      return;
    }
    if (typing) return;
    const k = e.key.toLowerCase();
    if (k === "v") setView(VIEW_ORDER[(VIEW_ORDER.indexOf(appState.view) + 1) % VIEW_ORDER.length]);
    else if (k === "1") setView("radial");
    else if (k === "2") setView("flow");
    else if (k === "3") setView("orbit");
    else if (k === "4") setView("matrix");
    else if (k === "t") setTheme(appState.theme === "obsidian" ? "paper" : "obsidian");
    else if (k === "d") setDataset(appState.dataset === "curated" ? "archive" : "curated");
    else if (k === "h") setRailOpen(!appState.railOpen);
    else if (k === "r") $("resetBtn").click();
    else if (k === "f") {
      e.preventDefault();
      $("searchInput").focus();
    } else if (k === "m") {
      const next = !isSoundEnabled();
      setSoundEnabled(next);
      document.querySelectorAll("#soundButtons [data-sound]").forEach((x) =>
        x.classList.toggle("is-active", (x.dataset.sound === "on") === next)
      );
    }
  });
}

init().catch((err) => {
  $("teleStats").textContent = `Load error: ${err.message}`;
  console.error(err);
});
