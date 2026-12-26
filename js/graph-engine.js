/**
 * Hybrid Canvas 2D + Promoted DOM @container Graph Engine.
 * Coordinates graph state, dt-based physics/immersion, pointer/keyboard input,
 * LRU-bounded DOM card promotion (<=24 visible, <=40 cached), and delegates
 * all Canvas 2D drawing to js/canvas-renderer.js.
 */

import {
  buildThemePalette,
  clamp,
  clamp01,
  drawBackground,
  drawEdgesAndCanvasNodes,
  drawReticleAndBrackets,
  smoothstep,
} from "./canvas-renderer.js";
import { OP_COLORS, STORY_AXES, domainFromUrl } from "./data.js";
import { previewUrl } from "./previews.js";
import { glyphSvg } from "./glyphs.js";
import { playHover, playPin } from "./sound.js";

const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])
  );

const MAX_PROMOTED_DOM = 24;
const DOM_CACHE_LIMIT = 40;
const IMM_ON_ZOOM = 1.45;
const IMM_OFF_ZOOM = 1.32;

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
    this.bgCanvas = els.bgCanvas;
    this.edgeCanvas = els.edgeCanvas;
    this.lensCanvas = els.lensCanvas;
    this.nodeLayer = els.nodeLayer;
    this.bgCtx = this.bgCanvas.getContext("2d");
    this.edgeCtx = this.edgeCanvas.getContext("2d");
    this.lensCtx = this.lensCanvas.getContext("2d");
    this.cb = callbacks;

    this.nodes = [];
    this.nodeMap = new Map();
    this.edges = [];
    this.edgesByOp = new Map();
    this.adj = new Map();
    this.domCards = new Map(); // LRU map: nodeKey -> cached card record
    this.thumbCache = new Map(); // url -> HTMLImageElement
    this.saveCounts = new Map();
    this.meta = { view: "radial" };

    this.theme = "obsidian";
    this.palette = buildThemePalette(this.theme, OP_COLORS);

    this.cam = { x: 0, y: 0, zoom: 0.72, tx: 0, ty: 0, tz: 0.72, baseScale: 0.72 };
    this.lens = { active: false, sx: 0, sy: 0, tx: 0, ty: 0, strength: 0, targetStrength: 0, radius: 148 };
    this.responseSpeed = 16;

    this.hoveredKey = null;
    this.pinnedKey = null;
    this.immersionKey = null;
    this.fullBlend = 0;
    this.filterSet = null;
    this.activeNodes = new Set();
    this.activeEdges = new Set();
    this.promotedSet = new Set();

    this.draggingCam = false;
    this.draggingNode = null;
    this.dragMoved = false;
    this.lastPointer = { x: 0, y: 0 };
    this.lastClickKey = null;
    this.lastClickTs = 0;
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

    this.resize();
    this.bindEvents();
    this.startLoop();
  }

  opColor(opId) {
    return this.palette.opHex[opId] || this.palette.defaultHex;
  }

  markDirty(all = true) {
    this.needsStep = true;
    this.dirtyEdges = true;
    this.dirtyNodes = true;
    this.dirtyLens = true;
    if (all) this.dirtyBg = true;
  }

  setTheme(theme) {
    this.theme = theme === "paper" ? "paper" : "obsidian";
    this.palette = buildThemePalette(this.theme, OP_COLORS);
    for (const card of this.domCards.values()) {
      const n = this.nodeMap.get(card.key);
      if (n) card.el.style.setProperty("--op-color", this.opColor(n.opId));
    }
    this.markDirty(true);
  }

  setLensRadius(r) {
    this.lens.radius = Math.max(0, Number(r) || 0);
    this.markDirty(true);
  }

  setResponseSpeed(speed) {
    this.responseSpeed = clamp(Number(speed) || 16, 6, 32);
    this.needsStep = true;
  }

  setFilterSet(keysSet) {
    this.filterSet = keysSet && keysSet.size ? keysSet : null;
    this.updateHighlightClasses();
    this.markDirty(false);
  }

  setPinned(key) {
    this.pinnedKey = key || null;
    this.updateHighlightClasses();
    this.markDirty(true);
  }

  expandNode(key) {
    const n = this.nodeMap.get(key);
    if (!n) return;
    this.hoveredKey = key;
    this.pinnedKey = key;
    this.immersionKey = key;
    this.cam.tx = n.tx;
    this.cam.ty = n.ty;
    this.cam.tz = this.cam.baseScale * 3.45;
    this.updateHighlightClasses();
    this.cb.onZoomChange?.(this.cam.tz);
    this.markDirty(true);
  }

  exitImmersion(restoreZoom = true) {
    if (!this.immersionKey) return false;
    const prevKey = this.immersionKey;
    this.immersionKey = null;
    if (restoreZoom) {
      const n = this.nodeMap.get(prevKey);
      this.cam.tz = Math.min(this.cam.baseScale * 1.12, this.cam.tz);
      if (n) {
        this.cam.tx = n.tx;
        this.cam.ty = n.ty;
      }
      this.cb.onZoomChange?.(this.cam.tz);
    }
    this.updateHighlightClasses();
    this.markDirty(true);
    return true;
  }

  focusNode(key, minZoomRatio = 1.22) {
    const n = this.nodeMap.get(key);
    if (!n) return;
    this.pinnedKey = key;
    this.cam.tx = n.tx;
    this.cam.ty = n.ty;
    this.cam.tz = Math.max(this.cam.tz, this.cam.baseScale * minZoomRatio);
    this.updateHighlightClasses();
    this.cb.onZoomChange?.(this.cam.tz);
    this.markDirty(true);
  }

  preloadThumb(url) {
    if (!url || this.thumbCache.has(url)) return;
    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      this.dirtyEdges = true;
      this.markDirty(false);
    };
    img.onerror = () => {
      this.thumbCache.set(url, null);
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
        pinnedDrag: false,
        micro: false,
      };
    });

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
        card.el.style.setProperty("--op-color", this.opColor(n.opId));
      }
    }

    if (this.pinnedKey && !this.nodeMap.has(this.pinnedKey)) this.pinnedKey = null;
    if (this.hoveredKey && !this.nodeMap.has(this.hoveredKey)) this.hoveredKey = null;
    if (this.immersionKey && !this.nodeMap.has(this.immersionKey)) this.immersionKey = null;

    this.updateHighlightClasses();
    this.markDirty(true);
  }

  applyLayout(layoutResult, immediate = false) {
    this.meta = layoutResult.meta || { view: "radial" };
    for (const n of this.nodes) {
      const t = layoutResult.targets.get(n.key);
      if (!t) continue;
      n.tx = t.x;
      n.ty = t.y;
      n.tw = t.w;
      n.th = t.h;
      n.talpha = t.alpha ?? 1;
      n.micro = Boolean(t.micro);
      n.pinnedDrag = false;
      const card = this.domCards.get(n.key);
      if (card) card.el.classList.toggle("is-micro", n.micro);
      if (immediate) {
        n.x = n.tx;
        n.y = n.ty;
        n.w = n.tw;
        n.h = n.th;
        n.alpha = n.talpha;
        n.inited = false;
      }
    }
    this.updateHighlightClasses();
    this.markDirty(true);
  }

  fitToView(padding = 64, rightInset = 0, immediate = false) {
    if (!this.nodes.length) return;
    let minX = Infinity,
      maxX = -Infinity,
      minY = Infinity,
      maxY = -Infinity;
    for (const n of this.nodes) {
      minX = Math.min(minX, n.tx - n.tw / 2);
      maxX = Math.max(maxX, n.tx + n.tw / 2);
      minY = Math.min(minY, n.ty - n.th / 2);
      maxY = Math.max(maxY, n.ty + n.th / 2);
    }
    const bw = Math.max(200, maxX - minX);
    const bh = Math.max(200, maxY - minY);
    const leftInset = this.vw > 1040 ? 266 : 20;
    const topInset = 76;
    const narrowSample = this.meta.sample && this.vw <= 780;
    const bottomInset = narrowSample ? 240 : 54;
    if (narrowSample) padding = 8;
    const availW = Math.max(260, this.vw - leftInset - rightInset - padding * 2);
    const availH = Math.max(220, this.vh - topInset - bottomInset - padding);
    const z = clamp(Math.min(availW / bw, availH / bh), narrowSample ? 0.10 : 0.22, 1.15);
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const offsetScreenX = (leftInset - rightInset) / 2;
    const offsetScreenY = (topInset - bottomInset) / 2;
    this.cam.baseScale = z;
    this.cam.tx = cx - offsetScreenX / z;
    this.cam.ty = cy - offsetScreenY / z;
    this.cam.tz = z;
    if (immediate) {
      this.cam.x = this.cam.tx;
      this.cam.y = this.cam.ty;
      this.cam.zoom = this.cam.tz;
    }
    this.cb.onZoomChange?.(this.cam.tz);
    this.markDirty(true);
  }

  setZoom(nextZoom, screenX = this.vw / 2, screenY = this.vh / 2) {
    const z = clamp(nextZoom, Math.min(0.2, this.cam.baseScale * 0.72), Math.max(2.1, this.cam.baseScale * 3.6));
    if (this.immersionKey && this.fullBlend > 0.15) {
      const imm = this.nodeMap.get(this.immersionKey);
      this.cam.tz = z;
      if (imm) {
        this.cam.tx = imm.tx;
        this.cam.ty = imm.ty;
      }
    } else {
      const wx = (screenX - this.vw / 2) / this.cam.tz + this.cam.tx;
      const wy = (screenY - this.vh / 2) / this.cam.tz + this.cam.ty;
      this.cam.tz = z;
      this.cam.tx = wx - (screenX - this.vw / 2) / z;
      this.cam.ty = wy - (screenY - this.vh / 2) / z;
    }
    this.cb.onZoomChange?.(z);
    this.markDirty(true);
  }

  getActiveChain(focusKey) {
    const activeNodes = new Set();
    const activeEdges = new Set();
    if (!focusKey || !this.nodeMap.has(focusKey)) return { activeNodes, activeEdges };
    activeNodes.add(focusKey);

    const walk = (k, dir) => {
      const a = this.adj.get(k);
      if (!a) return;
      for (const e of a[dir]) {
        if (activeEdges.has(e)) continue;
        activeEdges.add(e);
        const next = dir === "out" ? e.to : e.from;
        activeNodes.add(next);
        walk(next, dir);
      }
    };
    walk(focusKey, "in");
    walk(focusKey, "out");
    return { activeNodes, activeEdges };
  }

  updateHighlightClasses() {
    const focusKey = this.immersionKey || this.hoveredKey || this.pinnedKey;
    const { activeNodes, activeEdges } = this.getActiveChain(focusKey);
    this.activeNodes = activeNodes;
    this.activeEdges = activeEdges;
    this.dirtyEdges = true;
    this.dirtyNodes = true;
    this.dirtyLens = true;
  }

  hitTest(sx, sy) {
    if (this.immersionKey && this.fullBlend > 0.35) {
      const n = this.nodeMap.get(this.immersionKey);
      if (n && Math.abs(sx - n.sx) <= n.curW * 0.5 && Math.abs(sy - n.sy) <= n.curH * 0.5) {
        return n;
      }
    }
    let best = null;
    let bestScore = -Infinity;
    for (let i = 0; i < this.nodes.length; i++) {
      const n = this.nodes[i];
      if (n.alpha < 0.12) continue;
      if (Math.abs(sx - n.sx) > n.curW * 0.5 + 3 || Math.abs(sy - n.sy) > n.curH * 0.5 + 3) continue;
      const tierScore =
        n.key === this.hoveredKey
          ? 100
          : n.key === this.pinnedKey
          ? 90
          : n.att * 40 + (n.kind === "operation" ? 16 : n.kind === "domain" ? 14 : n.kind === "technique" ? 12 : 8);
      if (tierScore > bestScore) {
        bestScore = tierScore;
        best = n;
      }
    }
    return best;
  }

  setHovered(node) {
    const nextKey = node ? node.key : null;
    if (nextKey === this.hoveredKey) return;
    this.hoveredKey = nextKey;
    this.updateHighlightClasses();
    if (node) playHover();
    this.cb.onHover?.(node || null);
    this.markDirty(true);
  }

  ensureDomCard(n) {
    let card = this.domCards.get(n.key);
    if (card) return card;

    const el = document.createElement("article");
    el.className = `graph-node node-${n.kind}${n.micro ? " is-micro" : ""}`;
    el.dataset.key = n.key;
    el.style.setProperty("--op-color", this.opColor(n.opId));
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
      const url = previewUrl(ref);
      const thumbHtml = `${url ? `<img class="save-thumb" src="${esc(url)}" alt="${esc(ref.title)}" decoding="async">` : ""}
           <div class="save-fallback">
             <span class="save-fallback-glyph">${glyphSvg("technique", primaryTechId, "glyph glyph-lg")}</span>
             <span class="save-fallback-domain">${esc(dom || ref.medium || "reference")}</span>
           </div>`;
      bodyHtml = `
        <div class="node-inner save-inner">
          <div class="save-media">${thumbHtml}</div>
          <div class="save-meta">
            <span class="save-title">${esc(ref.title)}</span>
            <span class="save-sub">${esc(ref.creator || dom || ref.medium)}</span>
          </div>
          ${basisHtml}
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
    this.domCards.set(n.key, card);
    return card;
  }

  ensureFullContent(card) {
    const token = `${this.theme}:${this.saveCounts.size}:${this.nodes.length}`;
    if (card.fullBuiltFor === token || !this.cb.buildFullHtml) return;
    card.fullEl.innerHTML = this.cb.buildFullHtml(card.node);
    card.fullBuiltFor = token;
  }

  bindEvents() {
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.stage);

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
      if (e.target !== this.stage || this.immersionKey || !this.nodes.length) return;
      if (e.key === "ArrowRight" || e.key === "ArrowDown" || e.key === "ArrowLeft" || e.key === "ArrowUp") {
        e.preventDefault();
        const delta = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : -1;
        const curIdx = this.pinnedKey ? this.nodes.findIndex((n) => n.key === this.pinnedKey) : -1;
        const nextIdx = (curIdx + delta + this.nodes.length) % this.nodes.length;
        const nextNode = this.nodes[nextIdx];
        this.focusNode(nextNode.key, 1.0);
        playPin();
        this.cb.onPin?.(nextNode);
      } else if (e.key === "Enter" && this.pinnedKey) {
        e.preventDefault();
        const node = this.nodeMap.get(this.pinnedKey);
        if (node) {
          this.expandNode(node.key);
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
        this.expandNode(key);
        const n = this.nodeMap.get(key);
        if (n) this.cb.onPin?.(n);
        return;
      }
      const orbitBtn = target.closest("[data-orbit]");
      if (orbitBtn?.dataset.orbit) {
        e.stopPropagation();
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

    this.stage.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      const target = e.target instanceof Element ? e.target : null;
      if (this.immersionKey && this.fullBlend > 0.35 && target?.closest(".node-full a, .node-full button, .node-full-scroll")) {
        return;
      }

      const sx = e.clientX - this.rect.left;
      const sy = e.clientY - this.rect.top;
      this.lastPointer = { x: e.clientX, y: e.clientY };
      this.dragMoved = false;

      const hit = !this.spaceDown ? this.hitTest(sx, sy) : null;
      if (hit && !(this.immersionKey === hit.key && this.fullBlend > 0.35)) {
        this.draggingNode = hit;
        this.stage.setPointerCapture(e.pointerId);
        return;
      }

      this.draggingCam = true;
      this.stage.classList.add("is-panning");
      this.stage.setPointerCapture(e.pointerId);
    });

    this.stage.addEventListener("pointermove", (e) => {
      const sx = e.clientX - this.rect.left;
      const sy = e.clientY - this.rect.top;
      this.lens.active = true;
      this.lens.tx = sx;
      this.lens.ty = sy;
      this.lens.targetStrength = this.fullBlend > 0.55 ? 0 : 1;

      if (this.draggingNode) {
        const dx = e.clientX - this.lastPointer.x;
        const dy = e.clientY - this.lastPointer.y;
        if (Math.hypot(dx, dy) > 2) this.dragMoved = true;
        this.lastPointer = { x: e.clientX, y: e.clientY };
        const n = this.draggingNode;
        n.tx += dx / this.cam.zoom;
        n.ty += dy / this.cam.zoom;
        n.x = n.tx;
        n.y = n.ty;
        n.pinnedDrag = true;
        this.markDirty(false);
        return;
      }

      if (this.draggingCam) {
        const dx = e.clientX - this.lastPointer.x;
        const dy = e.clientY - this.lastPointer.y;
        if (Math.hypot(dx, dy) > 2) this.dragMoved = true;
        this.lastPointer = { x: e.clientX, y: e.clientY };
        this.cam.tx -= dx / this.cam.zoom;
        this.cam.ty -= dy / this.cam.zoom;
        this.cam.x = this.cam.tx;
        this.cam.y = this.cam.ty;
        this.markDirty(true);
        return;
      }

      const hit = this.fullBlend > 0.55 ? null : this.hitTest(sx, sy);
      if (hit) this.setHovered(hit);
      this.stage.style.cursor = hit ? "pointer" : "grab";
      this.markDirty(true);
    });

    this.stage.addEventListener("pointerup", (e) => {
      const wasNode = this.draggingNode;
      const wasCam = this.draggingCam;
      if (wasNode || wasCam) {
        try {
          this.stage.releasePointerCapture(e.pointerId);
        } catch {
          // already released
        }
      }
      this.draggingNode = null;
      this.draggingCam = false;
      this.stage.classList.remove("is-panning");

      if (wasNode && !this.dragMoved) {
        const now = performance.now();
        const isDouble = this.lastClickKey === wasNode.key && now - this.lastClickTs < 340;
        this.lastClickKey = wasNode.key;
        this.lastClickTs = now;
        if (isDouble || this.pinnedKey === wasNode.key) {
          this.expandNode(wasNode.key);
          this.cb.onPin?.(wasNode);
        } else {
          this.pinnedKey = wasNode.key;
          this.updateHighlightClasses();
          playPin();
          this.cb.onPin?.(wasNode);
          this.markDirty(true);
        }
      } else if (wasCam && !this.dragMoved) {
        if (this.immersionKey) {
          this.exitImmersion(true);
        } else if (this.pinnedKey || this.hoveredKey) {
          this.setHovered(null);
          this.pinnedKey = null;
          this.updateHighlightClasses();
          this.cb.onPin?.(null);
          this.markDirty(true);
        }
      }
    });

    this.stage.addEventListener("pointerleave", () => {
      this.lens.active = false;
      this.lens.targetStrength = 0;
      this.markDirty(true);
    });

    const blockNativePinch = (e) => e.preventDefault();
    this.stage.addEventListener("gesturestart", blockNativePinch, { passive: false });
    this.stage.addEventListener("gesturechange", blockNativePinch, { passive: false });
    this.stage.addEventListener("gestureend", blockNativePinch, { passive: false });

    this.stage.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        const sx = e.clientX - this.rect.left;
        const sy = e.clientY - this.rect.top;
        const rate = e.ctrlKey ? 0.008 : 0.0017;
        this.setZoom(this.cam.tz * Math.exp(-e.deltaY * rate), sx, sy);
      },
      { passive: false }
    );
  }

  resize() {
    const r = this.stage.getBoundingClientRect();
    this.rect = { left: r.left, top: r.top, width: Math.max(320, r.width), height: Math.max(240, r.height) };
    this.vw = this.rect.width;
    this.vh = this.rect.height;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    for (const c of [this.bgCanvas, this.edgeCanvas, this.lensCanvas]) {
      c.width = Math.round(this.vw * this.dpr);
      c.height = Math.round(this.vh * this.dpr);
      c.style.width = `${this.vw}px`;
      c.style.height = `${this.vh}px`;
    }
    this.markDirty(true);
  }

  startLoop() {
    const tick = (nowMs) => {
      const dt = Math.min(0.04, Math.max(0.001, (nowMs - (this.lastMs || nowMs)) / 1000));
      this.lastMs = nowMs;

      if (this.needsStep && !this.step(dt)) {
        this.needsStep = false;
      }

      if (this.dirtyBg) {
        const focusNode = this.hoveredKey ? this.nodeMap.get(this.hoveredKey) : this.pinnedKey ? this.nodeMap.get(this.pinnedKey) : null;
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
          nodes: this.nodes,
          nodeMap: this.nodeMap,
          edges: this.edges,
          edgesByOp: this.edgesByOp,
          hasFocus: Boolean(this.immersionKey || this.hoveredKey || this.pinnedKey),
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
        const focusNode = this.draggingNode || (this.hoveredKey ? this.nodeMap.get(this.hoveredKey) : this.pinnedKey ? this.nodeMap.get(this.pinnedKey) : null);
        drawReticleAndBrackets(this.lensCtx, {
          vw: this.vw,
          vh: this.vh,
          dpr: this.dpr,
          lens: this.lens,
          fullBlend: this.fullBlend,
          palette: this.palette,
          focusNode,
          immersionKey: this.immersionKey,
          draggingCam: this.draggingCam,
          draggingNode: this.draggingNode,
        });
        this.dirtyLens = false;
      }

      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  step(dt) {
    const rate = this.responseSpeed * 0.68;
    const k = 1 - Math.exp(-rate * dt);
    const camK = 1 - Math.exp(-Math.min(26, rate * 1.25) * dt);
    const attK = 1 - Math.exp(-Math.min(24, rate * 1.15) * dt);
    let moving = false;

    const dxCam = this.cam.tx - this.cam.x;
    const dyCam = this.cam.ty - this.cam.y;
    const dzCam = this.cam.tz - this.cam.zoom;
    if (Math.abs(dxCam) > 0.05 || Math.abs(dyCam) > 0.05 || Math.abs(dzCam) > 0.0005) {
      this.cam.x += dxCam * camK;
      this.cam.y += dyCam * camK;
      this.cam.zoom += dzCam * camK;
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
      if (this.lens.active && !this.draggingCam && !this.draggingNode) {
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
    const useLens = this.lens.strength > 0.02 && this.lens.radius > 10 && !this.draggingCam && !this.draggingNode;

    let bestProxKey = null;
    let bestProx = 0;
    for (let i = 0; i < this.nodes.length; i++) {
      const n = this.nodes[i];
      if (!n.pinnedDrag) {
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
      if (useLens) {
        const dist = Math.hypot(n.bsx - this.lens.sx, n.bsy - this.lens.sy);
        if (dist < this.lens.radius) {
          prox = smoothstep(1 - dist / this.lens.radius) * this.lens.strength;
          if (prox > bestProx) {
            bestProx = prox;
            bestProxKey = n.key;
          }
        }
      }
      n._prox = prox;
    }

    if (relZoom >= IMM_ON_ZOOM && !this.draggingNode && !this.draggingCam) {
      if (!this.immersionKey) {
        this.immersionKey = this.hoveredKey || this.pinnedKey || bestProxKey || null;
        if (this.immersionKey) {
          this.updateHighlightClasses();
          this.lens.targetStrength = 0;
          this.cb.onImmersionChange?.(this.nodeMap.get(this.immersionKey));
        }
      }
    } else if (relZoom < IMM_OFF_ZOOM && this.immersionKey) {
      this.immersionKey = null;
      this.updateHighlightClasses();
      this.cb.onImmersionChange?.(null);
    }

    const growProgress = this.immersionKey ? clamp01((relZoom - IMM_ON_ZOOM) / 1.95) : 0;
    const sizeBlend = Math.pow(growProgress, 1.15);
    const centerBlend = smoothstep((growProgress - 0.12) / 0.78);
    const nextFullBlend = smoothstep((growProgress - 0.30) / 0.55);
    if (Math.abs(nextFullBlend - this.fullBlend) > 0.002) {
      this.fullBlend = nextFullBlend;
      moving = true;
    } else {
      this.fullBlend = nextFullBlend;
    }

    const fullW = Math.min(1040, this.vw - 44);
    const fullH = Math.max(360, this.vh - 108);
    const fullCX = this.vw * 0.5;
    const fullCY = this.vh * 0.5 + 8;

    const focusKey = this.immersionKey || this.hoveredKey || this.pinnedKey;
    for (let i = 0; i < this.nodes.length; i++) {
      const n = this.nodes[i];
      const isImm = n.key === this.immersionKey && growProgress > 0.001;
      const isFocal = n.key === focusKey;
      const tAtt = isImm || n.key === this.hoveredKey || n.key === this.pinnedKey ? 1 : n._prox * 0.55;
      const attDiff = tAtt - n.att;
      if (Math.abs(attDiff) > 0.003) {
        n.att += attDiff * attK;
        moving = true;
      } else {
        n.att = tAtt;
      }

      let curW = n.w * this.cam.zoom;
      let curH = n.h * this.cam.zoom;
      if (isFocal) {
        const mid = MID_CARD_SIZE[n.kind] || MID_CARD_SIZE.technique;
        const growT = Math.pow(n.att, 0.9);
        const targetMidW = Math.max(curW, mid.w);
        const targetMidH = Math.max(curH, mid.h);
        curW = curW + (targetMidW - curW) * growT;
        curH = curH + (targetMidH - curH) * growT;
        if (isImm) {
          curW = curW + (fullW - curW) * sizeBlend;
          curH = curH + (fullH - curH) * sizeBlend;
        }
      } else {
        const hasImage = n.kind === "save" && previewUrl(n.data, "small");
        const boost = 1 + n.att * (hasImage ? (n.micro ? 1.6 : 0.85) : n.micro ? 0.35 : 0.12);
        curW *= boost;
        curH *= boost;
      }
      n.curW = curW;
      n.curH = curH;

      let txS = n.bsx;
      let tyS = n.bsy;
      if (isFocal && !isImm && n.att > 0.32) {
        const left = this.vw > 1040 && n.kind === "save" && tyS < 380 + curH / 2 ? 268 : 16;
        const right = n.kind === "save" ? this.cb.rightInset?.() ?? 16 : 16;
        const minX = left + curW * 0.5;
        const maxX = this.vw - right - curW * 0.5;
        const minY = 62 + curH * 0.5;
        const maxY = this.vh - (this.vw <= 780 ? 260 : 48) - curH * 0.5;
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
    if (focalNode && sepFade > 0.01 && focalNode.att > 0.18 && !this.draggingCam) {
      const fx = focalNode._txS;
      const fy = focalNode._tyS;
      const strength = smoothstep((focalNode.att - 0.18) / 0.55) * sepFade;
      for (let i = 0; i < this.nodes.length; i++) {
        const n = this.nodes[i];
        if (n === focalNode || n.pinnedDrag) continue;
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

    for (let i = 0; i < this.nodes.length; i++) {
      const n = this.nodes[i];
      if (!n.inited || this.draggingCam || this.draggingNode === n) {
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
    }

    if (moving) {
      this.dirtyBg = this.dirtyEdges = this.dirtyNodes = this.dirtyLens = true;
    }
    return moving;
  }

  getPromotedSet() {
    const promoted = new Set();
    const add = (k) => {
      if (k && this.nodeMap.has(k) && promoted.size < MAX_PROMOTED_DOM) promoted.add(k);
    };
    add(this.immersionKey);
    add(this.hoveredKey);
    add(this.pinnedKey);
    if (this.draggingNode) add(this.draggingNode.key);
    if (this.fullBlend > 0.72) return promoted;

    const candidates = [];
    for (const n of this.nodes) {
      // Keep neighboring saves on canvas: the small image is enough until focus.
      if (n.kind === "save" || promoted.has(n.key) || n.alpha < 0.08) continue;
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
    const hasFocus = Boolean(this.immersionKey || this.hoveredKey || this.pinnedKey);
    const hasFilter = Boolean(this.filterSet);
    const bgNodeOpacity = 1 - smoothstep((this.fullBlend - 0.12) / 0.65);

    for (const [key, card] of this.domCards.entries()) {
      if (!promoted.has(key)) {
        if (card.vis) {
          card.el.style.display = "none";
          card.vis = false;
        }
        if (card.clsMask & 32) {
          card.el.classList.remove("is-fullscreen-panel");
          card.fullEl.hidden = true;
          card.clsMask &= ~32;
        }
      }
    }

    for (const key of promoted) {
      const n = this.nodeMap.get(key);
      if (!n) continue;
      const card = this.ensureDomCard(n);
      // Touch LRU order
      this.domCards.delete(key);
      this.domCards.set(key, card);

      const { el } = card;
      const isImm = key === this.immersionKey;
      const w = Math.max(24, Math.round(n.curW));
      const h = Math.max(18, Math.round(n.curH));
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
      const isActive = hasFocus && this.activeNodes.has(key);
      const isPinned = key === this.pinnedKey;
      const isHovered = key === this.hoveredKey;
      const isDimmed = !isImm && !isHovered && !isPinned && hasFilter && !isMatch;
      const isFull = isImm && this.fullBlend > 0.35;

      const opStr = isImm ? "1" : (n.alpha * bgNodeOpacity * (isDimmed ? 0.24 : 1)).toFixed(2);
      if (card.op !== opStr) {
        el.style.opacity = opStr;
        card.op = opStr;
      }

      const zStr = isImm ? "105" : isHovered ? "60" : isPinned ? "50" : isActive ? "30" : "18";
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
        (isFull ? 32 : 0);
      if (card.clsMask !== mask) {
        el.classList.toggle("is-active", Boolean(mask & 1));
        el.classList.toggle("is-pinned", Boolean(mask & 2));
        el.classList.toggle("is-hovered", Boolean(mask & 4));
        el.classList.toggle("is-match", Boolean(mask & 8));
        el.classList.toggle("is-dimmed", Boolean(mask & 16));
        el.classList.toggle("is-fullscreen-panel", Boolean(mask & 32));
        if (mask & 32) {
          this.ensureFullContent(card);
          card.fullEl.hidden = false;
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
