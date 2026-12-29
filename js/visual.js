// Derived only from the displayed thumbnails. Nothing is added to save records.
import { previewUrl } from "./previews.js";

export const families = [
  ["Red", "#df5356"], ["Orange", "#ef9346"], ["Yellow", "#dfbb32"],
  ["Green", "#67ad62"], ["Teal", "#24afa5"], ["Blue", "#4a8cea"],
  ["Violet", "#9264d8"], ["Pink", "#e762a4"], ["White", "#ebeef1"],
  ["Gray", "#91969b"], ["Black", "#353a41"], ["Unclassified", "#777b83"],
];
const unknown = families.length - 1;

// A distribution preserves secondary colors for Orbit. A single average would
// make complementary palettes indistinguishable from gray.
export function describePixels(rgba) {
  const weights = Array(unknown).fill(0);
  const tones = Array(5).fill(0);
  let count = 0, light = 0, chroma = 0, colored = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3] < 128) continue;
    const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
    const max = Math.max(r, g, b);
    const range = max - Math.min(r, g, b);
    const value = (0.213 * r + 0.715 * g + 0.072 * b) / 255;
    tones[lightBand(value)]++;
    count++;
    light += value;
    chroma += range / Math.max(max, 32);
    if (range < 28 || range < max * 0.16) {
      weights[neutral(value)]++;
      continue;
    }
    colored++;
    const sector = max === r ? (g - b) / range : max === g ? 2 + (b - r) / range : 4 + (r - g) / range;
    const hue = (360 + sector * 60) % 360;
    const bucket = [15, 44, 72, 160, 194, 255, 295, 342, 360].findIndex(end => hue < end);
    weights[bucket % 8]++;
  }
  if (!count) return null;
  light /= count;
  const family = colored / count < 0.18 ? neutral(light) : weights.indexOf(Math.max(...weights.slice(0, 8)));
  return {
    family, light, saturation: chroma / count,
    weights: weights.map(n => Math.sqrt(n / count)),
    tones: tones.map(n => n / count),
  };
}

function neutral(light) {
  return light > 0.69 ? 8 : light < 0.32 ? 10 : 9;
}

function distance(a, b) {
  if (!a || !b) return Infinity;
  return a.weights.reduce((sum, w, i) => sum + (w - b.weights[i]) ** 2, 0)
    + 2 * (a.light - b.light) ** 2 + (a.saturation - b.saturation) ** 2;
}

const samples = new WeakMap();
const pending = new WeakMap();
const SAMPLE_SIZE = 64;

function analyzeImage(image, getCtx) {
  if (samples.has(image)) return Promise.resolve({ ok: true, profile: samples.get(image) });
  if (pending.has(image)) return pending.get(image);
  const work = (async () => {
    await image.decode();
    const { canvas, ctx } = getCtx();
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
    ctx.drawImage(image, 0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
    const profile = describePixels(ctx.getImageData(0, 0, SAMPLE_SIZE, SAMPLE_SIZE).data);
    samples.set(image, profile);
    return { ok: true, profile };
  })().catch(() => {
    // Release failed work without caching null so a later retry can succeed.
    const { canvas } = getCtx();
    if (canvas) canvas.width = SAMPLE_SIZE;
    return { ok: false, profile: null };
  }).finally(() => {
    pending.delete(image);
  });
  pending.set(image, work);
  return work;
}

export async function sampleThumbnails(saves, engine) {
  // Sample individual pixels so browser scaling kernels don't blend shadows
  // and highlights into false midtones along edges.
  let canvas = null;
  let ctx = null;
  const getCtx = () => {
    if (!canvas) {
      canvas = document.createElement("canvas");
      canvas.width = canvas.height = SAMPLE_SIZE;
      ctx = canvas.getContext("2d", { willReadFrequently: true });
    }
    return { canvas, ctx };
  };
  const profiles = new Map();
  await Promise.all(saves.map(async save => {
    const url = previewUrl(save, "small");
    if (!url || engine.cb.isPreviewUnavailable(url)) return;
    try {
      if (new URL(url, document.baseURI).origin !== location.origin) return;
      engine.preloadThumb(url);
      const image = engine.thumbCache.get(url);
      if (!image) return;
      const result = await analyzeImage(image, getCtx);
      if (result.ok) profiles.set(save.id, result.profile);
    } catch {
      // Invalid URL or inaccessible preview leaves just this save unclassified.
    }
  }));
  return profiles;
}

export const lightNames = ["Dark", "Dim", "Midtone", "Bright", "Light"];
export const saturationNames = ["Muted", "Balanced", "Vivid"];

// Approximate frame brightness from display values. Keep the distribution
// for inspection so a split frame and a flat midtone read differently.
export const lightBand = light => Math.min(4, Math.floor(light * 5));
export const saturationBand = saturation => saturation < 0.16 ? 0 : saturation < 0.4 ? 1 : 2;

export function createVisualFilters() {
  return { color: new Set(), light: new Set(), saturation: new Set() };
}

export function matchesVisual(profile, filters) {
  const { color, light, saturation } = filters;
  if (!color.size && !light.size && !saturation.size) return true;
  return Boolean(profile &&
    (!color.size || color.has(profile.family)) &&
    (!light.size || light.has(lightBand(profile.light))) &&
    (!saturation.size || saturation.has(saturationBand(profile.saturation))));
}

export function compareProfiles(a, b) {
  if (!a || !b) return Number(!a) - Number(!b);
  return a.family - b.family || b.light - a.light || a.saturation - b.saturation;
}

export function orbitRelation(center, other, profiles) {
  const story = center.technique_ids.some(id => other.technique_ids.includes(id));
  const a = profiles.get(center.id), b = profiles.get(other.id);
  const score = distance(a, b);
  const visual = a && b && Math.abs(a.light - b.light) <= 0.22 &&
    (score <= 0.22 || (a.family === b.family && score <= 0.62));
  // Missing previews can still establish a story relationship.
  return { tier: story ? (visual ? 1 : 2) : (visual ? 3 : 4), score };
}

export function colorMatrix(saves, profiles, narrow = false) {
  const targets = new Map();
  const labels = [];
  const rows = families.map(() => saturationNames.map(() => []));
  const unclassified = [];
  for (const save of saves) {
    const sample = profiles.get(save.id);
    const entry = { key: "save:" + save.id, sample };
    if (!sample) unclassified.push(entry);
    else rows[sample.family][saturationBand(sample.saturation)].push(entry);
  }

  // Leave more room for populated bands while keeping the same column
  // boundaries for every family. Each band wraps independently.
  const pitch = 58;
  const line = 45;
  const gap = 22;
  const start = 176;
  const limits = narrow ? [4, 6, 3] : [12, 12, 12];
  const columns = saturationNames.map((_, band) => {
    const peak = Math.max(...rows.map(row => row[band].length));
    return Math.max(3, Math.min(limits[band], Math.ceil(Math.sqrt(peak) * 0.85)));
  });
  const widths = columns.map(count => count * pitch);
  const left = [start, start + widths[0] + gap, start + widths[0] + widths[1] + 2 * gap];
  const right = left[2] + widths[2];
  const hasSamples = rows.some(row => row.some(cell => cell.length));
  if (hasSamples) {
    saturationNames.forEach((text, i) => {
      labels.push({ text, x: left[i] + widths[i] / 2, y: 0, header: true });
    });
  }

  const place = (entry, x, y) => targets.set(entry.key, {
    x, y, w: pitch - 5, h: line - 5, alpha: 1,
  });
  let y = hasSamples ? 48 : 0;
  rows.forEach((row, family) => {
    const lines = Math.max(...row.map((cell, i) => Math.ceil(cell.length / columns[i])));
    if (!lines) return;
    const [text, color] = families[family];
    labels.push({ text, color, x: 0, y });
    row.forEach((cell, band) => {
      cell.sort((a, b) => a.sample.saturation - b.sample.saturation ||
        b.sample.light - a.sample.light || a.key.localeCompare(b.key));
      cell.forEach((item, i) => place(item,
        left[band] + (i % columns[band] + 0.5) * pitch,
        y + Math.floor(i / columns[band]) * line));
    });
    y += lines * line + 16;
  });

  if (unclassified.length) {
    // Unknown saturation has no position on the scale.
    labels.push({ text: families[unknown][0], color: families[unknown][1], x: 0, y });
    const count = Math.floor((right - start) / pitch);
    unclassified.sort((a, b) => a.key.localeCompare(b.key));
    unclassified.forEach((item, i) => place(item,
      start + (i % count + 0.5) * pitch, y + Math.floor(i / count) * line));
  }
  return { targets, meta: {
    view: "matrix", byColor: true, imagesOnly: true, labels,
    tableBounds: { left: 0, right, top: hasSamples ? -18 : -line / 2 },
  } };
}

export function familyName(profile) {
  return families[profile?.family ?? unknown][0];
}
