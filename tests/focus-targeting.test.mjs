import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { buildTaxonomyIndex, normalizeRef } from "../js/data.js";
import { buildEdges, buildGraphNodes } from "../js/layouts.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const taxonomy = JSON.parse(fs.readFileSync(path.join(ROOT, "data/taxonomy.json"), "utf8"));
const index = buildTaxonomyIndex(taxonomy);

function makeClassList() {
  const set = new Set();
  return {
    add: (c) => set.add(c),
    remove: (...cs) => cs.forEach((c) => set.delete(c)),
    toggle: (c, force) => {
      const next = force === undefined ? !set.has(c) : Boolean(force);
      if (next) set.add(c);
      else set.delete(c);
      return next;
    },
    contains: (c) => set.has(c),
    toArray: () => [...set],
  };
}

function makeElement(tag = "div") {
  const listeners = new Map();
  const children = [];
  const styleProps = new Map();
  const style = {
    setProperty: (k, v) => styleProps.set(k, v),
    getPropertyValue: (k) => styleProps.get(k) || "",
  };
  const classList = makeClassList();
  const el = {
    tagName: tag.toUpperCase(),
    dataset: {},
    style,
    classList,
    hidden: false,
    children,
    _rect: { left: 0, top: 0, right: 1204, bottom: 954, width: 1204, height: 954 },
    _fullEl: null,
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
    setAttribute() {},
    removeAttribute() {},
    getAttribute() {
      return null;
    },
    appendChild(child) {
      children.push(child);
      return child;
    },
    remove() {},
    querySelector(sel) {
      if (sel === ".node-full") return this._fullEl || (this._fullEl = makeElement("div"));
      if (sel === ".node-badge") return null;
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
        preventDefault() {},
        stopPropagation() {},
        ...event,
      };
      for (const fn of listeners.get(type) || []) fn(ev);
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

function installDomStubs() {
  let fakeNow = 1000;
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
  const docEl = {
    dataset: { theme: "dark" },
    style: { setProperty() {} },
  };
  globalThis.Element = FakeElement;
  globalThis.document = {
    documentElement: docEl,
    createElement: (tag) => makeElement(tag),
  };
  globalThis.window = {
    devicePixelRatio: 1,
    addEventListener() {},
  };
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: { userActivation: { hasBeenActive: false } },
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
    setNow: (ms) => {
      fakeNow = ms;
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

const { GraphEngine } = await import("../js/graph-engine.js");

function makeFixtureSaves() {
  return [
    normalizeRef(index, {
      id: "a",
      title: "Card A",
      creator: "Creator A",
      image_url: "assets/thumbs/a.webp",
      technique_ids: ["chromatic-anchor"],
    }, "seed"),
    normalizeRef(index, {
      id: "b",
      title: "Card B",
      creator: "Creator B",
      image_url: "assets/thumbs/b.webp",
      technique_ids: ["layer-peel"],
    }, "seed"),
    normalizeRef(index, {
      id: "c",
      title: "Card C",
      creator: "Creator C",
      image_url: "assets/thumbs/c.webp",
      technique_ids: ["motif-echo"],
    }, "seed"),
  ];
}

function makeEngine(callbacks = {}, layoutOverride = null) {
  const stage = makeElement("div");
  const toolbar = makeElement("div");
  toolbar._rect = { left: 0, top: 880, right: 1204, bottom: 940, width: 1204, height: 60 };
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
      nodeLayer: makeElement("div"),
    },
    callbacks
  );

  const saves = makeFixtureSaves();
  const nodes = buildGraphNodes(index, saves);
  const edges = buildEdges(index, saves);
  engine.setGraph(nodes, edges, new Map());

  const targets = new Map();
  for (const n of nodes) {
    targets.set(n.key, { x: 2000, y: 2000, w: 40, h: 24, alpha: 1, micro: false });
  }
  const positions = {
    "save:a": { x: -160, y: 0, w: 60, h: 40 },
    "save:b": { x: 0, y: 0, w: 60, h: 40 },
    "save:c": { x: 160, y: 0, w: 60, h: 40 },
    ...(layoutOverride || {}),
  };
  for (const [k, pos] of Object.entries(positions)) {
    targets.set(k, { ...pos, alpha: 1, micro: false });
  }
  engine.applyLayout({ targets, meta: { view: "radial", imagesOnly: true } }, true);
  engine.cam.baseScale = 1;
  engine.cam.zoom = 1;
  engine.cam.tz = 1;
  engine.cam.x = 0;
  engine.cam.y = 0;
  engine.cam.tx = 0;
  engine.cam.ty = 0;
  settle(engine, 20);
  return { engine, stage, nodes, edges };
}

function settle(engine, frames = 40) {
  for (let i = 0; i < frames; i++) engine.step(0.032);
  engine.promotedSet = engine.getPromotedSet();
  engine.syncPromotedDom();
}

function screenPos(engine, key) {
  const n = engine.nodeMap.get(key);
  return { x: n.sx, y: n.sy };
}

function moveTo(stage, x, y) {
  stage.dispatch("pointermove", { clientX: x, clientY: y });
}

function wheelAt(stage, x, y, deltaY) {
  stage.dispatch("wheel", { clientX: x, clientY: y, deltaY, ctrlKey: false });
}

function assertUnifiedTarget(engine, expectedKey, label) {
  assert.equal(engine.getEffectiveTargetKey(), expectedKey, `${label}: effective target`);
  assert.equal(engine.getEffectiveTarget()?.key || null, expectedKey, `${label}: effective target node`);
  if (expectedKey) {
    assert.ok(engine.activeNodes.has(expectedKey), `${label}: activeNodes contains ${expectedKey}`);
    const hasExpectedEdge = [...engine.activeEdges].some((e) => e.from === expectedKey || e.to === expectedKey);
    assert.ok(hasExpectedEdge, `${label}: activeEdges includes edges touching ${expectedKey}`);
    const card = engine.domCards.get(expectedKey);
    assert.ok(card?.el.classList.contains("is-active"), `${label}: DOM .is-active on ${expectedKey}`);
    if (engine.hoveredKey === expectedKey) {
      assert.ok(card?.el.classList.contains("is-hovered"), `${label}: DOM .is-hovered on ${expectedKey}`);
    }
    for (const [k, c] of engine.domCards.entries()) {
      if (k !== expectedKey) {
        assert.equal(c.el.classList.contains("is-hovered"), false, `${label}: no stale .is-hovered on ${k}`);
      }
    }
  } else {
    assert.equal(engine.activeNodes.size, 0, `${label}: activeNodes empty`);
    assert.equal(engine.activeEdges.size, 0, `${label}: activeEdges empty`);
    for (const [k, c] of engine.domCards.entries()) {
      assert.equal(c.el.classList.contains("is-hovered"), false, `${label}: no .is-hovered on ${k}`);
    }
  }
}

test("A -> 1.6x/2x -> B -> C -> B -> A stays unified at every stop without resetting view", () => {
  const dom = installDomStubs();
  try {
    const focusChanges = [];
    const { engine, stage } = makeEngine({ onFocusChange: (n) => focusChanges.push(n?.key || null) });

    // 1x: hover A
    const a1 = screenPos(engine, "save:a");
    moveTo(stage, a1.x, a1.y);
    settle(engine);
    assertUnifiedTarget(engine, "save:a", "1x A");
    assert.equal(engine.isDetailLocked(), false);

    // Zoom to ~1.6x on A
    engine.setZoom(1.6, a1.x, a1.y);
    settle(engine);
    assert.ok(Math.abs(engine.cam.zoom - 1.6) < 0.02);
    assert.equal(engine.isDetailLocked(), false);
    assertUnifiedTarget(engine, "save:a", "1.6x A");
    assert.equal(engine.immersionKey, "save:a");

    // Move to B at 1.6x without resetting view
    const b16 = screenPos(engine, "save:b");
    moveTo(stage, b16.x, b16.y);
    settle(engine);
    assert.ok(Math.abs(engine.cam.zoom - 1.6) < 0.02, "view zoom preserved");
    assertUnifiedTarget(engine, "save:b", "1.6x B");
    assert.equal(engine.immersionKey, "save:b");
    assert.ok(engine.nodeMap.get("save:b").curW > engine.nodeMap.get("save:a").curW, "B enlarged over A");

    // Zoom to ~2.0x on B
    const b20Start = screenPos(engine, "save:b");
    wheelAt(stage, b20Start.x, b20Start.y, -Math.log(2.0 / 1.6) / 0.0017);
    settle(engine);
    assert.ok(Math.abs(engine.cam.zoom - 2.0) < 0.04);
    assert.equal(engine.isDetailLocked(), false);
    assertUnifiedTarget(engine, "save:b", "2x B");
    assert.equal(engine.wheelTargetKey, "save:b");

    // Idle out wheel hold and move to C at 2.0x
    dom.advance(300);
    const c20 = screenPos(engine, "save:c");
    moveTo(stage, c20.x, c20.y);
    settle(engine);
    assertUnifiedTarget(engine, "save:c", "2x C");
    assert.equal(engine.immersionKey, "save:c");
    assert.ok(engine.nodeMap.get("save:c").curW > engine.nodeMap.get("save:b").curW, "C enlarged over B");

    // Next wheel scroll targets C
    wheelAt(stage, c20.x, c20.y, -40);
    assert.equal(engine.wheelTargetKey, "save:c");
    assert.equal(engine.getEffectiveTargetKey(), "save:c");

    // Back C -> B -> A at >2x (still below detail lock 2.4x)
    dom.advance(300);
    const bBack = screenPos(engine, "save:b");
    moveTo(stage, bBack.x, bBack.y);
    settle(engine);
    assertUnifiedTarget(engine, "save:b", "return B");

    const aBack = screenPos(engine, "save:a");
    moveTo(stage, aBack.x, aBack.y);
    settle(engine);
    assertUnifiedTarget(engine, "save:a", "return A");

    assert.deepEqual(focusChanges.slice(0, 3), ["save:a", "save:b", "save:c"]);
  } finally {
    dom.restore();
  }
});

test("empty-space miss and pointer leave clear transient hover at 1x and 2x", () => {
  const dom = installDomStubs();
  try {
    const { engine, stage } = makeEngine();
    const a = screenPos(engine, "save:a");
    moveTo(stage, a.x, a.y);
    settle(engine);
    assertUnifiedTarget(engine, "save:a", "1x hover A");

    // Empty-space miss at 1x
    moveTo(stage, 40, 40);
    settle(engine);
    assert.equal(engine.hoveredKey, null);
    assertUnifiedTarget(engine, null, "1x miss");

    // Hover A, zoom to 2x, move to empty space
    moveTo(stage, a.x, a.y);
    engine.setZoom(2.0, a.x, a.y);
    settle(engine);
    assertUnifiedTarget(engine, "save:a", "2x A");

    moveTo(stage, 40, 40);
    settle(engine);
    assert.equal(engine.hoveredKey, null);
    assert.equal(engine.immersionKey, null);
    assertUnifiedTarget(engine, null, "2x miss");

    // Hover B, then pointerleave clears immediately
    const b = screenPos(engine, "save:b");
    moveTo(stage, b.x, b.y);
    settle(engine);
    assertUnifiedTarget(engine, "save:b", "2x B");

    stage.dispatch("pointerleave");
    settle(engine);
    assert.equal(engine.hoveredKey, null);
    assert.equal(engine.immersionKey, null);
    assert.equal(engine.wheelTargetKey, null);
    assertUnifiedTarget(engine, null, "pointerleave");
  } finally {
    dom.restore();
  }
});

test("pinned selection stays separate from transient browsing hover", () => {
  const dom = installDomStubs();
  try {
    const { engine, stage } = makeEngine();
    engine.setPinned("save:a");
    settle(engine);
    assertUnifiedTarget(engine, "save:a", "pinned A");

    // Hover B while A is pinned: B becomes transient effective target, pin stays on A
    const b = screenPos(engine, "save:b");
    moveTo(stage, b.x, b.y);
    settle(engine);
    assert.equal(engine.pinnedKey, "save:a");
    assertUnifiedTarget(engine, "save:b", "hover B while A pinned");

    // Move to empty space: hover clears, falls back to explicit pin A
    moveTo(stage, 40, 40);
    settle(engine);
    assert.equal(engine.hoveredKey, null);
    assert.equal(engine.pinnedKey, "save:a");
    assertUnifiedTarget(engine, "save:a", "fallback to pinned A");

    // Unpinned miss clears completely
    engine.setPinned(null);
    settle(engine);
    assertUnifiedTarget(engine, null, "unpinned cleared");
  } finally {
    dom.restore();
  }
});

test("committed detail locks exclusively and releases promptly on rapid wheel reversal", () => {
  const dom = installDomStubs();
  try {
    const { engine, stage } = makeEngine();
    const a = screenPos(engine, "save:a");
    moveTo(stage, a.x, a.y);
    engine.setZoom(2.6, a.x, a.y);
    settle(engine);
    assert.equal(engine.isDetailLocked(), true);
    assert.equal(engine.immersionKey, "save:a");

    // Pointer move to B is ignored while locked in committed detail
    const b = screenPos(engine, "save:b");
    moveTo(stage, b.x, b.y);
    assert.equal(engine.hoveredKey, "save:a");
    assertUnifiedTarget(engine, "save:a", "locked in detail");

    // Rapid wheel reversal below DETAIL_RELEASE_ZOOM (2.22x) unlocks promptly even before cam.zoom settles
    wheelAt(stage, b.x, b.y, Math.log(2.6 / 1.99) / 0.0017);
    assert.ok(engine.cam.tz < 2.22);
    assert.ok(engine.cam.zoom > 2.22, "camera lerp has not finished yet");
    assert.equal(engine.isDetailLocked(), false, "detail lock released immediately on target reversal");

    // After settling at ~1.99x, moving to B switches immediately without dropping to 1.2x
    settle(engine);
    const b2 = screenPos(engine, "save:b");
    moveTo(stage, b2.x, b2.y);
    settle(engine);
    assertUnifiedTarget(engine, "save:b", "switched to B at 1.99x");

    // Reversing below IMM_OFF_ZOOM (1.32x) releases immersion completely
    wheelAt(stage, b2.x, b2.y, Math.log(1.99 / 1.1) / 0.0017);
    assert.equal(engine.immersionKey, null);

    // Explicit expandNode locks, exitImmersion releases
    engine.expandNode("save:c");
    assert.equal(engine.isDetailLocked(), true);
    assert.equal(engine.immersionKey, "save:c");
    assert.equal(engine.exitImmersion(true), true);
    assert.equal(engine.isDetailLocked(), false);
    assert.equal(engine.immersionKey, null);
  } finally {
    dom.restore();
  }
});

test("boundary contender margin and wheel-burst hold prevent oscillation", () => {
  const dom = installDomStubs();
  try {
    // Overlap A and B slightly around boundary
    const { engine, stage } = makeEngine({}, {
      "save:a": { x: -20, y: 0, w: 80, h: 60 },
      "save:b": { x: 20, y: 0, w: 80, h: 60 },
    });
    const a = screenPos(engine, "save:a");
    const b = screenPos(engine, "save:b");
    moveTo(stage, a.x - 10, a.y);
    assert.equal(engine.hoveredKey, "save:a");

    // Slightly past midpoint into B (advantage < CONTENDER_MARGIN 0.14): holds A
    const midX = (a.x + b.x) * 0.5;
    moveTo(stage, midX + 2, a.y);
    assert.equal(engine.hoveredKey, "save:a", "contender margin holds A near boundary");

    // Clear move closer to B's center beats A
    moveTo(stage, b.x - 2, b.y);
    assert.equal(engine.hoveredKey, "save:b", "clear center proximity switches to B");

    // Wheel burst holds B for short travel (<28px) while active (<220ms)
    wheelAt(stage, b.x, b.y, -40);
    assert.equal(engine.wheelTargetKey, "save:b");
    dom.advance(80);
    moveTo(stage, a.x + 15, a.y); // < 28px travel from b.x (20px delta)
    assert.equal(engine.wheelTargetKey, "save:b", "wheel hold resists small jitter");
    assert.equal(engine.getEffectiveTargetKey(), "save:b");

    // Intentional travel (>=28px) breaks hold immediately
    moveTo(stage, a.x - 15, a.y); // > 28px travel from b.x
    assert.equal(engine.wheelTargetKey, null, "intentional travel releases wheel hold");
    assert.equal(engine.hoveredKey, "save:a");

    // Idle expiry (>=220ms) also breaks hold
    wheelAt(stage, a.x - 15, a.y, -40);
    assert.equal(engine.wheelTargetKey, "save:a");
    dom.advance(230);
    assert.equal(engine.isWheelHoldActive(), false);
    moveTo(stage, b.x, b.y);
    assert.equal(engine.hoveredKey, "save:b");
  } finally {
    dom.restore();
  }
});

test("edge-clamped image stays selectable while visible center of displaced neighbor beats its outer edge", () => {
  const dom = installDomStubs();
  try {
    const { engine } = makeEngine();
    const a = engine.nodeMap.get("save:a");
    const b = engine.nodeMap.get("save:b");
    const c = engine.nodeMap.get("save:c");

    // Simulate enlarged A clamped inward near left edge over C's old pre-expansion center
    a.bsx = 40;
    a.bsy = 400;
    a.sx = 162;
    a.sy = 400;
    a.w = 60;
    a.h = 40;
    a.curW = 292;
    a.curH = 268;
    a.att = 1;

    // C's pre-expansion center is under A's clamped center, but visibly pushed aside
    c.bsx = 162;
    c.bsy = 400;
    c.sx = 380;
    c.sy = 400;
    c.w = 60;
    c.h = 40;
    c.curW = 60;
    c.curH = 40;

    // B is visibly near A's right outer edge (inside A's enlarged 292px box!)
    b.bsx = 270;
    b.bsy = 400;
    b.sx = 270;
    b.sy = 400;
    b.w = 60;
    b.h = 40;
    b.curW = 60;
    b.curH = 40;

    engine.hoveredKey = "save:a";

    // Pointer at A's clamped visible center: A wins; C's ghost base box cannot steal
    assert.equal(engine.hitTest(162, 400)?.key, "save:a");

    // Pointer at B's visible center (inside A's outer edge): B beats A
    assert.equal(engine.hitTest(270, 400)?.key, "save:b");

    // Pointer at C's visible displaced center: C wins
    assert.equal(engine.hitTest(380, 400)?.key, "save:c");
  } finally {
    dom.restore();
  }
});

test("stale targets clear on data, filter, and view changes; drag and pan suppress switches", () => {
  const dom = installDomStubs();
  try {
    let briefEligible = null;
    const { engine, stage, nodes, edges } = makeEngine({
      isNodeEligible: (n) => (briefEligible ? briefEligible.has(n.key) : true),
    });

    const a = screenPos(engine, "save:a");
    moveTo(stage, a.x, a.y);
    engine.setPinned("save:a");
    engine.setZoom(1.8, a.x, a.y);
    settle(engine);
    assertUnifiedTarget(engine, "save:a", "setup A");

    // Drag/pan suppression: while dragging camera, moving across B does not switch hover
    engine.draggingCam = true;
    const b = screenPos(engine, "save:b");
    moveTo(stage, b.x, b.y);
    assert.equal(engine.hoveredKey, null, "pan releases transient hover");
    assert.equal(engine.pinnedKey, "save:a", "pan preserves selection");
    engine.draggingCam = false;

    // While a node is pressed, moving across B does not switch hover
    engine.pressedNode = engine.nodeMap.get("save:a");
    moveTo(stage, b.x, b.y);
    assert.equal(engine.hoveredKey, null, "press suppresses target switch");
    engine.pressedNode = null;

    // Filter change excluding A clears stale hover, immersion, and wheel hold
    briefEligible = new Set(["save:b", "save:c"]);
    engine.setFilterSet(briefEligible);
    assert.equal(engine.hoveredKey, null);
    assert.equal(engine.immersionKey, null);
    assert.equal(engine.pinnedKey, null, "ineligible pin cleared via eligibility hook");
    assert.equal(engine.hitTest(a.x, a.y), null, "ineligible node skipped by hitTest");
    briefEligible = null;
    engine.setFilterSet(null);

    // View change clears transient hover & wheel hold while keeping valid pinnedKey
    moveTo(stage, b.x, b.y);
    engine.setPinned("save:b");
    wheelAt(stage, b.x, b.y, -40);
    const targets = new Map(nodes.map((n) => [n.key, { x: n.tx, y: n.ty, w: n.tw, h: n.th, alpha: 1 }]));
    engine.applyLayout({ targets, meta: { view: "matrix", imagesOnly: true } }, false);
    assert.equal(engine.hoveredKey, null);
    assert.equal(engine.wheelTargetKey, null);
    assert.equal(engine.pinnedKey, "save:b");

    // Data change removing B clears stale targets
    const remaining = nodes.filter((n) => n.key !== "save:b");
    const remainingEdges = edges.filter((e) => e.from !== "save:b" && e.to !== "save:b");
    engine.setGraph(remaining, remainingEdges, new Map());
    settle(engine, 1);
    assert.equal(engine.pinnedKey, null);
    assert.equal(engine.immersionKey, null);
    assertUnifiedTarget(engine, null, "removed node cleared");
  } finally {
    dom.restore();
  }
});

test("overlapping category label yields to image center while direct category hit still works", () => {
  const dom = installDomStubs();
  try {
    const { engine } = makeEngine({}, {
      "tech:chromatic-anchor": { x: 0, y: 0, w: 120, h: 48 },
      "save:b": { x: 0, y: 0, w: 60, h: 40 },
    });
    const b = screenPos(engine, "save:b");
    assert.equal(engine.hitTest(b.x, b.y)?.key, "save:b", "image beats overlapping category at shared center");
    assert.equal(engine.hitTest(b.x + 50, b.y)?.key, "tech:chromatic-anchor", "direct hit on category edge works");
  } finally {
    dom.restore();
  }
});
