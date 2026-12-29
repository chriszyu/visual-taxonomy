/**
 * Ticket QA · Baseline & Synthetic Multi-Image Handoff Harness
 *
 * Exercises the 5 handoff stops (opening, hover A, 2x -> B, full B, reverse -> C)
 * and First Gate edge checks directly against GraphEngine without a browser or private media.
 *
 * Default run (`node --test tests/*.test.mjs`):
 *   Baseline-red Ticket A / Ticket F contract assertions run as `{ todo }` so the suite
 *   exits 0 on baseline 4f0af55 while still surfacing every known contract failure.
 *
 * Strict gate run (`STRICT_QA=1 node --test tests/qa-handoff-harness.test.mjs`):
 *   Every contract assertion is enforced strictly (must pass after Tickets A + F land).
 */

import assert from "node:assert/strict";
import test from "node:test";

import { computeFilterMatches, scoreBrief } from "../js/data.js";
import { buildSyntheticSaves, loadPublicDataset, mountGraphHarness } from "./fixtures/synthetic-graph.mjs";

const STRICT_QA = process.env.STRICT_QA === "1";

function contractTest(name, _todoReason, fn) {
  test(name, fn);
}

const { index, imageSaves } = loadPublicDataset();

function assertTargetAgreement(snap, expectedKey, zoomProbe, label) {
  assert.equal(snap.hoveredKey, expectedKey, `${label}: hoveredKey mismatch`);
  assert.deepEqual(snap.domHoveredKeys, [expectedKey], `${label}: DOM .is-hovered mismatch`);
  assert.equal(snap.bracketsKey, snap.pinnedKey, `${label}: rendered brackets mismatch`);
  assert.deepEqual(snap.activeSaveKeys, [expectedKey], `${label}: highlighted edge chain mismatch`);
  assert.equal(snap.enlargedSaveKey, expectedKey, `${label}: enlarged save card mismatch`);
  if (zoomProbe) {
    assert.equal(
      zoomProbe.recipientKey,
      expectedKey,
      `${label}: next wheel recipient stayed on ${zoomProbe.recipientKey} (pinnedToPrev=${zoomProbe.pinnedToPrev})`
    );
  }
}

test("opening state (Radial, Images only, 1204x954, no pin) renders clean baseline", async () => {
  const h = await mountGraphHarness({ index, saves: imageSaves, view: "radial", imagesOnly: true, width: 1204, height: 954 });
  try {
    const snap = h.getSnapshot();
    assert.equal(snap.hoveredKey, null);
    assert.equal(snap.pinnedKey, null);
    assert.equal(snap.immersionKey, null);
    assert.equal(snap.bracketsKey, null);
    assert.equal(snap.domHoveredKeys.length, 0);
    assert.equal(snap.activeSaveKeys.length, 0);
    assert.ok(snap.relZoom >= 0.99 && snap.relZoom <= 1.01, `expected 1x opening zoom, got ${snap.relZoom}`);

    const widths = h.engine.nodes.filter((n) => n.kind === "save").map((n) => n.curW).sort((a, b) => a - b);
    const medianW = widths[Math.floor(widths.length / 2)];
    assert.ok(widths.length === imageSaves.length && Number.isFinite(medianW) && medianW > 10);
  } finally {
    h.destroy();
  }
});

test("stop 1: hovering A at 1x aligns hover, DOM, brackets, edges, and enlargement", async () => {
  const h = await mountGraphHarness({ index, saves: imageSaves, view: "radial", imagesOnly: true });
  try {
    const [a] = h.pickDistinctSaves();
    h.pointerMove(a.sx, a.sy);
    h.settle();
    assertTargetAgreement(h.getSnapshot(), a.key, null, "stop 1 (hover A @ 1x)");
    const [, b] = h.pickDistinctSaves(460);
    h.pointerDown(a.sx, a.sy);
    h.pointerUp(a.sx, a.sy);
    h.settle();
    const pinnedWidth = a.curW;
    h.pointerMove(b.sx, b.sy);
    h.settle();
    assert.equal(h.getSnapshot().hoveredKey, b.key);
    assert.equal(h.getSnapshot().bracketsKey, a.key);
    assert.equal(a.curW, pinnedWidth);
    h.pointerDown(b.sx, b.sy);
    h.pointerUp(b.sx, b.sy);
    h.settle();
    assert.equal(h.getSnapshot().bracketsKey, b.key);
    assert.deepEqual(h.getSnapshot().domPinnedKeys, [b.key]);
  } finally {
    h.destroy();
  }
});

contractTest(
  "stops 2-4 (Radial, public 56 images): 2x A -> move to B -> full B -> reverse to C",
  "Baseline 4f0af55: immersionKey latches on A at >=1.45x until <1.32x; brackets follow hoveredKey while edges/enlargement/zoom stay on A",
  async () => {
    const h = await mountGraphHarness({ index, saves: imageSaves, view: "radial", imagesOnly: true });
    try {
      const [a, b, c] = h.pickDistinctSaves();

      // Stop 1: hover A
      h.pointerMove(a.sx, a.sy);
      h.settle();
      assertTargetAgreement(h.getSnapshot(), a.key, null, "stop 1");

      // Stop 2: wheel inward to ~2x on A, then move directly to B
      h.wheel(a.sx, a.sy, -408);
      h.settle();
      assert.ok(h.relZoom() >= 1.8 && h.relZoom() <= 2.3, `expected ~2x zoom, got ${h.relZoom().toFixed(2)}`);

      const bNow = h.engine.nodeMap.get(b.key);
      const prevImm = h.getSnapshot().immersionKey;
      h.pointerMove(bNow.sx, bNow.sy);
      h.settle();
      const probeB = h.probeNextZoomRecipient(bNow.sx, bNow.sy, b.key, prevImm, -120);
      assertTargetAgreement(h.getSnapshot(), b.key, probeB, "stop 2 (2x -> B)");

      // Stop 3: more scrolling stays at preview, then deliberately open B.
      h.wheel(bNow.sx, bNow.sy, -330);
      h.settle();
      assert.equal(h.engine.isDetailLocked(), false);
      h.engine.expandNode(b.key);
      h.settle();
      assert.ok(h.engine.isDetailLocked());
      const snapFull = h.getSnapshot();
      assert.equal(snapFull.immersionKey, b.key, "stop 3: immersionKey should be B");
      assert.ok(snapFull.fullBlend > 0.5, `stop 3: expected fullBlend > 0.5, got ${snapFull.fullBlend.toFixed(2)}`);
      assert.deepEqual(snapFull.domFullKeys, [b.key], "stop 3: fullscreen panel should be B");

      // Stop 4: reverse outward to ~2x and move to C
      h.wheel(bNow.sx, bNow.sy, 330);
      h.settle();
      assert.equal(h.engine.pinnedKey, b.key, "leaving details retains the selected preview");
      const cNow = h.engine.nodeMap.get(c.key);
      const prevImm4 = h.getSnapshot().immersionKey;
      h.pointerMove(cNow.sx, cNow.sy);
      h.settle();
      const probeC = h.probeNextZoomRecipient(cNow.sx, cNow.sy, c.key, prevImm4, -120);
      assertTargetAgreement(h.getSnapshot(), c.key, probeC, "stop 4 (reverse ~2x -> C)");
    } finally {
      h.destroy();
    }
  }
);

contractTest(
  "stops 2-4 (Matrix, synthetic multi-image): 2x A -> move to B -> full B -> reverse to C",
  "Baseline 4f0af55: immersionKey stays locked on A across Matrix handoff at ~2x",
  async () => {
    const saves = buildSyntheticSaves(index);
    const h = await mountGraphHarness({ index, saves, view: "matrix", imagesOnly: true });
    try {
      const [a, b, c] = h.pickDistinctSaves(80);
      h.pointerMove(a.sx, a.sy);
      h.settle();
      h.wheel(a.sx, a.sy, -408);
      h.settle();

      const bNow = h.engine.nodeMap.get(b.key);
      const prevImm = h.getSnapshot().immersionKey;
      h.pointerMove(bNow.sx, bNow.sy);
      h.settle();
      const probeB = h.probeNextZoomRecipient(bNow.sx, bNow.sy, b.key, prevImm, -120);
      assertTargetAgreement(h.getSnapshot(), b.key, probeB, "matrix stop 2 (2x -> B)");

      h.wheel(bNow.sx, bNow.sy, -330);
      h.settle();
      assert.equal(h.engine.isDetailLocked(), false);
      h.engine.expandNode(b.key);
      h.settle();
      assert.ok(h.engine.isDetailLocked());
      assert.equal(h.getSnapshot().immersionKey, b.key, "matrix stop 3: full target should be B");

      h.wheel(bNow.sx, bNow.sy, 330);
      h.settle();
      assert.equal(h.engine.pinnedKey, b.key, "leaving details retains the selected preview");
      const cNow = h.engine.nodeMap.get(c.key);
      const prevImm4 = h.getSnapshot().immersionKey;
      h.pointerMove(cNow.sx, cNow.sy);
      h.settle();
      const probeC = h.probeNextZoomRecipient(cNow.sx, cNow.sy, c.key, prevImm4, -120);
      assertTargetAgreement(h.getSnapshot(), c.key, probeC, "matrix stop 4 (reverse ~2x -> C)");
    } finally {
      h.destroy();
    }
  }
);

contractTest(
  "empty-space miss clears transient hover, DOM class, and brackets",
  "Baseline 4f0af55: pointermove skips setHovered(null) when hitTest returns null (graph-engine.js:739-740)",
  async () => {
    const saves = buildSyntheticSaves(index);
    const h = await mountGraphHarness({ index, saves, view: "radial", imagesOnly: true });
    try {
      const [a] = h.pickDistinctSaves();
      h.pointerMove(a.sx, a.sy);
      h.settle();
      assert.equal(h.getSnapshot().hoveredKey, a.key);

      const empty = h.findEmptyPoint();
      h.pointerMove(empty.x, empty.y);
      h.settle();
      const snap = h.getSnapshot();
      assert.equal(snap.hoveredKey, null, "empty-space miss must clear hoveredKey");
      assert.equal(snap.bracketsKey, null, "empty-space miss must clear brackets");
      assert.deepEqual(snap.domHoveredKeys, [], "empty-space miss must clear .is-hovered");
    } finally {
      h.destroy();
    }
  }
);

contractTest(
  "pointerleave clears transient hover",
  "Baseline 4f0af55: pointerleave clears lens strength but retains hoveredKey (graph-engine.js:780-784)",
  async () => {
    const saves = buildSyntheticSaves(index);
    const h = await mountGraphHarness({ index, saves, view: "radial", imagesOnly: true });
    try {
      const [a] = h.pickDistinctSaves();
      h.pointerMove(a.sx, a.sy);
      h.settle();
      assert.equal(h.getSnapshot().hoveredKey, a.key);

      h.pointerLeave();
      h.settle();
      assert.equal(h.getSnapshot().hoveredKey, null, "pointerleave must clear hoveredKey");
    } finally {
      h.destroy();
    }
  }
);

contractTest(
  "edge-clamped target stays selectable at visible clamped center and releases on miss",
  "Baseline 4f0af55: empty-space miss after leaving edge-clamped card retains stale hover",
  async () => {
    const saves = buildSyntheticSaves(index);
    const h = await mountGraphHarness({ index, saves, view: "radial", imagesOnly: true });
    try {
      const edgeNode = h.engine.nodes
        .filter((n) => n.kind === "save")
        .sort((x, y) => x.sx - y.sx)[0];
      // Force the node near the left viewport edge so hover pull clamps it inward.
      edgeNode.tx = edgeNode.x = h.engine.cam.x - (h.engine.vw * 0.5 - 12) / h.engine.cam.zoom;
      h.settle();

      h.pointerMove(edgeNode.sx, edgeNode.sy);
      h.settle();
      const clamped = h.engine.nodeMap.get(edgeNode.key);
      assert.ok(clamped.sx >= 16 + clamped.curW * 0.5 - 2, "clamped node should stay inside left margin");
      assert.equal(h.getSnapshot().hoveredKey, edgeNode.key);

      const empty = h.findEmptyPoint();
      h.pointerMove(empty.x, empty.y);
      h.settle();
      assert.equal(h.getSnapshot().hoveredKey, null);
    } finally {
      h.destroy();
    }
  }
);

test("dragging the background, a save or a label pans without repositioning nodes", async () => {
  const saves = buildSyntheticSaves(index);
  const h = await mountGraphHarness({ index, saves, view: "radial", imagesOnly: true });
  try {
    const [a, b] = h.pickDistinctSaves();
    const empty = h.findEmptyPoint();

    // Camera pan across B must move camera and not pin B.
    const camBefore = { x: h.engine.cam.x, y: h.engine.cam.y };
    h.pointerDown(empty.x, empty.y, 1);
    h.pointerMove(b.sx, b.sy, 1);
    h.pointerUp(b.sx, b.sy, 1);
    h.settle();
    assert.ok(Math.hypot(h.engine.cam.x - camBefore.x, h.engine.cam.y - camBefore.y) > 10, "pan must move camera");
    assert.equal(h.getSnapshot().pinnedKey, null, "pan must not pin node");

    for (const node of [a, h.engine.nodes.find(n => n.kind === "operation")]) {
      const positions = h.engine.nodes.map(n => [n.tx, n.ty]);
      const { x, y, zoom } = h.engine.cam;
      const { sx, sy } = node;
      h.pointerDown(sx, sy, 2);
      for (let i = 1; i <= 40; i++) h.pointerMove(sx + i, sy + i, 2);
      h.pointerUp(sx + 40, sy + 40, 2);
      h.settle();
      assert.deepEqual(h.engine.nodes.map(n => [n.tx, n.ty]), positions);
      assert.ok(Math.abs((x - h.engine.cam.x) * zoom - 40) < 0.1);
      assert.ok(Math.abs((y - h.engine.cam.y) * zoom - 40) < 0.1);
      assert.equal(h.engine.pinnedKey, null);
      assert.equal(h.engine.categoryState.selectedKey, null);
      assert.equal(h.engine.immersionKey, null);
    }
  } finally {
    h.destroy();
  }
});

test("pinned vs unpinned baseline behavior: click pins, empty click clears pin", async () => {
  const saves = buildSyntheticSaves(index);
  const h = await mountGraphHarness({ index, saves, view: "radial", imagesOnly: true });
  try {
    const [a] = h.pickDistinctSaves();
    h.pointerMove(a.sx, a.sy);
    h.pointerDown(a.sx, a.sy);
    h.pointerUp(a.sx, a.sy);
    h.settle();
    assert.equal(h.getSnapshot().pinnedKey, a.key);

    const empty = h.findEmptyPoint();
    h.pointerDown(empty.x, empty.y);
    h.pointerUp(empty.x, empty.y);
    h.settle();
    assert.equal(h.getSnapshot().pinnedKey, null);
    assert.equal(h.getSnapshot().hoveredKey, null);
  } finally {
    h.destroy();
  }
});

contractTest(
  "fast vs slow pointer travel at ~2x both hand off cleanly to B",
  "Baseline 4f0af55: both fast jump and slow travel leave immersionKey locked on A",
  async () => {
    const saves = buildSyntheticSaves(index);
    for (const mode of ["fast", "slow"]) {
      const h = await mountGraphHarness({ index, saves, view: "radial", imagesOnly: true });
      try {
        const [a, b] = h.pickDistinctSaves();
        h.pointerMove(a.sx, a.sy);
        h.settle();
        h.wheel(a.sx, a.sy, -408);
        h.settle();

        const aNow = h.engine.nodeMap.get(a.key);
        const bNow = h.engine.nodeMap.get(b.key);
        const prevImm = h.getSnapshot().immersionKey;
        if (mode === "fast") {
          h.pointerMove(bNow.sx, bNow.sy);
        } else {
          const steps = 12;
          for (let i = 1; i <= steps; i++) {
            const t = i / steps;
            h.pointerMove(aNow.sx + (bNow.sx - aNow.sx) * t, aNow.sy + (bNow.sy - aNow.sy) * t);
            h.settle(3, 16.67);
          }
        }
        h.settle();
        const probe = h.probeNextZoomRecipient(bNow.sx, bNow.sy, b.key, prevImm, -120);
        assertTargetAgreement(h.getSnapshot(), b.key, probe, `${mode} travel A -> B @ 2x`);
      } finally {
        h.destroy();
      }
    }
  }
);

contractTest(
  "Brief exclusion inertness: excluded saves cannot be hovered, pinned, zoomed, or focused via arrows",
  "Baseline 4f0af55: setFilterSet dims visually only; hitTest/step/pointer/keydown still target excluded saves",
  async () => {
    const saves = buildSyntheticSaves(index);
    const brief = scoreBrief(index, saves, { goalId: "reveal" });
    const { matched } = computeFilterMatches(index, saves, "", brief);
    const includedSave = saves.find((s) => matched.has(`save:${s.id}`));
    const secondarySave = saves.find((s) => s.id === "syn-h");
    const excludedSave = saves.find((s) => !matched.has(`save:${s.id}`));
    assert.ok(includedSave && secondarySave && excludedSave, "fixture must include primary, secondary, and excluded saves");
    assert.ok(matched.has(`save:${secondarySave.id}`), "secondary-tagged reveal save must remain eligible");

    const h = await mountGraphHarness({ index, saves, view: "radial", imagesOnly: true });
    try {
      const incNode = h.engine.nodeMap.get(`save:${includedSave.id}`);
      const secNode = h.engine.nodeMap.get(`save:${secondarySave.id}`);
      const excNode = h.engine.nodeMap.get(`save:${excludedSave.id}`);

      // Hover excluded save BEFORE applying Brief to verify stale hover is cleared too.
      h.pointerMove(excNode.sx, excNode.sy);
      h.settle();
      h.engine.setFilterSet(matched);
      h.settle();
      assert.equal(h.getSnapshot().hoveredKey, null, "applying Brief must clear stale hover on excluded node");

      // Attempt hover, click-pin, and zoom on excluded save.
      h.pointerMove(excNode.sx, excNode.sy);
      h.pointerDown(excNode.sx, excNode.sy);
      h.pointerUp(excNode.sx, excNode.sy);
      h.wheel(excNode.sx, excNode.sy, -450);
      h.settle();
      const excSnap = h.getSnapshot();
      assert.notEqual(excSnap.hoveredKey, excNode.key, "excluded save must not be hoverable");
      assert.notEqual(excSnap.pinnedKey, excNode.key, "excluded save must not be pinnable");
      assert.notEqual(excSnap.immersionKey, excNode.key, "excluded save must not enter immersion");

      // Reset zoom and verify included (including secondary-move) saves remain selectable.
      h.engine.fitToView(64, true);
      h.settle();
      h.pointerMove(secNode.sx, secNode.sy);
      h.pointerDown(secNode.sx, secNode.sy);
      h.pointerUp(secNode.sx, secNode.sy);
      h.settle();
      assert.equal(h.getSnapshot().pinnedKey, secNode.key, "secondary-move eligible save must stay selectable");

      // Keyboard Arrow traversal must skip excluded nodes.
      h.pointerMove(incNode.sx, incNode.sy);
      for (let i = 0; i < 10; i++) {
        h.keydown("ArrowRight");
        h.settle(4, 16.67);
        const pk = h.getSnapshot().pinnedKey;
        assert.ok(!pk || matched.has(pk), `ArrowRight landed on excluded key ${pk}`);
      }
    } finally {
      h.destroy();
    }
  }
);

test("Flow and Orbit smoke tests mount, settle, and allow Stop 1 hover without errors", async () => {
  const saves = buildSyntheticSaves(index);
  for (const view of ["flow", "orbit"]) {
    const h = await mountGraphHarness({ index, saves, view, imagesOnly: true, focusKey: "tech:spatial-index" });
    try {
      const [a] = h.pickDistinctSaves(40);
      h.pointerMove(a.sx, a.sy);
      h.settle();
      const snap = h.getSnapshot();
      assert.equal(snap.hoveredKey, a.key, `${view}: expected hover on ${a.key}`);
      assert.equal(snap.bracketsKey, null, `${view}: hover alone should not show brackets`);
    } finally {
      h.destroy();
    }
  }
});
