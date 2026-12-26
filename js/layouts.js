/**
 * Deterministic coordinate layouts for all 4 graph views:
 *   - radial: concentric Operations -> Domains -> Techniques -> Saves visual halo
 *   - flow:   top-down 01 Operation -> 02 Domain -> 03 Technique -> 04 Execution waterfall
 *   - orbit:  concentric focus rings around the pinned node (Direct / 2 Hops / Peripheral)
 *   - matrix: structured Operation x Domain contact sheet (sortable)
 */

import { computeStoryVector } from "./data.js";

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
      opId: primaryTech?.operation.id || index.taxonomy.operations[0].id,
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

function computeRadial(index, saves, nodes, sample) {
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

  if (sample && saves.length <= 60) {
    // Stagger two rings, keeping each primary move's examples together.
    const ordered = [...saves].sort((a, b) =>
      techAngle.get(a.technique_ids[0]) - techAngle.get(b.technique_ids[0]));
    // Leave one vacant slot for odd counts so the inner ring never wraps onto itself.
    const slots = Math.max(2, ordered.length + ordered.length % 2);
    const step = Math.PI * 2 / slots;
    const width = slots > 54 ? 138 : 148;
    const start = circularMean(ordered.map((ref, i) => techAngle.get(ref.technique_ids[0]) - i * step));
    ordered.forEach((ref, i) => {
      const angle = start + i * step;
      const r = i % 2 ? 984 : 818;
      targets.set(`save:${ref.id}`, {
        x: Math.cos(angle) * r, y: Math.sin(angle) * r, w: width, h: width * 0.625,
        alpha: 1, tier: 3, angle,
      });
    });
    return { targets, meta: { view: "radial", sample: true, radii: [rOp, rDom, 580, 818, 984] } };
  }
  if (!isDense) {
    // Curated saves placed around the angular centroid of their tagged techniques
    const saveItems = saves.map((ref) => {
      const angles = ref.technique_ids.map((id) => techAngle.get(id)).filter((a) => a !== undefined);
      return { ref, angle: circularMean(angles) };
    });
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
  } else {
    // Dense archive saves grouped inside their primary operation's angular sector
    const halfSpan = opSector * 0.44;
    const byOp = new Map(ops.map((op) => [op.id, []]));
    for (const ref of saves) {
      const primary = index.techMap.get(ref.technique_ids[0]);
      const opId = primary?.operation.id || ops[0].id;
      const baseAngle = primary ? (techAngle.get(primary.technique.id) ?? opAngle.get(opId)) : opAngle.get(opId);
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

      let cursor = 0;
      let shell = 0;
      while (cursor < items.length) {
        const r = 785 + shell * 58;
        maxRadius = Math.max(maxRadius, r);
        const arcLen = r * halfSpan * 2;
        const cap = Math.max(4, Math.floor(arcLen / 82));
        const slice = items.slice(cursor, cursor + cap);
        const count = slice.length;
        slice.forEach((item, idx) => {
          const frac = count === 1 ? 0 : idx / (count - 1) - 0.5;
          const a = oa + frac * halfSpan * 2;
          targets.set(`save:${item.ref.id}`, {
            x: Math.cos(a) * r,
            y: Math.sin(a) * r,
            w: 72,
            h: 44,
            alpha: 0.96,
            tier: 3,
            angle: a,
            micro: true,
          });
        });
        cursor += cap;
        shell++;
      }
    }
    return {
      targets,
      meta: {
        view: "radial",
        radii: [rOp, rDom, 580, 785, maxRadius + 30],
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
  for (const ref of saves) {
    const f = index.techMap.get(ref.technique_ids[0]);
    const oid = f ? f.operation.id : ops[0].id;
    opColSaves.get(oid).push(ref);
  }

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

    const colSaves = opColSaves.get(op.id);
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
  });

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
      spanX: totalW / 2 + 200,
    },
  };
}

function computeOrbit(index, saves, nodes, focusKey) {
  const targets = new Map();
  const nodeMap = new Map(nodes.map((n) => [n.key, n]));
  const focal =
    nodeMap.get(focusKey) ||
    nodeMap.get("tech:contrast-sparkline") ||
    nodes.find((n) => n.kind === "technique") ||
    nodes[0];
  if (!focal) return { targets, meta: { view: "orbit", rings: [] } };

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
    const isDense = keys.length > maxPerShell;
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
    while (idx < keys.length) {
      const r = baseR + shell * 66;
      const cap = Math.max(maxPerShell, Math.floor((Math.PI * 2 * r) / 86));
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

  const r1Base = Math.max(295, Math.ceil((ring1.length * 164) / (Math.PI * 2)));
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

  const r3 = placeRing(
    ring3,
    Math.max(700, r2 + 165),
    42,
    (n, dense) =>
      n.kind === "save"
        ? { w: dense ? 56 : 70, h: dense ? 36 : 44, micro: true }
        : { w: 96, h: 26 },
    0.28,
    3
  );

  return {
    targets,
    meta: {
      view: "orbit",
      focusKey: focal.key,
      rings: [
        { r: r1, label: `DIRECT · ${ring1.length}` },
        { r: r2, label: `2 HOPS · ${ring2.length}` },
        { r: r3, label: `PERIPHERAL · ${ring3.length}` },
      ],
    },
  };
}

function computeMatrix(index, saves, sortMode, briefScores, sample, narrow) {
  const targets = new Map();
  const isDense = saves.length > 35;
  const saveCountByTech = new Map();

  for (const ref of saves) {
    for (const tid of ref.technique_ids) {
      saveCountByTech.set(tid, (saveCountByTech.get(tid) || 0) + 1);
    }
  }

  // Group primary save display once per save so no save renders twice
  const primarySaveByTech = new Map();
  for (const ref of saves) {
    const first = ref.technique_ids[0];
    if (!first) continue;
    if (!primarySaveByTech.has(first)) primarySaveByTech.set(first, []);
    primarySaveByTech.get(first).push(ref);
  }

  const ops = [...index.taxonomy.operations];
  if (sortMode === "saves") {
    ops.sort((a, b) => {
      const sa = a.domains.flatMap((d) => d.techniques).reduce((s, t) => s + (saveCountByTech.get(t.id) || 0), 0);
      const sb = b.domains.flatMap((d) => d.techniques).reduce((s, t) => s + (saveCountByTech.get(t.id) || 0), 0);
      return sb - sa;
    });
  } else if (sortMode === "brief" && briefScores && briefScores.size) {
    ops.sort((a, b) => {
      const sa = Math.max(0, ...a.domains.flatMap((d) => d.techniques).map((t) => briefScores.get(t.id) || 0));
      const sb = Math.max(0, ...b.domains.flatMap((d) => d.techniques).map((t) => briefScores.get(t.id) || 0));
      return sb - sa;
    });
  }

  const sortedMoves = dom => {
    const moves = [...dom.techniques];
    const scores = sortMode === "saves" ? saveCountByTech : sortMode === "brief" ? briefScores : null;
    if (scores) moves.sort((a, b) => (scores.get(b.id) || 0) - (scores.get(a.id) || 0));
    return moves;
  };

  if (sample) {
    // Fold the six intent rows into columns to keep the contact sheet readable at fit.
    const columns = narrow ? 3 : ops.length;
    let rowStart = 0, rowEnd = 0;
    ops.forEach((op, i) => {
      if (i && i % columns === 0) rowStart = rowEnd + 80;
      const x = (i % columns - (columns - 1) / 2) * 274;
      let y = rowStart;
      targets.set(`op:${op.id}`, { x, y, w: 242, h: 48, alpha: 1, tier: 0 });
      for (const dom of op.domains) {
        y += 60;
        targets.set(`dom:${op.id}::${dom.id}`, { x, y, w: 230, h: 36, alpha: 1, tier: 1 });
        for (const tech of sortedMoves(dom)) {
          y += 44;
          targets.set(`tech:${tech.id}`, { x, y, w: 244, h: 34, alpha: 1, tier: 2 });
          const group = primarySaveByTech.get(tech.id) || [];
          group.forEach((ref, j) => {
            targets.set(`save:${ref.id}`, {
              x: x + (j % 2 ? 63 : -63), y: y + 64 + Math.floor(j / 2) * 84,
              w: 118, h: 74, alpha: 1, tier: 3,
            });
          });
          y += Math.ceil(group.length / 2) * 84;
        }
      }
      rowEnd = Math.max(rowEnd, y);
    });
    return { targets, meta: { view: "matrix", sample: true } };
  }

  const colCenters = [-210, 290];
  const rowHeaders = [];
  let cursorY = -360;

  for (const op of ops) {
    const domHeights = op.domains.map((dom) => {
      let h = 0;
      for (const tech of dom.techniques) {
        const sList = primarySaveByTech.get(tech.id) || [];
        if (!sList.length) h += 50;
        else if (!isDense) h += 46 + Math.ceil(sList.length / 3) * 76;
        else h += 44 + Math.ceil(sList.length / 5) * 48;
      }
      return Math.max(168, h + 42);
    });
    const rowH = Math.max(...domHeights);
    const rowCenterY = cursorY + rowH / 2 - 20;

    targets.set(`op:${op.id}`, { x: -580, y: rowCenterY, w: 158, h: 48, alpha: 1, tier: 0 });
    rowHeaders.push({ opId: op.id, name: op.name, y: cursorY - 26, h: rowH });

    op.domains.forEach((dom, di) => {
      const cx = colCenters[di] ?? (colCenters[0] + di * 500);
      const domKey = `${op.id}::${dom.id}`;
      targets.set(`dom:${domKey}`, { x: cx, y: cursorY - 6, w: 146, h: 30, alpha: 1, tier: 1 });

      let ty = cursorY + 38;
      for (const tech of sortedMoves(dom)) {
        targets.set(`tech:${tech.id}`, { x: cx - 102, y: ty, w: 196, h: 30, alpha: 1, tier: 2 });
        const sList = primarySaveByTech.get(tech.id) || [];
        if (sList.length) {
          if (!isDense) {
            sList.forEach((ref, si) => {
              const c = si % 3;
              const r = Math.floor(si / 3);
              targets.set(`save:${ref.id}`, {
                x: cx - 118 + c * 118,
                y: ty + 54 + r * 76,
                w: 104,
                h: 62,
                alpha: 1,
                tier: 3,
              });
            });
            ty += 46 + Math.ceil(sList.length / 3) * 76;
          } else {
            sList.forEach((ref, si) => {
              const c = si % 5;
              const r = Math.floor(si / 5);
              targets.set(`save:${ref.id}`, {
                x: cx - 140 + c * 70,
                y: ty + 40 + r * 48,
                w: 58,
                h: 36,
                alpha: 0.95,
                tier: 3,
                micro: true,
              });
            });
            ty += 44 + Math.ceil(sList.length / 5) * 48;
          }
        } else {
          ty += 50;
        }
      }
    });

    cursorY += rowH + 40;
  }

  return {
    targets,
    meta: {
      view: "matrix",
      colHeaders: [
        { label: "ROUTE A · SPATIAL", x: colCenters[0], y: -398 },
        { label: "ROUTE B · NARRATIVE", x: colCenters[1], y: -398 },
      ],
      rowHeaders,
    },
  };
}

export function computeLayout(view, index, saves, nodes, options = {}) {
  if (view === "flow") return computeFlow(index, saves);
  if (view === "orbit") return computeOrbit(index, saves, nodes, options.focusKey);
  if (view === "matrix") return computeMatrix(index, saves, options.sortMode || "taxonomy", options.briefScores, options.sample, options.narrow);
  return computeRadial(index, saves, nodes, options.sample);
}
