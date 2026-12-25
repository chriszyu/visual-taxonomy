/**
 * Continuous-UI spring-interpolated graph engine.
 * Renders:
 *   - #bg-canvas:   technical crosshair grid + radial rings / flow rules / matrix headers
 *   - #edge-canvas: smooth color-coded cubic-bezier threads with active-path isolation
 *   - #lens-canvas: circular optical hover aperture reticle
 *   - #node-layer:  CSS Container Query DOM nodes with continuous semantic zoom
 */

import { OP_COLORS, domainFromUrl } from "./data.js";
import { glyphSvg } from "./glyphs.js";
import { playHover, playPin } from "./sound.js";

const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])
  );

function hexToRgba(hex, alpha) {
  const h = hex.replace("#", "");
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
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
    this.meta = { view: "radial" };
    this.theme = "obsidian";

    // Camera state
    this.cam = { x: 0, y: 0, zoom: 0.72, tx: 0, ty: 0, tz: 0.72 };
    this.lens = { active: false, sx: 0, sy: 0, radius: 148 };
    this.responseSpeed = 0.16; // 0.06..0.32

    // Interaction state
    this.hoveredKey = null;
    this.pinnedKey = null;
    this.filterSet = null; // Set<nodeKey> | null (from search or brief translator)
    this.draggingCam = false;
    this.draggingNode = null;
    this.dragMoved = false;
    this.lastPointer = { x: 0, y: 0 };
    this.spaceDown = false;
    this.saveCounts = new Map();
    this.vw = 1280;
    this.vh = 800;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.rafId = 0;
    this.bindEvents();
    this.resize();
    this.startLoop();
  }

  opColor(opId) {
    const entry = OP_COLORS[opId] || OP_COLORS.differentiate;
    return this.theme === "paper" ? entry.paper : entry.obsidian;
  }

  setTheme(theme) {
    this.theme = theme;
    this.nodeMap.forEach((n) => {
      n.el.style.setProperty("--op-color", this.opColor(n.opId));
    });
  }

  setLensRadius(r) {
    this.lens.radius = Number(r) || 0;
  }

  setResponseSpeed(speed) {
    this.responseSpeed = Math.max(0.05, Math.min(0.4, Number(speed) || 0.16));
  }

  setFilterSet(keysSet) {
    this.filterSet = keysSet && keysSet.size ? keysSet : null;
  }

  setPinned(key) {
    this.pinnedKey = key || null;
    this.updateHighlightClasses();
  }

  setGraph(nodes, edges, saveCounts = new Map()) {
    this.saveCounts = saveCounts;
    const prevPos = new Map();
    for (const n of this.nodes) {
      prevPos.set(n.key, { x: n.x, y: n.y, w: n.w, h: n.h, alpha: n.alpha });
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
        vx: 0,
        vy: 0,
        pinnedDrag: false,
        micro: false,
        focal: false,
        el: null,
      };
    });

    this.nodeMap = new Map(this.nodes.map((n) => [n.key, n]));
    this.edges = edges;
    this.renderDomNodes();
    this.updateHighlightClasses();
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
      n.focal = Boolean(t.focal);
      n.pinnedDrag = false;
      n.el.classList.toggle("is-micro", n.micro);
      n.el.classList.toggle("is-focal", n.focal);
      if (immediate) {
        n.x = n.tx;
        n.y = n.ty;
        n.w = n.tw;
        n.h = n.th;
        n.alpha = n.talpha;
        n.vx = 0;
        n.vy = 0;
      }
    }
    this.updateHighlightClasses();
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
    const leftInset = this.vw > 1100 ? 118 : 20;
    const topInset = 76;
    const bottomInset = 54;
    const availW = Math.max(260, this.vw - leftInset - rightInset - padding * 2);
    const availH = Math.max(220, this.vh - topInset - bottomInset - padding);
    const z = Math.max(0.24, Math.min(1.15, Math.min(availW / bw, availH / bh)));
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    // Shift camera target so graph centers inside visible viewport area
    const offsetScreenX = (leftInset - rightInset) / 2;
    const offsetScreenY = (topInset - bottomInset) / 2;
    this.cam.tx = cx - offsetScreenX / z;
    this.cam.ty = cy - offsetScreenY / z;
    this.cam.tz = z;
    if (immediate) {
      this.cam.x = this.cam.tx;
      this.cam.y = this.cam.ty;
      this.cam.zoom = this.cam.tz;
    }
    this.cb.onZoomChange?.(this.cam.tz);
  }

  setZoom(nextZoom, screenX = this.vw / 2, screenY = this.vh / 2) {
    const z = Math.max(0.22, Math.min(2.6, nextZoom));
    const wx = (screenX - this.vw / 2) / this.cam.tz + this.cam.tx;
    const wy = (screenY - this.vh / 2) / this.cam.tz + this.cam.ty;
    this.cam.tz = z;
    this.cam.tx = wx - (screenX - this.vw / 2) / z;
    this.cam.ty = wy - (screenY - this.vh / 2) / z;
    this.cb.onZoomChange?.(z);
  }

  renderDomNodes() {
    const frag = document.createDocumentFragment();
    this.nodeLayer.innerHTML = "";

    for (const n of this.nodes) {
      const el = document.createElement("article");
      el.className = `graph-node node-${n.kind}`;
      el.dataset.key = n.key;
      el.style.setProperty("--op-color", this.opColor(n.opId));
      el.setAttribute("role", "button");
      el.setAttribute("tabindex", n.kind === "save" && n.data.origin === "archive" ? "-1" : "0");
      el.setAttribute("aria-label", `${n.kind}: ${n.label}`);

      if (n.kind === "operation") {
        el.innerHTML = `
          <div class="node-inner op-inner">
            <span class="node-glyph">${glyphSvg("operation", n.id)}</span>
            <span class="node-label">${esc(n.label)}</span>
          </div>`;
      } else if (n.kind === "domain") {
        el.innerHTML = `
          <div class="node-inner dom-inner">
            <span class="node-glyph">${glyphSvg("domain", n.domId)}</span>
            <span class="node-label">${esc(n.label)}</span>
          </div>`;
      } else if (n.kind === "technique") {
        const count = this.saveCounts.get(n.id) || 0;
        el.innerHTML = `
          <div class="node-inner tech-inner">
            <div class="tech-head">
              <span class="node-glyph">${glyphSvg("technique", n.id)}</span>
              <span class="node-label">${esc(n.label)}</span>
              ${count ? `<span class="node-badge">${count}</span>` : ""}
            </div>
            <div class="tech-detail">
              <p class="tech-path">${esc(n.data.operation.name)} · ${esc(n.data.domain.name)}</p>
              <p class="tech-comm">${esc(n.data.technique.communicates)}</p>
            </div>
            <div class="tech-deep">
              <p class="tech-def">${esc(n.data.technique.definition)}</p>
            </div>
          </div>`;
      } else {
        const ref = n.data;
        const dom = domainFromUrl(ref.url || ref.source_post);
        const primaryTechId = ref.technique_ids[0] || "";
        const thumbHtml = ref.image_url
          ? `<img class="save-thumb" src="${esc(ref.image_url)}" alt="${esc(ref.title)}" loading="lazy" decoding="async">`
          : `<div class="save-fallback">
               <span class="save-fallback-glyph">${glyphSvg("technique", primaryTechId, "glyph glyph-lg")}</span>
               <span class="save-fallback-domain">${esc(dom || ref.medium || "reference")}</span>
             </div>`;
        el.innerHTML = `
          <div class="node-inner save-inner">
            <div class="save-media">${thumbHtml}</div>
            <div class="save-meta">
              <span class="save-title">${esc(ref.title)}</span>
              <span class="save-sub">${esc(ref.creator || dom || ref.medium)}</span>
            </div>
          </div>`;
      }

      el.addEventListener("pointerenter", () => {
        if (this.draggingCam || this.draggingNode) return;
        this.hoveredKey = n.key;
        this.updateHighlightClasses();
        playHover();
        this.cb.onHover?.(n);
      });
      el.addEventListener("pointerleave", () => {
        if (this.hoveredKey === n.key) {
          this.hoveredKey = null;
          this.updateHighlightClasses();
          this.cb.onHover?.(null);
        }
      });
      el.addEventListener("pointerdown", (e) => {
        if (e.button !== 0 || this.spaceDown) return;
        e.stopPropagation();
        this.draggingNode = n;
        this.dragMoved = false;
        this.lastPointer = { x: e.clientX, y: e.clientY };
        el.setPointerCapture(e.pointerId);
      });
      el.addEventListener("pointermove", (e) => {
        if (this.draggingNode !== n) return;
        const dx = e.clientX - this.lastPointer.x;
        const dy = e.clientY - this.lastPointer.y;
        if (Math.hypot(dx, dy) > 2) this.dragMoved = true;
        this.lastPointer = { x: e.clientX, y: e.clientY };
        n.tx += dx / this.cam.zoom;
        n.ty += dy / this.cam.zoom;
        n.x = n.tx;
        n.y = n.ty;
        n.pinnedDrag = true;
      });
      el.addEventListener("pointerup", (e) => {
        if (this.draggingNode !== n) return;
        el.releasePointerCapture(e.pointerId);
        this.draggingNode = null;
        if (!this.dragMoved) {
          if (this.pinnedKey === n.key) {
            this.cb.onInspect?.(n);
          } else {
            this.pinnedKey = n.key;
            this.updateHighlightClasses();
            playPin();
            this.cb.onPin?.(n);
          }
        }
      });
      el.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          this.pinnedKey = n.key;
          this.updateHighlightClasses();
          playPin();
          this.cb.onPin?.(n);
        }
      });

      n.el = el;
      frag.appendChild(el);
    }

    this.nodeLayer.appendChild(frag);
  }

  getActiveChain(focusKey) {
    const activeNodes = new Set();
    const activeEdges = new Set();
    if (!focusKey) return { activeNodes, activeEdges };
    activeNodes.add(focusKey);

    const n = this.nodeMap.get(focusKey);
    if (!n) return { activeNodes, activeEdges };

    if (n.kind === "operation") {
      for (const e of this.edges) {
        if (e.opId === n.id) {
          activeEdges.add(e);
          activeNodes.add(e.from);
          activeNodes.add(e.to);
        }
      }
    } else if (n.kind === "domain") {
      const opKey = `op:${n.opId}`;
      activeNodes.add(opKey);
      for (const e of this.edges) {
        if (e.to === n.key && e.kind === "op-dom") activeEdges.add(e);
        if (e.from === n.key && e.kind === "dom-tech") {
          activeEdges.add(e);
          activeNodes.add(e.to);
          for (const e2 of this.edges) {
            if (e2.from === e.to && e2.kind === "tech-save") {
              activeEdges.add(e2);
              activeNodes.add(e2.to);
            }
          }
        }
      }
    } else if (n.kind === "technique") {
      const domKey = `dom:${n.domKey}`;
      const opKey = `op:${n.opId}`;
      activeNodes.add(domKey);
      activeNodes.add(opKey);
      for (const e of this.edges) {
        if (e.from === opKey && e.to === domKey) activeEdges.add(e);
        if (e.from === domKey && e.to === n.key) activeEdges.add(e);
        if (e.from === n.key && e.kind === "tech-save") {
          activeEdges.add(e);
          activeNodes.add(e.to);
        }
      }
    } else if (n.kind === "save") {
      const techKeys = new Set();
      for (const e of this.edges) {
        if (e.to === n.key && e.kind === "tech-save") {
          activeEdges.add(e);
          activeNodes.add(e.from);
          techKeys.add(e.from);
        }
      }
      for (const tk of techKeys) {
        const tn = this.nodeMap.get(tk);
        if (!tn) continue;
        const domKey = `dom:${tn.domKey}`;
        const opKey = `op:${tn.opId}`;
        activeNodes.add(domKey);
        activeNodes.add(opKey);
        for (const e of this.edges) {
          if (e.from === domKey && e.to === tk) activeEdges.add(e);
          if (e.from === opKey && e.to === domKey) activeEdges.add(e);
        }
      }
    }
    return { activeNodes, activeEdges };
  }

  updateHighlightClasses() {
    const focusKey = this.hoveredKey || this.pinnedKey;
    const { activeNodes, activeEdges } = this.getActiveChain(focusKey);
    this.activeEdges = activeEdges;
    const hasFocus = Boolean(focusKey);
    const hasFilter = Boolean(this.filterSet);

    for (const n of this.nodes) {
      const isMatch = !hasFilter || this.filterSet.has(n.key);
      const isActive = hasFocus && activeNodes.has(n.key);
      const isPinned = n.key === this.pinnedKey;
      const isHovered = n.key === this.hoveredKey;
      const isDimmed = (hasFocus && !activeNodes.has(n.key)) || (!hasFocus && hasFilter && !isMatch);

      n.el.classList.toggle("is-active", isActive);
      n.el.classList.toggle("is-pinned", isPinned);
      n.el.classList.toggle("is-hovered", isHovered);
      n.el.classList.toggle("is-match", hasFilter && isMatch);
      n.el.classList.toggle("is-dimmed", isDimmed);
      n.el.style.zIndex = isHovered ? "50" : isPinned ? "40" : isActive ? "25" : n.kind === "operation" ? "16" : n.kind === "domain" ? "14" : n.kind === "technique" ? "12" : "8";
    }
  }

  bindEvents() {
    window.addEventListener("resize", () => this.resize());
    window.addEventListener("keydown", (e) => {
      if (e.code === "Space" && !/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) {
        this.spaceDown = true;
        this.stage.classList.add("is-grab");
      }
    });
    window.addEventListener("keyup", (e) => {
      if (e.code === "Space") {
        this.spaceDown = false;
        this.stage.classList.remove("is-grab");
      }
    });

    this.stage.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      this.draggingCam = true;
      this.dragMoved = false;
      this.lastPointer = { x: e.clientX, y: e.clientY };
      this.stage.classList.add("is-panning");
      this.stage.setPointerCapture(e.pointerId);
    });

    this.stage.addEventListener("pointermove", (e) => {
      const rect = this.stage.getBoundingClientRect();
      this.lens.active = true;
      this.lens.sx = e.clientX - rect.left;
      this.lens.sy = e.clientY - rect.top;

      if (this.draggingCam) {
        const dx = e.clientX - this.lastPointer.x;
        const dy = e.clientY - this.lastPointer.y;
        if (Math.hypot(dx, dy) > 2) this.dragMoved = true;
        this.lastPointer = { x: e.clientX, y: e.clientY };
        this.cam.tx -= dx / this.cam.zoom;
        this.cam.ty -= dy / this.cam.zoom;
        this.cam.x = this.cam.tx;
        this.cam.y = this.cam.ty;
      }
    });

    this.stage.addEventListener("pointerup", (e) => {
      if (!this.draggingCam) return;
      this.stage.releasePointerCapture(e.pointerId);
      this.draggingCam = false;
      this.stage.classList.remove("is-panning");
      if (!this.dragMoved && this.pinnedKey) {
        this.pinnedKey = null;
        this.updateHighlightClasses();
        this.cb.onPin?.(null);
      }
    });

    this.stage.addEventListener("pointerleave", () => {
      this.lens.active = false;
    });

    this.stage.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        const rect = this.stage.getBoundingClientRect();
        const factor = Math.exp(-e.deltaY * 0.0014);
        this.setZoom(this.cam.tz * factor, e.clientX - rect.left, e.clientY - rect.top);
      },
      { passive: false }
    );
  }

  resize() {
    const rect = this.stage.getBoundingClientRect();
    this.vw = Math.max(320, rect.width || window.innerWidth);
    this.vh = Math.max(240, rect.height || window.innerHeight);
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    for (const c of [this.bgCanvas, this.edgeCanvas, this.lensCanvas]) {
      c.width = Math.round(this.vw * this.dpr);
      c.height = Math.round(this.vh * this.dpr);
      c.style.width = `${this.vw}px`;
      c.style.height = `${this.vh}px`;
    }
  }

  startLoop() {
    const tick = () => {
      this.step();
      this.drawBg();
      this.drawEdges();
      this.drawNodes();
      this.drawLens();
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  step() {
    const k = this.responseSpeed;
    // Smooth camera lerp
    this.cam.x += (this.cam.tx - this.cam.x) * Math.min(0.28, k * 1.35);
    this.cam.y += (this.cam.ty - this.cam.y) * Math.min(0.28, k * 1.35);
    this.cam.zoom += (this.cam.tz - this.cam.zoom) * Math.min(0.28, k * 1.35);

    // Smooth node spring-lerp
    for (const n of this.nodes) {
      if (!n.pinnedDrag) {
        n.x += (n.tx - n.x) * k;
        n.y += (n.ty - n.y) * k;
      }
      n.w += (n.tw - n.w) * k;
      n.h += (n.th - n.h) * k;
      n.alpha += (n.talpha - n.alpha) * k;
    }
  }

  worldToScreen(wx, wy) {
    return {
      x: (wx - this.cam.x) * this.cam.zoom + this.vw / 2,
      y: (wy - this.cam.y) * this.cam.zoom + this.vh / 2,
    };
  }

  drawBg() {
    const ctx = this.bgCtx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.vw, this.vh);

    const isPaper = this.theme === "paper";
    const crossColor = isPaper ? "rgba(25,24,22,0.12)" : "rgba(236,234,228,0.095)";
    const guideColor = isPaper ? "rgba(25,24,22,0.08)" : "rgba(236,234,228,0.065)";
    const labelColor = isPaper ? "rgba(25,24,22,0.38)" : "rgba(236,234,228,0.32)";

    // Technical + crosshair grid anchored in world space
    const stepWorld = 120;
    const stepPx = stepWorld * this.cam.zoom;
    if (stepPx > 26) {
      const startWX = Math.floor((this.cam.x - this.vw / (2 * this.cam.zoom)) / stepWorld) * stepWorld;
      const endWX = this.cam.x + this.vw / (2 * this.cam.zoom) + stepWorld;
      const startWY = Math.floor((this.cam.y - this.vh / (2 * this.cam.zoom)) / stepWorld) * stepWorld;
      const endWY = this.cam.y + this.vh / (2 * this.cam.zoom) + stepWorld;
      ctx.strokeStyle = crossColor;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let wx = startWX; wx <= endWX; wx += stepWorld) {
        for (let wy = startWY; wy <= endWY; wy += stepWorld) {
          const p = this.worldToScreen(wx, wy);
          const arm = 3.5;
          ctx.moveTo(p.x - arm, p.y);
          ctx.lineTo(p.x + arm, p.y);
          ctx.moveTo(p.x, p.y - arm);
          ctx.lineTo(p.x, p.y + arm);
        }
      }
      ctx.stroke();
    }

    // View-specific structural guides
    ctx.strokeStyle = guideColor;
    ctx.fillStyle = labelColor;
    ctx.font = `600 10px "IBM Plex Mono", ui-monospace, monospace`;
    const origin = this.worldToScreen(0, 0);

    if (this.meta.view === "radial" && this.meta.radii) {
      for (const r of this.meta.radii) {
        ctx.beginPath();
        ctx.setLineDash(r > 500 ? [3, 5] : []);
        ctx.arc(origin.x, origin.y, r * this.cam.zoom, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.setLineDash([]);
    } else if (this.meta.view === "orbit" && this.meta.rings) {
      ctx.textAlign = "left";
      for (const ring of this.meta.rings) {
        ctx.beginPath();
        ctx.setLineDash([4, 6]);
        ctx.arc(origin.x, origin.y, ring.r * this.cam.zoom, 0, Math.PI * 2);
        ctx.stroke();
        const lx = origin.x + Math.cos(-0.82) * ring.r * this.cam.zoom + 6;
        const ly = origin.y + Math.sin(-0.82) * ring.r * this.cam.zoom - 4;
        ctx.fillText(ring.label, lx, ly);
      }
      ctx.setLineDash([]);
    } else if (this.meta.view === "flow" && this.meta.rows) {
      ctx.textAlign = "left";
      for (const row of this.meta.rows) {
        const pL = this.worldToScreen(-this.meta.spanX, row.y);
        const pR = this.worldToScreen(this.meta.spanX, row.y);
        ctx.beginPath();
        ctx.setLineDash([3, 6]);
        ctx.moveTo(pL.x, pL.y);
        ctx.lineTo(pR.x, pR.y);
        ctx.stroke();
        ctx.fillText(row.label, pL.x, pL.y - 8);
      }
      ctx.setLineDash([]);
    } else if (this.meta.view === "matrix" && this.meta.colHeaders) {
      ctx.textAlign = "center";
      for (const ch of this.meta.colHeaders) {
        const p = this.worldToScreen(ch.x, ch.y);
        ctx.fillText(ch.label, p.x, p.y);
      }
    }
  }

  drawEdges() {
    const ctx = this.edgeCtx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.vw, this.vh);

    const hasFocus = Boolean(this.hoveredKey || this.pinnedKey);
    const hasFilter = Boolean(this.filterSet);
    const isFlow = this.meta.view === "flow";
    const isMatrix = this.meta.view === "matrix";
    if (isMatrix && !hasFocus) return; // Keep matrix contact sheet crisp until hovered/pinned

    for (const e of this.edges) {
      const a = this.nodeMap.get(e.from);
      const b = this.nodeMap.get(e.to);
      if (!a || !b) continue;
      const isAct = hasFocus && this.activeEdges.has(e);
      const isFilterMatch = hasFilter && this.filterSet.has(e.from) && this.filterSet.has(e.to);

      let alpha = this.theme === "paper" ? 0.24 : 0.22;
      let width = e.kind === "op-dom" ? 1.5 : e.kind === "dom-tech" ? 1.0 : 0.9;
      if (hasFocus) {
        alpha = isAct ? 0.9 : this.theme === "paper" ? 0.05 : 0.045;
        width = isAct ? (e.kind === "tech-save" ? 1.75 : 2.1) : 0.8;
      } else if (hasFilter) {
        alpha = isFilterMatch ? 0.72 : 0.045;
        width = isFilterMatch ? 1.65 : 0.75;
      } else if (e.kind === "tech-save" && this.edges.length > 140) {
        alpha = this.theme === "paper" ? 0.1 : 0.085;
      }

      const p1 = this.worldToScreen(a.x, a.y);
      const p2 = this.worldToScreen(b.x, b.y);
      ctx.strokeStyle = hexToRgba(this.opColor(e.opId), alpha);
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);

      if (isFlow) {
        const midY = (p1.y + p2.y) * 0.5;
        ctx.bezierCurveTo(p1.x, midY, p2.x, midY, p2.x, p2.y);
      } else {
        const ox = this.vw / 2 - this.cam.x * this.cam.zoom;
        const oy = this.vh / 2 - this.cam.y * this.cam.zoom;
        const pull = e.kind === "tech-save" ? 0.35 : 0.22;
        const c1x = p1.x + (ox - p1.x) * (e.kind === "op-dom" ? 0.15 : -0.1) * pull;
        const c1y = p1.y + (oy - p1.y) * (e.kind === "op-dom" ? 0.15 : -0.1) * pull;
        const c2x = p2.x + (ox - p2.x) * pull * 0.5;
        const c2y = p2.y + (oy - p2.y) * pull * 0.5;
        ctx.bezierCurveTo(c1x, c1y, c2x, c2y, p2.x, p2.y);
      }
      ctx.stroke();
    }
  }

  drawNodes() {
    const useLens = this.lens.active && this.lens.radius > 10 && !this.draggingCam && !this.draggingNode;
    const focusKey = this.hoveredKey || this.pinnedKey;

    for (const n of this.nodes) {
      const p = this.worldToScreen(n.x, n.y);
      let boost = 1;
      if (useLens && n.key !== focusKey) {
        const dist = Math.hypot(p.x - this.lens.sx, p.y - this.lens.sy);
        if (dist < this.lens.radius) {
          const t = 1 - dist / this.lens.radius;
          const ease = t * t * (3 - 2 * t);
          boost = 1 + ease * (n.micro ? 0.95 : n.kind === "save" ? 0.36 : 0.42);
        }
      }
      if (n.key === this.hoveredKey && !n.focal) {
        boost = Math.max(boost, n.micro ? 2.1 : n.kind === "save" ? 1.48 : 1.56);
      }
      if (n.key === this.pinnedKey && !n.focal) {
        boost = Math.max(boost, n.micro ? 2.1 : 1.42);
      }

      const sw = Math.round(n.w * this.cam.zoom * boost);
      const sh = Math.round(n.h * this.cam.zoom * boost);
      const outOfView = p.x + sw < -120 || p.x - sw > this.vw + 120 || p.y + sh < -120 || p.y - sh > this.vh + 120;

      if (outOfView) {
        n.el.style.visibility = "hidden";
        continue;
      }
      n.el.style.visibility = "visible";
      n.el.style.width = `${Math.max(24, sw)}px`;
      n.el.style.height = `${Math.max(18, sh)}px`;
      n.el.style.transform = `translate3d(${(p.x - sw / 2).toFixed(1)}px, ${(p.y - sh / 2).toFixed(1)}px, 0)`;
      n.el.style.opacity = n.alpha.toFixed(2);
    }
  }

  drawLens() {
    const ctx = this.lensCtx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.vw, this.vh);

    if (!this.lens.active || this.lens.radius < 20 || this.draggingCam || this.draggingNode) return;
    const isPaper = this.theme === "paper";
    const stroke = isPaper ? "rgba(25,24,22,0.16)" : "rgba(236,234,228,0.14)";
    const tick = isPaper ? "rgba(25,24,22,0.34)" : "rgba(236,234,228,0.30)";
    const { sx, sy, radius: r } = this.lens;

    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = tick;
    ctx.beginPath();
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      ctx.moveTo(sx + Math.cos(a) * (r - 6), sy + Math.sin(a) * (r - 6));
      ctx.lineTo(sx + Math.cos(a) * (r + 5), sy + Math.sin(a) * (r + 5));
    }
    ctx.stroke();
  }
}
