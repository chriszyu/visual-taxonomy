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
export async function sampleThumbnails(saves, engine) {
  const canvas = document.createElement("canvas");
  // Sample individual pixels so browser scaling kernels don't blend shadows
  // and highlights into false midtones along edges.
  const size = 64;
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const profiles = new Map();
  await Promise.all(saves.map(async save => {
    const url = previewUrl(save, "small");
    if (!url || engine.cb.isPreviewUnavailable(url)) return;
    try {
      if (new URL(url, document.baseURI).origin !== location.origin) return;
      engine.preloadThumb(url);
      const image = engine.thumbCache.get(url);
      if (!image) return;
      if (!samples.has(image)) {
        await image.decode();
        ctx.imageSmoothingEnabled = false;
        ctx.clearRect(0, 0, size, size);
        ctx.drawImage(image, 0, 0, size, size);
        samples.set(image, describePixels(ctx.getImageData(0, 0, size, size).data));
      }
      profiles.set(save.id, samples.get(image));
    } catch {
      // A missing image or inaccessible canvas leaves just this save unclassified.
      canvas.width = size;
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
  const targets = new Map(), labels = [];
  const groups = families.map(() => []);
  for (const save of saves) {
    const sample = profiles.get(save.id);
    groups[sample?.family ?? unknown].push({ key: "save:" + save.id, sample });
  }
  for (const group of groups) group.sort((a, b) => b.sample?.light - a.sample?.light || a.key.localeCompare(b.key));
  const place = (entry, x, y, w = 138, h = 104) => targets.set(entry.key, { x, y, w, h, alpha: 1 });
  function label(i, x, y, suffix = "") {
    const [name, color] = families[i];
    labels.push({ x, y, color, text: name + suffix });
  }
  const known = groups.slice(0, unknown).flat();
  const columns = Math.max(3, Math.ceil(Math.sqrt(known.length * (narrow ? 0.46 : 1.15))));
  // Pack each family as one block, keeping short groups in the shorter column.
  const lanes = narrow ? 2 : known.length > 100 ? 4 : 3;
  const width = Math.max(2, Math.ceil(columns / lanes));
  const ends = Array(lanes).fill(0);
  groups.slice(0, unknown).forEach((group, i) => {
    if (!group.length) return;
    const lane = ends.indexOf(Math.min(...ends));
    const x = lane * (width * 150 + 36), y = ends[lane];
    label(i, x - 68, y);
    group.forEach((item, j) => place(item, x + j % width * 150, y + 100 + Math.floor(j / width) * 116));
    ends[lane] += Math.ceil(group.length / width) * 116 + 96;
  });
  if (groups[unknown].length) {
    const positions = [...targets.values()];
    const x = positions.length ? Math.min(...positions.map(t => t.x)) : 0;
    const y = positions.length ? Math.max(...positions.map(t => t.y)) + 146 : 0;
    const width = Math.max(6, columns * 3);
    label(unknown, x - 68, y, "  ·  " + groups[unknown].length);
    groups[unknown].forEach((item, i) => place(item, x - 46 + i % width * 56, y + 84 + Math.floor(i / width) * 42, 50, 36));
  }
  return { targets, meta: { view: "matrix", byColor: true, imagesOnly: true, labels } };
}

export function familyName(profile) {
  return families[profile?.family ?? unknown][0];
}
