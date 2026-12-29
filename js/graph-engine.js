/**
 * Hybrid Canvas 2D + Promoted DOM @container Graph Engine.
 * Coordinates graph state, dt-based physics/immersion, pointer/keyboard input,
 * LRU-bounded DOM card promotion (<=24 visible, <=40 cached), and delegates
 * all Canvas 2D drawing to js/canvas-renderer.js.
 */

import {
  buildPalette,
  clamp,
  clamp01,
  drawBackground,
  drawEdgesAndCanvasNodes,
  drawHoverPreview,
  drawSelectionBrackets,
  smoothstep,
} from "./canvas-renderer.js";
import {
  canCategoryTakeZoom,
  clearCategoryHighlight,
  createCategoryHighlightState,
  isCategoryNode,
  resolveHighlightOverlay,
  sanitizeCategoryHighlight,
  setCategoryHover,
  shouldCategoryYieldProximity,
  toggleCategoryHighlight,
} from "./category-highlight.js";
import { OP_COLORS, STORY_AXES, domainFromUrl, isKeyEligible, opColor } from "./data.js";
import { previewUrl } from "./previews.js";
import { glyphSvg } from "./glyphs.js";
import { playHover, playPin } from "./sound.js";

const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])
  );

const MAX_PROMOTED_DOM = 24;
const DOM_CACHE_LIMIT = 40;
export const IMM_ON_ZOOM = 1.45;
export const IMM_OFF_ZOOM = 1.32;
export const DETAIL_RELEASE_ZOOM = 2.22;
export const PREVIEW_ZOOM = 2;
const DETAIL_OPEN_ZOOM = 2.55;
const DETAIL_SNAP_SEC = 0.22;
const WHEEL_HOLD_MS = 220;
const WHEEL_RELEASE_DIST = 28;
const CONTENDER_MARGIN = 0.14;
const HIT_PAD = 3;
const RESPONSE_SPEED = 16;

const MID_CARD_SIZE = {
  technique: { w: 268, h: 196 },
  save: { w: 292, h: 268 },
  operation: { w: 242, h: 156 },
  domain: { w: 238, h: 152 },
};

function basisPanelHtml(storyVec) {
  if (!storyVec || !Array.isArray(storyVec.values)) return "";
  const domAxis = STORY_AXES[storyVec.domIdx] || STORY_AXES[0];
  const domVal = storyVec.values[storyVec.domIdx] ?? 0;
  const cols = storyVec.values
    .map((val, idx) => {
      const axis = STORY_AXES[idx];
      const isDom = idx === storyVec.domIdx;
      return `
        <div class="b-col${isDom ? " is-dom" : ""}">
          <div class="b-track"><i style="width:${Math.round(val * 100)}%"></i></div>
          <div class="b-lbl"><span>${axis.code}</span><span>${val.toFixed(1)}</span></div>
        </div>`;
    })
    .join("");
  return `
    <div class="basis-panel">
      <div class="basis-head">
        <span>6D STORY PROFILE</span>
        <span>${domAxis.code} ${domVal.toFixed(2)}</span>
      </div>
      <div class="basis-bars">${cols}</div>
    </div>`;
}

export class GraphEngine {
  constructor(els, callbacks = {}) {
    this.stage = els.stage;
    this.toolbar = els.toolbar;
    this.bgCanvas = els.bgCanvas;
    this.edgeCanvas = els.edgeCanvas;
    this.lensCanvas = els.lensCanvas;
    this.reticle = els.reticle;
    this.nodeLayer = els.nodeLayer;
    this.bgCtx = this.bgCanvas.getContext("2d");
    this.edgeCtx = this.edgeCanvas.getContext("2d");
    this.lensCtx = this.lensCanvas.getContext("2d");
    this.cb = callbacks;

    this.nodes = [];
    this.renderNodes = this.nodes;
    this.nodeMap = new Map();
    this.edges = [];
    this.edgesByOp = new Map();
    this.adj = new Map();
    this.domCards = new Map(); // LRU map: nodeKey -> cached card record
    this.thumbCache = new Map(); // url -> HTMLImageElement
    this.saveCounts = new Map();
    this.meta = { view: "radial" };

    this.cam = { x: 0, y: 0, zoom: 0.72, tx: 0, ty: 0, tz: 0.72, baseScale: 0.72 };
    this.lens = { active: false, sx: 0, sy: 0, tx: 0, ty: 0, strength: 0, targetStrength: 0, radius: 148 };

    this.hoveredKey = null;
    this.pinnedKey = null;
    this.categoryState = createCategoryHighlightState();
    this.highlightOverlay = null;
    this.immersionKey = null;
    this.detailLocked = false;
    this.detailEase = 0;
    this.detailCuePlayedFor = null;
    this.savedBrowseView = null;
    this.wheelTargetKey = null;
    this.wheelTargetUntil = 0;
    this.wheelTargetAnchor = { x: 0, y: 0 };
    this.lastEffectiveKey = null;
    this.fullBlend = 0;
    this.filterSet = null;
    this.activeNodes = new Set();
    this.activeEdges = new Set();
    this.promotedSet = new Set();

    this.draggingCam = false;
    this.pressedNode = null;
    this.dragMoved = false;
    this.lastPointer = { x: 0, y: 0 };
    this.spaceDown = false;

    this.vw = 1280;
    this.vh = 800;
    this.rect = { left: 0, top: 0, width: 1280, height: 800 };
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.dirtyBg = true;
    this.dirtyEdges = true;
    this.dirtyNodes = true;
    this.dirtyLens = true;
    this.needsStep = true;
    this.lastMs = 0;
    this.rafId = 0;

    this.refreshPalette();
    this.resize();
    this.bindEvents();
    this.startLoop();
  }

  refreshPalette() {
    const root = document.documentElement;
    const styles = getComputedStyle(root);
    this.palette = buildPalette(OP_COLORS, {
      ink: styles.getPropertyValue("--ink").trim(),
      nodeBg: styles.getPropertyValue("--node-bg").trim(),
      label: styles.getPropertyValue("--graph-label").trim(),
    });
    for (const [id, hex] of Object.entries(OP_COLORS)) root.style.setProperty(`--op-${id}`, hex);
    this.markDirty(true);
  }

  markDirty(all = true) {
    this.needsStep = true;
    this.dirtyEdges = true;
    this.dirtyNodes = true;
    this.dirtyLens = true;
    if (all) this.dirtyBg = true;
  }

  now() {
    return typeof performance !== "undefined" ? performance.now() : Date.now();
  }

  prefersReducedMotion() {
    return Boolean(
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches
    );
  }

  captureBrowseView(anchor, triggerEl = null) {
    if (this.savedBrowseView) return;
    const activeEl = typeof document !== "undefined" && document.activeElement instanceof Element
      ? document.activeElement
      : null;
    this.savedBrowseView = {
      x: this.cam.tx,
      y: this.cam.ty,
      zoom: this.cam.tz,
      anchorX: anchor.sx,
      anchorY: anchor.sy,
      triggerEl: triggerEl || activeEl,
    };
  }

  isTargetEligible(node) {
    if (!node || node.layoutHidden || node.alpha < 0.12) return false;
    if (!isKeyEligible(this.filterSet, node.key)) return false;
    if (this.cb.isNodeEligible && !this.cb.isNodeEligible(node)) return false;
    return true;
  }

  isDetailLocked() {
    return Boolean(this.detailLocked && this.immersionKey && this.nodeMap.has(this.immersionKey));
  }

  isWheelHoldActive(now = this.now()) {
    return Boolean(this.wheelTargetKey && now < this.wheelTargetUntil && this.nodeMap.has(this.wheelTargetKey));
  }

  clearWheelHold() {
    this.wheelTargetKey = null;
    this.wheelTargetUntil = 0;
  }

  resolveBrowsingTargetKey() {
    const held = this.isWheelHoldActive() ? this.nodeMap.get(this.wheelTargetKey) : null;
    if (this.isTargetEligible(held)) return held.key;
    const hovered = this.hoveredKey ? this.nodeMap.get(this.hoveredKey) : null;
    if (this.isTargetEligible(hovered)) return hovered.key;
    const pinned = this.pinnedKey ? this.nodeMap.get(this.pinnedKey) : null;
    if (this.isTargetEligible(pinned) && pinned.kind === "save") return pinned.key;
    return null;
  }

  getEffectiveTargetKey() {
    if (this.isDetailLocked()) {
      const imm = this.nodeMap.get(this.immersionKey);
      if (this.isTargetEligible(imm)) return imm.key;
    }
    const browsing = this.resolveBrowsingTargetKey();
    if (browsing) return browsing;
    const imm = this.immersionKey ? this.nodeMap.get(this.immersionKey) : null;
    if (this.isTargetEligible(imm)) return imm.key;
    return null;
  }

  getEffectiveTarget() {
    const key = this.getEffectiveTargetKey();
    return key ? this.nodeMap.get(key) || null : null;
  }

  clearStaleTargets(isValidKey) {
    let changed = false;
    if (this.wheelTargetKey && !isValidKey(this.wheelTargetKey)) {
      this.clearWheelHold();
      changed = true;
    }
    if (this.hoveredKey && !isValidKey(this.hoveredKey)) {
      this.hoveredKey = null;
      changed = true;
    }
    if (this.immersionKey && !isValidKey(this.immersionKey)) {
      this.immersionKey = null;
      this.detailLocked = false;
      this.detailEase = 0;
      this.detailCuePlayedFor = null;
      this.savedBrowseView = null;
      this.fullBlend = 0;
      this.cb.onImmersionChange?.(null);
      changed = true;
    }
    return changed;
  }

  clearTransientTargets() {
    this.clearWheelHold();
    this.hoveredKey = null;
    this.categoryState = setCategoryHover(this.categoryState, null, this.nodeMap, this.filterSet);
    if (!this.isDetailLocked() && this.immersionKey) {
      this.immersionKey = null;
      this.detailEase = 0;
      this.detailCuePlayedFor = null;
      this.savedBrowseView = null;
      this.fullBlend = 0;
      this.cb.onImmersionChange?.(null);
    }
  }

  syncImmersionTarget() {
    const base = Math.max(0.01, this.cam.baseScale);
    const relZoom = this.cam.zoom / base;
    const targetRelZoom = this.cam.tz / base;
    const minRelZoom = Math.min(relZoom, targetRelZoom);

    if (this.detailLocked) {
      const imm = this.immersionKey ? this.nodeMap.get(this.immersionKey) : null;
      if (!this.isTargetEligible(imm)) {
        this.detailLocked = false;
        this.detailEase = 0;
        this.detailCuePlayedFor = null;
        this.savedBrowseView = null;
        this.immersionKey = null;
        this.cb.onImmersionChange?.(null);
      } else if (targetRelZoom < DETAIL_RELEASE_ZOOM) {
        this.detailLocked = false;
        this.savedBrowseView = null;
        this.clearWheelHold();
        this.detailEase = 0;
        this.detailCuePlayedFor = null;
      }
    }

    if (this.detailLocked) return false;

    if (minRelZoom < IMM_OFF_ZOOM) {
      if (this.immersionKey) {
        this.immersionKey = null;
        this.detailEase = 0;
        this.detailCuePlayedFor = null;
        this.savedBrowseView = null;
        this.cb.onImmersionChange?.(null);
        return true;
      }
      return false;
    }

    if (relZoom >= IMM_ON_ZOOM || targetRelZoom >= IMM_ON_ZOOM) {
      const candidateKey = this.resolveBrowsingTargetKey();
      const candidate = candidateKey ? this.nodeMap.get(candidateKey) : null;
      const nextKey = canCategoryTakeZoom(candidate, { filterSet: this.filterSet }) ? candidateKey : null;
      if (nextKey === this.immersionKey) return false;
      this.detailEase = 0;
      this.immersionKey = nextKey;
      this.cb.onImmersionChange?.(nextKey ? candidate : null);
      return true;
    }
    return false;
  }

  setFilterSet(keysSet) {
    this.filterSet = keysSet ?? null;
    this.filterVersion = (this.filterVersion || 0) + 1;
    for (const card of this.domCards.values()) card.fullBuiltFor = "";
    const eligible = (k) => this.nodeMap.has(k) && isKeyEligible(this.filterSet, k) && (!this.cb.isNodeEligible || this.cb.isNodeEligible(this.nodeMap.get(k)));
    if (this.filterSet) {
      this.clearStaleTargets(eligible);
      if (this.pinnedKey && !eligible(this.pinnedKey)) {
        this.pinnedKey = null;
        this.cb.onPin?.(null);
      }
      if (this.pressedNode && !eligible(this.pressedNode.key)) {
        this.pressedNode = null;
      }
    }
    this.categoryState = sanitizeCategoryHighlight(this.categoryState, this.nodeMap, this.filterSet);
    this.updateHighlightClasses();
    this.markDirty(true);
  }

  selectCategory(key) {
    if (!isCategoryNode(this.nodeMap.get(key)) || !isKeyEligible(this.filterSet, key)) return;
    this.categoryState = toggleCategoryHighlight(createCategoryHighlightState(), key, this.nodeMap, this.filterSet).state;
    this.updateHighlightClasses();
    this.cb.onCategoryHighlight?.(this.nodeMap.get(key));
    this.markDirty(true);
  }

  clearCategorySelection() {
    if (!this.categoryState.selectedKey && !this.categoryState.hoveredKey) return false;
    this.categoryState = clearCategoryHighlight(this.categoryState);
    this.updateHighlightClasses();
    this.cb.onCategoryHighlight?.(null);
    this.markDirty(true);
    return true;
  }

  setPinned(key) {
    if (key && !isKeyEligible(this.filterSet, key)) return;
    if (key && this.cb.isNodeEligible && !this.cb.isNodeEligible(this.nodeMap.get(key))) return;
    this.pinnedKey = key || null;
    this.syncImmersionTarget();
    this.updateHighlightClasses();
    this.markDirty(true);
  }

  expandNode(key, options = {}) {
    const n = this.nodeMap.get(key);
    if (!this.isTargetEligible(n) || !canCategoryTakeZoom(n, { explicit: true, filterSet: this.filterSet })) return;
    this.captureBrowseView(n, options.triggerEl);
    this.clearWheelHold();
    const prevImm = this.immersionKey;
    this.hoveredKey = key;
    if (!isCategoryNode(n)) this.pinnedKey = key;
    this.immersionKey = key;
    this.detailLocked = true;
    this.cam.tx = n.tx;
    this.cam.ty = n.ty;
    this.cam.tz = this.cam.baseScale * DETAIL_OPEN_ZOOM;
    if (this.prefersReducedMotion()) {
      this.cam.x = this.cam.tx;
      this.cam.y = this.cam.ty;
      this.cam.zoom = this.cam.tz;
      this.detailEase = 1;
      this.fullBlend = 1;
    }
    if (prevImm !== key) this.cb.onImmersionChange?.(n);
    this.updateHighlightClasses();
    this.markDirty(true);
  }

  exitImmersion(restoreZoom = true, options = {}) {
    if (!this.immersionKey) return false;
    const prevKey = this.immersionKey;
    const saved = this.savedBrowseView;
    const restoreSavedView = options.restoreSavedView ?? restoreZoom;
    const restoreFocus = options.restoreFocus ?? restoreZoom;
    this.savedBrowseView = null;
    this.clearWheelHold();
    this.detailLocked = false;
    this.detailEase = 0;
    this.detailCuePlayedFor = null;
    this.immersionKey = null;
    if (isCategoryNode(this.nodeMap.get(prevKey))) this.hoveredKey = null;
    if (restoreSavedView && saved) {
      this.cam.tx = saved.x;
      this.cam.ty = saved.y;
      this.cam.tz = saved.zoom;
    } else if (restoreZoom) {
      const n = this.nodeMap.get(prevKey);
      this.cam.tz = Math.min(this.cam.baseScale * 1.12, this.cam.tz);
      if (n) {
        this.cam.tx = n.tx;
        this.cam.ty = n.ty;
      }
    }
    if (this.prefersReducedMotion()) {
      this.cam.x = this.cam.tx;
      this.cam.y = this.cam.ty;
      this.cam.zoom = this.cam.tz;
      this.fullBlend = 0;
    }
    this.cb.onImmersionChange?.(null);
    if (restoreFocus) {
      const body = typeof document !== "undefined" ? document.body : null;
      const target =
        saved?.triggerEl && saved.triggerEl !== body && saved.triggerEl.isConnected !== false && typeof saved.triggerEl.focus === "function"
          ? saved.triggerEl
          : this.stage;
      target?.focus?.({ preventScroll: true });
      // The category trigger stays hidden until the promoted card has demoted.
      if (target !== this.stage && typeof requestAnimationFrame === "function") {
        requestAnimationFrame(() => {
          if (!this.isDetailLocked() && target?.isConnected) target.focus({ preventScroll: true });
        });
      }
    }
    this.updateHighlightClasses();
    this.markDirty(true);
    return true;
  }

  focusNode(key, minZoomRatio = 1.22) {
    const n = this.nodeMap.get(key);
    if (!n || !isKeyEligible(this.filterSet, key)) return;
    if (this.cb.isNodeEligible && !this.cb.isNodeEligible(n)) return;
    this.pinnedKey = key;
    this.cam.tx = n.tx;
    this.cam.ty = n.ty;
    this.cam.tz = Math.max(this.cam.tz, this.cam.baseScale * minZoomRatio);
    this.updateHighlightClasses();
    this.markDirty(true);
  }

  preloadThumb(url) {
    if (!url || this.thumbCache.has(url) || this.cb.isPreviewUnavailable?.(url)) return;
    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      this.dirtyEdges = true;
      this.markDirty(false);
    };
    img.onerror = () => {
      this.thumbCache.set(url, null);
      this.cb.onPreviewError?.(url);
    };
    img.src = url;
    this.thumbCache.set(url, img);
  }

  setGraph(nodes, edges, saveCounts = new Map()) {
    this.saveCounts = saveCounts;
    const prevPos = new Map();
    for (const n of this.nodes) {
      prevPos.set(n.key, { x: n.x, y: n.y, w: n.w, h: n.h, alpha: n.alpha, sx: n.sx, sy: n.sy, att: n.att });
    }

    const urls = new Set(nodes.filter(n => n.kind === "save").map(n => previewUrl(n.data, "small")));
    for (const url of this.thumbCache.keys()) if (!urls.has(url)) this.thumbCache.delete(url);

    const nextKeys = new Set(nodes.map((n) => n.key));
    for (const [key, card] of this.domCards.entries()) {
      if (!nextKeys.has(key)) {
        card.el.remove();
        this.domCards.delete(key);
      }
    }

    this.nodes = nodes.map((raw) => {
      const prev = prevPos.get(raw.key);
      return {
        ...raw,
        x: prev ? prev.x : 0,
        y: prev ? prev.y : 0,
        w: prev ? prev.w : 90,
        h: prev ? prev.h : 28,
        alpha: prev ? prev.alpha : 0,
        tx: prev ? prev.x : 0,
        ty: prev ? prev.y : 0,
        tw: prev ? prev.w : 90,
        th: prev ? prev.h : 28,
        talpha: 1,
        sx: prev ? prev.sx : this.vw * 0.5,
        sy: prev ? prev.sy : this.vh * 0.5,
        bsx: this.vw * 0.5,
        bsy: this.vh * 0.5,
        curW: prev ? prev.w * this.cam.zoom : 90,
        curH: prev ? prev.h * this.cam.zoom : 28,
        att: prev ? prev.att : 0,
        inited: Boolean(prev),
        micro: false,
      };
    });

    this.renderNodes = this.nodes;
    this.nodeMap = new Map(this.nodes.map((n) => [n.key, n]));
    this.edges = edges;

    this.edgesByOp = new Map();
    this.adj = new Map();
    const ensureAdj = (k) => {
      let entry = this.adj.get(k);
      if (!entry) {
        entry = { out: [], in: [] };
        this.adj.set(k, entry);
      }
      return entry;
    };
    for (const e of edges) {
      let bucket = this.edgesByOp.get(e.opId);
      if (!bucket) {
        bucket = [];
        this.edgesByOp.set(e.opId, bucket);
      }
      bucket.push(e);
      ensureAdj(e.from).out.push(e);
      ensureAdj(e.to).in.push(e);
    }

    for (const [key, card] of this.domCards.entries()) {
      const n = this.nodeMap.get(key);
      if (n) {
        card.node = n;
        if (n.kind === "technique") {
          const count = this.saveCounts.get(n.id) || 0;
          const badge = card.el.querySelector(".node-badge");
          if (badge) {
            badge.textContent = count ? String(count) : "";
            badge.hidden = !count;
          }
        }
        card.fullBuiltFor = "";
        card.el.style.setProperty("--op-color", opColor(n.opId));
      }
    }

    if (this.pinnedKey && !this.nodeMap.has(this.pinnedKey)) this.pinnedKey = null;
    this.clearStaleTargets((k) => this.nodeMap.has(k));
    this.categoryState = sanitizeCategoryHighlight(this.categoryState, this.nodeMap, this.filterSet);

    this.updateHighlightClasses();
    this.markDirty(true);
  }

  applyLayout(layoutResult, immediate = false) {
    const prevView = this.meta?.view;
    this.meta = layoutResult.meta || { view: "radial" };
    if (prevView !== this.meta.view || immediate) {
      this.clearTransientTargets();
    } else {
      this.clearWheelHold();
    }
    for (const n of this.nodes) {
      const t = layoutResult.targets.get(n.key);
      const wasHidden = n.layoutHidden;
      n.layoutHidden = !t || Boolean(t.hidden);
      if (n.layoutHidden) continue;
      n.tier = t.tier;
      n.tx = t.x;
      n.ty = t.y;
      n.tw = t.w;
      n.th = t.h;
      n.talpha = t.alpha ?? 1;
      n.micro = Boolean(t.micro);
      const card = this.domCards.get(n.key);
      if (card) card.el.classList.toggle("is-micro", n.micro);
      if (immediate || (wasHidden && this.meta.storyRows)) {
        n.x = n.tx;
        n.y = n.ty;
        n.w = n.tw;
        n.h = n.th;
        n.alpha = n.talpha;
        n.inited = false;
      }
    }
    // Repeated cells share the source record, eligibility and pin. Only the
    // occurrence under the pointer needs the interactive DOM card.
    this.renderNodes = this.nodes;
    if (this.meta.copies) {
      const copies = this.meta.copies.map(({ key, x, y, w, h }) => ({
        ...this.nodeMap.get(key), copy: true, x, y, w, h, tx: x, ty: y, tw: w, th: h,
        att: 0, inited: false,
      }));
      this.renderNodes = this.nodes.concat(copies);
    }
    this.updateHighlightClasses();
    this.markDirty(true);
  }

  get orbitCenter() {
    return this.meta.reference ? this.nodeMap.get(this.meta.focusKey) : null;
  }

  get fixedSlots() {
    return this.meta.view === "flow" || this.meta.view === "orbit" || this.meta.view === "matrix";
  }

  get slotGutter() {
    return this.meta.view === "flow" ? 10 : 4;
  }

  fitToView(padding = 64, immediate = false, orbitZoom = null) {
    if (!this.nodes.length) return;
    let widestSave = 0;
    let minX = Infinity,
      maxX = -Infinity,
      minY = Infinity,
      maxY = -Infinity;
    for (const n of this.renderNodes) {
      if (n.layoutHidden) continue;
      if (n.kind === "save" && n !== this.orbitCenter) widestSave = Math.max(widestSave, n.tw);
      minX = Math.min(minX, n.tx - n.tw / 2);
      maxX = Math.max(maxX, n.tx + n.tw / 2);
      minY = Math.min(minY, n.ty - n.th / 2);
      maxY = Math.max(maxY, n.ty + n.th / 2);
    }
    if (!Number.isFinite(minX)) return;
    const bounds = this.meta.tableBounds;
    if (bounds) {
      minX = Math.min(minX, bounds.left);
      maxX = Math.max(maxX, bounds.right);
      minY = Math.min(minY, bounds.top);
    }
    const bw = Math.max(200, maxX - minX);
    const bh = Math.max(200, maxY - minY);
    const topInset = 16;
    const narrowOverview = (this.meta.imagesOnly || this.meta.view === "matrix") && this.vw <= 780;
    const bottomInset = this.toolbarInset;
    if (narrowOverview) padding = 8;
    const availW = Math.max(260, this.vw - 32 - padding * 2);
    const availH = Math.max(100, this.vh - topInset - bottomInset - padding);
    const fit = clamp(Math.min(availW / bw, availH / bh), 0.01, 1.15);
    // Start close enough to read the six 124 × 34 intent labels. Keep
    // the full extent reachable even when the image rings grow very large.
    const radial = this.meta.view === "radial" && this.meta.imagesOnly;
    const intentZoom = narrowOverview ? 0.42 : 0.54;
    const table = this.meta.storyRows || this.meta.byColor;
    const tableScale = Math.min(1, Math.max(this.meta.byColor ? 0.32 : 0.48, (this.vw - 48) / bw));
    // Frame the Flow columns from the top and the closest Orbit rings
    // from the center. The longest column and outer ring only set the minimum.
    const flow = this.meta.view === "flow";
    const orbit = this.meta.view === "orbit";
    let z = fit;
    if (radial || orbit) z = Math.max(fit, Math.min(intentZoom, availH / 340));
    if (table) z = Math.max(fit, tableScale);
    if (flow) z = Math.max(fit, clamp((this.vw - 48) / bw, 0.46, 0.95));
    this.cam.minZoom = Math.min(0.2, fit * 0.9, z * 0.72);
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const offsetScreenY = (topInset - bottomInset) / 2;
    this.cam.baseScale = z;
    this.cam.overview = { x: cx, y: cy - offsetScreenY / this.cam.minZoom };
    // The largest slot (including its hover gutter) should fit on a phone.
    this.cam.slotLimit = Math.min(orbit ? 2.5 : 5.6, (this.vw - 32) / (widestSave + this.slotGutter));
    if (orbit && orbitZoom != null) z = clamp(orbitZoom, this.cam.minZoom, this.cam.slotLimit);
    this.cam.tx = orbit ? 0 : cx;
    this.cam.ty = (orbit ? 0 : cy) - offsetScreenY / z;
    if (table || flow) {
      if (bw * z > availW) this.cam.tx = minX + (this.vw / 2 - 24) / z;
      if (bh * z > availH) this.cam.ty = minY + (this.vh / 2 - 68) / z;
    }
    this.cam.tz = z;
    if (immediate) {
      this.cam.x = this.cam.tx;
      this.cam.y = this.cam.ty;
      this.cam.zoom = this.cam.tz;
    }
    this.markDirty(true);
  }

  setZoom(nextZoom, screenX = this.vw / 2, screenY = this.vh / 2) {
    const base = Math.max(0.01, this.cam.baseScale);
    const locked = this.isDetailLocked();
    // Wheel, trackpad and touch share a hard stop. Only expandNode opens details.
    // Fixed slots grow with the camera. Allow inspection even in a long
    // column, independently of the scale that framed the opening view.
    const previewLimit = this.fixedSlots && this.cam.slotLimit || base * PREVIEW_ZOOM;
    const limit = locked ? base * DETAIL_OPEN_ZOOM : previewLimit;
    let z = clamp(nextZoom, this.cam.minZoom ?? Math.min(0.2, base * 0.72), limit);
    if (locked) {
      // Extra inward wheel ticks must never accumulate behind the full image.
      if (nextZoom >= this.cam.tz) return;
      if (z < base * DETAIL_RELEASE_ZOOM && this.savedBrowseView) {
        if (this.fixedSlots) {
          this.exitImmersion(true);
          return;
        }
        const saved = this.savedBrowseView;
        this.cam.tx = saved.x;
        this.cam.ty = saved.y;
        this.cam.tz = saved.zoom;
        screenX = saved.anchorX;
        screenY = saved.anchorY;
        if (isCategoryNode(this.nodeMap.get(this.immersionKey))) this.hoveredKey = null;
        if (z < base * IMM_OFF_ZOOM) {
          const subject = this.nodeMap.get(this.immersionKey);
          this.cam.tx = subject.tx;
          this.cam.ty = subject.ty;
          screenX = this.vw / 2;
          screenY = this.vh / 2;
        }
        // Keep easing the image back while making the field interactive now.
        this.detailLocked = false;
        this.savedBrowseView = null;
        this.clearWheelHold();
        this.detailCuePlayedFor = null;
      }
    }
    if (!this.isDetailLocked()) z = Math.min(z, previewLimit);
    // Zoom about the pointer in the field. Only the foreground card travels
    // to stage center, so reversing never pans the neighborhood away.
    const delta = 1 / this.cam.tz - 1 / z;
    this.cam.tx += (screenX - this.vw / 2) * delta;
    this.cam.ty += (screenY - this.vh / 2) * delta;
    // Ease back to the whole collection on the last stretch of zoom-out.
    // Otherwise the bottom of a long Flow stays below the toolbar.
    if (this.fixedSlots && z < this.cam.tz && this.cam.overview) {
      const span = Math.min(this.cam.tz - this.cam.minZoom, this.cam.minZoom * 0.5);
      const pull = clamp01(1 - (z - this.cam.minZoom) / span);
      this.cam.tx += (this.cam.overview.x - this.cam.tx) * pull;
      this.cam.ty += (this.cam.overview.y - this.cam.ty) * pull;
    }
    this.cam.tz = z;
    this.syncImmersionTarget();
    this.updateHighlightClasses();
    this.markDirty(true);
  }

  getActiveChain(focusKey) {
    const activeNodes = new Set();
    const activeEdges = new Set();
    if (!focusKey || !this.nodeMap.has(focusKey) || !isKeyEligible(this.filterSet, focusKey)) {
      return { activeNodes, activeEdges };
    }
    activeNodes.add(focusKey);

    const walk = (k, dir) => {
      const a = this.adj.get(k);
      if (!a) return;
      for (const e of a[dir]) {
        if (activeEdges.has(e)) continue;
        const next = dir === "out" ? e.to : e.from;
        if (!isKeyEligible(this.filterSet, next)) continue;
        activeEdges.add(e);
        activeNodes.add(next);
        walk(next, dir);
      }
    };
    walk(focusKey, "in");
    walk(focusKey, "out");
    return { activeNodes, activeEdges };
  }

  updateHighlightClasses() {
    const focusKey = this.getEffectiveTargetKey();
    const imageChain = this.getActiveChain(focusKey);
    const overlay = resolveHighlightOverlay({
      state: this.categoryState,
      imageChain,
      adj: this.adj,
      nodeMap: this.nodeMap,
      filterSet: this.filterSet,
      imageTargetKey: focusKey,
    });
    const changedCategory = overlay.categoryKey !== this.highlightOverlay?.categoryKey ||
      overlay.hoveredCategoryKey !== this.highlightOverlay?.hoveredCategoryKey;
    this.highlightOverlay = overlay;
    if (changedCategory) this.cb.onCategoryCue?.(overlay);
    this.activeNodes = overlay.activeNodes;
    this.activeEdges = overlay.activeEdges;
    if (focusKey !== this.lastEffectiveKey) {
      this.lastEffectiveKey = focusKey;
      this.cb.onFocusChange?.(focusKey ? this.nodeMap.get(focusKey) || null : null);
    }
    this.dirtyEdges = true;
    this.dirtyNodes = true;
    this.dirtyLens = true;
  }

  hitTest(sx, sy, selecting = false) {
    if (this.isDetailLocked()) {
      const n = this.nodeMap.get(this.immersionKey);
      if (n && Math.abs(sx - n.sx) <= n.curW * 0.5 && Math.abs(sy - n.sy) <= n.curH * 0.5) {
        return n;
      }
      return null;
    }
    // The enlarged selection is drawn over the grid. Clicks on it take
    // precedence over thumbnail centers underneath, while hover stays free.
    if (selecting) {
      const pinned = this.nodeMap.get(this.pinnedKey);
      if (pinned?.kind === "save" && this.isTargetEligible(pinned) &&
          Math.abs(sx - pinned.sx) <= pinned.curW / 2 &&
          Math.abs(sy - pinned.sy) <= pinned.curH / 2) return pinned;
    }
    const currentKey = this.isWheelHoldActive() ? this.wheelTargetKey : this.hoveredKey;
    let best = null;
    let bestDist = Infinity;
    let currentHit = null;
    let currentDist = Infinity;
    for (let i = 0; i < this.renderNodes.length; i++) {
      const n = this.renderNodes[i];
      // A label can start a new filter even when its current result count is zero.
      const filterLabel = selecting && this.cb.allowCategorySelection && isCategoryNode(n)
        && !n.layoutHidden && n.alpha >= 0.12;
      if (!filterLabel && !this.isTargetEligible(n)) continue;
      const curHW = Math.max(1, n.curW * 0.5);
      const curHH = Math.max(1, n.curH * 0.5);
      const vdx = sx - n.sx;
      const vdy = sy - n.sy;
      const inVisible = Math.abs(vdx) <= curHW + HIT_PAD && Math.abs(vdy) <= curHH + HIT_PAD;

      const baseHW = Math.max(1, n.w * this.cam.zoom * 0.5);
      const baseHH = Math.max(1, n.h * this.cam.zoom * 0.5);
      const bdx = sx - n.bsx;
      const bdy = sy - n.bsy;
      const inBase = Math.abs(bdx) <= baseHW + HIT_PAD && Math.abs(bdy) <= baseHH + HIT_PAD;

      const isCurrent = !n.copy && n.key === currentKey;
      if (!inVisible && !inBase) continue;

      const vDist = inVisible ? Math.hypot(vdx / curHW, vdy / curHH) : Infinity;
      const bDist = inBase ? Math.hypot(bdx / baseHW, bdy / baseHH) : Infinity;
      // A card moving aside during a sweep can still be reached near its
      // original center. A visible center always wins over a displaced one.
      let dist = vDist;
      if (isCurrent) dist = Math.min(dist, bDist);
      else if (n.kind === "save" && bDist < 0.45) dist = Math.min(dist, bDist + 0.22);
      if (!Number.isFinite(dist)) continue;
      if (n.kind !== "save") dist += 0.05;

      if (isCurrent) {
        currentHit = n;
        currentDist = dist;
      }
      if (dist < bestDist) {
        bestDist = dist;
        best = n;
      }
    }
    if (currentHit && best && best.key !== currentHit.key && bestDist >= currentDist - CONTENDER_MARGIN) {
      return currentHit;
    }
    if (best?.copy) {
      const source = this.nodeMap.get(best.key);
      if (!selecting && best.key === this.pinnedKey) return source;
      // Exchange slots so keyboard focus, detail and Orbit keep the original key.
      for (const field of ["x", "y", "tx", "ty", "sx", "sy", "bsx", "bsy"]) {
        [source[field], best[field]] = [best[field], source[field]];
      }
      this.markDirty(true);
      return source;
    }
    return best;
  }

  setHovered(node) {
    const nextKey = node && this.isTargetEligible(node) ? node.key : null;
    if (nextKey === this.hoveredKey) return;
    this.hoveredKey = nextKey;
    this.syncImmersionTarget();
    this.updateHighlightClasses();
    if (nextKey) playHover();
    this.markDirty(true);
  }

  ensureDomCard(n) {
    let card = this.domCards.get(n.key);
    if (card) return card;

    const el = document.createElement("article");
    el.className = `graph-node node-${n.kind}${n.micro ? " is-micro" : ""}`;
    el.dataset.key = n.key;
    el.style.setProperty("--op-color", opColor(n.opId));
    el.setAttribute("aria-label", `${n.kind}: ${n.label}`);

    let bodyHtml = "";
    const basisHtml = n.kind === "save" ? "" : basisPanelHtml(n.storyVec);
    if (n.kind === "operation") {
      bodyHtml = `
        <div class="node-inner op-inner">
          <div class="op-head">
            <span class="node-glyph">${glyphSvg("operation", n.id)}</span>
            <span class="node-label">${esc(n.label)}</span>
          </div>
          <div class="op-detail">
            <p class="node-mid-copy">${esc(n.data.question)}</p>
            ${basisHtml}
          </div>
        </div>`;
    } else if (n.kind === "domain") {
      bodyHtml = `
        <div class="node-inner dom-inner">
          <div class="dom-head">
            <span class="node-glyph">${glyphSvg("domain", n.domId)}</span>
            <span class="node-label">${esc(n.label)}</span>
          </div>
          <div class="dom-detail">
            <p class="node-mid-copy">${esc(n.data.domain.choose_when || n.data.domain.description)}</p>
            ${basisHtml}
          </div>
        </div>`;
    } else if (n.kind === "technique") {
      const count = this.saveCounts.get(n.id) || 0;
      bodyHtml = `
        <div class="node-inner tech-inner">
          <div class="tech-head">
            <span class="node-glyph">${glyphSvg("technique", n.id)}</span>
            <span class="node-label">${esc(n.label)}</span>
            <span class="node-badge" ${count ? "" : "hidden"}>${count || ""}</span>
          </div>
          <div class="tech-detail">
            <p class="tech-path">${esc(n.data.operation.name)} · ${esc(n.data.domain.name)}</p>
            <p class="tech-comm">${esc(n.data.technique.communicates)}</p>
          </div>
          ${basisHtml}
          <div class="tech-deep">
            <p class="tech-def">${esc(n.data.technique.definition)}</p>
          </div>
        </div>`;
    } else {
      const ref = n.data;
      const dom = domainFromUrl(ref.url || ref.source_post);
      const primaryTechId = ref.technique_ids[0] || "";
      const rawUrl = previewUrl(ref, "small");
      const url = rawUrl && !this.cb.isPreviewUnavailable?.(rawUrl) ? rawUrl : "";
      const thumbHtml = `${url ? `<img class="save-thumb" src="${esc(url)}" alt="${esc(ref.title)}" decoding="async">` : ""}
           <div class="save-fallback">
             <span class="save-fallback-glyph">${glyphSvg("technique", primaryTechId, "glyph glyph-lg")}</span>
             <span class="save-fallback-domain">${esc(dom || ref.medium || "reference")}</span>
           </div>`;
      bodyHtml = `
        <div class="node-inner save-inner">
          <div class="save-media">${thumbHtml}</div>
          <div class="save-meta">
            <div class="save-credit">
              <span class="save-title">${esc(ref.title)}</span>
              <span class="save-sub">${esc(ref.creator || dom || ref.medium)}</span>
            </div>
            ${this.cb.buildPreviewRadar?.(n) || ""}
          </div>
        </div>`;
    }

    el.innerHTML = `<span class="att-bar" aria-hidden="true"></span>${bodyHtml}<div class="node-full" hidden></div>`;
    this.nodeLayer.appendChild(el);

    card = {
      key: n.key,
      node: n,
      el,
      fullEl: el.querySelector(".node-full"),
      fullBuiltFor: "",
      vis: true,
      geo: "",
      w: -1,
      h: -1,
      op: "",
      z: "",
      att: "",
      clsMask: 0,
    };
    if (n.kind === "save") {
      card.thumb = el.querySelector(".save-thumb");
      if (card.thumb) card.thumb.onload = () => { this.dirtyLens = true; };
    }
    this.domCards.set(n.key, card);
    return card;
  }

  ensureFullContent(card) {
    const token = `${this.saveCounts.size}:${this.nodes.length}:${this.filterVersion || 0}`;
    if (card.fullBuiltFor === token || !this.cb.buildFullHtml) return;
    card.fullEl.innerHTML = this.cb.buildFullHtml(card.node);
    card.fullBuiltFor = token;
    const largeImg = card.fullEl.querySelector?.(".node-full-media-large");
    if (largeImg && typeof largeImg.addEventListener === "function") {
      const markLoaded = () => largeImg.classList.add("is-loaded");
      if (largeImg.complete && largeImg.naturalWidth > 0) {
        markLoaded();
      } else {
        largeImg.addEventListener(
          "load",
          () => {
            if (typeof largeImg.decode === "function") largeImg.decode().then(markLoaded, markLoaded);
            else markLoaded();
          },
          { once: true }
        );
      }
    }
  }

  bindEvents() {
    this.resizeObserver = new ResizeObserver(() => {
      const { vw, vh } = this;
      this.resize();
      if (this.vw !== vw || this.vh !== vh) this.cb.onResize?.();
    });
    this.resizeObserver.observe(this.stage);
    this.resizeObserver.observe(this.toolbar);

    window.addEventListener("keydown", (e) => {
      if (e.code === "Space" && !/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) {
        this.spaceDown = true;
      }
    });
    window.addEventListener("keyup", (e) => {
      if (e.code === "Space") this.spaceDown = false;
    });

    // Keyboard navigation when the graph stage itself has focus
    this.stage.addEventListener("keydown", (e) => {
      if (e.target !== this.stage || this.isDetailLocked() || !this.nodes.length) return;
      if (e.key === "ArrowRight" || e.key === "ArrowDown" || e.key === "ArrowLeft" || e.key === "ArrowUp") {
        e.preventDefault();
        const eligible = this.nodes.filter((n) => !n.layoutHidden && isKeyEligible(this.filterSet, n.key));
        if (!eligible.length) return;
        const delta = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : -1;
        const curIdx = this.pinnedKey ? eligible.findIndex((n) => n.key === this.pinnedKey) : -1;
        const nextIdx = (curIdx + delta + eligible.length) % eligible.length;
        const nextNode = eligible[nextIdx];
        this.clearTransientTargets();
        if (isCategoryNode(nextNode)) this.selectCategory(nextNode.key);
        else this.clearCategorySelection();
        this.focusNode(nextNode.key, 1.0);
        playPin();
        this.cb.onPin?.(nextNode);
      } else if (e.key === "Enter" && this.pinnedKey && isKeyEligible(this.filterSet, this.pinnedKey)) {
        e.preventDefault();
        const node = this.nodeMap.get(this.pinnedKey);
        if (node) {
          this.expandNode(node.key, { triggerEl: this.stage });
          this.cb.onPin?.(node);
        }
      }
    });

    // Delegated clicks inside expanded full-page cards
    this.nodeLayer.addEventListener("click", (e) => {
      const target = e.target instanceof Element ? e.target : null;
      if (!target) return;
      if (target.closest("[data-exit-full]")) {
        e.stopPropagation();
        this.exitImmersion(true);
        return;
      }
      const jumpBtn = target.closest("[data-jump]");
      if (jumpBtn?.dataset.jump) {
        e.stopPropagation();
        const key = jumpBtn.dataset.jump;
        if (!isKeyEligible(this.filterSet, key)) return;
        if (!this.nodeMap.has(key) || this.nodeMap.get(key).layoutHidden) {
          this.cb.onStoryJump?.(key);
          return;
        }
        this.expandNode(key);
        const n = this.nodeMap.get(key);
        if (n) this.cb.onPin?.(n);
        return;
      }
      const orbitBtn = target.closest("[data-orbit]");
      if (orbitBtn?.dataset.orbit) {
        e.stopPropagation();
        if (!isKeyEligible(this.filterSet, orbitBtn.dataset.orbit)) return;
        this.exitImmersion(false);
        this.cb.onOrbit?.(orbitBtn.dataset.orbit);
        return;
      }
      const delBtn = target.closest("[data-delete]");
      if (delBtn?.dataset.delete) {
        e.stopPropagation();
        this.cb.onDelete?.(delBtn.dataset.delete);
      }
    });

    const touches = new Map();
    let pinch = null;
    const measurePinch = () => {
      const [a, b] = touches.values();
      return {
        distance: Math.max(1, Math.hypot(b.x - a.x, b.y - a.y)),
        x: (a.x + b.x) / 2, y: (a.y + b.y) / 2,
      };
    };
    const cancelDrag = () => {
      this.pressedNode = null;
      this.draggingCam = false;
      this.dragMoved = true;
      this.stage.classList.remove("is-panning");
    };
    const hideReticle = () => {
      this.stage.classList.remove("has-mouse");
      this.dirtyLens = true;
    };
    window.addEventListener("blur", hideReticle);
    this.stage.addEventListener("pointercancel", (e) => {
      hideReticle();
      touches.delete(e.pointerId);
      if (!touches.size) pinch = null;
      cancelDrag();
    });
    this.stage.addEventListener("pointerdown", (e) => {
      if (e.pointerType !== "mouse") hideReticle();
      if (e.button !== 0) return;
      const target = e.target instanceof Element ? e.target : null;
      if (this.immersionKey && this.fullBlend > 0.35 && target?.closest(".node-full a, .node-full button, .node-full-scroll")) {
        return;
      }

      const sx = e.clientX - this.rect.left;
      const sy = e.clientY - this.rect.top;
      if (e.pointerType === "touch") {
        touches.set(e.pointerId, { x: sx, y: sy });
        this.stage.setPointerCapture(e.pointerId);
        if (touches.size >= 2) {
          cancelDrag();
          pinch = measurePinch();
          this.clearWheelHold();
          if (!this.isDetailLocked()) {
            const hit = this.hitTest(pinch.x, pinch.y);
            this.setHovered(hit?.kind === "save" ? hit : null);
          }
          return;
        }
      }
      this.lastPointer = { x: e.clientX, y: e.clientY };
      this.dragMoved = false;

      this.clearWheelHold();
      this.pressedNode = this.spaceDown || this.isDetailLocked() ? null : this.hitTest(sx, sy, true);
      this.draggingCam = !this.pressedNode;
      this.stage.setPointerCapture(e.pointerId);
    });

    this.stage.addEventListener("pointermove", (e) => {
      const sx = e.clientX - this.rect.left;
      const sy = e.clientY - this.rect.top;
      if (this.reticle && e.pointerType === "mouse") {
        this.reticle.style.transform = `translate3d(${sx}px, ${sy}px, 0) translate(-50%, -50%)`;
        this.stage.classList.add("has-mouse");
      } else {
        hideReticle();
      }
      if (touches.has(e.pointerId)) {
        touches.set(e.pointerId, { x: sx, y: sy });
        if (pinch) {
          if (touches.size === 2) {
            const next = measurePinch();
            this.setZoom(this.cam.tz * next.distance / pinch.distance, pinch.x, pinch.y);
            pinch = next;
          }
          return;
        }
        if (this.isDetailLocked()) return;
      }
      this.lens.active = true;
      this.lens.tx = sx;
      this.lens.ty = sy;
      this.lens.targetStrength = this.isDetailLocked() && this.fullBlend > 0.55 ? 0 : 1;

      // The press remembers the click target only until the pan threshold.
      // Measure from pointerdown so a slow drag also cancels the click.
      if (this.pressedNode || this.draggingCam) {
        const dx = e.clientX - this.lastPointer.x;
        const dy = e.clientY - this.lastPointer.y;
        if (!this.dragMoved) {
          if (Math.hypot(dx, dy) < (e.pointerType === "touch" ? 6 : 4)) return;
          this.dragMoved = true;
          this.pressedNode = null;
          this.draggingCam = true;
          this.stage.classList.add("is-panning");
          if (!this.isDetailLocked()) this.setHovered(null);
        }
        if (this.isDetailLocked()) return;
        this.lastPointer = { x: e.clientX, y: e.clientY };
        this.cam.tx -= dx / this.cam.zoom;
        this.cam.ty -= dy / this.cam.zoom;
        this.cam.x = this.cam.tx;
        this.cam.y = this.cam.ty;
        this.markDirty(true);
        return;
      }

      if (this.isDetailLocked()) {
        this.stage.classList.remove("has-target");
        this.markDirty(false);
        return;
      }

      if (this.wheelTargetKey) {
        const traveled = Math.hypot(sx - this.wheelTargetAnchor.x, sy - this.wheelTargetAnchor.y);
        if (traveled >= WHEEL_RELEASE_DIST || !this.isWheelHoldActive()) {
          this.clearWheelHold();
        } else {
          this.stage.classList.add("has-target");
          this.markDirty(true);
          return;
        }
      }

      const hit = this.hitTest(sx, sy);
      if (hit && isCategoryNode(hit)) {
        this.setHovered(null);
        const nextCat = setCategoryHover(this.categoryState, hit.key, this.nodeMap, this.filterSet);
        if (nextCat.hoveredKey !== this.categoryState.hoveredKey) {
          this.categoryState = nextCat;
          this.updateHighlightClasses();
        }
      } else {
        if (this.categoryState.hoveredKey) {
          this.categoryState = setCategoryHover(this.categoryState, null, this.nodeMap, this.filterSet);
          this.updateHighlightClasses();
        }
        this.setHovered(hit);
      }
      this.stage.classList.toggle("has-target", Boolean(hit));
      this.markDirty(true);
    });

    this.stage.addEventListener("pointerup", (e) => {
      touches.delete(e.pointerId);
      if (pinch) {
        if (!touches.size) pinch = null;
        return;
      }
      const wasNode = this.pressedNode;
      const wasCam = this.draggingCam;
      if (wasNode || wasCam) {
        try {
          this.stage.releasePointerCapture(e.pointerId);
        } catch {
          // already released
        }
      }
      this.pressedNode = null;
      this.draggingCam = false;
      this.stage.classList.remove("is-panning");

      const filterLabel = this.cb.allowCategorySelection && isCategoryNode(wasNode);
      if (wasNode && !this.dragMoved && (filterLabel || isKeyEligible(this.filterSet, wasNode.key))) {
        if (isCategoryNode(wasNode)) {
          const res = toggleCategoryHighlight(this.categoryState, wasNode.key, this.nodeMap,
            filterLabel ? null : this.filterSet);
          this.categoryState = res.state;
          this.updateHighlightClasses();
          this.cb.onCategoryHighlight?.(this.categoryState.selectedKey ? wasNode : null);
          this.markDirty(true);
          return;
        }
        if (wasNode.key === this.pinnedKey) {
          this.expandNode(wasNode.key, { triggerEl: this.stage });
        } else {
          this.pinnedKey = wasNode.key;
          this.setHovered(wasNode);
          this.updateHighlightClasses();
          playPin();
          this.cb.onPin?.(wasNode);
          this.markDirty(true);
        }
      } else if (wasCam && !this.dragMoved) {
        if (this.isDetailLocked()) {
          this.exitImmersion(true);
        } else if (this.pinnedKey || this.hoveredKey || this.categoryState.selectedKey) {
          this.pinnedKey = null;
          this.setHovered(null);
          this.syncImmersionTarget();
          this.categoryState = clearCategoryHighlight(this.categoryState);
          this.updateHighlightClasses();
          this.cb.onPin?.(null);
          this.cb.onCategoryHighlight?.(null);
          this.markDirty(true);
        }
      }
    });

    this.stage.addEventListener("pointerleave", () => {
      hideReticle();
      this.stage.classList.remove("has-target");
      this.lens.active = false;
      this.lens.targetStrength = 0;
      this.clearWheelHold();
      if (this.categoryState.hoveredKey) {
        this.categoryState = setCategoryHover(this.categoryState, null, this.nodeMap, this.filterSet);
        this.updateHighlightClasses();
      }
      if (!this.isDetailLocked() && !pinch) this.setHovered(null);
      this.markDirty(true);
    });

    const blockNativePinch = (e) => e.preventDefault();
    this.stage.addEventListener("gesturestart", blockNativePinch, { passive: false });
    this.stage.addEventListener("gesturechange", blockNativePinch, { passive: false });
    this.stage.addEventListener("gestureend", blockNativePinch, { passive: false });

    this.stage.addEventListener(
      "wheel",
      (e) => {
        const target = e.target instanceof Element ? e.target : null;
        if (this.immersionKey && this.fullBlend > 0.35 && target?.closest(".node-full-scroll")) {
          const scroller = target.closest(".node-full-scroll");
          if (scroller && scroller.scrollHeight > scroller.clientHeight + 1) {
            return;
          }
        }
        e.preventDefault();
        const sx = e.clientX - this.rect.left;
        const sy = e.clientY - this.rect.top;
        const rate = e.ctrlKey ? 0.008 : 0.0017;
        if (this.draggingCam || this.pressedNode || !e.deltaY) return;
        const pixels = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? this.vh : 1);
        let nextZoom = this.cam.tz * Math.exp(-pixels * rate);
        if (this.isDetailLocked() && pixels > 0 && this.detailEase < 0.99) {
          nextZoom = Math.min(nextZoom, this.cam.baseScale * (DETAIL_RELEASE_ZOOM - 0.04));
        }
        if (!this.isDetailLocked()) {
          const now = this.now();
          if (this.wheelTargetKey && Math.hypot(sx - this.wheelTargetAnchor.x, sy - this.wheelTargetAnchor.y) >= WHEEL_RELEASE_DIST) {
            this.clearWheelHold();
          }
          if (e.deltaY < 0) {
            if (!this.isWheelHoldActive(now)) {
              const candidate = this.hitTest(sx, sy);
              const hit = candidate?.kind === "save" ? candidate : null;
              this.clearWheelHold();
              this.setHovered(hit);
              if (hit) {
                this.wheelTargetKey = hit.key;
                this.wheelTargetAnchor = { x: sx, y: sy };
              }
            }
            if (this.wheelTargetKey) this.wheelTargetUntil = now + WHEEL_HOLD_MS;
          } else if (nextZoom / Math.max(0.01, this.cam.baseScale) < DETAIL_RELEASE_ZOOM) {
            this.clearWheelHold();
          } else if (this.wheelTargetKey) {
            this.wheelTargetUntil = now + WHEEL_HOLD_MS;
          }
        }
        this.setZoom(nextZoom, sx, sy);
      },
      { passive: false }
    );
  }

  resize() {
    const r = this.stage.getBoundingClientRect();
    this.rect = { left: r.left, top: r.top, width: Math.max(320, r.width), height: Math.max(240, r.height) };
    this.vw = this.rect.width;
    this.vh = this.rect.height;
    // Reserve the bar's layout height, independent of native pinch transforms.
    this.toolbarInset = r.bottom - (this.toolbar.offsetTop ?? this.toolbar.getBoundingClientRect().top) + 14;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    for (const c of [this.bgCanvas, this.edgeCanvas, this.lensCanvas]) {
      c.width = Math.round(this.vw * this.dpr);
      c.height = Math.round(this.vh * this.dpr);
      c.style.width = `${this.vw}px`;
      c.style.height = `${this.vh}px`;
    }
    this.markDirty(true);
  }

  previewNode() {
    if (!this.fixedSlots || this.isDetailLocked()) return null;
    // Orbit already displays the selected image at the center. Other views pin the overlay.
    const pin = this.nodeMap.get(this.pinnedKey);
    if (!this.orbitCenter && pin?.kind === "save" && this.isTargetEligible(pin) &&
        pin.sx >= 0 && pin.sx <= this.vw && pin.sy >= 0 && pin.sy <= this.vh - this.toolbarInset) return pin;

    const hover = this.nodeMap.get(this.hoveredKey);
    if (this.draggingCam || !this.stage.classList.contains("has-mouse") ||
        hover?.kind !== "save" || hover === this.orbitCenter || !this.isTargetEligible(hover)) return null;
    // The field can move out from under a stationary pointer on zoom-out.
    return Math.abs(hover.sx - this.lens.tx) <= hover.curW / 2 + HIT_PAD &&
      Math.abs(hover.sy - this.lens.ty) <= hover.curH / 2 + HIT_PAD ? hover : null;
  }

  startLoop() {
    const tick = (nowMs) => {
      const dt = Math.min(0.04, Math.max(0.001, (nowMs - (this.lastMs || nowMs)) / 1000));
      this.lastMs = nowMs;

      if (this.needsStep && !this.step(dt)) {
        this.needsStep = false;
      }

      if (this.dirtyBg) {
        const focusNode = this.getEffectiveTarget();
        drawBackground(this.bgCtx, {
          vw: this.vw,
          vh: this.vh,
          dpr: this.dpr,
          cam: this.cam,
          lens: this.lens,
          fullBlend: this.fullBlend,
          palette: this.palette,
          meta: this.meta,
          focusNode,
        });
        this.dirtyBg = false;
      }
      if (this.dirtyEdges) {
        this.promotedSet = this.getPromotedSet();
        drawEdgesAndCanvasNodes(this.edgeCtx, {
          vw: this.vw,
          vh: this.vh,
          dpr: this.dpr,
          cam: this.cam,
          fullBlend: this.fullBlend,
          palette: this.palette,
          meta: this.meta,
          nodes: this.renderNodes,
          nodeMap: this.nodeMap,
          edges: this.edges,
          edgesByOp: this.edgesByOp,
          hasFocus: Boolean(this.highlightOverlay?.hasFocus ?? this.getEffectiveTargetKey()),
          highlightOverlay: this.highlightOverlay,
          filterSet: this.filterSet,
          activeNodes: this.activeNodes,
          activeEdges: this.activeEdges,
          promotedSet: this.promotedSet,
          thumbCache: this.thumbCache,
          requestThumb: url => this.preloadThumb(url),
        });
        this.dirtyEdges = false;
      }
      if (this.dirtyNodes) {
        this.syncPromotedDom();
        this.dirtyNodes = false;
      }
      if (this.dirtyLens) {
        drawSelectionBrackets(this.lensCtx, {
          vw: this.vw,
          vh: this.vh,
          dpr: this.dpr,
          fullBlend: this.fullBlend,
          palette: this.palette,
          pinnedNode: this.nodeMap.get(this.pinnedKey),
          immersionKey: this.isDetailLocked() ? this.immersionKey : null,
        });
        const preview = this.previewNode();
        const thumb = this.domCards.get(preview?.key)?.thumb;
        if (thumb) {
          const image = thumb.complete ? thumb : this.thumbCache.get(previewUrl(preview.data, "small"));
          drawHoverPreview(this.lensCtx, preview, image, {
            vw: this.vw, bottom: this.vh - this.toolbarInset, radius: this.lens.radius, attention: preview.att,
            relativeZoom: this.cam.zoom / this.cam.baseScale, palette: this.palette,
            center: this.orbitCenter,
            pointer: preview.key === this.pinnedKey && this.lens.active ? this.lens : null,
          });
        }
        this.dirtyLens = false;
      }

      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  step(dt) {
    const rate = RESPONSE_SPEED * 0.68;
    const reducedMotion = this.prefersReducedMotion();
    const k = reducedMotion ? 1 : 1 - Math.exp(-rate * dt);
    const camK = reducedMotion ? 1 : 1 - Math.exp(-Math.min(26, rate * 1.25) * dt);
    const attK = reducedMotion ? 1 : 1 - Math.exp(-Math.min(24, rate * 1.15) * dt);
    let moving = false;

    const dxCam = this.cam.tx - this.cam.x;
    const dyCam = this.cam.ty - this.cam.y;
    const dzCam = this.cam.tz - this.cam.zoom;
    if (Math.abs(dxCam) > 0.05 || Math.abs(dyCam) > 0.05 || Math.abs(dzCam) > 0.0005) {
      this.cam.zoom += dzCam * camK;
      // Interpolate the projected offset so the point under the pointer
      // stays stationary even on a large trackpad or pinch gesture.
      const panK = this.fixedSlots ? camK * this.cam.tz / this.cam.zoom : camK;
      this.cam.x += dxCam * panK;
      this.cam.y += dyCam * panK;
      moving = true;
    } else {
      this.cam.x = this.cam.tx;
      this.cam.y = this.cam.ty;
      this.cam.zoom = this.cam.tz;
    }

    const lStrDiff = this.lens.targetStrength - this.lens.strength;
    const lxDiff = this.lens.tx - this.lens.sx;
    const lyDiff = this.lens.ty - this.lens.sy;
    if (Math.abs(lStrDiff) > 0.004 || Math.abs(lxDiff) > 0.25 || Math.abs(lyDiff) > 0.25) {
      if (this.lens.active && !this.draggingCam && !this.pressedNode) {
        this.lens.sx = this.lens.tx;
        this.lens.sy = this.lens.ty;
      } else {
        this.lens.sx += lxDiff * camK;
        this.lens.sy += lyDiff * camK;
      }
      this.lens.strength += lStrDiff * attK;
      moving = true;
    } else {
      this.lens.strength = this.lens.targetStrength;
    }

    const relZoom = this.cam.zoom / Math.max(0.01, this.cam.baseScale);
    const fixedSlots = this.fixedSlots;
    const useLens = !fixedSlots && this.lens.strength > 0.02 && this.lens.radius > 10 && !this.draggingCam && !this.pressedNode;

    for (let i = 0; i < this.renderNodes.length; i++) {
      const n = this.renderNodes[i];
      const dx = n.tx - n.x;
      const dy = n.ty - n.y;
      if (Math.abs(dx) > 0.08 || Math.abs(dy) > 0.08) {
        n.x += dx * k;
        n.y += dy * k;
        moving = true;
      } else {
        n.x = n.tx;
        n.y = n.ty;
      }
      const dw = n.tw - n.w;
      const dh = n.th - n.h;
      const da = n.talpha - n.alpha;
      if (Math.abs(dw) > 0.08 || Math.abs(dh) > 0.08 || Math.abs(da) > 0.005) {
        n.w += dw * k;
        n.h += dh * k;
        n.alpha += da * k;
        moving = true;
      } else {
        n.w = n.tw;
        n.h = n.th;
        n.alpha = n.talpha;
      }

      n.bsx = (n.x - this.cam.x) * this.cam.zoom + this.vw * 0.5;
      n.bsy = (n.y - this.cam.y) * this.cam.zoom + this.vh * 0.5;

      let prox = 0;
      if (useLens && this.isTargetEligible(n) && !shouldCategoryYieldProximity(n)) {
        const dist = Math.hypot(n.bsx - this.lens.sx, n.bsy - this.lens.sy);
        if (dist < this.lens.radius) {
          prox = smoothstep(1 - dist / this.lens.radius) * this.lens.strength;
        }
      }
      n._prox = prox;
    }

    if (this.wheelTargetKey && !this.isWheelHoldActive()) {
      this.clearWheelHold();
      this.updateHighlightClasses();
    }

    if (!this.pressedNode && !this.draggingCam && this.syncImmersionTarget()) {
      this.updateHighlightClasses();
      this.lens.targetStrength = this.isDetailLocked() ? 0 : this.lens.active ? 1 : 0;
    }

    // Keep the lens local through comparison. Only committed detail takes the stage.
    const preview = smoothstep((relZoom - 1.18) / (PREVIEW_ZOOM - 1.18));
    if (this.isDetailLocked()) {
      if (reducedMotion) {
        if (this.detailEase !== 1) {
          this.detailEase = 1;
          moving = true;
        }
      } else if (this.detailEase < 1) {
        this.detailEase = Math.min(1, this.detailEase + dt / DETAIL_SNAP_SEC);
        moving = true;
      }
    } else if (this.detailEase > 0) {
      if (reducedMotion) {
        this.detailEase = 0;
        moving = true;
      } else {
        this.detailEase = Math.max(0, this.detailEase - dt / (DETAIL_SNAP_SEC * 0.7));
        moving = true;
      }
    }
    const growProgress = this.immersionKey ? smoothstep(this.detailEase) : 0;
    const sizeBlend = Math.pow(growProgress, 1.15);
    const centerBlend = smoothstep((growProgress - 0.14) / 0.82);
    const nextFullBlend = smoothstep((growProgress - 0.30) / 0.55);
    if (Math.abs(nextFullBlend - this.fullBlend) > 0.002) {
      this.fullBlend = nextFullBlend;
      moving = true;
    } else {
      this.fullBlend = nextFullBlend;
    }
    if (this.isDetailLocked() && this.fullBlend >= 0.98 && this.detailCuePlayedFor !== this.immersionKey) {
      this.detailCuePlayedFor = this.immersionKey;
      playPin();
      this.cb.onDetailComplete?.(this.nodeMap.get(this.immersionKey) || null);
    }

    const isSaveFull = Boolean(this.immersionKey && this.nodeMap.get(this.immersionKey)?.kind === "save");
    // Fit the panel above the live toolbar, including wrapped controls and filters.
    const fullW = isSaveFull ? this.vw - 36 : Math.min(1040, this.vw - 44);
    const fullTop = 18;
    const fullBottom = this.vh - this.toolbarInset;
    const fullH = fullBottom - fullTop;
    const fullCX = this.vw * 0.5;
    const fullCY = fullTop + fullH * 0.5;

    const focusKey = this.getEffectiveTargetKey();
    const center = this.orbitCenter;
    for (let i = 0; i < this.renderNodes.length; i++) {
      const n = this.renderNodes[i];
      const isImm = !n.copy && n.key === this.immersionKey && growProgress > 0.001;
      const isFocal = !n.copy && n.key === focusKey;
      const pinnedPreview = !n.copy && n.kind === "save" && n.key === this.pinnedKey;
      const tAtt = isImm || isFocal || pinnedPreview ? 1 : n._prox * 0.72;
      const attDiff = tAtt - n.att;
      if (Math.abs(attDiff) > 0.003) {
        n.att += attDiff * attK;
        moving = true;
      } else {
        n.att = tAtt;
      }

      let curW = n.w * this.cam.zoom;
      let curH = n.h * this.cam.zoom;
      if (fixedSlots) {
        // Use only the gutter for emphasis. Moving nearby cards makes
        // the next target disappear as the pointer approaches it.
        if (n === center) {
          // Keep the center in view at close zoom without limiting the surrounding tiles.
          const scale = Math.min(1, (this.vw - 40) / curW, (fullH - 20) / curH);
          curW *= scale;
          curH *= scale;
        } else if (n.kind === "save" && (isFocal || pinnedPreview)) {
          const extra = this.slotGutter * this.cam.zoom * n.att;
          curW += extra;
          curH += extra;
        }
      } else if (isFocal || pinnedPreview || isImm) {
        // Ticket B graduated sizing: cap incidental hover jump below 292x268 while staying ahead of boosted peers.
        const mid = MID_CARD_SIZE[n.kind] || MID_CARD_SIZE.technique;
        const growT = Math.pow(n.att, 0.9);
        const capW = n.kind === "save"
          ? Math.min(this.vw - 32, Math.max(curW, clamp(curW * 1.95, 112, 204), curW * 1.5))
          : Math.max(curW, mid.w);
        const capH = n.kind === "save" ? Math.max(curH, capW * Math.max(n.h / Math.max(1, n.w), 0.82)) : Math.max(curH, mid.h);
        curW = curW + (capW - curW) * growT;
        curH = curH + (capH - curH) * growT;
        if (n.kind === "save" && (preview > 0 || pinnedPreview)) {
          const image = this.thumbCache.get(previewUrl(n.data, "small"));
          const aspect = image?.naturalWidth / image?.naturalHeight || 1.4;
          const width = Math.min(this.vw - 32, 440, 350 * Math.max(aspect, 0.8));
          const height = Math.min(Math.max(100, this.vh - this.toolbarInset - 20), clamp(width / aspect + 64, 270, 410));
          const blend = (pinnedPreview ? 1 : preview) * growT;
          curW += (width - curW) * blend;
          curH += (height - curH) * blend;
        }
      } else {
        const hasImage = n.kind === "save" && previewUrl(n.data, "small");
        const boost = 1 + n.att * (hasImage ? 0.42 : n.micro ? 0.24 : 0.14);
        curW *= boost;
        curH *= boost;
      }
      if (isImm) {
        curW += (fullW - curW) * sizeBlend;
        curH += (fullH - curH) * sizeBlend;
      }
      n.curW = curW;
      n.curH = curH;

      let txS = n.bsx;
      let tyS = n.bsy;
      if (!fixedSlots && (isFocal || pinnedPreview) && !this.isDetailLocked() && n.att > 0.32) {
        const minX = 16 + curW * 0.5;
        const maxX = this.vw - 16 - curW * 0.5;
        const minY = 16 + curH * 0.5;
        const maxY = this.vh - this.toolbarInset - curH * 0.5;
        const cx = maxX >= minX ? clamp(txS, minX, maxX) : this.vw * 0.5;
        const cy = maxY >= minY ? clamp(tyS, minY, maxY) : this.vh * 0.5;
        const pull = smoothstep((n.att - 0.32) / 0.36);
        txS = txS * (1 - pull) + cx * pull;
        tyS = tyS * (1 - pull) + cy * pull;
      }
      n._txS = isImm ? txS * (1 - centerBlend) + fullCX * centerBlend : txS;
      n._tyS = isImm ? tyS * (1 - centerBlend) + fullCY * centerBlend : tyS;
    }

    const sepFade = 1 - smoothstep((this.fullBlend - 0.05) / 0.65);
    const focalNode = focusKey ? this.nodeMap.get(focusKey) : null;
    if (!fixedSlots && !reducedMotion && focalNode && sepFade > 0.01 && focalNode.att > 0.18 && !this.draggingCam) {
      const fx = focalNode._txS;
      const fy = focalNode._tyS;
      const strength = smoothstep((focalNode.att - 0.18) / 0.55) * sepFade;
      for (let i = 0; i < this.nodes.length; i++) {
        const n = this.nodes[i];
        if (n === focalNode) continue;
        let dx = n._txS - fx;
        let dy = n._tyS - fy;
        if (Math.hypot(dx, dy) < 1) {
          const ang = i * 2.39996;
          dx = Math.cos(ang);
          dy = Math.sin(ang);
        }
        const reqX = (focalNode.curW + n.curW) * 0.5 + 12;
        const reqY = (focalNode.curH + n.curH) * 0.5 + 12;
        const u = Math.max(Math.abs(dx) / reqX, Math.abs(dy) / reqY);
        if (u < 1.32) {
          const rayLen = Math.max(1, Math.hypot(dx, dy));
          const pushPx = u < 1.0 ? Math.min(280, rayLen / Math.max(0.05, u) - rayLen + 4) : 6 * smoothstep(1 - (u - 1.0) / 0.32);
          const scale = (pushPx / rayLen) * strength;
          n._txS += dx * scale;
          n._tyS += dy * scale;
        }
      }
    }

    for (let i = 0; i < this.renderNodes.length; i++) {
      const n = this.renderNodes[i];
      if (!n.inited || this.draggingCam || (fixedSlots && !this.isDetailLocked())) {
        n.sx = n._txS;
        n.sy = n._tyS;
        n.inited = true;
      } else {
        const dsx = n._txS - n.sx;
        const dsy = n._tyS - n.sy;
        if (Math.abs(dsx) > 0.08 || Math.abs(dsy) > 0.08) {
          n.sx += dsx * attK;
          n.sy += dsy * attK;
          moving = true;
        } else {
          n.sx = n._txS;
          n.sy = n._tyS;
        }
      }
      // Position easing can lag the growing card, especially near a viewport edge.
      if (!n.copy && n.key === this.immersionKey && this.isDetailLocked() && this.fullBlend > 0.35) {
        n.sx = clamp(n.sx, n.curW / 2, this.vw - n.curW / 2);
        n.sy = clamp(n.sy, n.curH / 2, fullBottom - n.curH / 2);
      }
    }

    if (moving) {
      this.dirtyBg = this.dirtyEdges = this.dirtyNodes = this.dirtyLens = true;
    }
    return moving;
  }

  getPromotedSet() {
    const promoted = new Set();
    const add = (k) => {
      if (k && this.nodeMap.has(k) && !this.nodeMap.get(k).layoutHidden && promoted.size < MAX_PROMOTED_DOM) promoted.add(k);
    };
    const effKey = this.getEffectiveTargetKey();
    if (this.meta.storyRows) {
      for (const key of [effKey, this.immersionKey, this.hoveredKey, this.pinnedKey]) {
        if (key === this.immersionKey || this.nodeMap.get(key)?.kind === "save") add(key);
      }
      return promoted;
    }
    add(effKey);
    add(this.immersionKey);
    add(this.hoveredKey);
    add(this.pinnedKey);
    add(this.orbitCenter?.key);
    if (this.fullBlend > 0.72) return promoted;

    const candidates = [];
    for (const n of this.nodes) {
      // Keep neighboring saves on canvas: the small image is enough until focus.
      if (n.layoutHidden || n.kind === "save" || promoted.has(n.key) || n.alpha < 0.08 || !isKeyEligible(this.filterSet, n.key)) continue;
      const inView = n.sx + n.curW * 0.5 >= -40 && n.sx - n.curW * 0.5 <= this.vw + 40 && n.sy + n.curH * 0.5 >= -40 && n.sy - n.curH * 0.5 <= this.vh + 40;
      if (!inView) continue;
      const isChain = this.activeNodes.has(n.key);
      if (n.att > 0.14 || (isChain && n.curW >= 110)) {
        candidates.push({ n, score: n.att * 2 + (isChain ? 0.6 : 0) + (n.curW >= 110 ? 0.2 : 0) });
      }
    }
    candidates.sort((a, b) => b.score - a.score);
    for (const c of candidates) {
      if (promoted.size >= MAX_PROMOTED_DOM) break;
      promoted.add(c.n.key);
    }
    return promoted;
  }

  syncPromotedDom() {
    const promoted = this.promotedSet || this.getPromotedSet();
    const effKey = this.getEffectiveTargetKey();
    const hasFocus = Boolean(effKey);
    const hasFilter = Boolean(this.filterSet);
    const bgNodeOpacity = 1 - smoothstep((this.fullBlend - 0.12) / 0.65);

    for (const [key, card] of this.domCards.entries()) {
      if (!promoted.has(key)) {
        if (card.vis) {
          card.el.style.display = "none";
          card.vis = false;
        }
        const transient = 1 | 2 | 4 | 32 | 64;
        if (card.clsMask & transient) {
          card.el.classList.remove("is-active", "is-pinned", "is-hovered", "is-fullscreen-panel", "is-orbit-center");
          card.fullEl.hidden = true;
          card.clsMask &= ~transient;
        }
      }
    }

    const preview = this.previewNode();
    for (const key of promoted) {
      const n = this.nodeMap.get(key);
      if (!n) continue;
      const card = this.ensureDomCard(n);
      // Touch LRU order
      this.domCards.delete(key);
      this.domCards.set(key, card);

      const { el } = card;
      const isImm = key === this.immersionKey;
      const w = Math.max(this.fixedSlots ? 1 : 24, Math.round(n.curW));
      const h = Math.max(this.fixedSlots ? 1 : 18, Math.round(n.curH));
      const x = Math.round(n.sx - w * 0.5);
      const y = Math.round(n.sy - h * 0.5);

      if (!card.vis) {
        el.style.display = "block";
        card.vis = true;
      }

      const geo = `${x},${y}`;
      if (card.geo !== geo) {
        el.style.transform = `translate3d(${x}px,${y}px,0)`;
        card.geo = geo;
      }
      if (card.w !== w) {
        el.style.width = `${w}px`;
        card.w = w;
      }
      if (card.h !== h) {
        el.style.height = `${h}px`;
        card.h = h;
      }

      const isMatch = !hasFilter || this.filterSet.has(key);
      const isActive = (hasFocus || this.highlightOverlay?.hasFocus) && isMatch && this.activeNodes.has(key);
      const isPinned = isMatch && key === this.pinnedKey;
      const isHovered = isMatch && key === effKey && key === this.hoveredKey;
      const isDimmed = hasFilter && !isMatch;
      const isFull = isImm && this.isDetailLocked() && isMatch && this.fullBlend > 0.35;
      // Start with the thumbnail during a sweep. Upgrade only after hover settles.
      const settledPreview = n === preview && (isPinned || n.att > 0.98);
      const isCenter = n === this.orbitCenter;
      const largeCard = isCenter || ((isImm || isPinned) && w >= 210);
      if (card.thumb && !isFull && !card.previewRequested && (settledPreview || largeCard)) {
        card.previewRequested = true;
        const thumb = card.thumb;
        const large = previewUrl(n.data, "large");
        if (large && thumb.getAttribute("src") !== large && !this.cb.isPreviewUnavailable?.(large)) {
          // Keep the thumbnail visible if the higher-resolution file is slow or absent.
          const preload = new Image();
          preload.onload = () => { thumb.src = large; };
          preload.src = large;
        }
      }
      el.inert = isDimmed;
      el.style.pointerEvents = isDimmed ? "none" : "";
      if (isDimmed) {
        el.tabIndex = -1;
        el.setAttribute("aria-hidden", "true");
      } else {
        el.removeAttribute("aria-hidden");
      }

      const opStr = isImm ? "1" : (n.alpha * bgNodeOpacity * (isDimmed ? 0.15 : this.highlightOverlay?.categoryKey && !isActive ? 0.35 : 1)).toFixed(2);
      if (card.op !== opStr) {
        el.style.opacity = opStr;
        card.op = opStr;
      }

      const zStr = isImm ? "105" : isPinned ? "60" : isHovered ? "50" : isActive ? "30" : "18";
      if (card.z !== zStr) {
        el.style.zIndex = zStr;
        card.z = zStr;
      }

      const attStr = n.att.toFixed(2);
      if (card.att !== attStr) {
        el.style.setProperty("--att", attStr);
        card.att = attStr;
      }

      const mask =
        (isActive ? 1 : 0) |
        (isPinned ? 2 : 0) |
        (isHovered ? 4 : 0) |
        (hasFilter && isMatch ? 8 : 0) |
        (isDimmed ? 16 : 0) |
        (isFull ? 32 : 0) |
        (isCenter ? 64 : 0);
      if (card.clsMask !== mask) {
        el.classList.toggle("is-active", Boolean(mask & 1));
        el.classList.toggle("is-pinned", Boolean(mask & 2));
        el.classList.toggle("is-hovered", Boolean(mask & 4));
        el.classList.toggle("is-match", Boolean(mask & 8));
        el.classList.toggle("is-dimmed", Boolean(mask & 16));
        el.classList.toggle("is-fullscreen-panel", Boolean(mask & 32));
        el.classList.toggle("is-orbit-center", isCenter);
        if (mask & 32) {
          this.ensureFullContent(card);
          card.fullEl.hidden = false;
          const scroll = card.fullEl.querySelector?.(".node-full-scroll");
          if (scroll) scroll.scrollTop = 0;
          card.fullEl.querySelector?.("[data-exit-full]")?.focus?.({ preventScroll: true });
        } else {
          card.fullEl.hidden = true;
        }
        card.clsMask = mask;
      }
    }

    // Evict oldest hidden cards past LRU cache cap
    if (this.domCards.size > DOM_CACHE_LIMIT) {
      for (const [key, card] of this.domCards.entries()) {
        if (this.domCards.size <= DOM_CACHE_LIMIT) break;
        if (promoted.has(key) || key === this.pinnedKey || key === this.immersionKey) continue;
        card.el.remove();
        this.domCards.delete(key);
      }
    }
  }
}
