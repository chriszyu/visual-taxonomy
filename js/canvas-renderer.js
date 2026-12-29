/**
 * Pure Canvas 2D renderer for Visual Taxonomy's hybrid graph stage.
 * Draws:
 *   - background crosshair grid with optical lens refraction + view guides
 *   - batched bezier edges (<=6 dim strokes per frame) + non-promoted nodes
 *   - corner lock-on brackets for the pinned selection
 */

import { UNCLASSIFIED_COLOR } from "./data.js";
import { fitImage, previewUrl } from "./previews.js";

const GRID_BASE = 24;
const GRID_RATIO = 4;
const GRID_MIN = 12;

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const smoothstep = (x) => {
  const c = clamp01(x);
  return c * c * (3 - 2 * c);
};

const opRgbFor = (pal, opId) => opId === "unclassified" ? "119,123,131" : (pal.opRgb[opId] || pal.defaultRgb);
const opHexFor = (pal, opId) => opId === "unclassified" ? UNCLASSIFIED_COLOR : (pal.opHex[opId] || pal.defaultHex);

function parseHexRgb(hex) {
  const h = hex.replace("#", "");
  return `${parseInt(h.slice(0, 2), 16)},${parseInt(h.slice(2, 4), 16)},${parseInt(h.slice(4, 6), 16)}`;
}

function drawCornerBrackets(ctx, x, y, w, h, leg) {
  ctx.beginPath();
  ctx.moveTo(x, y + leg);
  ctx.lineTo(x, y);
  ctx.lineTo(x + leg, y);
  ctx.moveTo(x + w - leg, y);
  ctx.lineTo(x + w, y);
  ctx.lineTo(x + w, y + leg);
  ctx.moveTo(x, y + h - leg);
  ctx.lineTo(x, y + h);
  ctx.lineTo(x + leg, y + h);
  ctx.moveTo(x + w - leg, y + h);
  ctx.lineTo(x + w, y + h);
  ctx.lineTo(x + w, y + h - leg);
  ctx.stroke();
}

function fitText(ctx, text, maxW) {
  if (!text || maxW < 12) return "";
  if (ctx.measureText(text).width <= maxW) return text;
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (ctx.measureText(text.slice(0, mid) + "…").width <= maxW) lo = mid;
    else hi = mid - 1;
  }
  return lo > 1 ? text.slice(0, lo) + "…" : "";
}

export function buildPalette(opHex, { ink, nodeBg, label }) {
  const rgb = parseHexRgb(ink);
  const opRgb = {};
  for (const [opId, hex] of Object.entries(opHex)) {
    opRgb[opId] = parseHexRgb(hex);
  }
  const firstKey = Object.keys(opHex)[0];
  const defaultHex = opHex[firstKey] || "#4a88e8";
  const defaultRgb = opRgb[firstKey] || "74,136,232";
  return {
    nodeBg,
    captionBg: `rgba(${parseHexRgb(nodeBg)},0.88)`,
    ink,
    inkDim: `rgba(${rgb},0.68)`,
    border: `rgba(${rgb},0.14)`,
    gridRgb: rgb,
    accentRgb: rgb,
    guide: `rgba(${rgb},0.07)`,
    label,
    opHex,
    opRgb,
    defaultHex,
    defaultRgb,
  };
}

export function drawBackground(ctx, s) {
  const { vw, vh, dpr, cam, lens, fullBlend, palette: pal, meta, focusNode } = s;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, vw, vh);

  const z = cam.zoom;
  const k = Math.ceil(Math.log(GRID_MIN / (GRID_BASE * z)) / Math.log(GRID_RATIO));
  const minorW = GRID_BASE * Math.pow(GRID_RATIO, k);
  const majorW = minorW * GRID_RATIO;
  const t = Math.sqrt(clamp01(Math.log((minorW * z) / GRID_MIN) / Math.log(GRID_RATIO)));

  const wL = cam.x - vw / (2 * z);
  const wR = cam.x + vw / (2 * z);
  const wT = cam.y - vh / (2 * z);
  const wB = cam.y + vh / (2 * z);

  const lStr = lens.strength * (1 - fullBlend);
  const lx = lens.sx;
  const ly = lens.sy;
  const R = lens.radius;
  const R2 = R * R;
  const glowRgb = focusNode ? (pal.opRgb[focusNode.opId] || pal.defaultRgb) : pal.accentRgb;

  const refract = (sx, sy) => {
    if (lStr < 0.02 || R < 10) return { x: sx, y: sy, g: 0 };
    const dx = sx - lx;
    const dy = sy - ly;
    const d2 = dx * dx + dy * dy;
    if (d2 >= R2 || d2 < 1) return { x: sx, y: sy, g: d2 < R2 ? lStr : 0 };
    const d = Math.sqrt(d2);
    const u = 1 - d / R;
    const push = Math.sin(u * Math.PI) * 10 * lStr;
    return { x: sx + (dx / d) * push, y: sy + (dy / d) * push, g: u * u * (3 - 2 * u) * lStr };
  };

  const toSX = (wx) => (wx - cam.x) * z + vw * 0.5;
  const toSY = (wy) => (wy - cam.y) * z + vh * 0.5;

  // Minor dots
  const aMin = 0.11 * t;
  if (aMin > 0.015) {
    const sIx = Math.floor(wL / minorW);
    const eIx = Math.ceil(wR / minorW);
    const sIy = Math.floor(wT / minorW);
    const eIy = Math.ceil(wB / minorW);
    const baseFill = `rgba(${pal.gridRgb},${aMin.toFixed(3)})`;
    ctx.fillStyle = baseFill;
    for (let ix = sIx; ix <= eIx; ix++) {
      const xMaj = ix % GRID_RATIO === 0;
      const sx = toSX(ix * minorW);
      for (let iy = sIy; iy <= eIy; iy++) {
        if (xMaj && iy % GRID_RATIO === 0) continue;
        const p = refract(sx, toSY(iy * minorW));
        if (p.g > 0.12) {
          ctx.fillStyle = `rgba(${glowRgb},${(aMin + p.g * 0.28).toFixed(3)})`;
          ctx.fillRect(p.x - 0.5, p.y - 0.5, 1.5, 1.5);
          ctx.fillStyle = baseFill;
        } else {
          ctx.fillRect(p.x - 0.5, p.y - 0.5, 1, 1);
        }
      }
    }
  }

  // Major (+) crosshairs
  const mSIx = Math.floor(wL / majorW);
  const mEIx = Math.ceil(wR / majorW);
  const mSIy = Math.floor(wT / majorW);
  const mEIy = Math.ceil(wB / majorW);
  const aMaj = 0.12 + 0.1 * t;
  const majFill = `rgba(${pal.gridRgb},${aMaj.toFixed(3)})`;
  ctx.fillStyle = majFill;
  for (let ix = mSIx; ix <= mEIx; ix++) {
    const sx = toSX(ix * majorW);
    for (let iy = mSIy; iy <= mEIy; iy++) {
      const p = refract(sx, toSY(iy * majorW));
      if (p.g > 0.08) {
        ctx.fillStyle = `rgba(${glowRgb},${(aMaj + p.g * 0.34).toFixed(3)})`;
        ctx.fillRect(p.x - 3, p.y - 0.5, 7, 1);
        ctx.fillRect(p.x - 0.5, p.y - 3, 1, 7);
        ctx.fillStyle = majFill;
      } else {
        ctx.fillRect(p.x - 2.5, p.y - 0.5, 6, 1);
        ctx.fillRect(p.x - 0.5, p.y - 2.5, 1, 6);
      }
    }
  }

  // View-specific architectural guides (fade out during immersion)
  const guideAlpha = 1 - smoothstep((fullBlend - 0.1) / 0.55);
  if (guideAlpha < 0.02) return;
  ctx.save();
  ctx.globalAlpha = guideAlpha;
  ctx.strokeStyle = pal.guide;
  ctx.fillStyle = pal.label;
  ctx.lineWidth = 1;
  ctx.font = `600 10px "IBM Plex Mono", ui-monospace, monospace`;

  if (meta.byColor) {
    ctx.font = `600 ${clamp(21 * z, 11, 18)}px "Space Grotesk", sans-serif`;
  }
  for (const label of meta.labels || []) {
    const x = toSX(label.x), y = toSY(label.y);
    if (label.header) {
      ctx.fillStyle = pal.ink;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label.text, x, y);
      continue;
    }
    ctx.fillStyle = label.color;
    ctx.fillRect(x, y - 5, 9, 9);
    ctx.fillStyle = pal.ink;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    if (meta.byColor) ctx.fillText(label.text, x + 15, y, 168 * z - 15);
    else ctx.fillText(label.text, x + 15, y);
  }

  const ox = toSX(0);
  const oy = toSY(0);
  if (meta.view === "radial" && (meta.radii || meta.ellipses)) {
    if (meta.radii) {
      for (const r of meta.radii) {
        ctx.beginPath();
        ctx.setLineDash(r > 700 ? [3, 6] : []);
        ctx.arc(ox, oy, r * z, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    if (meta.ellipses) {
      ctx.setLineDash([3, 6]);
      for (const el of meta.ellipses) {
        ctx.beginPath();
        ctx.ellipse(ox, oy, el.rx * z, el.ry * z, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.setLineDash([]);
  } else if (meta.view === "orbit" && meta.rings) {
    ctx.textAlign = "left";
    for (const ring of meta.rings) {
      ctx.beginPath();
      ctx.setLineDash([4, 6]);
      ctx.ellipse(ox, oy, (ring.rx || ring.r) * z, ring.r * z, 0, 0, Math.PI * 2);
      ctx.stroke();
      if (meta.reference) {
        ctx.fillStyle = pal.ink;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(ring.label, ox, oy - ring.r * z);
      } else ctx.fillText(ring.label, ox + Math.cos(-0.82) * (ring.rx || ring.r) * z + 6, oy + Math.sin(-0.82) * ring.r * z - 4);
    }
    ctx.setLineDash([]);
  } else if (meta.view === "flow" && meta.rows) {
    ctx.textAlign = "left";
    for (const row of meta.rows) {
      const pLx = toSX(-meta.spanX);
      const pRx = toSX(meta.spanX);
      const py = toSY(row.y);
      ctx.beginPath();
      ctx.setLineDash([3, 6]);
      ctx.moveTo(pLx, py);
      ctx.lineTo(pRx, py);
      ctx.stroke();
      ctx.fillText(row.label, pLx, py - 8);
    }
    ctx.setLineDash([]);
  }
  ctx.restore();
}

// One seamless screen-space tile for the whole field, independent of graph zoom.
export function loadingPattern(ctx, frame) {
  const tile = document.createElement("canvas");
  tile.width = tile.height = 160;
  const dots = tile.getContext("2d");
  for (let y = 0; y < 40; y++) {
    for (let x = 0; x < 40; x++) {
      const grain = ((x * 31 + y * 17 + x * y * 7) % 101) / 101;
      const phase = (x + y - frame * 2 + grain * 4) * Math.PI / 20;
      const pulse = ((1 + Math.cos(phase)) / 2) ** 7;
      dots.fillStyle = pulse > 0.8 ? "#ffdb99" : "#ff9138";
      dots.globalAlpha = (0.16 + pulse * 0.76) * (0.32 + grain * 0.68);
      dots.fillRect(4 * x, 4 * y, 2, 2);
    }
  }
  return ctx.createPattern(tile, "repeat");
}

export function drawEdgesAndCanvasNodes(ctx, s) {
  const {
    vw,
    vh,
    dpr,
    cam,
    fullBlend,
    palette: pal,
    meta,
    nodes,
    nodeMap,
    edges,
    edgesByOp,
    hasFocus,
    highlightOverlay = null,
    filterSet,
    activeNodes,
    activeEdges,
    promotedSet,
    thumbCache,
    requestThumb,
  } = s;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, vw, vh);

  const bgNodeOpacity = 1 - smoothstep((fullBlend - 0.12) / 0.65);
  if (bgNodeOpacity < 0.02) return;

  const hasFilter = Boolean(filterSet);
  const isFlow = meta.view === "flow";
  const isMatrix = meta.view === "matrix";
  const ox = vw * 0.5 - cam.x * cam.zoom;
  const oy = vh * 0.5 - cam.y * cam.zoom;

  const traceEdge = (e) => {
    const a = nodeMap.get(e.from);
    const b = nodeMap.get(e.to);
    if (!a || !b) return;
    ctx.moveTo(a.sx, a.sy);
    if (isFlow) {
      const midY = (a.sy + b.sy) * 0.5;
      ctx.bezierCurveTo(a.sx, midY, b.sx, midY, b.sx, b.sy);
    } else {
      const pull = e.kind === "tech-save" ? 0.34 : 0.22;
      const c1x = a.sx + (ox - a.sx) * (e.kind === "op-dom" ? 0.15 : -0.1) * pull;
      const c1y = a.sy + (oy - a.sy) * (e.kind === "op-dom" ? 0.15 : -0.1) * pull;
      const c2x = b.sx + (ox - b.sx) * pull * 0.5;
      const c2y = b.sy + (oy - b.sy) * pull * 0.5;
      ctx.bezierCurveTo(c1x, c1y, c2x, c2y, b.sx, b.sy);
    }
  };

  // 1. Batched dimmed edges (quieter Ticket B weights so thumbnails read first)
  if (!meta.byColor && !isMatrix && (!meta.reference || hasFocus)) {
    const dimAlpha = hasFilter
      ? 0.032
      : edges.length > 1000
      ? 0.022
      : edges.length > 140
      ? 0.055
      : 0.1;

    ctx.save();
    ctx.globalAlpha = bgNodeOpacity;
    ctx.lineWidth = hasFilter ? 0.7 : edges.length > 1000 ? 0.65 : edges.length > 140 ? 0.8 : 0.9;
    for (const [opId, list] of edgesByOp.entries()) {
      ctx.strokeStyle = `rgba(${opRgbFor(pal, opId)},${dimAlpha})`;
      ctx.beginPath();
      for (let i = 0; i < list.length; i++) {
        const e = list[i];
        if (hasFocus && activeEdges.has(e) && (!hasFilter || (filterSet.has(e.from) && filterSet.has(e.to)))) continue;
        if (!hasFocus && hasFilter && filterSet.has(e.from) && filterSet.has(e.to)) continue;
        traceEdge(e);
      }
      ctx.stroke();
    }

    // 2. Highlighted active or filtered edges on top (with restrained category hover cue)
    if (hasFocus || hasFilter) {
      const hiList = hasFocus
        ? hasFilter
          ? [...activeEdges].filter((e) => filterSet.has(e.from) && filterSet.has(e.to))
          : [...activeEdges]
        : edges.filter((e) => filterSet.has(e.from) && filterSet.has(e.to));
      const isCue = hasFocus && highlightOverlay?.categoryEmphasis === "cue";
      const dense = hiList.length > 24;
      const hiAlpha = dense ? (isCue ? 0.11 : 0.21) : isCue ? 0.42 : hasFocus ? 0.92 : 0.5;
      const byOpHi = new Map();
      for (const e of hiList) {
        let b = byOpHi.get(e.opId);
        if (!b) {
          b = [];
          byOpHi.set(e.opId, b);
        }
        b.push(e);
      }
      ctx.lineWidth = dense ? 0.9 : isCue ? 1.35 : hasFocus ? 1.85 : 1.5;
      for (const [opId, list] of byOpHi.entries()) {
        ctx.strokeStyle = `rgba(${opRgbFor(pal, opId)},${hiAlpha})`;
        ctx.beginPath();
        for (let i = 0; i < list.length; i++) traceEdge(list[i]);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  // 3. Canvas-drawn non-promoted nodes
  ctx.save();
  ctx.textBaseline = "middle";
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (n.layoutHidden || (!n.copy && promotedSet.has(n.key))) continue;
    const w = n.curW;
    const h = n.curH;
    const x = n.sx - w * 0.5;
    const y = n.sy - h * 0.5;
    if (x + w < -20 || x > vw + 20 || y + h < -20 || y > vh + 20) continue;

    const isMatch = !hasFilter || filterSet.has(n.key);
    const isActive = hasFocus && isMatch && (activeNodes.has(n.key) || Boolean(highlightOverlay?.categoryNodes?.has(n.key)));
    const isDimmed = hasFilter && !isMatch;
    const alpha = n.alpha * bgNodeOpacity * (isDimmed ? 0.14 : highlightOverlay?.categoryKey && !isActive ? 0.35 : 1);
    if (alpha < 0.03) continue;

    ctx.globalAlpha = alpha;
    const opRgb = opRgbFor(pal, n.opId);
    const opHex = opHexFor(pal, n.opId);
    if (meta.storyRows && n.kind !== "save") {
      const heading = n.kind === "operation";
      ctx.fillStyle = heading || isActive ? opHex : pal.ink;
      ctx.font = `${heading ? 600 : 500} ${clamp(w * 0.078, 10, 19)}px "Space Grotesk", sans-serif`;
      ctx.textAlign = heading ? "center" : "left";
      ctx.fillText(n.label, heading ? n.sx : x + 16, n.sy, Math.max(1, w - 20));
      if (meta.expandable.has(n.key)) {
        ctx.fillStyle = pal.label;
        ctx.fillText(meta.expandedKey === n.key ? "▾" : "▸", x, n.sy);
      }
      continue;
    }
    const url = n.kind === "save" && previewUrl(n.data, "small");
    if (url && !thumbCache.has(url)) requestThumb(url);
    const img = url && thumbCache.get(url);
    const pending = img && !img.complete;
    const loaded = img && img.complete && img.naturalWidth > 0;
    if (n.kind === "save" && !loaded && !pending && w < 46 && !isActive && !(hasFilter && isMatch)) {
      ctx.fillStyle = `rgba(${opRgb},0.52)`;
      ctx.beginPath();
      ctx.arc(n.sx, n.sy, clamp(h * 0.16, 1, 3), 0, Math.PI * 2);
      ctx.fill();
      continue;
    }
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.fillStyle = pal.nodeBg;
    ctx.fill();

    if (n.kind === "save") {
      if (loaded) {
        const box = fitImage(img.naturalWidth, img.naturalHeight, w, h);
        ctx.save();
        ctx.clip();
        ctx.drawImage(img, n.sx - box.w / 2, n.sy - box.h / 2, box.w, box.h);
        ctx.restore();
      } else if (pending) {
        ctx.fillStyle = s.getLoadingPattern();
        ctx.fillRect(x, y, w, h);
      } else {
        ctx.save();
        ctx.clip();
        ctx.fillStyle = `rgba(${opRgb},0.15)`;
        ctx.fillRect(x, y, w, h);
        ctx.fillStyle = opHex;
        ctx.beginPath();
        ctx.arc(n.sx, y + (h > 42 ? h * 0.42 : h * 0.5), Math.max(2, Math.min(4.5, h * 0.11)), 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.lineWidth = n.kind === "operation" || (hasFilter && isMatch) ? 1.4 : 1;
    ctx.strokeStyle =
      n.kind === "operation" || isActive || (hasFilter && isMatch)
        ? `rgba(${opRgb},${hasFilter && isMatch ? 0.95 : 0.72})`
        : pal.border;
    ctx.stroke();

    if ((n.kind === "domain" || n.kind === "technique") && h > 10) {
      ctx.fillStyle = opHex;
      ctx.fillRect(x, y + 2, 2.2, h - 4);
    }

    if (w >= 28 && h >= (meta.imagesOnly ? 7 : 9) && !(n.kind === "save" && n.micro && h < 28)) {
      const intentScale = meta.imagesOnly && meta.view === "radial" ? 0.19 : 0.088;
      const fontSize = n.kind === "operation" ? clamp(w * intentScale, 7.5, 12.5) : n.kind === "domain" ? clamp(w * 0.09, 6.8, 9.5) : clamp(w * 0.082, 6.8, 10.5);
      ctx.font = `${n.kind === "operation" ? 600 : 500} ${fontSize.toFixed(1)}px ${n.kind === "domain" ? '"IBM Plex Mono", monospace' : '"Space Grotesk", sans-serif'}`;
      ctx.fillStyle = n.kind === "domain" ? pal.inkDim : pal.ink;
      if (n.kind === "save") {
        if (!loaded && !pending && h >= 34 && w >= 66) {
          ctx.fillStyle = pal.captionBg;
          ctx.fillRect(x + 1, y + h - 16, w - 2, 15);
          ctx.fillStyle = pal.ink;
          ctx.textAlign = "left";
          ctx.font = `600 8.5px "Space Grotesk", sans-serif`;
          const txt = fitText(ctx, n.label, w - 10);
          if (txt) ctx.fillText(txt, x + 5, y + h - 8.5);
        }
      } else {
        ctx.textAlign = "center";
        const label = n.kind === "domain" ? n.label.toUpperCase() : n.label;
        const txt = fitText(ctx, label, w - 6);
        if (txt) ctx.fillText(txt, n.sx + (n.kind === "domain" || n.kind === "technique" ? 1 : 0), n.sy + 0.5);
      }
    }
  }
  ctx.restore();
}

// Keep the frame independent of image dimensions, loading and graph zoom.
// Reserve a strip for the pin so the two previews can never cover one another.
export function previewLayout(vw, bottom, { tx, ty, radius }, pinned, previous) {
  if (bottom < 100 || vw < 100) return { pin: null, hover: null };
  const side = Math.floor(Math.min(240, vw * 0.4, bottom * 0.34));
  const pinHeight = side + 35; // One title line aligned with the 34px dismiss button.
  const pin = pinned ? {
    x: vw - side - Math.round(Math.min(64, vw * 0.055)), y: bottom - pinHeight,
    w: side, h: pinHeight,
  } : null;
  const right = pin && vw >= bottom ? pin.x - 14 : vw - 10;
  const floor = pin && vw < bottom ? pin.y - 14 : bottom;
  const w = Math.floor(Math.min(210, right * 0.38, (floor - 50) * 0.4));
  const h = w + 26;
  const gap = Math.round(Math.min(radius * 0.5, w * 0.45));
  // Cross the seam by a few pixels before switching back.
  const direction = (pos, seam, last) => Math.abs(pos - seam) < 10 && last ? last : pos < seam ? 1 : -1;
  const dx = direction(tx, right / 2, previous?.dx);
  const dy = direction(ty, Math.min(floor * 0.6, floor - h - 30), previous?.dy);
  const x = clamp(tx + (dx > 0 ? gap : -gap - w), 10, right - w);
  const y = clamp(ty + (dy > 0 ? gap : -gap - h), 10, floor - h);
  return { pin, hover: { x: Math.round(x), y: Math.round(y), w, h, dx, dy } };
}

export function drawPreview(ctx, node, image, box, pinned = false, getLoadingPattern) {
  if (!box || !image) return;
  const pending = image.complete === false;
  if (!pending && (!image.naturalWidth || !image.naturalHeight)) return;
  const { x, y, w, h } = box;
  const top = y + h - w;
  ctx.save();
  ctx.strokeStyle = "#ff9d42";
  ctx.lineWidth = 1;
  if (pinned) {
    // Approach from outside the frame, even after panning the source
    // to the right or below it. The line never crosses the photograph.
    const bends = [];
    if (node.sx > x && node.sy > top) {
      if (node.sy > top + w) {
        bends.push([x - 10, top + w + 10], [x - 10, top]);
      } else if (node.sx > x + w) {
        bends.push([x + w + 10, top - 6], [x, top - 6]);
      }
    }
    const dx = (bends[0]?.[0] ?? x) - node.sx;
    const dy = (bends[0]?.[1] ?? top) - node.sy;
    const start = Math.min(1, node.curW / (2 * Math.abs(dx)), node.curH / (2 * Math.abs(dy)));
    ctx.beginPath();
    ctx.moveTo(node.sx + dx * start, node.sy + dy * start);
    for (const [bx, by] of bends) ctx.lineTo(bx, by);
    ctx.lineTo(x, top);
    ctx.stroke();
    drawCornerBrackets(ctx, x - 4, top - 4, w + 8, w + 8, 10);
  }
  ctx.fillStyle = node.opId === "unclassified" ? UNCLASSIFIED_COLOR : pinned ? "#ff9d42" : "#ad743e";
  ctx.fillRect(x - 1, top - 1, w + 2, w + 2);
  ctx.fillStyle = "#0b0e13";
  ctx.fillRect(x, top, w, w);
  if (pending) {
    ctx.fillStyle = getLoadingPattern();
    ctx.fillRect(x, top, w, w);
  } else {
    const fit = fitImage(image.naturalWidth, image.naturalHeight, w, w);
    ctx.drawImage(image, x + (w - fit.w) / 2, top + (w - fit.h) / 2, fit.w, fit.h);
  }

  // Float the label over the field with a dark halo for bright thumbnails.
  ctx.font = '500 12px "Space Grotesk", sans-serif';
  const text = fitText(ctx, node.label, pinned ? w - 38 : w);
  if (text) {
    const cy = y + (pinned ? 17 : 11);
    ctx.save();
    ctx.filter = "blur(5px)";
    ctx.fillStyle = "rgba(5, 7, 10, 0.92)";
    ctx.fillRect(x - 5, cy - 9, ctx.measureText(text).width + 10, 18);
    ctx.restore();
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "rgba(5, 7, 10, 0.94)";
    ctx.lineWidth = 2.5;
    ctx.fillStyle = "#ffb56b";
    ctx.strokeText(text, x, cy);
    ctx.fillText(text, x, cy);
  }
  ctx.restore();
}

export function drawSelectionBrackets(ctx, s) {
  const { vw, vh, dpr, fullBlend, palette: pal, immersionKey, pinnedNode } = s;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, vw, vh);

  const fade = 1 - smoothstep((fullBlend - 0.05) / 0.45);
  if (fade < 0.02) return;

  if (pinnedNode && pinnedNode.key !== immersionKey) {
    const gap = 5;
    const leg = Math.min(10, Math.max(5, Math.round(Math.min(pinnedNode.curW, pinnedNode.curH) * 0.26)));
    ctx.save();
    ctx.lineWidth = 1.35;
    ctx.strokeStyle = `rgba(${opRgbFor(pal, pinnedNode.opId)},${(0.88 * fade).toFixed(3)})`;
    drawCornerBrackets(
      ctx,
      Math.round(pinnedNode.sx - pinnedNode.curW * 0.5) - gap,
      Math.round(pinnedNode.sy - pinnedNode.curH * 0.5) - gap,
      Math.round(pinnedNode.curW) + gap * 2,
      Math.round(pinnedNode.curH) + gap * 2,
      leg
    );
    ctx.restore();
  }
}
