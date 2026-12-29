/**
 * Minimal headless DOM/Canvas harness and synthetic multi-image fixtures
 * for testing GraphEngine handoff and Brief-filtering contracts under node:test.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { buildTaxonomyIndex, normalizeRef } from "../../js/data.js";
import { buildGraphNodes, buildEdges, computeLayout } from "../../js/layouts.js";
import { withImages } from "../../js/previews.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

export function loadPublicDataset() {
  const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), "utf8"));
  const taxonomy = readJson("data/taxonomy.json");
  const refsJson = readJson("data/references.json");
  const index = buildTaxonomyIndex(taxonomy);
  const curated = refsJson.references.map((r) => normalizeRef(index, r, "seed"));
  const imageSaves = withImages(curated);
  return { index, curated, imageSaves };
}

/**
 * Deterministic synthetic saves spanning multiple operations and secondary tags
 * so QA tests never depend on private media.
 */
export function buildSyntheticSaves(index) {
  const specs = [
    { id: "syn-a", title: "Synthetic Alpha", creator: "@qa", technique_ids: ["spatial-index"], image_url: "assets/thumbs/syn-a.webp" },
    { id: "syn-b", title: "Synthetic Beta", creator: "@qa", technique_ids: ["zoom-as-navigation"], image_url: "assets/thumbs/syn-b.webp" },
    { id: "syn-c", title: "Synthetic Gamma", creator: "@qa", technique_ids: ["chiaroscuro-pool"], image_url: "assets/thumbs/syn-c.webp" },
    { id: "syn-d", title: "Synthetic Delta", creator: "@qa", technique_ids: ["scale-dominance"], image_url: "assets/thumbs/syn-d.webp" },
    { id: "syn-e", title: "Synthetic Epsilon", creator: "@qa", technique_ids: ["chromatic-anchor"], image_url: "assets/thumbs/syn-e.webp" },
    { id: "syn-f", title: "Synthetic Zeta", creator: "@qa", technique_ids: ["layer-peel"], image_url: "assets/thumbs/syn-f.webp" },
    { id: "syn-g", title: "Synthetic Eta", creator: "@qa", technique_ids: ["motif-echo"], image_url: "assets/thumbs/syn-g.webp" },
    { id: "syn-h", title: "Synthetic Theta (secondary reveal)", creator: "@qa", technique_ids: ["deep-establishing", "layer-peel"], image_url: "assets/thumbs/syn-h.webp" },
  ];
  return specs.map((s) => normalizeRef(index, { ...s, medium: "image" }, "seed"));
}

function makeClassList() {
  const set = new Set();
  return {
    add: (...names) => names.forEach((n) => set.add(n)),
    remove: (...names) => names.forEach((n) => set.delete(n)),
    contains: (n) => set.has(n),
    toggle: (n, force) => {
      if (force === undefined) {
        if (set.has(n)) {
          set.delete(n);
          return false;
        }
        set.add(n);
        return true;
      }
      if (force) set.add(n);
      else set.delete(n);
      return Boolean(force);
    },
    values: () => [...set],
  };
}

function makeStyle() {
  const map = new Map();
  return new Proxy(
    {
      setProperty: (k, v) => map.set(k, String(v)),
      getPropertyValue: (k) => map.get(k) || "",
    },
    {
      get(target, prop) {
        if (prop in target) return target[prop];
        return map.get(String(prop)) || "";
      },
      set(_target, prop, value) {
        map.set(String(prop), String(value));
        return true;
      },
    }
  );
}

class FakeElement {
  constructor(tagName = "div", rect = { left: 0, top: 0, width: 1204, height: 954 }) {
    this.tagName = tagName.toUpperCase();
    this.dataset = {};
    this.style = makeStyle();
    this.classList = makeClassList();
    this.children = [];
    this.parentNode = null;
    this.attributes = new Map();
    this.listeners = new Map();
    this.hidden = false;
    this.textContent = "";
    this._innerHTML = "";
    this._rect = { ...rect, right: rect.left + rect.width, bottom: rect.top + rect.height };
  }

  get innerHTML() {
    return this._innerHTML;
  }

  set innerHTML(val) {
    this._innerHTML = String(val);
    this._fullEl = null;
  }

  setAttribute(k, v) {
    this.attributes.set(k, String(v));
  }

  removeAttribute(k) {
    this.attributes.delete(k);
  }

  getAttribute(k) {
    return this.attributes.get(k) ?? null;
  }

  appendChild(child) {
    child.parentNode = this;
    this.children.push(child);
    return child;
  }

  remove() {
    if (!this.parentNode) return;
    this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
    this.parentNode = null;
  }

  querySelector(selector) {
    if (selector === ".node-full") {
      if (!this._fullEl) {
        this._fullEl = new FakeElement("div", { left: 0, top: 0, width: 0, height: 0 });
        this._fullEl.hidden = true;
      }
      return this._fullEl;
    }
    if (selector === ".node-badge") return null;
    return null;
  }

  closest() {
    return null;
  }

  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }

  dispatchEvent(event) {
    if (!event.target) event.target = this;
    if (!event.preventDefault) event.preventDefault = () => {};
    if (!event.stopPropagation) event.stopPropagation = () => {};
    for (const fn of this.listeners.get(event.type) || []) {
      fn(event);
    }
  }

  focus() { document.activeElement = this; }
  setPointerCapture() {}
  releasePointerCapture() {}

  getBoundingClientRect() {
    return { ...this._rect };
  }
}

/**
 * Records Canvas 2D draw operations so QA assertions can read the actual
 * rendered corner-bracket bounds emitted by drawSelectionBrackets().
 */
function makeRecordingContext2D() {
  let subpaths = [];
  let current = null;
  const strokes = [];

  const ctx = {
    save() {},
    restore() {},
    setTransform() {},
    clearRect() {
      strokes.length = 0;
      subpaths = [];
      current = null;
    },
    beginPath() {
      subpaths = [];
      current = null;
    },
    closePath() {},
    moveTo(x, y) {
      current = [{ x, y }];
      subpaths.push(current);
    },
    lineTo(x, y) {
      if (!current) {
        current = [{ x, y }];
        subpaths.push(current);
      } else {
        current.push({ x, y });
      }
    },
    arc() {},
    arcTo() {},
    ellipse() {},
    rect() {},
    bezierCurveTo() {},
    fillRect() {},
    fill() {},
    clip() {},
    drawImage() {},
    createPattern() { return {}; },
    fillText() {},
    strokeText() {},
    setLineDash() {},
    measureText(text) {
      return { width: String(text || "").length * 6 };
    },
    stroke() {
      strokes.push(subpaths.map((sp) => sp.map((p) => ({ ...p }))));
    },
    _getStrokes: () => strokes,
  };
  return ctx;
}

class FakeCanvas extends FakeElement {
  constructor(width, height) {
    super("canvas", { left: 0, top: 0, width, height });
    this.width = width;
    this.height = height;
    this._ctx = makeRecordingContext2D();
  }

  getContext(type) {
    return type === "2d" ? this._ctx : null;
  }
}

export function installDomStubs() {
  const prev = {
    document: globalThis.document,
    window: globalThis.window,
    Element: globalThis.Element,
    ResizeObserver: globalThis.ResizeObserver,
    requestAnimationFrame: globalThis.requestAnimationFrame,
    cancelAnimationFrame: globalThis.cancelAnimationFrame,
    getComputedStyle: globalThis.getComputedStyle,
    Image: globalThis.Image,
    performance: globalThis.performance,
  };

  let now = 1000;
  let nextRafId = 1;
  const rafQueue = new Map();

  const rootEl = new FakeElement("html", { left: 0, top: 0, width: 1204, height: 954 });

  const winListeners = new Map();
  globalThis.Element = FakeElement;
  globalThis.window = {
    devicePixelRatio: 1,
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    removeEventListener() {},
    dispatchEvent(event) {
      for (const fn of winListeners.get(event.type) || []) fn(event);
    },
  };
  globalThis.document = {
    documentElement: rootEl,
    createElement(tag) {
      if (tag === "canvas") return new FakeCanvas(0, 0);
      return new FakeElement(tag, { left: 0, top: 0, width: 0, height: 0 });
    },
  };
  globalThis.ResizeObserver = class {
    observe() {}
    disconnect() {}
  };
  globalThis.getComputedStyle = () => ({
    getPropertyValue(prop) {
      if (prop === "--ink") return "#eceae4";
      if (prop === "--node-bg") return "#0f131a";
      if (prop === "--graph-label") return "rgba(236,234,228,0.34)";
      return "";
    },
  });
  globalThis.requestAnimationFrame = (cb) => {
    const id = nextRafId++;
    rafQueue.set(id, cb);
    return id;
  };
  globalThis.cancelAnimationFrame = (id) => {
    rafQueue.delete(id);
  };
  globalThis.Image = class {
    constructor() {
      this.complete = false;
      this.naturalWidth = 0;
      this.naturalHeight = 0;
      this.decoding = "async";
      this._src = "";
    }
    get src() {
      return this._src;
    }
    set src(v) {
      this._src = v;
    }
  };
  Object.defineProperty(globalThis, "performance", {
    configurable: true,
    value: { now: () => now },
  });

  function stepFrames(count = 1, dtMs = 16.67) {
    for (let i = 0; i < count; i++) {
      now += dtMs;
      const pending = [...rafQueue.values()];
      rafQueue.clear();
      for (const cb of pending) cb(now);
    }
  }

  function advanceTime(ms) {
    now += ms;
  }

  function restore() {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete globalThis[k];
      else if (k === "performance") {
        Object.defineProperty(globalThis, "performance", { configurable: true, value: v });
      } else {
        globalThis[k] = v;
      }
    }
  }

  return { stepFrames, advanceTime, restore };
}

/**
 * Resolves the node currently framed by drawSelectionBrackets corner brackets
 * by matching the emitted 4-corner polyline bounds against engine.nodes.
 */
function detectBracketsKey(lensCanvas, engine) {
  const strokes = lensCanvas._ctx._getStrokes();
  for (const stroke of strokes) {
    // drawCornerBrackets emits exactly 4 L-shaped subpaths of 3 points each.
    if (stroke.length !== 4 || !stroke.every((sp) => sp.length === 3)) continue;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const sp of stroke) {
      for (const p of sp) {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
      }
    }
    const cx = (minX + maxX) * 0.5;
    const cy = (minY + maxY) * 0.5;
    const w = maxX - minX - 10; // gap = 5 on each side
    const h = maxY - minY - 10;

    let bestKey = null;
    let bestErr = Infinity;
    for (const n of engine.nodes) {
      const err = Math.hypot(n.sx - cx, n.sy - cy) + Math.abs(n.curW - w) + Math.abs(n.curH - h);
      if (err < bestErr) {
        bestErr = err;
        bestKey = n.key;
      }
    }
    if (bestErr < 4) return bestKey;
  }
  return null;
}

export async function mountGraphHarness({
  index,
  saves,
  view = "radial",
  imagesOnly = true,
  width = 1204,
  height = 954,
  toolbarHeight = 62,
  focusKey = null,
} = {}) {
  const stubs = installDomStubs();
  const { GraphEngine } = await import("../../js/graph-engine.js");

  const stage = new FakeElement("div", { left: 0, top: 0, width, height });
  const toolbar = new FakeElement("div", { left: 0, top: height - toolbarHeight, width, height: toolbarHeight });
  const bgCanvas = new FakeCanvas(width, height);
  const edgeCanvas = new FakeCanvas(width, height);
  const lensCanvas = new FakeCanvas(width, height);
  const nodeLayer = new FakeElement("div", { left: 0, top: 0, width, height });

  const callbacks = {
    pins: [],
    immersions: [],
  };

  const engine = new GraphEngine(
    { stage, toolbar, bgCanvas, edgeCanvas, lensCanvas, nodeLayer, dismissPin: new FakeElement("button") },
    {
      buildFullHtml: (n) => `<div class="node-full-scroll"><h2>${n.label}</h2></div>`,
      onPin: (n) => callbacks.pins.push(n ? n.key : null),
      onImmersionChange: (n) => callbacks.immersions.push(n ? n.key : null),
    }
  );

  const nodes = buildGraphNodes(index, saves);
  const edges = buildEdges(index, saves);
  const saveCounts = new Map();
  for (const s of saves) {
    for (const tid of s.technique_ids) saveCounts.set(tid, (saveCounts.get(tid) || 0) + 1);
  }

  engine.setGraph(nodes, edges, saveCounts);
  const layout = computeLayout(view, index, saves, nodes, { imagesOnly, focusKey, narrow: width <= 780 });
  engine.applyLayout(layout, true);
  engine.fitToView(64, true);
  stubs.stepFrames(30);

  const pointerMove = (clientX, clientY, pointerId = 1) => {
    stage.dispatchEvent({ type: "pointermove", clientX, clientY, pointerId });
  };
  const pointerDown = (clientX, clientY, pointerId = 1) => {
    stage.dispatchEvent({ type: "pointerdown", button: 0, clientX, clientY, pointerId });
  };
  const pointerUp = (clientX, clientY, pointerId = 1) => {
    stage.dispatchEvent({ type: "pointerup", button: 0, clientX, clientY, pointerId });
  };
  const pointerLeave = () => {
    stage.dispatchEvent({ type: "pointerleave" });
  };
  const wheel = (clientX, clientY, deltaY, ctrlKey = false) => {
    stage.dispatchEvent({ type: "wheel", clientX, clientY, deltaY, ctrlKey });
  };
  const keydown = (key, extra = {}) => {
    stage.dispatchEvent({ type: "keydown", key, target: stage, ...extra });
  };

  const settle = (frames = 60, dtMs = 20) => {
    stubs.stepFrames(frames, dtMs);
  };

  const relZoom = () => engine.cam.zoom / Math.max(0.01, engine.cam.baseScale);

  const screenToWorld = (sx, sy, cam = engine.cam) => ({
    x: (sx - engine.vw * 0.5) / cam.tz + cam.tx,
    y: (sy - engine.vh * 0.5) / cam.tz + cam.ty,
  });

  /**
   * Probes who receives the next inward wheel at (sx, sy) without mutating
   * the steady-state position permanently.
   */
  const probeNextZoomRecipient = (sx, sy, targetKey, prevImmKey, deltaY = -120) => {
    const before = { ...engine.cam };
    const beforeWorldAtPtr = screenToWorld(sx, sy, before);
    wheel(sx, sy, deltaY);
    const after = { ...engine.cam };
    const afterWorldAtPtr = screenToWorld(sx, sy, after);

    // Restore camera target so probe is non-destructive.
    engine.cam.tx = before.tx;
    engine.cam.ty = before.ty;
    engine.cam.tz = before.tz;
    engine.cam.x = before.x;
    engine.cam.y = before.y;
    engine.cam.zoom = before.zoom;
    engine.markDirty(true);

    const target = engine.nodeMap.get(targetKey);
    const prev = prevImmKey ? engine.nodeMap.get(prevImmKey) : null;
    const pinnedToPrev = prev && Math.hypot(after.tx - prev.tx, after.ty - prev.ty) < 0.05;
    const pointerDrift = Math.hypot(afterWorldAtPtr.x - beforeWorldAtPtr.x, afterWorldAtPtr.y - beforeWorldAtPtr.y);
    const targetAnchored = target && Math.hypot(after.tx - target.tx, after.ty - target.ty) < Math.hypot(after.tx - (prev?.tx ?? Infinity), after.ty - (prev?.ty ?? Infinity));

    return {
      pinnedToPrev: Boolean(pinnedToPrev),
      pointerDrift,
      targetAnchored: Boolean(targetAnchored),
      recipientKey: pinnedToPrev && targetKey !== prevImmKey ? prevImmKey : targetKey,
    };
  };

  const getSnapshot = () => {
    const domHoveredKeys = [];
    const domPinnedKeys = [];
    const domActiveKeys = [];
    const domDimmedKeys = [];
    const domFullKeys = [];
    for (const [key, card] of engine.domCards.entries()) {
      if (!card.vis) continue;
      if (card.el.classList.contains("is-hovered")) domHoveredKeys.push(key);
      if (card.el.classList.contains("is-pinned")) domPinnedKeys.push(key);
      if (card.el.classList.contains("is-active")) domActiveKeys.push(key);
      if (card.el.classList.contains("is-dimmed")) domDimmedKeys.push(key);
      if (card.el.classList.contains("is-fullscreen-panel")) domFullKeys.push(key);
    }

    const activeSaveKeys = [...engine.activeNodes].filter((k) => k.startsWith("save:"));
    const saveNodes = engine.nodes.filter((n) => n.kind === "save");
    let enlargedSaveKey = null;
    let maxW = -1;
    for (const n of saveNodes) {
      // A pinned preview stays enlarged while the pointer explores other saves.
      if (engine.hoveredKey && engine.hoveredKey !== engine.pinnedKey && n.key === engine.pinnedKey) continue;
      if (n.curW > maxW) {
        maxW = n.curW;
        enlargedSaveKey = n.key;
      }
    }

    return {
      relZoom: relZoom(),
      hoveredKey: engine.hoveredKey,
      pinnedKey: engine.pinnedKey,
      immersionKey: engine.immersionKey,
      fullBlend: engine.fullBlend,
      bracketsKey: detectBracketsKey(lensCanvas, engine),
      activeSaveKeys,
      enlargedSaveKey,
      domHoveredKeys,
      domPinnedKeys,
      domActiveKeys,
      domDimmedKeys,
      domFullKeys,
      cam: { ...engine.cam },
    };
  };

  const findEmptyPoint = () => {
    const candidates = [
      [24, 24],
      [width - 24, 24],
      [24, height - toolbarHeight - 24],
      [width - 24, height - toolbarHeight - 24],
      [width * 0.5, height * 0.5],
      [width * 0.5, 42],
      [width * 0.2, 42],
      [width * 0.8, 42],
    ];
    for (const [sx, sy] of candidates) {
      const clear = engine.nodes.every(
        (n) => Math.abs(sx - n.sx) > n.curW * 0.5 + 18 || Math.abs(sy - n.sy) > n.curH * 0.5 + 18
      );
      if (clear) return { x: sx, y: sy };
    }
    return { x: 8, y: 8 };
  };

  const pickDistinctSaves = (minGapPx = 120) => {
    const savesList = engine.nodes.filter((n) => n.kind === "save" && n.sx > 80 && n.sx < width - 80 && n.sy > 80 && n.sy < height - toolbarHeight - 80);
    const picked = [];
    for (const n of savesList) {
      if (picked.every((p) => Math.hypot(p.sx - n.sx, p.sy - n.sy) >= minGapPx)) {
        picked.push(n);
      }
      if (picked.length === 3) break;
    }
    if (picked.length < 3) {
      for (const n of engine.nodes.filter((n) => n.kind === "save")) {
        if (!picked.includes(n)) picked.push(n);
        if (picked.length === 3) break;
      }
    }
    return picked;
  };

  const destroy = () => {
    engine.resizeObserver?.disconnect();
    stubs.restore();
  };

  return {
    engine,
    stage,
    callbacks,
    pointerMove,
    pointerDown,
    pointerUp,
    pointerLeave,
    wheel,
    keydown,
    settle,
    relZoom,
    probeNextZoomRecipient,
    getSnapshot,
    findEmptyPoint,
    pickDistinctSaves,
    destroy,
  };
}
