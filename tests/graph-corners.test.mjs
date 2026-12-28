import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  buildPalette,
  drawEdgesAndCanvasNodes,
  drawReticleAndBrackets,
} from "../js/canvas-renderer.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const css = fs.readFileSync(path.join(ROOT, "styles.css"), "utf8");

function collectCssRules(source) {
  const clean = source.replace(/\/\*[\s\S]*?\*\//g, "");
  const rules = [];
  const stack = [];
  let i = 0;

  while (i < clean.length) {
    const open = clean.indexOf("{", i);
    const close = clean.indexOf("}", i);
    if (open === -1 && close === -1) break;
    if (close !== -1 && (open === -1 || close < open)) {
      const top = stack.pop();
      if (top && top.isStyle) {
        const body = clean.slice(i, close);
        rules.push({ selector: top.selector, body });
      }
      i = close + 1;
    } else {
      const selector = clean.slice(i, open).trim();
      const isAt = selector.startsWith("@");
      stack.push({ selector, isStyle: !isAt });
      i = open + 1;
    }
  }
  return rules;
}

function getDeclarations(body, prop) {
  const re = new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`, "gi");
  const out = [];
  let m;
  while ((m = re.exec(body)) !== null) out.push(m[1].trim());
  return out;
}

const isZeroRadius = (value) => /^0(?:px)?(?:\s+0(?:px)?){0,3}$/.test(value);

const GRAPH_TARGET_SELECTORS = [
  ".graph-node",
  ".graph-node.is-micro",
  ".graph-node.is-fullscreen-panel",
  ".node-full-media",
  ".node-full-placeholder",
  ".node-operation",
  ".node-domain",
  ".node-technique",
  ".graph-node.node-save",
];

const GRAPH_SELECTOR_RE =
  /(^|[\s,>+~])(?:\.graph-node|\.node-operation|\.node-domain|\.node-technique|\.node-save|\.node-full-media|\.node-full-placeholder|\.save-media|\.save-thumb|\.save-fallback|\.save-meta)(?=[\s.,:>+~#[]|$)/;

test("graph CSS containers, thumbnails, panels, and media use 0px border-radius", () => {
  const rules = collectCssRules(css);

  for (const target of GRAPH_TARGET_SELECTORS) {
    const matching = rules.filter((r) =>
      r.selector.split(",").map((s) => s.trim()).includes(target)
    );
    const radii = matching.flatMap((r) => getDeclarations(r.body, "border-radius"));
    assert.ok(radii.length > 0, `expected border-radius declaration for ${target}`);
    for (const val of radii) {
      assert.ok(isZeroRadius(val), `expected ${target} border-radius to be 0/0px, got ${val}`);
    }
  }

  for (const rule of rules) {
    if (!GRAPH_SELECTOR_RE.test(rule.selector)) continue;
    for (const val of getDeclarations(rule.body, "border-radius")) {
      assert.ok(
        isZeroRadius(val),
        `non-zero border-radius (${val}) found on graph selector "${rule.selector}"`
      );
    }
    if (rule.selector.includes(".node-operation")) {
      for (const trans of getDeclarations(rule.body, "transition")) {
        assert.ok(
          !trans.includes("border-radius"),
          `unexpected border-radius transition on "${rule.selector}": ${trans}`
        );
      }
    }
  }

  // Confirm non-graph UI chrome was not flattened.
  for (const uiSelector of [".command-bar", ".tag-pill"]) {
    const radii = rules
      .filter((r) => r.selector.split(",").map((s) => s.trim()).includes(uiSelector))
      .flatMap((r) => getDeclarations(r.body, "border-radius"));
    assert.ok(
      radii.some((v) => !isZeroRadius(v)),
      `expected non-graph selector ${uiSelector} to retain its border-radius`
    );
  }
});

function createRecordingCtx() {
  const calls = [];
  const record = (name) => (...args) => calls.push({ name, args });
  return {
    calls,
    setTransform: record("setTransform"),
    clearRect: record("clearRect"),
    save: record("save"),
    restore: record("restore"),
    beginPath: record("beginPath"),
    closePath: record("closePath"),
    moveTo: record("moveTo"),
    lineTo: record("lineTo"),
    bezierCurveTo: record("bezierCurveTo"),
    arc: record("arc"),
    arcTo: record("arcTo"),
    rect: record("rect"),
    fill: record("fill"),
    stroke: record("stroke"),
    clip: record("clip"),
    fillRect: record("fillRect"),
    drawImage: record("drawImage"),
    fillText: record("fillText"),
    measureText: (txt) => ({ width: txt.length * 6 }),
    setLineDash: record("setLineDash"),
  };
}

test("canvas renderer draws square node containers while preserving circular glyphs and brackets", () => {
  const ctx = createRecordingCtx();
  const palette = buildPalette({ orient: "#4a88e8" }, { ink: "#eceae4", nodeBg: "#0f131a", label: "#666" });
  const loadedImg = { complete: true, naturalWidth: 640, naturalHeight: 400 };
  const nodes = [
    { key: "op:orient", kind: "operation", opId: "orient", label: "Orient", sx: 100, sy: 100, curW: 120, curH: 40, alpha: 1, micro: false },
    { key: "dom:d1", kind: "domain", opId: "orient", label: "Space", sx: 260, sy: 100, curW: 100, curH: 28, alpha: 1, micro: false },
    { key: "tech:t1", kind: "technique", opId: "orient", label: "Echo", sx: 400, sy: 100, curW: 90, curH: 24, alpha: 1, micro: true },
    { key: "save:img", kind: "save", opId: "orient", label: "Loaded", data: { image_url: "assets/thumbs/a.webp" }, sx: 150, sy: 220, curW: 80, curH: 50, alpha: 1, micro: false },
    { key: "save:empty", kind: "save", opId: "orient", label: "Empty", data: {}, sx: 280, sy: 220, curW: 80, curH: 50, alpha: 1, micro: false },
    { key: "save:dot", kind: "save", opId: "orient", label: "Dot", data: {}, sx: 380, sy: 220, curW: 20, curH: 20, alpha: 1, micro: true },
  ];
  const nodeMap = new Map(nodes.map((n) => [n.key, n]));

  drawEdgesAndCanvasNodes(ctx, {
    vw: 800,
    vh: 600,
    dpr: 1,
    cam: { x: 0, y: 0, zoom: 1 },
    fullBlend: 0,
    palette,
    meta: { view: "radial", imagesOnly: true },
    nodes,
    nodeMap,
    edges: [],
    edgesByOp: new Map(),
    hasFocus: false,
    filterSet: null,
    activeNodes: new Set(),
    activeEdges: new Set(),
    promotedSet: new Set(),
    thumbCache: new Map([["assets/thumbs/a.webp", loadedImg]]),
    requestThumb: () => {},
  });

  assert.equal(ctx.calls.filter((c) => c.name === "arcTo").length, 0, "no rounded rect corners should be drawn");
  // 5 non-dot nodes, each drawn with fill + stroke rect passes = 10 rect calls.
  assert.equal(ctx.calls.filter((c) => c.name === "rect").length, 10);
  // Intentionally circular glyphs preserved for unloaded save placeholder + micro save dot.
  assert.equal(ctx.calls.filter((c) => c.name === "arc").length, 2);

  const overlayCtx = createRecordingCtx();
  drawReticleAndBrackets(overlayCtx, {
    vw: 800,
    vh: 600,
    dpr: 1,
    lens: { sx: 150, sy: 220, radius: 60, strength: 1 },
    fullBlend: 0,
    palette,
    focusNode: nodes[3],
    pinnedNode: nodes[3],
    immersionKey: null,
    draggingCam: false,
    draggingNode: false,
  });

  // Reticle quadrants (4 arcs) + corner brackets (12 moveTo/lineTo pairs across reticle ticks + brackets).
  assert.equal(overlayCtx.calls.filter((c) => c.name === "arc").length, 4);
  assert.ok(overlayCtx.calls.filter((c) => c.name === "lineTo").length >= 8);
});
