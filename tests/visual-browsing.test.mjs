import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { createEligibilityPolicy } from "../js/data.js";
import { describePixels, familyName, colorMatrix, matchesVisual, createVisualFilters, sampleThumbnails } from "../js/visual.js";
import { buildGraphNodes, computeLayout } from "../js/layouts.js";
import { buildSyntheticSaves, loadPublicDataset, mountGraphHarness } from "./fixtures/synthetic-graph.mjs";

const { index } = loadPublicDataset();
const fixture = buildSyntheticSaves(index);

test("preview and staged build include the entire browser module graph", () => {
  const root = new URL("../", import.meta.url);
  const server = readFileSync(new URL("scripts/preview.mjs", root), "utf8");
  const visited = new Set();
  function check(url) {
    if (visited.has(url.href)) return;
    visited.add(url.href);
    const path = url.href.slice(root.href.length);
    assert.ok(server.includes(JSON.stringify(path)), "missing preview module " + path);
    for (const [, dependency] of readFileSync(url, "utf8").matchAll(/from\s+["'](\.\.?\/[^"']+\.js)["']/g)) {
      check(new URL(dependency, url));
    }
  }
  check(new URL("js/app.js", root));
});

const blue = [25, 64, 240, 255], white = [255, 255, 255, 255], gray = [150, 150, 150, 255];

test("transparent pixels, neutral tones and white margins are handled separately", () => {
  assert.equal(describePixels([1, 2, 3, 0]), null);
  assert.equal(familyName(null), "Unclassified");
  assert.equal(familyName(describePixels(gray)), "Gray");
  assert.equal(familyName(describePixels([22, 22, 22, 255])), "Black");
  const margin = Array(4).fill(white).flat();
  assert.equal(familyName(describePixels([...blue, ...margin])), "Blue");
  assert.equal(familyName(describePixels([...blue, ...margin, ...white])), "White");
});

test("a split frame and a flat gray frame can share lightness but retain distinct tonal distributions", () => {
  const split = describePixels([1, 1, 1, 255, ...white]);
  const flat = describePixels([128, 128, 128, 255]);
  assert.ok(Math.abs(split.light - flat.light) < 0.001);
  assert.deepEqual(split.tones, [0.5, 0, 0, 0, 0.5]);
  assert.deepEqual(flat.tones, [0, 0, 1, 0, 0]);
});

test("story layouts order images by palette within each move without changing the source records", () => {
  const saves = ["white", "darkBlue", "blue", "red"].map(id => ({ ...fixture[0], id }));
  const profiles = new Map([
    ["red", describePixels([240, 16, 20, 255])], ["white", describePixels(white)],
    ["blue", describePixels(blue)], ["darkBlue", describePixels([10, 30, 150, 255])],
  ]);
  const nodes = buildGraphNodes(index, saves);
  for (const view of ["radial", "flow", "matrix"]) {
    const { targets } = computeLayout(view, index, saves, nodes, { profiles, imagesOnly: true });
    assert.deepEqual([...targets.keys()].filter(k => k.startsWith("save:")),
      ["save:red", "save:blue", "save:darkBlue", "save:white"], view);
  }
  assert.deepEqual(saves.map(s => s.id), ["white", "darkBlue", "blue", "red"]);
});

test("Color Matrix aligns families vertically and saturation bands horizontally", () => {
  const saves = ["vivid", "balanced", "muted", "red", "missing"].map(id => ({ id }));
  const profiles = new Map([
    ["vivid", describePixels(blue)],
    ["balanced", { ...describePixels(blue), saturation: 0.16 }],
    ["muted", { ...describePixels(blue), saturation: 0.15 }],
    ["red", describePixels([255, 0, 0, 255])],
  ]);
  for (const narrow of [false, true]) {
    const { targets, meta } = colorMatrix(saves, profiles, narrow);
    const at = id => targets.get("save:" + id);
    assert.deepEqual(meta.labels.map(l => l.text), ["Muted", "Balanced", "Vivid", "Red", "Blue", "Unclassified"]);
    assert.equal(at("red").x, at("vivid").x);
    assert.ok(at("red").y < at("muted").y && at("vivid").y < at("missing").y);
    assert.equal(at("muted").y, at("vivid").y);
    assert.ok(at("muted").x < at("balanced").x && at("balanced").x < at("vivid").x);
  }
});

test("Orbit keeps the closest palette near the selected image", () => {
  const saves = fixture.map((s, i) => ({ ...s, id: String(i) }));
  const profiles = new Map(saves.map(({ id }) => [id, describePixels(white)]));
  profiles.set("0", describePixels(blue));
  profiles.set("1", describePixels([40, 80, 250, 255]));
  profiles.delete("7");
  saves[2].technique_ids.push(saves[0].technique_ids[0]);
  saves[3].technique_ids.push(saves[0].technique_ids[0]);
  profiles.set("2", describePixels(blue));
  const nodes = buildGraphNodes(index, saves);
  const { targets } = computeLayout("orbit", index, saves, nodes, { focusKey: "save:0", profiles });
  const radius = id => Math.hypot(targets.get("save:" + id).x, targets.get("save:" + id).y);
  assert.equal(radius("0"), 0);
  assert.equal(targets.get("save:2").tier, 1, "secondary move and palette");
  assert.equal(targets.get("save:3").tier, 2, "shared move");
  assert.equal(targets.get("save:1").tier, 3, "similar palette");
  assert.equal(targets.get("save:7").tier, 4, "no sample and unrelated story");
  assert.ok(radius("2") < radius("3") && radius("3") < radius("1"));
});

test("a selection stays clickable after its tile pans offscreen, and releases its hit area in detail", async () => {
  const h = await mountGraphHarness({ index, saves: fixture, view: "radial" });
  try {
    const { engine } = h;
    const [a] = h.pickDistinctSaves();
    engine.thumbCache.set(a.data.image_url, { complete: true, naturalWidth: 320, naturalHeight: 240 });
    engine.setPinned(a.key);
    h.settle();
    const box = engine.pinBox;
    assert.equal(box.key, a.key);
    assert.equal(engine.dismissPin.hidden, false);
    engine.cam.tx += engine.vw * 2 / engine.cam.zoom;
    engine.markDirty();
    h.settle();
    assert.ok(a.sx < 0);
    assert.deepEqual(engine.pinBox, box);
    h.pointerDown(box.x + 12, box.y + 12);
    h.pointerUp(box.x + 12, box.y + 12);
    h.settle();
    assert.equal(engine.immersionKey, a.key);
    assert.equal(engine.pinBox, null);
    assert.equal(engine.dismissPin.hidden, true);
    engine.exitImmersion(true);
    h.settle();
    assert.deepEqual(engine.pinBox, box);
    assert.equal(engine.dismissPin.hidden, false);
    const camera = { ...engine.cam };
    h.stage.dispatchEvent({ type: "pointerdown", button: 0, target: engine.dismissPin,
      clientX: box.x + box.w - 15, clientY: box.y + 15 });
    assert.equal(engine.pressedNode, null);
    engine.dismissPin.dispatchEvent({ type: "click" });
    h.settle();
    assert.equal(engine.pinnedKey, null);
    assert.equal(engine.pinBox, null);
    assert.equal(engine.dismissPin.hidden, true);
    assert.equal(h.callbacks.pins.at(-1), null);
    assert.equal(document.activeElement, h.stage);
    assert.deepEqual(engine.cam, camera);
  } finally {
    h.destroy();
  }
});

test("regrouping Orbit centers the new pin above the toolbar at the current zoom", async () => {
  const h = await mountGraphHarness({ index, saves: fixture, view: "orbit" });
  try {
    const { engine } = h;
    const [first, next] = h.pickDistinctSaves();
    const profiles = new Map();
    const regroup = (node, zoom = null) => {
      engine.setPinned(node.key);
      engine.applyLayout(computeLayout("orbit", index, fixture, engine.nodes, { focusKey: node.key, profiles }));
      engine.fitToView(56, false, zoom);
      h.settle();
    };
    regroup(first);
    h.wheel(next.sx, next.sy, -180);
    h.settle();
    const zoom = engine.cam.zoom;
    assert.ok(zoom > engine.cam.baseScale);
    regroup(next, zoom);
    assert.equal(engine.cam.zoom, zoom);
    assert.equal(engine.meta.focusKey, next.key);
    assert.equal(engine.selectedPreview(), next);
    assert.equal(engine.hoverPreview(), null);
    assert.ok(next.curW <= (152 + engine.slotGutter) * zoom, "the center keeps a thumbnail footprint");
    assert.equal(next.sx, engine.vw / 2);
    assert.ok(Math.abs(next.sy - (engine.vh - engine.toolbarInset + 16) / 2) < 1);
    const positions = () => engine.nodes.map(n => [n.sx, n.sy]);
    const before = positions();
    h.pointerMove(first.sx, first.sy);
    h.stage.classList.add("has-mouse");
    h.settle();
    assert.equal(engine.hoverPreview(), first);
    assert.deepEqual(positions(), before, "hover leaves the rings stationary");
    assert.equal(engine.meta.focusKey, next.key);
    assert.equal(engine.selectedPreview(), next);
    h.pointerMove(next.sx, next.sy);
    h.stage.classList.add("has-mouse");
    h.settle();
    assert.equal(engine.hoverPreview(), null);
    h.pointerDown(next.sx, next.sy);
    h.pointerUp(next.sx, next.sy);
    h.settle();
    assert.ok(engine.isDetailLocked());
    assert.equal(engine.hoverPreview(), null);
  } finally {
    h.destroy();
  }
});

test("visual facets combine alternatives within each dimension and intersect with search and Brief", () => {
  const filters = createVisualFilters();
  assert.equal(matchesVisual(null, filters), true);
  const sample = describePixels(blue);
  filters.color.add(0).add(sample.family);
  filters.light.add(1);
  assert.ok(matchesVisual(sample, filters));
  assert.equal(matchesVisual(null, filters), false);
  filters.saturation.add(0);
  assert.equal(matchesVisual(sample, filters), false);
  filters.saturation.add(2);
  assert.ok(matchesVisual(sample, filters));
  const ref = fixture.at(-1);
  const brief = { matchedTechIds: new Set(["layer-peel"]), matchedSaves: [{ ref }], top: [] };
  const policy = createEligibilityPolicy(index, fixture, "theta", brief, new Set([ref.id]));
  assert.equal(policy.eligibleSaveCount, 1);
  assert.ok(policy.isEligible("tech:layer-peel"));
  assert.ok(!policy.isEligible("tech:deep-establishing"));
  assert.equal(createEligibilityPolicy(index, fixture, "theta", brief, new Set()).matched.size, 0);
});

function checkBoxes(targets, count) {
  const boxes = [...targets].filter(([key]) => key.startsWith("save:")).map(([, box]) => box);
  assert.equal(boxes.length, count);
  for (const [i, a] of boxes.entries()) {
    assert.ok(Number.isFinite(a.x) && Number.isFinite(a.y));
    for (let j = 0; j < i; j++) {
      const b = boxes[j];
      assert.ok(Math.abs(a.x - b.x) >= (a.w + b.w) / 2 || Math.abs(a.y - b.y) >= (a.h + b.h) / 2,
        "overlapping saves " + i + " and " + j);
    }
  }
}

for (const count of [56, 223, 425, 500, 644, 1500]) {
  test("stable, distinct thumbnail bounds with " + count + " synthetic saves", () => {
    const saves = Array.from({ length: count }, (_, i) => ({ ...fixture[i % fixture.length], id: String(i) }));
    const profiles = new Map(saves.map((s, i) => [s.id, describePixels(i % 3 ? blue : gray)]));
    const nodes = buildGraphNodes(index, saves);
    for (const view of ["matrix", "radial", "flow", "orbit"]) {
      for (const narrow of [false, true]) {
        const options = { profiles, focusKey: "save:0", imagesOnly: true, narrow };
        checkBoxes(computeLayout(view, index, saves, nodes, options).targets, count);
        if (view === "matrix") checkBoxes(colorMatrix(saves, profiles, narrow).targets, count);
      }
    }
    checkBoxes(computeLayout("radial", index, saves, nodes).targets, count);
  });
}

test("a large radial library opens on legible intents and can still zoom out to all images", async () => {
  const saves = Array.from({ length: 644 }, (_, i) => ({ ...fixture[i % fixture.length], id: String(i) }));
  const h = await mountGraphHarness({ index, saves, view: "radial", imagesOnly: true, width: 1425, height: 828 });
  try {
    const { nodes, vw, vh, toolbarInset } = h.engine;
    const intents = nodes.filter(n => n.kind === "operation");
    assert.equal(intents.length, 6);
    assert.ok(intents.every(n => n.curW >= 60 && n.curH >= 17));
    const inView = n => n.sx >= n.curW / 2 && n.sx <= vw - n.curW / 2 &&
      n.sy >= n.curH / 2 && n.sy <= vh - toolbarInset - n.curH / 2;
    assert.ok(intents.every(inView));
    assert.ok(nodes.some(n => n.kind === "save" && !inView(n)));
    h.wheel(vw / 2, (vh + 16 - toolbarInset) / 2, 2000);
    h.settle();
    assert.ok(nodes.every(inView));
  } finally {
    h.destroy();
  }
});

test("continued inward gestures stop at preview until the selected image is activated again", async () => {
  const h = await mountGraphHarness({ index, saves: fixture, view: "radial", imagesOnly: true });
  try {
    const [a] = h.pickDistinctSaves();
    h.pointerMove(a.sx, a.sy);
    h.settle();
    h.wheel(a.sx, a.sy, -980);
    h.settle(5);
    h.wheel(a.sx, a.sy, -350);
    assert.equal(h.engine.cam.tz, 2 * h.engine.cam.baseScale);
    h.wheel(a.sx, a.sy, 120);
    assert.ok(h.engine.cam.tz < 2 * h.engine.cam.baseScale);
    h.settle();
    h.wheel(a.sx, a.sy, -800);
    h.settle();
    assert.equal(h.engine.isDetailLocked(), false);
    assert.ok(a.curH <= (a.h + h.engine.slotGutter) * h.engine.cam.zoom, "hover stays within the slot");
    h.wheel(a.sx, a.sy, -230);
    h.settle();
    assert.equal(h.engine.isDetailLocked(), false);
    assert.equal(h.engine.cam.tz, 2 * h.engine.cam.baseScale);
    for (const locked of [false, true]) {
      h.pointerDown(a.sx, a.sy);
      h.pointerUp(a.sx, a.sy);
      h.settle();
      assert.equal(h.engine.pinnedKey, a.key);
      assert.equal(h.engine.isDetailLocked(), locked);
    }
  } finally {
    h.destroy();
  }
});

test("overscroll in full view cannot trap the next outward gesture", async () => {
  const h = await mountGraphHarness({ index, saves: fixture, view: "radial", imagesOnly: true });
  try {
    const [a] = h.pickDistinctSaves();
    h.pointerMove(a.sx, a.sy);
    h.wheel(a.sx, a.sy, -405);
    h.settle();
    const before = { x: a.sx, y: a.sy };
    h.engine.expandNode(a.key);
    h.settle();
    assert.ok(h.engine.isDetailLocked());
    h.wheel(a.sx, a.sy, -900);
    h.settle();
    h.wheel(a.sx, a.sy, 130);
    h.settle();
    assert.ok(!h.engine.isDetailLocked());
    assert.equal(h.engine.savedBrowseView, null);
    assert.ok(Math.hypot(before.x - a.sx, before.y - a.sy) < 20);
  } finally {
    h.destroy();
  }
});

test("a two-finger pinch zooms about the midpoint without selecting or dragging a node", async () => {
  const h = await mountGraphHarness({ index, saves: fixture, view: "radial", imagesOnly: true });
  try {
    const touch = (type, pointerId, clientX) => h.stage.dispatchEvent({
      type, pointerId, pointerType: "touch", clientX, clientY: 420, button: 0,
    });
    touch("pointerdown", 1, 550);
    touch("pointerdown", 2, 650);
    touch("pointermove", 1, 510);
    touch("pointermove", 2, 690);
    assert.ok(Math.abs(h.engine.cam.tz / h.engine.cam.baseScale - 1.8) < 0.01);
    touch("pointermove", 2, 980);
    touch("pointerup", 1, 510);
    touch("pointerup", 2, 980);
    h.settle();
    assert.equal(h.engine.cam.tz, 2 * h.engine.cam.baseScale);
    assert.equal(h.engine.isDetailLocked(), false);
    assert.equal(h.engine.pinnedKey, null);
    assert.equal(h.engine.pressedNode, null);
    assert.equal(h.engine.draggingCam, false);
  } finally {
    h.destroy();
  }
});

test("reduced motion leaves neighboring centers stationary during a pointer sweep", async () => {
  const { imageSaves } = loadPublicDataset();
  const h = await mountGraphHarness({ index, saves: imageSaves, view: "matrix" });
  try {
    h.engine.prefersReducedMotion = () => true;
    const saves = h.engine.nodes.filter(n => n.kind === "save");
    const a = saves[0];
    const [b] = saves.slice(1).sort((x, y) =>
      Math.hypot(x.sx - a.sx, x.sy - a.sy) - Math.hypot(y.sx - a.sx, y.sy - a.sy));
    const start = [b.sx, b.sy];
    h.pointerMove(a.sx, a.sy);
    h.settle();
    assert.deepEqual([b.sx, b.sy], start);
    h.pointerMove(...start);
    h.settle();
    assert.equal(h.engine.getEffectiveTargetKey(), b.key);
  } finally {
    h.destroy();
  }
});

for (const view of ["flow", "orbit", "matrix"]) {
  test(view + " keeps adjacent saves reachable through pin, zoom, detail and overview", async () => {
    const saves = Array.from({ length: 480 }, (_, i) => ({ ...fixture[0], id: String(i) }));
    const h = await mountGraphHarness({ index, saves, view, width: 1082, height: 955, focusKey: "save:0" });
    try {
      const { engine } = h;
      const { vw, vh, toolbarInset } = engine;
      const inView = n => n.sx >= n.curW / 2 && n.sx <= vw - n.curW / 2 &&
        n.sy >= n.curH / 2 && n.sy <= vh - toolbarInset - n.curH / 2;
      const visible = engine.nodes.filter(n => n.kind === "save" && inView(n));
      const a = visible[1];
      const distance = n => Math.hypot(n.sx - a.sx, n.sy - a.sy);
      const b = visible.filter(n => n !== a).sort((x, y) => distance(x) - distance(y))[0];
      assert.ok(a.curW > 30, "opening size is independent of the full collection height");
      const click = (x, y) => {
        h.pointerDown(x, y);
        h.pointerUp(x, y);
        h.settle();
      };
      const [x, y] = [b.sx, b.sy];
      h.pointerMove(a.sx, a.sy);
      h.settle();
      assert.deepEqual([b.sx, b.sy], [x, y]);
      click(a.sx, a.sy);
      assert.equal(engine.pinnedKey, a.key);
      h.pointerLeave();
      h.settle();
      assert.equal(engine.selectedPreview()?.key, a.key, "leaving the field preserves the preview");
      h.pointerMove(x, y);
      h.settle();
      assert.equal(engine.hoveredKey, b.key);
      h.stage.classList.add("has-mouse");
      assert.equal(engine.hoverPreview(), b);
      assert.equal(engine.selectedPreview()?.key, a.key, "hover cannot replace the pinned preview");
      assert.deepEqual([b.sx, b.sy], [x, y]);
      assert.ok(Math.abs(a.sx - x) >= (a.curW + b.curW) / 2 ||
        Math.abs(a.sy - y) >= (a.curH + b.curH) / 2, "selection leaves the neighbor uncovered");
      click(x, y);
      assert.equal(engine.pinnedKey, b.key);
      assert.equal(engine.selectedPreview()?.key, b.key, "a new selection switches the preview");
      assert.equal(engine.isDetailLocked(), false);

      h.wheel(x, y, -2500);
      h.settle(3);
      assert.ok(Math.hypot(b.sx - x, b.sy - y) < 1, "cursor anchor holds mid-gesture");
      h.settle();
      assert.ok(b.curW > 150);
      assert.equal(engine.isDetailLocked(), false);
      const zoom = engine.cam.zoom;
      click(x, y);
      assert.ok(engine.isDetailLocked());
      h.wheel(vw / 2, vh / 2, 200);
      h.settle();
      assert.equal(engine.isDetailLocked(), false);
      assert.equal(engine.cam.zoom, zoom);
      assert.ok(Math.hypot(b.sx - x, b.sy - y) < 1);
      h.wheel(x, y, 5000);
      h.settle();
      assert.ok(engine.renderNodes.every(n => n.layoutHidden || inView(n)));
      assert.ok(b.curW < 40, "pin scales down with the overview");
    } finally {
      h.destroy();
    }
  });
}

test("sampleThumbnails reuses in-flight decode across staggered failures, allows retry, and keeps counts/filters accurate on dataset change", async t => {
  const red = [240, 24, 24, 255];
  const makePixels = (rgba) => {
    const data = new Uint8ClampedArray(64 * 64 * 4);
    for (let i = 0; i < data.length; i += 4) data.set(rgba, i);
    return data;
  };
  let activeRgba = blue;
  const originals = {
    document: Object.getOwnPropertyDescriptor(globalThis, "document"),
    location: Object.getOwnPropertyDescriptor(globalThis, "location"),
  };
  Object.defineProperty(globalThis, "location", {
    configurable: true,
    value: { origin: "https://example.test" },
  });
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: {
      baseURI: "https://example.test/",
      createElement: () => ({
        width: 0,
        height: 0,
        getContext: () => ({
          imageSmoothingEnabled: true,
          clearRect() {},
          drawImage(img) { activeRgba = img.rgba; },
          getImageData: () => ({ data: makePixels(activeRgba) }),
        }),
      }),
    },
  });
  t.after(() => {
    for (const [key, desc] of Object.entries(originals)) {
      if (desc) Object.defineProperty(globalThis, key, desc);
      else delete globalThis[key];
    }
  });

  const deferred = () => {
    let resolve, reject;
    const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
    return { promise, resolve, reject };
  };

  let decodeCalls = 0;
  const unavailable = new Set();
  const thumbCache = new Map();
  const controls = new Map();
  const makeSave = (i, rgba) => {
    const url = `https://example.test/thumb-${i}.webp`;
    const d = deferred();
    const img = {
      rgba,
      decode() {
        decodeCalls++;
        return img.nextDecode ? img.nextDecode() : d.promise;
      },
    };
    thumbCache.set(url, img);
    controls.set(i, { url, d, img });
    return { id: `s-${i}`, image_url: url, technique_ids: ["match-cut"] };
  };

  const saves = Array.from({ length: 120 }, (_, i) => makeSave(i, i % 2 === 0 ? red : blue));
  const extraSave = makeSave(120, red);
  const engine = {
    thumbCache,
    preloadThumb() {},
    cb: { isPreviewUnavailable: (url) => unavailable.has(url) },
  };

  // Start initial pass across all 120 saves.
  const runs = [sampleThumbnails(saves, engine)];
  // Simulate 4 staggered failures triggering graph rebuilds while the other 116 are still in flight,
  // plus a dataset switch adding extraSave mid-flight.
  const failedIndices = [5, 31, 74, 109];
  for (const idx of failedIndices) {
    const { url, d } = controls.get(idx);
    d.reject(new Error("decode failed"));
    unavailable.add(url);
    await Promise.resolve();
    const remaining = idx === 74 ? [...saves, extraSave] : saves;
    runs.push(sampleThumbnails(remaining, engine));
  }

  // Resolve all remaining decodes (116 original + 1 extra).
  for (let i = 0; i <= 120; i++) {
    if (!failedIndices.includes(i)) controls.get(i).d.resolve();
  }
  const results = await Promise.all(runs);
  const merged = new Map();
  for (const m of results) for (const [id, profile] of m) merged.set(id, profile);

  // Strictly 1 decode call per unique image (zero duplicate decodes from staggered rebuilds).
  assert.equal(decodeCalls, 121);
  assert.equal(merged.size, 117);
  for (const idx of failedIndices) assert.equal(merged.has(`s-${idx}`), false);

  const redFilter = createVisualFilters();
  redFilter.color.add(0);
  const blueFilter = createVisualFilters();
  blueFilter.color.add(5);
  const all = [...saves, extraSave];
  const redMatches = all.filter(s => matchesVisual(merged.get(s.id), redFilter));
  const blueMatches = all.filter(s => matchesVisual(merged.get(s.id), blueFilter));
  // 120 originals = 60 even (red) + 60 odd (blue); failed [5, 31, 74, 109] = 1 even (74) + 3 odd (5,31,109); +1 extra (120, red).
  assert.equal(redMatches.length, 60);
  assert.equal(blueMatches.length, 57);
  assert.equal(createEligibilityPolicy(index, all, "", null, new Set(redMatches.map(s => s.id))).eligibleSaveCount, 60);

  // Retry succeeds after failure was released from pending.
  const retryCtrl = controls.get(5);
  unavailable.delete(retryCtrl.url);
  retryCtrl.img.nextDecode = () => Promise.resolve();
  const retried = await sampleThumbnails([saves[5]], engine);
  assert.equal(decodeCalls, 122);
  assert.equal(familyName(retried.get("s-5")), "Blue");
});

test("GraphEngine stops scheduling animation frames when idle and restarts on markDirty", async () => {
  const harness = await mountGraphHarness({ index, saves: fixture.slice(0, 8), view: "radial" });
  try {
    const { engine } = harness;
    // Simulated requests stay pending until the test resolves them.
    for (const image of engine.thumbCache.values()) {
      image.complete = true;
      image.naturalWidth = image.naturalHeight = 80;
      image.onload();
    }
    // Allow transitions to settle completely.
    harness.settle(120);
    assert.equal(engine.needsStep, false);
    assert.equal(engine.rafId, 0);
    engine.markDirty(false);
    assert.ok(engine.rafId > 0);
    harness.settle(10);
    assert.equal(engine.rafId, 0);
  } finally {
    harness.destroy();
  }
});

test("loading shimmer stops for reduced motion, finished images and failures", async () => {
  const h = await mountGraphHarness({ index, saves: fixture, view: "flow", width: 1082, height: 955 });
  try {
    const { engine } = h;
    let paints = 0;
    engine.edgeCtx.clearRect = () => { paints++; };
    engine.prefersReducedMotion = () => false;
    h.settle(20);
    assert.ok(paints > 1 && paints < 20, "pending thumbnails share a throttled scan");
    engine.prefersReducedMotion = () => true;
    h.settle();
    paints = 0;
    h.settle();
    assert.equal(paints, 0);
    assert.equal(engine.rafId, 0);
    engine.prefersReducedMotion = () => false;
    engine.markDirty(false);
    let i = 0;
    for (const image of engine.thumbCache.values()) {
      image.complete = true;
      if (++i % 2) image.onerror();
      else {
        image.naturalWidth = image.naturalHeight = 80;
        image.onload();
      }
    }
    assert.ok(i >= 2);
    h.settle();
    assert.equal(engine.rafId, 0);
    h.settle();
    paints = 0;
    h.settle();
    assert.equal(paints, 0);
  } finally {
    h.destroy();
  }
});
