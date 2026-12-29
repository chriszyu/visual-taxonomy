/**
 * Deterministic coordinate layouts for all 4 graph views:
 *   - radial: concentric Operations -> Domains -> Techniques -> Saves visual halo
 *   - flow:   top-down 01 Operation -> 02 Domain -> 03 Technique -> 04 Execution waterfall
 *   - orbit:  concentric focus rings around the pinned node (Direct / 2 Hops / Peripheral)
 *   - matrix: structured Operation x Domain contact sheet
 */

import { computeStoryVector } from "./data.js";
import { compareProfiles, orbitRelation, colorMatrix } from "./visual.js";

function circularMean(angles) {
  if (!angles.length) return -Math.PI / 2;
  let sx = 0;
  let sy = 0;
  for (const a of angles) {
    sx += Math.cos(a);
    sy += Math.sin(a);
  }
  return Math.atan2(sy, sx);
}

function normAngle(a) {
  let x = a % (Math.PI * 2);
  if (x < 0) x += Math.PI * 2;
  return x;
}

export function buildGraphNodes(index, saves) {
  const nodes = [];
  for (const op of index.taxonomy.operations) {
    nodes.push({
      key: `op:${op.id}`,
      kind: "operation",
      id: op.id,
      opId: op.id,
      label: op.name,
      sub: op.question,
      data: op,
      storyVec: computeStoryVector(index, "operation", op),
    });
    for (const dom of op.domains) {
      const domKey = `${op.id}::${dom.id}`;
      const domData = { operation: op, domain: dom };
      nodes.push({
        key: `dom:${domKey}`,
        kind: "domain",
        id: domKey,
        domId: dom.id,
        opId: op.id,
        label: dom.name,
        sub: dom.description,
        data: domData,
        storyVec: computeStoryVector(index, "domain", domData),
      });
      for (const tech of dom.techniques) {
        const techData = { operation: op, domain: dom, technique: tech };
        nodes.push({
          key: `tech:${tech.id}`,
          kind: "technique",
          id: tech.id,
          opId: op.id,
          domId: dom.id,
          domKey,
          label: tech.name,
          sub: tech.communicates,
          data: techData,
          storyVec: computeStoryVector(index, "technique", techData),
        });
      }
    }
  }
  for (const ref of saves) {
    const primaryTech = index.techMap.get(ref.technique_ids[0]);
    nodes.push({
      key: `save:${ref.id}`,
      kind: "save",
      id: ref.id,
      opId: primaryTech?.operation.id || "unclassified",
      domKey: primaryTech?.domainKey || "",
      label: ref.title,
      sub: ref.creator || ref.medium,
      data: ref,
      storyVec: computeStoryVector(index, "save", ref),
    });
  }
  return nodes;
}

export function buildEdges(index, saves) {
  const edges = [];
  for (const op of index.taxonomy.operations) {
    for (const dom of op.domains) {
      const domKey = `${op.id}::${dom.id}`;
      edges.push({ from: `op:${op.id}`, to: `dom:${domKey}`, opId: op.id, kind: "op-dom" });
      for (const tech of dom.techniques) {
        edges.push({ from: `dom:${domKey}`, to: `tech:${tech.id}`, opId: op.id, kind: "dom-tech" });
      }
    }
  }
  for (const ref of saves) {
    for (const tid of ref.technique_ids) {
      const f = index.techMap.get(tid);
      if (!f) continue;
      edges.push({ from: `tech:${tid}`, to: `save:${ref.id}`, opId: f.operation.id, kind: "tech-save" });
    }
  }
  return edges;
}

// Reuse the same collision checks for Story and Visual rings. The last
// ring may be sparse, so distribute its items around the whole ellipse.
export function packRings(count, cardW, cardH, rx0, ry0, coreBoxes = [], stretch = 1, sector = null) {
  const gap = 8;
  const stepMul = 1.04;
  const rings = [];
  const collides = (x, y, list) => {
    for (let i = list.length - 1; i >= 0; i--) {
      const b = list[i];
      if (Math.abs(x - b.x) < (cardW + (b.w ?? cardW)) * 0.5 + gap &&
          Math.abs(y - b.y) < (cardH + (b.h ?? cardH)) * 0.5 + gap) return true;
    }
    return false;
  };

  let remaining = count;
  let k = 0;
  while (remaining > 0) {
    const rx = rx0 + k * (cardW + gap) * stepMul;
    const ry = ry0 + k * (cardH + gap) * stepMul * stretch;
    const prevPts = rings.length ? rings[rings.length - 1].pts : [];
    const pts = [];
    const stepA = Math.min(0.006, Math.max(0.0015, 2.5 / Math.max(rx, ry)));
    const startA = sector ? sector.start : -Math.PI / 2 + (k % 2) * 0.05;
    const endA = sector ? sector.end : startA + Math.PI * 2;
    for (let a = startA; a < endA; a += stepA) {
      const x = Math.cos(a) * rx;
      const y = Math.sin(a) * ry;
      if (pts.length && collides(x, y, pts)) continue;
      if (prevPts.length && collides(x, y, prevPts)) continue;
      if (k <= 1 && collides(x, y, coreBoxes)) continue;
      pts.push({ ring: k, a, x, y, w: cardW, h: cardH });
    }
    while (pts.length > 1 && collides(pts[pts.length - 1].x, pts[pts.length - 1].y, [pts[0]])) {
      pts.pop();
    }
    if (!pts.length) {
      k++;
      continue;
    }
    const take = Math.min(remaining, pts.length);
    rings.push({ rx, ry, cap: pts.length, count: take, pts });
    remaining -= take;
    k++;
  }

  const chosenSlots = [];
  for (const rg of rings) {
    for (let j = 0; j < rg.count; j++) {
      const idx = rg.count === rg.cap ? j : Math.floor((j * rg.cap) / rg.count);
      chosenSlots.push(rg.pts[idx]);
    }
  }
  return { rings, chosenSlots };
}

function computeRadial(index, saves, nodes, imagesOnly, narrow) {
  const targets = new Map();
  const techAngle = new Map();
  const opAngle = new Map();
  const ops = index.taxonomy.operations;
  const opCount = ops.length;
  const opSector = (Math.PI * 2) / opCount;
  const rOp = 178;
  const rDom = 335;
  const rTechTiers = [505, 650];
  const isDense = saves.length > 35;

  ops.forEach((op, oi) => {
    const oa = -Math.PI / 2 + oi * opSector;
    opAngle.set(op.id, oa);
    targets.set(`op:${op.id}`, {
      x: Math.cos(oa) * rOp,
      y: Math.sin(oa) * rOp,
      w: 154,
      h: 42,
      alpha: 1,
      tier: 0,
      angle: oa,
    });

    const domSpan = opSector * 0.50;
    const domCenterIdx = (op.domains.length - 1) / 2;
    op.domains.forEach((dom, di) => {
      const domKey = `${op.id}::${dom.id}`;
      const da = oa + (di - domCenterIdx) * domSpan;
      targets.set(`dom:${domKey}`, {
        x: Math.cos(da) * rDom,
        y: Math.sin(da) * rDom,
        w: 118,
        h: 30,
        alpha: 1,
        tier: 1,
        angle: da,
      });

      const techSpan = opSector * 0.36;
      const techCenterIdx = (dom.techniques.length - 1) / 2;
      dom.techniques.forEach((tech, ti) => {
        const ta = da + (ti - techCenterIdx) * (techSpan / Math.max(1, dom.techniques.length - 1));
        const globalIdx = oi * 6 + di * 3 + ti;
        const rT = rTechTiers[globalIdx % 2];
        techAngle.set(tech.id, ta);
        targets.set(`tech:${tech.id}`, {
          x: Math.cos(ta) * rT,
          y: Math.sin(ta) * rT,
          w: 144,
          h: 30,
          alpha: 1,
          tier: 2,
          angle: ta,
        });
      });
    });
  });

  if (imagesOnly) {
    // V1 circumference-scaled elliptical rings: compact core + zero-overlap AABB packing
    // while keeping each move's examples grouped by sector angle.
    const slotOffset = (a) => normAngle(a + Math.PI / 2);
    const coreBoxes = [];
    const rOpV1 = 145;
    const rDomV1 = 250;
    const rTechV1 = [385, 495];
    const domStepV1 = (Math.PI * 2) / Math.max(1, index.domMap.size);
    const techStepV1 = (Math.PI * 2) / Math.max(1, index.flat.length);
    ops.forEach((op, oi) => {
      const oa = -Math.PI / 2 + oi * opSector;
      const opBox = { x: Math.cos(oa) * rOpV1, y: Math.sin(oa) * rOpV1, w: 124, h: 34 };
      targets.set(`op:${op.id}`, { ...opBox, alpha: 1, tier: 0, angle: oa });
      coreBoxes.push(opBox);
      op.domains.forEach((dom, di) => {
        const da = oa + (di - (op.domains.length - 1) / 2) * domStepV1;
        const domKey = `${op.id}::${dom.id}`;
        const domBox = { x: Math.cos(da) * rDomV1, y: Math.sin(da) * rDomV1, w: 98, h: 26 };
        targets.set(`dom:${domKey}`, { ...domBox, alpha: 1, tier: 1, angle: da });
        coreBoxes.push(domBox);
        dom.techniques.forEach((tech, ti) => {
          const ta = da + (ti - (dom.techniques.length - 1) / 2) * techStepV1;
          const rT = rTechV1[(oi * 6 + di * 3 + ti) % rTechV1.length];
          techAngle.set(tech.id, ta);
          const techBox = { x: Math.cos(ta) * rT, y: Math.sin(ta) * rT, w: 118, h: 26 };
          targets.set(`tech:${tech.id}`, { ...techBox, alpha: 1, tier: 2, angle: ta });
          coreBoxes.push(techBox);
        });
      });
    });

    const cardW = narrow ? 106 : 138;
    const cardH = narrow ? 110 : cardW * 0.625;
    const { rings, chosenSlots } = packRings(saves.length, cardW, cardH, 626, narrow ? 725 : 566, coreBoxes, narrow ? 1.7 : 1);
    chosenSlots.sort((a, b) => slotOffset(a.a) - slotOffset(b.a));
    const ordered = [...saves].sort((a, b) => {
      const aa = techAngle.get(a.technique_ids[0]);
      const ab = techAngle.get(b.technique_ids[0]);
      if (aa === undefined && ab === undefined) return a.id.localeCompare(b.id);
      if (aa === undefined) return 1;
      if (ab === undefined) return -1;
      return slotOffset(aa) - slotOffset(ab);
    });
    ordered.forEach((ref, i) => {
      const slot = chosenSlots[i];
      targets.set(`save:${ref.id}`, {
        x: slot.x, y: slot.y, w: cardW, h: cardH,
        alpha: 1, tier: 3, angle: slot.a,
      });
    });
    return {
      targets,
      meta: {
        view: "radial",
        imagesOnly: true,
        radii: [rOpV1, rDomV1, 440],
        ellipses: rings.map((r) => ({ rx: r.rx, ry: r.ry, count: r.count, cap: r.cap })),
      },
    };
  }
  if (!isDense) {
    // Curated saves placed around the angular centroid of their tagged techniques;
    // unclassified saves sit on a dedicated outer ring without leaning toward Orient.
    const saveItems = [];
    const unclassified = [];
    for (const ref of saves) {
      const angles = ref.technique_ids.map((id) => techAngle.get(id)).filter((a) => a !== undefined);
      if (angles.length) saveItems.push({ ref, angle: circularMean(angles) });
      else unclassified.push(ref);
    }
    saveItems.sort((a, b) => normAngle(a.angle) - normAngle(b.angle));

    const n = saveItems.length;
    const minSep = Math.max(0.24, (Math.PI * 2) / Math.max(n, 1) * 0.72);
    const assigned = saveItems.map((s) => normAngle(s.angle));
    for (let pass = 0; pass < 18; pass++) {
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        let diff = assigned[j] - assigned[i];
        if (j === 0) diff += Math.PI * 2;
        if (diff < minSep) {
          const push = (minSep - diff) * 0.5;
          assigned[i] -= push;
          assigned[j] += push;
        }
      }
    }
    saveItems.forEach((item, i) => {
      const a = assigned[i];
      const r = i % 2 === 0 ? 790 : 865;
      targets.set(`save:${item.ref.id}`, {
        x: Math.cos(a) * r,
        y: Math.sin(a) * r,
        w: 138,
        h: 92,
        alpha: 1,
        tier: 3,
        angle: a,
      });
    });
    if (unclassified.length) {
      unclassified.sort((a, b) => a.id.localeCompare(b.id));
      const { chosenSlots } = packRings(unclassified.length, 138, 92, 995, 995);
      unclassified.forEach((ref, i) => {
        const slot = chosenSlots[i];
        targets.set(`save:${ref.id}`, {
          x: slot.x, y: slot.y, w: 138, h: 92, alpha: 1, tier: 3, angle: slot.a,
        });
      });
    }
  } else {
    // Dense archive saves grouped inside their primary operation's angular sector;
    // unclassified saves sit on a dedicated outer halo outside all intent sectors.
    const halfSpan = opSector * 0.44;
    const byOp = new Map(ops.map((op) => [op.id, []]));
    const unclassified = [];
    for (const ref of saves) {
      const primary = index.techMap.get(ref.technique_ids[0]);
      if (!primary) {
        unclassified.push(ref);
        continue;
      }
      const opId = primary.operation.id;
      const baseAngle = techAngle.get(primary.technique.id) ?? opAngle.get(opId);
      byOp.get(opId).push({ ref, techA: baseAngle });
    }

    let maxRadius = 785;
    for (const op of ops) {
      const oa = opAngle.get(op.id);
      const items = byOp.get(op.id);
      if (!items.length) continue;
      // Sort relative to sector center so items stay near their technique angle
      const rel = (a) => ((a - oa + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
      items.sort((a, b) => rel(a.techA) - rel(b.techA));

      const { chosenSlots, rings } = packRings(items.length, 72, 44, 785, 785, [], 80 / 52, {
        start: oa - halfSpan, end: oa + halfSpan,
      });
      maxRadius = Math.max(maxRadius, rings.at(-1).rx);
      chosenSlots.sort((a, b) => a.a - b.a);
      items.forEach(({ ref }, i) => {
        const { x, y, a } = chosenSlots[i];
        targets.set(`save:${ref.id}`, { x, y, w: 72, h: 44, alpha: 0.96, tier: 3, angle: a, micro: true });
      });
    }
    const radii = [rOp, rDom, 580, 785, maxRadius + 30];
    if (unclassified.length) {
      unclassified.sort((a, b) => a.id.localeCompare(b.id));
      const { chosenSlots, rings } = packRings(unclassified.length, 72, 44, maxRadius + 96, maxRadius + 96, [], 80 / 52);
      maxRadius = Math.max(maxRadius, rings.at(-1).rx);
      unclassified.forEach((ref, i) => {
        const { x, y, a } = chosenSlots[i];
        targets.set(`save:${ref.id}`, { x, y, w: 72, h: 44, alpha: 0.96, tier: 3, angle: a, micro: true });
      });
      radii.push(maxRadius + 30);
    }
    return {
      targets,
      meta: {
        view: "radial",
        radii,
        opAngles: ops.map((op, i) => ({
          opId: op.id,
          name: op.name,
          angle: -Math.PI / 2 + i * opSector,
        })),
      },
    };
  }

  // Ensure every node exists in targets
  for (const n of nodes) {
    if (!targets.has(n.key)) {
      targets.set(n.key, { x: 0, y: 0, w: 96, h: 28, alpha: 1, tier: 2 });
    }
  }
  return {
    targets,
    meta: {
      view: "radial",
      radii: [rOp, rDom, 580, 825],
      opAngles: ops.map((op, i) => ({
        opId: op.id,
        name: op.name,
        angle: -Math.PI / 2 + i * opSector,
      })),
    },
  };
}

function computeFlow(index, saves) {
  const targets = new Map();
  const ops = index.taxonomy.operations;
  const opStep = 360;
  const totalW = (ops.length - 1) * opStep;
  const startX = -totalW / 2;
  const domStep = 152;
  const isDense = saves.length > 35;

  const opColSaves = new Map(ops.map((o) => [o.id, []]));
  const unclassified = [];
  for (const ref of saves) {
    const f = index.techMap.get(ref.technique_ids[0]);
    if (f) opColSaves.get(f.operation.id).push(ref);
    else unclassified.push(ref);
  }

  const placeCol = (ox, colSaves) => {
    if (!isDense) {
      const cols = 2;
      const cardW = 148;
      const cardH = 96;
      const gapX = 18;
      const gapY = 20;
      const rowW = cols * cardW + (cols - 1) * gapX;
      colSaves.forEach((ref, si) => {
        const c = si % cols;
        const r = Math.floor(si / cols);
        const sx = ox - rowW / 2 + cardW / 2 + c * (cardW + gapX);
        const sy = 190 + r * (cardH + gapY);
        targets.set(`save:${ref.id}`, { x: sx, y: sy, w: cardW, h: cardH, alpha: 1, tier: 3 });
      });
    } else {
      const cols = 4;
      const cardW = 74;
      const cardH = 46;
      const gapX = 12;
      const gapY = 14;
      const rowW = cols * cardW + (cols - 1) * gapX;
      colSaves.forEach((ref, si) => {
        const c = si % cols;
        const r = Math.floor(si / cols);
        const sx = ox - rowW / 2 + cardW / 2 + c * (cardW + gapX);
        const sy = 190 + r * (cardH + gapY);
        targets.set(`save:${ref.id}`, { x: sx, y: sy, w: cardW, h: cardH, alpha: 0.96, tier: 3, micro: true });
      });
    }
  };

  ops.forEach((op, oi) => {
    const ox = startX + oi * opStep;
    targets.set(`op:${op.id}`, { x: ox, y: -360, w: 186, h: 48, alpha: 1, tier: 0 });

    const domCenterIdx = (op.domains.length - 1) / 2;
    op.domains.forEach((dom, di) => {
      const dx = ox + (di - domCenterIdx) * domStep;
      const domKey = `${op.id}::${dom.id}`;
      targets.set(`dom:${domKey}`, { x: dx, y: -230, w: 124, h: 32, alpha: 1, tier: 1 });

      dom.techniques.forEach((tech, ti) => {
        const ty = -96 + ti * 58;
        targets.set(`tech:${tech.id}`, { x: dx, y: ty, w: 136, h: 36, alpha: 1, tier: 2 });
      });
    });

    placeCol(ox, opColSaves.get(op.id));
  });

  const labels = [];
  let spanX = totalW / 2 + 200;
  if (unclassified.length) {
    unclassified.sort((a, b) => a.id.localeCompare(b.id));
    const ux = startX + ops.length * opStep;
    placeCol(ux, unclassified);
    labels.push({ text: "Unclassified", x: ux, y: -360, header: true });
    spanX = Math.max(spanX, ux + 200);
  }

  return {
    targets,
    meta: {
      view: "flow",
      rows: [
        { label: "01  INTENT", y: -400 },
        { label: "02  ROUTE", y: -266 },
        { label: "03  MOVE", y: -136 },
        { label: "04  EXECUTION", y: 126 },
      ],
      ...(labels.length ? { labels } : {}),
      spanX,
    },
  };
}

// A save is a reference point for both storytelling and appearance.
// Category-centered orbits still use the taxonomy graph below.
function referenceOrbit(center, nodes, profiles, narrow) {
  const targets = new Map([[center.key, { x: 0, y: 0, w: 152, h: 102, tier: 0, alpha: 1 }]]);
  const buckets = [[], [], [], [], []];
  for (const node of nodes) {
    if (node === center) continue;
    const { tier, score } = node.kind === "save"
      ? orbitRelation(center.data, node.data, profiles)
      : { tier: 4, score: Infinity };
    buckets[tier].push({ node, score });
  }
  const rings = [];
  const names = ["", "Story + palette", "Shared move", "Similar palette", "Other"];
  let rx = narrow ? 242 : 292, ry = narrow ? 252 : 213;
  for (let tier = 1; tier <= 4; tier++) {
    const group = buckets[tier];
    if (!group.length) continue;
    group.sort((a, b) => a.score - b.score || a.node.key.localeCompare(b.node.key));
    const w = [0, 152, 126, 126, 88][tier], h = Math.round(w * 0.67);
    const packed = packRings(group.length, w, h, rx, ry, [], narrow ? 1.85 : 1);
    group.forEach(({ node }, i) => {
      const { x, y } = packed.chosenSlots[i];
      targets.set(node.key, {
        x, y, w, h: node.kind === "save" ? h : 30, tier,
        alpha: tier === 4 ? 0.42 : 1, micro: tier === 4,
      });
    });
    const last = packed.rings.at(-1);
    if (tier < 4) rings.push({
      rx: last.rx + w * 0.68, r: last.ry + h * 0.95,
      label: names[tier] + " · " + group.length,
    });
    rx = last.rx + w * 1.55;
    ry = last.ry + h * 1.9;
  }
  return { targets, meta: { view: "orbit", focusKey: center.key, reference: true, rings, names } };
}

function computeOrbit(index, saves, nodes, focusKey, profiles, narrow) {
  const targets = new Map();
  const nodeMap = new Map(nodes.map((n) => [n.key, n]));
  const focal =
    nodeMap.get(focusKey) ||
    nodeMap.get("tech:contrast-sparkline") ||
    nodes.find((n) => n.kind === "technique") ||
    nodes[0];
  if (!focal) return { targets, meta: { view: "orbit", rings: [] } };

  if (focal.kind === "save" && profiles) return referenceOrbit(focal, nodes, profiles, narrow);

  // Build undirected adjacency map for 1-hop & 2-hop rings
  const adj = new Map();
  const link = (a, b) => {
    if (!adj.has(a)) adj.set(a, new Set());
    if (!adj.has(b)) adj.set(b, new Set());
    adj.get(a).add(b);
    adj.get(b).add(a);
  };

  for (const op of index.taxonomy.operations) {
    for (const dom of op.domains) {
      const domKey = `dom:${op.id}::${dom.id}`;
      link(`op:${op.id}`, domKey);
      for (const tech of dom.techniques) {
        link(domKey, `tech:${tech.id}`);
      }
    }
  }
  for (const ref of saves) {
    for (const tid of ref.technique_ids) {
      link(`tech:${tid}`, `save:${ref.id}`);
    }
  }

  const ring1 = [...(adj.get(focal.key) || [])].filter((k) => k !== focal.key && nodeMap.has(k));
  const ring1Set = new Set(ring1);
  const ring2Set = new Set();
  for (const k1 of ring1) {
    for (const k2 of adj.get(k1) || []) {
      if (k2 !== focal.key && !ring1Set.has(k2) && nodeMap.has(k2)) {
        ring2Set.add(k2);
      }
    }
  }
  const ring2 = [...ring2Set];
  const ring3 = nodes.map((n) => n.key).filter((k) => k !== focal.key && !ring1Set.has(k) && !ring2Set.has(k));

  // Focal node at center
  const focalSize =
    focal.kind === "save"
      ? { w: 256, h: 176 }
      : focal.kind === "technique"
      ? { w: 244, h: 136 }
      : { w: 190, h: 82 };
  targets.set(focal.key, { x: 0, y: 0, ...focalSize, alpha: 1, tier: 0, focal: true });

  const placeRing = (keys, baseR, maxPerShell, sizeFn, alpha, tier) => {
    if (!keys.length) return baseR;
    const diagonal = (key, dense) => {
      const { w, h } = sizeFn(nodeMap.get(key), dense);
      return Math.hypot(w, h) + 4;
    };
    const isDense = keys.length > maxPerShell || (keys.length > 1 &&
      2 * baseR * Math.sin(Math.PI / keys.length) < Math.max(...keys.map(key => diagonal(key, false))));
    if (!isDense) {
      keys.forEach((k, i) => {
        const a = -Math.PI / 2 + (i / keys.length) * Math.PI * 2;
        const sz = sizeFn(nodeMap.get(k));
        targets.set(k, { x: Math.cos(a) * baseR, y: Math.sin(a) * baseR, ...sz, alpha, tier });
      });
      return baseR;
    }
    let idx = 0;
    let shell = 0;
    let lastR = baseR;
    const stride = Math.max(...keys.map(key => diagonal(key, true)));
    while (idx < keys.length) {
      const r = baseR + shell * stride;
      const cap = Math.max(1, Math.floor(Math.PI / Math.asin(stride / (2 * r))));
      const slice = keys.slice(idx, idx + cap);
      slice.forEach((k, i) => {
        const a = -Math.PI / 2 + shell * 0.25 + (i / slice.length) * Math.PI * 2;
        const sz = sizeFn(nodeMap.get(k), true);
        targets.set(k, { x: Math.cos(a) * r, y: Math.sin(a) * r, ...sz, alpha, tier, micro: sz.micro });
      });
      idx += cap;
      lastR = r;
      shell++;
    }
    return lastR;
  };

  const r1Base = Math.max(295, Math.ceil((Math.min(18, ring1.length) * 164) / (Math.PI * 2)));
  const r1 = placeRing(
    ring1,
    r1Base,
    18,
    (n, dense) =>
      n.kind === "save"
        ? dense ? { w: 80, h: 52, micro: true } : { w: 146, h: 96 }
        : n.kind === "technique"
        ? { w: 138, h: 42 }
        : { w: 124, h: 36 },
    1,
    1
  );

  const r2 = placeRing(
    ring2,
    Math.max(500, r1 + 175),
    30,
    (n, dense) =>
      n.kind === "save"
        ? dense ? { w: 66, h: 42, micro: true } : { w: 98, h: 64 }
        : { w: 112, h: 28 },
    0.84,
    2
  );

  // Fill the horizontal space around the direct and two-hop circles.
  const outer = Math.max(700, r2 + 165);
  const { chosenSlots, rings } = packRings(ring3.length, 102, 64, outer * 1.25, outer);
  ring3.forEach((key, i) => {
    const { x, y } = chosenSlots[i];
    const h = nodeMap.get(key).kind === "save" ? 64 : 30;
    targets.set(key, { x, y, w: 102, h, alpha: 0.52, tier: 3, micro: true });
  });
  const r3 = rings.at(-1)?.ry || outer;

  return {
    targets,
    meta: {
      view: "orbit",
      focusKey: focal.key,
      rings: [
        { r: r1, label: `DIRECT · ${ring1.length}` },
        { r: r2, label: `2 HOPS · ${ring2.length}` },
        { r: r3, rx: rings.at(-1)?.rx, label: `PERIPHERAL · ${ring3.length}` },
      ],
    },
  };
}

function computeMatrix(index, saves, { imagesOnly, compact, expandedKey, matches, pinnedKey }) {
  const targets = new Map();

  const ops = index.taxonomy.operations;
  const rows = new Map(index.flat.map(({ technique }) => [
    technique.id, ops.map(() => []),
  ]));
  // The row requires the exact technique. The column requires any move in that intent.
  const unclassified = [];
  for (const ref of saves) {
    const techniques = new Set(ref.technique_ids.filter(id => rows.has(id)));
    if (!techniques.size) {
      unclassified.push(ref);
      continue;
    }
    const intents = new Set([...techniques].map(id => index.techMap.get(id).operation.id));
    for (const id of techniques) {
      ops.forEach((op, column) => {
        if (intents.has(op.id)) rows.get(id)[column].push(ref);
      });
    }
  }

  const copies = [];
  const columns = imagesOnly ? 3 : 5;
  const pitch = imagesOnly ? 76 : 46;
  const line = imagesOnly ? 56 : 38;
  const expandable = new Set();
  const priority = ref => pinnedKey === `save:${ref.id}` ? 2 : Number(matches?.has(`save:${ref.id}`) ?? false);
  const centers = ops.map((op, i) => 270 + i * 254);
  ops.forEach((op, i) => {
    targets.set(`op:${op.id}`, { x: centers[i], y: 0, w: 224, h: 40, tier: 0 });
    for (const dom of op.domains) {
      targets.set(`dom:${op.id}::${dom.id}`, { x: centers[i], y: 0, w: 1, h: 1, hidden: true });
    }
  });

  let top = 40;
  for (const [id, cells] of rows) {
    const rowKey = `tech:${id}`;
    if (cells.some(cell => cell.length > columns)) expandable.add(rowKey);
    const collapsed = compact && expandedKey !== rowKey;
    const lines = collapsed ? 1 : Math.max(1, ...cells.map(cell => Math.ceil(cell.length / columns)));
    const y = top + line / 2;
    targets.set(`tech:${id}`, { x: 0, y, w: 260, h: 38, tier: 2 });
    cells.forEach((cell, column) => {
      if (matches || pinnedKey) cell.sort((a, b) => priority(b) - priority(a));
      const visible = collapsed ? cell.slice(0, columns) : cell;
      visible.forEach((ref, i) => {
        const key = `save:${ref.id}`;
        const box = {
          x: centers[column] + (i % columns - (columns - 1) / 2) * pitch,
          y: y + Math.floor(i / columns) * line,
          w: pitch - 5, h: line - 5, tier: 3, micro: !imagesOnly,
        };
        if (!targets.has(key)) {
          targets.set(key, box);
        } else if (id === ref.technique_ids[0] && ops[column].id === index.techMap.get(id).operation.id) {
          copies.push({ key, ...targets.get(key) });
          targets.set(key, box);
        } else {
          copies.push({ key, ...box });
        }
      });
    });
    top += lines * line + 16;
  }
  const labels = [{ text: "Technique", x: 0, y: 0, header: true }];
  if (unclassified.length) {
    unclassified.sort((a, b) => ((matches || pinnedKey) ? priority(b) - priority(a) : 0) || a.id.localeCompare(b.id));
    const y = top + line / 2;
    labels.push({ text: "Unclassified", color: "#777b83", x: 0, y });
    const startX = centers[0] - ((columns - 1) / 2) * pitch;
    const endX = centers.at(-1) + ((columns - 1) / 2) * pitch;
    const perRow = Math.max(1, Math.floor((endX - startX) / pitch) + 1);
    unclassified.forEach((ref, i) => {
      targets.set(`save:${ref.id}`, {
        x: startX + (i % perRow) * pitch,
        y: y + Math.floor(i / perRow) * line,
        w: pitch - 5, h: line - 5, tier: 3, micro: !imagesOnly,
      });
    });
  }
  return { targets, meta: { view: "matrix", imagesOnly, labels, storyRows: true, copies, expandable, expandedKey } };
}

export function computeLayout(view, index, saves, nodes, options = {}) {
  const { profiles, narrow, focusKey } = options;
  if (view === "orbit") return computeOrbit(index, saves, nodes, focusKey, profiles, narrow);
  if (view === "matrix" && options.byColor) return colorMatrix(saves, profiles, narrow);
  if (profiles?.size) {
    // Preserve story groups and the original ordering of unclassified entries.
    const order = new Map(index.flat.map((f, i) => [f.technique.id, i]));
    saves = [...saves].sort((a, b) =>
      (order.get(a.technique_ids[0]) ?? Infinity) - (order.get(b.technique_ids[0]) ?? Infinity)
      || compareProfiles(profiles.get(a.id), profiles.get(b.id))
      || a.id.localeCompare(b.id));
  }
  if (view === "flow") return computeFlow(index, saves);
  if (view === "matrix") return computeMatrix(index, saves, options);
  return computeRadial(index, saves, nodes, options.imagesOnly, options.narrow);
}
