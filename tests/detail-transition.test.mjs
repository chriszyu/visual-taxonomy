import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { buildTaxonomyIndex, normalizeRef } from "../js/data.js";
import { buildEdges, buildGraphNodes } from "../js/layouts.js";
import { registerPreviews } from "../js/previews.js";
import { isSoundEnabled, setSoundEnabled } from "../js/sound.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const taxonomy = JSON.parse(fs.readFileSync(path.join(ROOT, "data/taxonomy.json"), "utf8"));
const index = buildTaxonomyIndex(taxonomy);
const appSource = fs.readFileSync(path.join(ROOT, "js/app.js"), "utf8");
const cssSource = fs.readFileSync(path.join(ROOT, "styles.css"), "utf8");

function makeClassList() {
  const set = new Set();
  return {
    add: (...cs) => cs.forEach((c) => set.add(c)),
    remove: (...cs) => cs.forEach((c) => set.delete(c)),
    toggle: (c, force) => {
      const next = force === undefined ? !set.has(c) : Boolean(force);
      if (next) set.add(c);
      else set.delete(c);
      return next;
    },
    contains: (c) => set.has(c),
  };
}

function makeElement(tag = "div") {
  const listeners = new Map();
  const children = [];
  const attrs = new Map();
  const styleProps = new Map();
  let focused = 0;
  const el = {
    tagName: tag.toUpperCase(),
    dataset: {},
    style: {
      setProperty: (k, v) => styleProps.set(k, v),
      getPropertyValue: (k) => styleProps.get(k) || "",
    },
    classList: makeClassList(),
    hidden: false,
    isConnected: true,
    children,
    scrollTop: 0,
    scrollHeight: 0,
    clientHeight: 0,
    _rect: { left: 0, top: 0, right: 1204, bottom: 954, width: 1204, height: 954 },
    _fullEl: null,
    _queryMap: new Map(),
    get focusCount() {
      return focused;
    },
    focus() {
      focused += 1;
      if (globalThis.document) globalThis.document.activeElement = el;
    },
    get innerHTML() {
      return "";
    },
    set innerHTML(_v) {
      if (tag === "article") {
        this._fullEl = makeElement("div");
      }
    },
    getBoundingClientRect() {
      return { ...this._rect };
    },
    setAttribute(k, v) {
      attrs.set(k, String(v));
    },
    removeAttribute(k) {
      attrs.delete(k);
    },
    getAttribute(k) {
      return attrs.has(k) ? attrs.get(k) : null;
    },
    appendChild(child) {
      children.push(child);
      return child;
    },
    remove() {},
    querySelector(sel) {
      if (this._queryMap.has(sel)) return this._queryMap.get(sel);
      if (sel === ".node-full") return this._fullEl || (this._fullEl = makeElement("div"));
      return null;
    },
    closest() {
      return null;
    },
    setPointerCapture() {},
    releasePointerCapture() {},
    addEventListener(type, fn) {
      let arr = listeners.get(type);
      if (!arr) {
        arr = [];
        listeners.set(type, arr);
      }
      arr.push(fn);
    },
    dispatch(type, event = {}) {
      const ev = {
        target: el,
        defaultPrevented: false,
        preventDefault() {
          this.defaultPrevented = true;
        },
        stopPropagation() {},
        ...event,
      };
      for (const fn of listeners.get(type) || []) fn(ev);
      return ev;
    },
  };
  return el;
}

function makeCanvasCtx() {
  return {
    setTransform() {},
    clearRect() {},
    save() {},
    restore() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    arc() {},
    arcTo() {},
    bezierCurveTo() {},
    clip() {},
    fill() {},
    stroke() {},
    fillRect() {},
    drawImage() {},
    setLineDash() {},
    measureText: (t) => ({ width: String(t).length * 6 }),
    fillText() {},
  };
}

function installDomStubs({ reducedMotion = false } = {}) {
  let fakeNow = 1000;
  let audioStarts = 0;
  const orig = {
    document: globalThis.document,
    window: globalThis.window,
    getComputedStyle: globalThis.getComputedStyle,
    ResizeObserver: globalThis.ResizeObserver,
    requestAnimationFrame: globalThis.requestAnimationFrame,
    performance: globalThis.performance,
    Element: globalThis.Element,
  };
  const origNavDesc = Object.getOwnPropertyDescriptor(globalThis, "navigator");

  class FakeElement {}
  const bodyEl = makeElement("body");
  const docEl = {
    dataset: { theme: "dark" },
    style: { setProperty() {} },
  };
  globalThis.Element = FakeElement;
  globalThis.document = {
    documentElement: docEl,
    body: bodyEl,
    activeElement: bodyEl,
    createElement: (tag) => makeElement(tag),
  };
  globalThis.window = {
    devicePixelRatio: 1,
    addEventListener() {},
    matchMedia: (query) => ({
      matches: query === "(prefers-reduced-motion: reduce)" ? reducedMotion : false,
    }),
    AudioContext: class {
      constructor() {
        this.state = "running";
        this.currentTime = 0;
        this.destination = {};
      }
      resume() {
        return Promise.resolve();
      }
      createOscillator() {
        return {
          type: "sine",
          frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
          connect() {},
          start() {
            audioStarts += 1;
          },
          stop() {},
        };
      }
      createGain() {
        return {
          gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} },
          connect() {},
        };
      }
    },
  };
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: { userActivation: { hasBeenActive: true } },
  });
  globalThis.getComputedStyle = () => ({
    getPropertyValue: (k) =>
      ({
        "--ink": "#eceae4",
        "--node-bg": "#0f131a",
        "--graph-label": "rgba(236,234,228,0.34)",
      }[k] || ""),
  });
  globalThis.ResizeObserver = class {
    observe() {}
  };
  globalThis.requestAnimationFrame = () => 1;
  globalThis.performance = { now: () => fakeNow };

  return {
    getAudioStarts: () => audioStarts,
    resetAudioStarts: () => {
      audioStarts = 0;
    },
    setReducedMotion: (v) => {
      reducedMotion = v;
    },
    advance: (ms) => {
      fakeNow += ms;
    },
    restore: () => {
      for (const [k, v] of Object.entries(orig)) {
        if (v === undefined) delete globalThis[k];
        else globalThis[k] = v;
      }
      if (origNavDesc) Object.defineProperty(globalThis, "navigator", origNavDesc);
    },
  };
}

const {
  GraphEngine,
  DETAIL_LOCK_ZOOM,
  DETAIL_RELEASE_ZOOM,
  DETAIL_REENTER_COOLDOWN_MS,
  IMM_OFF_ZOOM,
} = await import("../js/graph-engine.js");

function makeFixtureSaves() {
  const saves = [
    normalizeRef(index, {
      id: "portrait-save",
      slug: "portrait-save",
      title: "Portrait Study",
      creator: "Creator A",
      technique_ids: ["chromatic-anchor"],
    }, "seed"),
    normalizeRef(index, {
      id: "landscape-save",
      slug: "landscape-save",
      title: "Landscape Study",
      creator: "Creator B",
      image_url: "assets/thumbs/landscape.webp",
      technique_ids: ["layer-peel"],
    }, "seed"),
    normalizeRef(index, {
      id: "missing-save",
      slug: "missing-save",
      title: "No Preview Study",
      creator: "Creator C",
      technique_ids: ["motif-echo"],
    }, "seed"),
  ];
  registerPreviews(saves, { slugs: ["portrait-save"] });
  return saves;
}

function settle(engine, frames = 50, dt = 0.032) {
  for (let i = 0; i < frames; i++) engine.step(dt);
  engine.promotedSet = engine.getPromotedSet();
  engine.syncPromotedDom();
}

function makeEngine(callbacks = {}) {
  const stage = makeElement("div");
  const toolbar = makeElement("div");
  toolbar._rect = { left: 0, top: 880, right: 1204, bottom: 940, width: 1204, height: 60 };
  const nodeLayer = makeElement("div");
  const makeCanvas = () => {
    const c = makeElement("canvas");
    c.getContext = () => makeCanvasCtx();
    return c;
  };
  const engine = new GraphEngine(
    {
      stage,
      toolbar,
      bgCanvas: makeCanvas(),
      edgeCanvas: makeCanvas(),
      lensCanvas: makeCanvas(),
      nodeLayer,
    },
    callbacks
  );

  const saves = makeFixtureSaves();
  const nodes = buildGraphNodes(index, saves);
  const edges = buildEdges(index, saves);
  engine.setGraph(nodes, edges, new Map());

  const targets = new Map();
  for (const n of nodes) targets.set(n.key, { x: 2000, y: 2000, w: 40, h: 24, alpha: 1, micro: false });
  targets.set("save:portrait-save", { x: -160, y: 0, w: 60, h: 80, alpha: 1, micro: false });
  targets.set("save:landscape-save", { x: 0, y: 0, w: 90, h: 56, alpha: 1, micro: false });
  targets.set("save:missing-save", { x: 160, y: 0, w: 60, h: 40, alpha: 1, micro: false });

  engine.applyLayout({ targets, meta: { view: "radial", imagesOnly: false } }, true);
  engine.cam.baseScale = 1;
  engine.cam.zoom = 1;
  engine.cam.tz = 1;
  engine.cam.x = 24;
  engine.cam.y = -18;
  engine.cam.tx = 24;
  engine.cam.ty = -18;
  settle(engine, 20);
  return { engine, stage, nodeLayer };
}

test("pausing below DETAIL_LOCK_ZOOM keeps field interactive; crossing eases smoothly to full view", () => {
  const dom = installDomStubs();
  try {
    const completed = [];
    const { engine, stage } = makeEngine({
      onDetailComplete: (n) => completed.push(n?.key || null),
    });
    const a = engine.nodeMap.get("save:portrait-save");
    const b = engine.nodeMap.get("save:landscape-save");

    // Hover A and pause at 2.3x (below DETAIL_LOCK_ZOOM 2.4x)
    stage.dispatch("pointermove", { clientX: a.sx, clientY: a.sy });
    engine.setZoom(DETAIL_LOCK_ZOOM - 0.1, a.sx, a.sy);
    settle(engine, 40);
    assert.equal(engine.isDetailLocked(), false, "below threshold must not lock detail");
    assert.ok(engine.fullBlend < 0.35, `below threshold must stay browsable, got fullBlend=${engine.fullBlend}`);

    // Field remains interactive: switching to B succeeds without reset
    stage.dispatch("pointermove", { clientX: b.sx, clientY: b.sy });
    settle(engine, 20);
    assert.equal(engine.getEffectiveTargetKey(), "save:landscape-save");

    // Cross DETAIL_LOCK_ZOOM with no further wheel input: eases smoothly to completion
    engine.setZoom(DETAIL_LOCK_ZOOM + 0.05, b.sx, b.sy);
    settle(engine, 60);
    assert.equal(engine.isDetailLocked(), true);
    assert.equal(engine.immersionKey, "save:landscape-save");
    assert.equal(engine.detailEase, 1);
    assert.equal(engine.fullBlend, 1);
    assert.deepEqual(completed, ["save:landscape-save"], "completion cue fires once");

    // Additional frames do not re-fire completion cue
    settle(engine, 20);
    assert.deepEqual(completed, ["save:landscape-save"]);

    // Save full panel fills usable stage without 1040px/108px dossier cap
    assert.ok(b.curW >= engine.vw - 40, `expected wide stage width, got ${b.curW}`);
    assert.ok(b.curH >= engine.vh - 40, `expected tall stage height, got ${b.curH}`);
  } finally {
    dom.restore();
  }
});

test("hysteresis holds between release/lock thresholds, reverses immediately outward, and guards residual wheel", () => {
  const dom = installDomStubs();
  try {
    const { engine, stage } = makeEngine();
    const a = engine.nodeMap.get("save:portrait-save");

    stage.dispatch("pointermove", { clientX: a.sx, clientY: a.sy });
    engine.setZoom(DETAIL_LOCK_ZOOM + 0.08, a.sx, a.sy);
    // Advance until camera lerp crosses DETAIL_LOCK_ZOOM while detailEase is still mid-flight
    for (let i = 0; i < 40 && !engine.isDetailLocked(); i++) engine.step(0.016);
    assert.equal(engine.isDetailLocked(), true);
    assert.ok(engine.detailEase > 0 && engine.detailEase < 1, `expected mid-flight ease, got ${engine.detailEase}`);

    // Dip slightly between DETAIL_RELEASE_ZOOM and DETAIL_LOCK_ZOOM via setZoom (no oscillation)
    engine.setZoom(DETAIL_RELEASE_ZOOM + 0.04, a.sx, a.sy);
    assert.equal(engine.isDetailLocked(), true, "hysteresis prevents flicker above release zoom");

    // Outward wheel tick mid-transition reverses immediately
    stage.dispatch("wheel", { clientX: a.sx, clientY: a.sy, deltaY: 40, ctrlKey: false });
    assert.equal(engine.isDetailLocked(), false, "outward scroll mid-ease cancels lock immediately");

    // Residual inward wheel ticks within exit cooldown must NOT re-enter detail
    dom.advance(DETAIL_REENTER_COOLDOWN_MS - 100);
    stage.dispatch("wheel", { clientX: a.sx, clientY: a.sy, deltaY: -320, ctrlKey: false });
    settle(engine, 20);
    assert.equal(engine.isDetailLocked(), false, "residual inward wheel blocked during cooldown");
    assert.ok(engine.cam.tz < DETAIL_RELEASE_ZOOM, "residual inward wheel clamped below release zoom");

    // After cooldown expires, fresh inward scroll re-enters detail cleanly
    dom.advance(200);
    engine.setZoom(DETAIL_LOCK_ZOOM + 0.1, a.sx, a.sy);
    settle(engine, 40);
    assert.equal(engine.isDetailLocked(), true);

    // Zooming out below IMM_OFF_ZOOM releases automatic focus into browsable neighborhood
    // (stays anchored around the zoom-out neighborhood rather than snapping back to saved camera 24, -18)
    engine.setZoom(IMM_OFF_ZOOM - 0.15, a.sx, a.sy);
    settle(engine, 40);
    assert.equal(engine.immersionKey, null);
    assert.equal(engine.savedBrowseView, null);
    assert.ok(Math.abs(engine.cam.zoom - (IMM_OFF_ZOOM - 0.15)) < 0.02);
    assert.ok(Math.abs(engine.cam.tx - a.tx) < 8, `expected neighborhood around A (${a.tx}), got ${engine.cam.tx}`);
  } finally {
    dom.restore();
  }
});

test("Escape / exitImmersion restores saved browsing camera (x, y, zoom) and keyboard focus", () => {
  const dom = installDomStubs();
  try {
    const { engine, stage } = makeEngine();
    const trigger = makeElement("button");
    trigger.focus();

    engine.cam.x = engine.cam.tx = 112;
    engine.cam.y = engine.cam.ty = -64;
    engine.cam.zoom = engine.cam.tz = 1.42;

    engine.expandNode("save:landscape-save", { triggerEl: trigger });
    settle(engine, 40);
    assert.equal(engine.isDetailLocked(), true);
    assert.equal(engine.immersionKey, "save:landscape-save");

    const focusBefore = trigger.focusCount;
    assert.equal(engine.exitImmersion(true), true);
    assert.equal(engine.immersionKey, null);
    assert.equal(engine.isDetailLocked(), false);
    assert.equal(engine.cam.tx, 112);
    assert.equal(engine.cam.ty, -64);
    assert.equal(engine.cam.tz, 1.42);
    assert.equal(trigger.focusCount, focusBefore + 1, "restored keyboard focus to trigger");

    // Residual inward wheel immediately after Escape cannot re-enter detail
    dom.advance(80);
    stage.dispatch("wheel", { clientX: 600, clientY: 400, deltaY: -480, ctrlKey: false });
    settle(engine, 20);
    assert.equal(engine.isDetailLocked(), false);
  } finally {
    dom.restore();
  }
});

test("double-click and Enter share expandNode; single-click pin and slow second click stay pinned", () => {
  const dom = installDomStubs();
  try {
    const { engine, stage } = makeEngine();
    const a = engine.nodeMap.get("save:portrait-save");

    // Single click pins image without expanding
    stage.dispatch("pointerdown", { button: 0, pointerId: 1, clientX: a.sx, clientY: a.sy });
    stage.dispatch("pointerup", { button: 0, pointerId: 1, clientX: a.sx, clientY: a.sy });
    assert.equal(engine.pinnedKey, "save:portrait-save");
    assert.equal(engine.immersionKey, null);

    // Slow second click (800ms later) must NOT auto-expand image
    dom.advance(800);
    stage.dispatch("pointerdown", { button: 0, pointerId: 2, clientX: a.sx, clientY: a.sy });
    stage.dispatch("pointerup", { button: 0, pointerId: 2, clientX: a.sx, clientY: a.sy });
    assert.equal(engine.pinnedKey, "save:portrait-save");
    assert.equal(engine.immersionKey, null, "slow second click on image must not hijack into full view");

    // Keyboard Enter on pinned image uses the same expandNode transition
    stage.dispatch("keydown", { key: "Enter", target: stage });
    assert.equal(engine.isDetailLocked(), true);
    assert.equal(engine.immersionKey, "save:portrait-save");
    engine.exitImmersion(true);

    // Timed double-click (<340ms) expands image through the same path
    dom.advance(600);
    stage.dispatch("pointerdown", { button: 0, pointerId: 3, clientX: a.sx, clientY: a.sy });
    stage.dispatch("pointerup", { button: 0, pointerId: 3, clientX: a.sx, clientY: a.sy });
    dom.advance(180);
    stage.dispatch("pointerdown", { button: 0, pointerId: 4, clientX: a.sx, clientY: a.sy });
    stage.dispatch("pointerup", { button: 0, pointerId: 4, clientX: a.sx, clientY: a.sy });
    assert.equal(engine.isDetailLocked(), true);
    assert.equal(engine.immersionKey, "save:portrait-save");
  } finally {
    dom.restore();
  }
});

test("prefers-reduced-motion snaps entry and exit immediately; completion cue respects mute", () => {
  const dom = installDomStubs({ reducedMotion: true });
  const prevSound = isSoundEnabled();
  try {
    setSoundEnabled(false);
    dom.resetAudioStarts();
    const { engine } = makeEngine();

    engine.expandNode("save:portrait-save");
    assert.equal(engine.detailEase, 1, "reduced motion snaps detailEase to 1");
    assert.equal(engine.fullBlend, 1, "reduced motion snaps fullBlend to 1");
    assert.equal(engine.cam.zoom, engine.cam.tz, "reduced motion snaps camera zoom immediately");

    // Cue fires silently (muted = 0 audio oscillator starts)
    settle(engine, 5);
    assert.equal(dom.getAudioStarts(), 0, "muted state produces no Web Audio tones");

    // Exit snaps back immediately too
    engine.exitImmersion(true);
    assert.equal(engine.detailEase, 0);
    assert.equal(engine.fullBlend, 0);
    assert.equal(engine.cam.zoom, engine.cam.tz);
  } finally {
    setSoundEnabled(prevSound);
    dom.restore();
  }
});

test("save full view uses layered small-to-large previews, missing fallback, explicit Details toggle, and 0px corners", () => {
  // Check app.js full-view markup contract for save cards
  assert.match(appSource, /previewUrl\(ref,\s*"small"\)/, "loads small preview for base layer");
  assert.match(appSource, /previewUrl\(ref,\s*"large"\)/, "loads large preview for detail layer");
  assert.match(appSource, /node-full-media-small/, "renders small preview underneath");
  assert.match(appSource, /node-full-media-large/, "renders large preview on top");
  assert.match(appSource, /data-toggle-details/, "exposes explicit Details button");
  assert.match(appSource, /aria-expanded="false"/, "Details starts collapsed with aria-expanded");
  assert.match(appSource, /aria-controls="\$\{esc\(detailsId\)\}"/, "Details links to panel via aria-controls");
  assert.match(appSource, /node-full-placeholder/, "provides missing preview fallback");

  // Check CSS removes 48vh / 460px cap, preserves proportions, enables scrollable notes, respects reduced motion
  assert.doesNotMatch(cssSource, /max-height:\s*min\(48vh,\s*460px\)/, "removed 48vh / 460px cap");
  assert.match(cssSource, /\.node-full-media\s*\{[\s\S]*?object-fit:\s*contain;/, "preserves natural aspect ratio");
  assert.match(cssSource, /\.node-full-details\s*\{[\s\S]*?overflow-y:\s*auto;/, "scrollable long notes");
  assert.match(cssSource, /\.node-full-media\s*\+\s*\.node-full-placeholder\s*\{\s*display:\s*none;\s*\}/, "fallback shows when images absent/removed");
  assert.match(cssSource, /@media\s*\(prefers-reduced-motion:\s*reduce\)/, "reduced-motion media query present");

  // Check Details toggle click handler inside GraphEngine
  const dom = installDomStubs();
  try {
    const { engine, nodeLayer } = makeEngine();
    const fullEl = makeElement("div");
    const panel = makeElement("aside");
    panel.hidden = true;
    panel.scrollTop = 99;
    fullEl._queryMap.set("#node-details-portrait-save", panel);

    const btn = makeElement("button");
    btn.setAttribute("aria-controls", "node-details-portrait-save");
    btn.setAttribute("aria-expanded", "false");
    btn.closest = (sel) => (sel === "[data-toggle-details]" ? btn : sel === ".node-full" ? fullEl : null);
    btn.constructor = globalThis.Element;
    Object.setPrototypeOf(btn, globalThis.Element.prototype);

    nodeLayer.dispatch("click", { target: btn });
    assert.equal(panel.hidden, false, "Details click opens panel");
    assert.equal(btn.getAttribute("aria-expanded"), "true");
    assert.equal(fullEl.classList.contains("is-details-open"), true);
    assert.equal(panel.scrollTop, 0);

    nodeLayer.dispatch("click", { target: btn });
    assert.equal(panel.hidden, true, "second click closes panel");
    assert.equal(btn.getAttribute("aria-expanded"), "false");
    assert.equal(fullEl.classList.contains("is-details-open"), false);
  } finally {
    dom.restore();
  }
});

test("wheel inside overflowing .node-full-scroll does not zoom out or prevent scrolling notes", () => {
  const dom = installDomStubs();
  try {
    const { engine, stage } = makeEngine();
    engine.expandNode("save:portrait-save");
    settle(engine, 40);
    const zoomBefore = engine.cam.tz;

    const scroller = makeElement("aside");
    scroller.scrollHeight = 1200;
    scroller.clientHeight = 400;
    scroller.closest = (sel) => (sel === ".node-full-scroll" ? scroller : null);
    Object.setPrototypeOf(scroller, globalThis.Element.prototype);

    const ev = stage.dispatch("wheel", { target: scroller, clientX: 900, clientY: 500, deltaY: 120, ctrlKey: false });
    assert.equal(ev.defaultPrevented, false, "allow native scrolling inside overflowing notes");
    assert.equal(engine.cam.tz, zoomBefore, "camera zoom unchanged while scrolling notes");
    assert.equal(engine.isDetailLocked(), true);
  } finally {
    dom.restore();
  }
});
