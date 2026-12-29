import { registerPreviews } from "./previews.js";

/**
 * Data loading, normalization, transparent keyword auto-tagging,
 * Brief Translator scoring, localStorage persistence, and import/export.
 */

export const MOODS = [
  "bold",
  "playful",
  "premium",
  "trustworthy",
  "urgent",
  "calm",
  "rebellious",
  "nostalgic",
  "technical",
  "human",
];

export const STORY_BEATS = [
  { id: "opening", label: "Opening — establish world & hook" },
  { id: "escalation", label: "Escalation — build stakes & momentum" },
  { id: "transition", label: "Transition — shift scenes or states" },
  { id: "climax", label: "Climax — decisive focal payoff" },
  { id: "proof", label: "Proof — earn trust with evidence" },
  { id: "exploration", label: "Exploration — open viewer discovery" },
];

export const INTENSITIES = [
  { id: "minimal", label: "Minimal / Calm (affinity)" },
  { id: "balanced", label: "Balanced (selective contrast)" },
  { id: "loud", label: "Loud / High-Contrast" },
];

export const OP_COLORS = {
  orient: "#4a88e8",
  focus: "#d49a3a",
  contrast: "#d94f4f",
  progress: "#df6d4a",
  reveal: "#6ea66e",
  connect: "#35a89a",
};

export function opColor(opId) {
  return `var(--op-${Object.hasOwn(OP_COLORS, opId) ? opId : "orient"})`;
}

export const STORY_AXES = [
  { id: "orient", code: "ORI", label: "Orient" },
  { id: "focus", code: "FOC", label: "Focus" },
  { id: "contrast", code: "CON", label: "Contrast" },
  { id: "progress", code: "PRO", label: "Progress" },
  { id: "reveal", code: "REV", label: "Reveal" },
  { id: "connect", code: "CNT", label: "Connect" },
];

const axisIndex = (opId) => {
  const idx = STORY_AXES.findIndex((a) => a.id === opId);
  return idx >= 0 ? idx : 0;
};

const round2 = (v) => Math.round(Math.max(0.12, Math.min(1, v)) * 100) / 100;

function moveVector(index, techId) {
  const v = [0.12, 0.12, 0.12, 0.12, 0.12, 0.12];
  const f = index.techMap.get(techId);
  if (!f) return v;
  const ownIdx = axisIndex(f.operation.id);
  v[ownIdx] = 0.94;

  for (const pair of f.technique.pairs_with || []) {
    const pf = index.techMap.get(pair.id);
    if (!pf) continue;
    const idx = axisIndex(pf.operation.id);
    if (idx !== ownIdx) {
      v[idx] = v[idx] < 0.68 ? 0.68 : Math.min(0.86, v[idx] + 0.08);
    }
  }
  const seqIds = [
    ...(f.technique.sequence?.before || []),
    ...(f.technique.sequence?.after || []),
  ];
  for (const sid of seqIds) {
    const sf = index.techMap.get(sid);
    if (!sf) continue;
    const idx = axisIndex(sf.operation.id);
    if (idx !== ownIdx) {
      v[idx] = v[idx] < 0.50 ? 0.50 : Math.min(0.86, v[idx] + 0.06);
    }
  }
  for (const beat of f.technique.beats || []) {
    if (beat === "opening") v[0] += 0.08;
    else if (beat === "climax") v[1] += 0.08;
    else if (beat === "escalation") v[3] += 0.08;
    else if (beat === "transition") {
      v[3] += 0.06;
      v[5] += 0.06;
    } else if (beat === "proof") v[4] += 0.08;
    else if (beat === "exploration") {
      v[0] += 0.06;
      v[4] += 0.06;
    }
  }
  if (f.technique.intensity === "minimal") {
    v[0] += 0.06;
    v[1] += 0.06;
  } else if (f.technique.intensity === "loud") {
    v[2] += 0.10;
  } else if (f.technique.intensity === "balanced") {
    v[5] += 0.05;
  }
  for (let i = 0; i < 6; i++) {
    v[i] = Math.max(0.12, Math.min(0.98, v[i]));
  }
  if (v[ownIdx] < 0.94) v[ownIdx] = 0.94;
  return v.map(round2);
}

export function computeStoryVector(index, kind, data) {
  if (kind === "technique") {
    return {
      values: moveVector(index, data.technique.id),
      domIdx: axisIndex(data.operation.id),
    };
  }
  if (kind === "save") {
    const ids = (data.technique_ids || []).filter((id) => index.techMap.has(id));
    if (!ids.length) {
      return { values: [0.2, 0.2, 0.2, 0.2, 0.2, 0.2], domIdx: 0 };
    }
    const vecs = ids.map((id) => moveVector(index, id));
    const values = [0, 1, 2, 3, 4, 5].map((i) => {
      let mx = 0;
      let sum = 0;
      for (const vec of vecs) {
        if (vec[i] > mx) mx = vec[i];
        sum += vec[i];
      }
      return 0.68 * mx + 0.32 * (sum / vecs.length);
    });
    const primaryIdx = axisIndex(index.techMap.get(ids[0]).operation.id);
    if (values[primaryIdx] < 0.92) values[primaryIdx] = 0.92;
    for (let k = 1; k < ids.length; k++) {
      const secIdx = axisIndex(index.techMap.get(ids[k]).operation.id);
      if (values[secIdx] < 0.80) values[secIdx] = 0.80;
    }
    const rounded = values.map(round2);
    let domIdx = primaryIdx;
    let best = rounded[primaryIdx];
    for (let i = 0; i < 6; i++) {
      if (rounded[i] > best) {
        best = rounded[i];
        domIdx = i;
      }
    }
    return { values: rounded, domIdx };
  }
  if (kind === "domain") {
    const techs = data.domain?.techniques || [];
    const vecs = techs.map((t) => moveVector(index, t.id));
    const values = [0, 1, 2, 3, 4, 5].map((i) =>
      vecs.length ? vecs.reduce((s, vec) => s + vec[i], 0) / vecs.length : 0.12
    );
    const ownIdx = axisIndex(data.operation.id);
    values[ownIdx] = 0.96;
    return { values: values.map(round2), domIdx: ownIdx };
  }
  // operation
  const techs = (data.domains || []).flatMap((d) => d.techniques || []);
  const vecs = techs.map((t) => moveVector(index, t.id));
  const values = [0, 1, 2, 3, 4, 5].map((i) =>
    vecs.length ? vecs.reduce((s, vec) => s + vec[i], 0) / vecs.length : 0.12
  );
  const ownIdx = axisIndex(data.id);
  values[ownIdx] = 1.0;
  return { values: values.map(round2), domIdx: ownIdx };
}

export const V1_TO_V2_TECH_MAP = {
  "scale-break": "scale-dominance",
  "chromatic-opposition": "chromatic-anchor",
  "texture-contrast": "tactile-friction",
  "semantic-contrast": "contrast-sparkline",
  "category-violation": "category-subversion",
  "label-reversal": "word-image-counterpoint",
  "subculture-code-switch": "category-subversion",
  "era-collision": "era-and-code-echo",
  "insider-marker": "era-and-code-echo",
  "partial-occlusion": "partial-occlusion",
  "motion-trail": "scroll-choreography",
  "shadow-evidence": "silhouette-clue",
  metonymy: "visual-metaphor",
  "visual-syllogism": "word-image-counterpoint",
  "the-missing-middle": "before-after-gap",
  "ritual-cue": "tacit-landmark",
  "status-signal": "ceremonial-elevation",
  "nostalgia-trigger": "era-and-code-echo",
  "isolation-in-negative-space": "negative-space-isolation",
  "focal-lighting": "chiaroscuro-pool",
  "repetition-with-one-break": "rhythm-with-break",
  "literal-amplification": "scale-dominance",
  "hyperbole-of-function": "scale-dominance",
  "name-as-image": "type-as-protagonist",
  "monumentalising-the-mundane": "ceremonial-elevation",
  "ceremonial-framing": "ceremonial-elevation",
  "iconic-silhouette": "silhouette-clue",
  "complementary-pairing": "parallel-composition",
  "shared-contour": "match-cut",
  "rhythm-matching": "rhythm-with-break",
  "visual-pun": "word-image-counterpoint",
  "cause-and-effect-chain": "martini-glass-arc",
  "analogy-diagram": "visual-metaphor",
  "shared-ritual": "motif-echo",
  "generational-bridge": "era-and-code-echo",
  "place-as-character": "deep-establishing",
  "material-swap": "tactile-friction",
  "scale-shift": "zoom-as-navigation",
  "morph-sequence": "object-constancy-morph",
  "metaphor-made-literal": "visual-metaphor",
  "role-reversal": "category-subversion",
  "before-after-reframe": "before-after-gap",
  "tradition-remixed": "era-and-code-echo",
  "vernacular-elevated": "ceremonial-elevation",
  "myth-retold": "era-and-code-echo",
  "layer-peel": "layer-peel",
  "x-ray-cutaway": "layer-peel",
  "light-sweep": "ambient-light-sweep",
  "hidden-label": "tacit-landmark",
  "double-reading": "word-image-counterpoint",
  "data-made-visible": "spatial-index",
  "behind-the-curtain": "process-as-proof",
  "archive-unearthed": "spatial-index",
  "process-as-proof": "process-as-proof",
};

export const STORAGE_KEY = "visual-taxonomy-references-v2";
const OLD_STORAGE_KEY = "visual-taxonomy-references-v1";

const SYNONYMS = {
  "type-as-protagonist": ["typography", "typeface", "lettering", "font", "type", "headline"],
  "tactile-friction": ["ink", "liquid", "water", "glass", "wood", "paper", "clay", "3d", "texture", "grain", "noise"],
  "object-constancy-morph": ["animation", "animated", "morph", "transition", "fluid", "continuous", "svg"],
  "scroll-choreography": ["motion", "scroll", "parallax", "gsap", "framer", "lottie", "speed", "easing", "scrollytelling"],
  "chromatic-anchor": ["color", "colour", "palette", "contrast", "swatch", "neon", "accent"],
  "palette-thread": ["gradient", "theme", "colorscript", "mood", "sections", "palette"],
  "ambient-light-sweep": ["gradient", "shader", "glow", "mesh", "ambient", "backdrop", "webgl"],
  "spatial-index": ["map", "index", "categories", "library", "directory", "archive", "canvas", "catalog", "collection"],
  "zoom-as-navigation": ["zoom", "infinite", "canvas", "spatial", "inspect", "explore"],
  "silhouette-clue": ["logo", "icon", "icons", "silhouette", "mark", "vector", "symbol", "shadow"],
  "chiaroscuro-pool": ["spotlight", "dark", "lighting", "render", "dramatic", "3d"],
  "tacit-landmark": ["navigation", "hud", "grid", "onboarding", "indicator", "microinteraction", "cursor"],
  "era-and-code-echo": ["retro", "vintage", "archive", "film", "editorial", "poster", "swiss", "print", "analog"],
  "word-image-counterpoint": ["pun", "copy", "wit", "humor", "headline", "editorial"],
  "motif-echo": ["system", "brand", "identity", "tokens", "icons", "pattern"],
  "layer-peel": ["unboxing", "layers", "peel", "figma", "component", "components", "template", "wireframe", "cutaway"],
  "scale-dominance": ["hero", "landing", "editorial", "headline", "oversized", "bold"],
  "rhythm-with-break": ["spacing", "grid", "layout", "system", "patterns", "generative", "variation", "cadence"],
  "martini-glass-arc": ["flow", "prototype", "story", "workflow", "interactive", "ai", "agent"],
  "negative-space-isolation": ["minimal", "minimalist", "whitespace", "clean", "calm"],
  "high-key-clarity": ["minimal", "clean", "light", "docs", "clarity", "usability", "ux"],
  "ceremonial-elevation": ["award", "showcase", "gallery", "portfolio", "curated", "inspiration"],
  "process-as-proof": ["case", "study", "breakdown", "tutorial", "guide", "research", "principles", "ux", "dashboard", "data"],
  "before-after-gap": ["compare", "redesign", "accessibility", "audit", "contrast"],
  "visual-metaphor": ["diagram", "taxonomy", "chart", "framework", "system", "illustration"],
  "arrested-motion": ["bloom", "procedural", "generator", "kinetic", "particles"],
};

const STOPWORDS = new Set(
  (
    "the a an and or of to in on for with is are be this that it its as at by from " +
    "your you when what how one two more most other into over under than then so can could should would " +
    "will just like make made use using used via per etc www http https com org net io design designer " +
    "designers visual visuals image images website websites site sites page pages tool tools resource " +
    "resources free online app apps ui ux"
  ).split(" ")
);

export function safeHttpUrl(url, allowRelative = false) {
  const s = String(url ?? "").trim();
  if (!s) return "";
  if (allowRelative && /^(assets|entries)\/[a-zA-Z0-9._\-/]+$/.test(s) && !s.includes("..")) {
    return s;
  }
  try {
    const parsed = new URL(s);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.href : "";
  } catch {
    return "";
  }
}

export function normalizeUrl(url) {
  if (!url) return "";
  try {
    const u = new URL(url.trim());
    return `${u.hostname.replace(/^www\./, "").toLowerCase()}${u.pathname.replace(/\/$/, "")}`;
  } catch {
    return String(url).trim().toLowerCase().replace(/\/$/, "");
  }
}

export function domainFromUrl(url) {
  if (!url) return "";
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

export function tokenize(text) {
  return (String(text || "").toLowerCase().match(/[a-z0-9]+/g) || [])
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w))
    .map((w) => {
      for (const suffix of ["ing", "ed", "es", "s"]) {
        if (w.endsWith(suffix) && w.length - suffix.length >= 4) {
          return w.slice(0, -suffix.length);
        }
      }
      return w;
    });
}

export function buildTaxonomyIndex(taxonomy) {
  const flat = [];
  const techMap = new Map();
  const opMap = new Map();
  const domMap = new Map();

  for (const op of taxonomy.operations) {
    opMap.set(op.id, op);
    for (const dom of op.domains) {
      const domKey = `${op.id}::${dom.id}`;
      domMap.set(domKey, { operation: op, domain: dom, key: domKey });
      for (const tech of dom.techniques) {
        const entry = { operation: op, domain: dom, domainKey: domKey, technique: tech };
        flat.push(entry);
        techMap.set(tech.id, entry);
      }
    }
  }

  const techTokens = flat.map((f) => {
    const t = f.technique;
    return {
      id: t.id,
      opId: f.operation.id,
      name: new Set(tokenize(t.name)),
      body: new Set(tokenize([t.definition, t.communicates, t.trigger || t.use_when].join(" "))),
      moods: new Set([...(t.moods || []), ...(SYNONYMS[t.id] || [])]),
    };
  });

  return { taxonomy, flat, techMap, opMap, domMap, techTokens };
}

export function suggestTechniques(index, text, limit = 3) {
  const words = new Set(tokenize(text));
  if (!words.size) return [];
  const hits = (set) =>
    [...words].filter(
      (w) => set.has(w) || (w.length >= 4 && [...set].some((t) => t.startsWith(w) || w.startsWith(t)))
    );

  return index.techTokens
    .map((tech) => {
      const nameHits = hits(tech.name);
      const bodyHits = hits(tech.body);
      const moodHits = [...words].filter((w) => tech.moods.has(w));
      const score = 3 * nameHits.length + bodyHits.length + 2 * moodHits.length;
      return {
        id: tech.id,
        score,
        matched: [...new Set([...nameHits, ...bodyHits, ...moodHits])].sort(),
      };
    })
    .filter((s) => s.score >= 2)
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
    .slice(0, limit);
}

const ARCHIVE_TYPE_FALLBACKS = [
  [/font|type|typo|serif|sans|letter/, "type-as-protagonist"],
  [/color|colour|palette|swatch/, "chromatic-anchor"],
  [/gradient|mesh|glow|ambient/, "ambient-light-sweep"],
  [/icon|logo|svg|vector|illustrat|shape/, "silhouette-clue"],
  [/animat|motion|scroll|parallax|gsap|framer|lottie/, "scroll-choreography"],
  [/3d|shader|webgl|three|blender|spline|glass|grain/, "tactile-friction"],
  [/component|system|token|figma|kit|library|ui\b/, "layer-peel"],
  [/ai\b|prompt|agent|claude|gpt|generat/, "martini-glass-arc"],
  [/inspo|inspir|gallery|award|showcase|curat|collect/, "ceremonial-elevation"],
  [/ux|research|law|principle|guide|book|learn|article/, "process-as-proof"],
  [/mockup|template|landing|portfolio|hero/, "scale-dominance"],
  [/grid|layout|spacing|tool|plugin|resource|index|directory/, "spatial-index"],
];

function fallbackTechniqueForArchive(text, idx) {
  const lower = String(text || "").toLowerCase();
  for (const [re, techId] of ARCHIVE_TYPE_FALLBACKS) {
    if (re.test(lower)) return techId;
  }
  const defaults = [
    "spatial-index",
    "process-as-proof",
    "ceremonial-elevation",
    "high-key-clarity",
    "scale-dominance",
    "rhythm-with-break",
  ];
  return defaults[idx % defaults.length];
}

export function migrateTechniqueIds(index, rawTechs) {
  return [
    ...new Set(
      (rawTechs || [])
        .map((t) => (typeof t === "string" ? t : t?.id))
        .map((id) => (id && !index.techMap.has(id) && V1_TO_V2_TECH_MAP[id] ? V1_TO_V2_TECH_MAP[id] : id))
        .filter((id) => id && index.techMap.has(id))
    ),
  ];
}

export function normalizeRef(index, raw, origin = "local") {
  const rawTechs = raw.technique_ids || raw.techniqueIds || raw.techniques || [];
  const techIds = migrateTechniqueIds(index, rawTechs);

  const url = safeHttpUrl(raw.url || raw.external_url || "", false);
  const sourcePost = safeHttpUrl(raw.source_post || raw.source_post_url || "", false);
  const imageUrl = safeHttpUrl(raw.image_url || raw.thumbnail_url || raw.preview_url || "", true);
  const imageLinkUrl = safeHttpUrl(raw.image_link_url || url || sourcePost || "", false) || url || sourcePost;
  const creator = raw.creator || (raw.creator_username ? `@${raw.creator_username.replace(/^@/, "")}` : "");

  return {
    id: raw.id != null && raw.id !== "" ? String(raw.id) : "ref-" + Math.random().toString(36).slice(2, 10),
    slug: raw.slug || "",
    entry_path: raw.entry_path || "",
    title: raw.title || raw.name || raw.resource_name || url || "Untitled reference",
    url,
    source_post: sourcePost,
    image_url: imageUrl,
    image_link_url: imageLinkUrl,
    creator,
    medium: raw.medium || raw.resource_type || "web",
    tags: Array.isArray(raw.tags) ? raw.tags : [],
    technique_ids: techIds,
    notes: raw.notes || raw.what_it_is || "",
    what_it_is: raw.what_it_is || raw.notes || "",
    why_it_works: raw.why_it_works || "",
    when_to_use: raw.when_to_use || "",
    provenance: raw.provenance || "",
    saved_context: raw.saved_context || (raw.post_date ? `Saved ${raw.post_date.slice(0, 10)}` : ""),
    link_status: raw.link_status || "",
    auto_tagged: Boolean(raw.auto_tagged),
    matched_keywords: Array.isArray(raw.matched_keywords) ? raw.matched_keywords : [],
    origin,
  };
}

const RECORD_ID_RE = /^[a-z0-9][a-z0-9_-]{0,127}$/i;

export function normalizeExcludedIds(ids) {
  const out = new Set();
  for (const id of ids || []) {
    if (typeof id === "string" && RECORD_ID_RE.test(id)) out.add(id);
  }
  return out;
}

export async function loadCoreData() {
  const [taxRes, refsRes] = await Promise.all([
    fetch("data/taxonomy.json"),
    fetch("data/references.json"),
  ]);
  if (!taxRes.ok) throw new Error(`Failed to load data/taxonomy.json (${taxRes.status})`);
  if (!refsRes.ok) throw new Error(`Failed to load data/references.json (${refsRes.status})`);
  const taxonomy = await taxRes.json();
  const refsData = await refsRes.json();
  const index = buildTaxonomyIndex(taxonomy);
  const seedRefs = (refsData.references || []).map((r) => normalizeRef(index, r, "seed"));
  let archiveSlugs = [];
  let excludedIds = [];
  // Only the private host advertises a preview index. Pages stays entirely static.
  if (refsRes.headers?.get("X-Preview-Media") === "1") {
    try {
      const res = await fetch("media/index.json", { cache: "no-store" });
      if (!res.ok) throw Error(String(res.status));
      const manifest = await res.json();
      const excludedSet = normalizeExcludedIds(manifest.excludedIds);
      excludedIds = [...excludedSet];
      registerPreviews(seedRefs.filter((r) => !excludedSet.has(r.id)), manifest);
      if (Array.isArray(manifest.archiveSlugs)) {
        archiveSlugs = manifest.archiveSlugs.filter((id) => !excludedSet.has(id));
      }
    } catch {
      console.warn("Private previews unavailable. Showing public images only.");
    }
  }
  return { index, seedRefs, archiveSlugs, excludedIds };
}

let archiveCache = null;

export async function loadArchiveSaves(index, existingRefs, archiveSlugs = []) {
  if (!archiveCache) {
    const res = await fetch("data/ux-resources.json");
    if (!res.ok) throw new Error(`Failed to load data/ux-resources.json (${res.status})`);
    archiveCache = await res.json();
  }
  const existingUrls = new Set(existingRefs.map((r) => normalizeUrl(r.url)).filter(Boolean));
  const existingTitles = new Set(existingRefs.map((r) => r.title.toLowerCase().trim()));
  const out = [];

  (archiveCache.resources || []).forEach((raw, i) => {
    const normUrl = normalizeUrl(raw.external_url || "");
    const titleKey = (raw.title || "").toLowerCase().trim();
    if ((normUrl && existingUrls.has(normUrl)) || (titleKey && existingTitles.has(titleKey))) {
      return;
    }
    if (normUrl) existingUrls.add(normUrl);
    if (titleKey) existingTitles.add(titleKey);
    const text = [raw.title, raw.notes, raw.resource_type, raw.external_url].join(" ");
    const suggestions = suggestTechniques(index, text, 2);
    let techIds = suggestions.map((s) => s.id);
    let matched = [...new Set(suggestions.flatMap((s) => s.matched))];
    if (!techIds.length) {
      techIds = [fallbackTechniqueForArchive(text, i)];
      matched = ["category heuristic"];
    }
    out.push(
      normalizeRef(
        index,
        {
          ...raw,
          technique_ids: techIds,
          auto_tagged: true,
          matched_keywords: matched,
          provenance: raw.provenance || "archive save",
        },
        "archive"
      )
    );
  });
  registerPreviews(out, { slugs: archiveSlugs }, ref => ref.id);
  return { totalRaw: (archiveCache.resources || []).length, saves: out };
}

// Keep the archive cache independent of tab-local edits. Removing a local
// duplicate makes its archive counterpart available again without a reload.
export function libraryReferences({ localRefs, seedRefs, archiveRefs, excludedIds }) {
  const excluded = excludedIds instanceof Set ? excludedIds : normalizeExcludedIds(excludedIds);
  const keep = (r) => !excluded.has(r.id);
  if (!localRefs.length) return [...seedRefs, ...archiveRefs].filter(keep);
  const ids = new Set(localRefs.map(r => r.id));
  const urls = new Set(localRefs.map(r => normalizeUrl(r.url)).filter(Boolean));
  const titles = new Set(localRefs.map(r => r.title.toLowerCase().trim()));
  return [...localRefs, ...seedRefs, ...archiveRefs.filter(r =>
    !ids.has(r.id) && !urls.has(normalizeUrl(r.url)) && !titles.has(r.title.toLowerCase().trim())
  )].filter(keep);
}

// Read damaged libraries without turning a partial read into a writable snapshot.
// Older libraries migrate on the first successful edit, inside the writer lock.
export function readLocalLibrary(index, seedRefs) {
  let raw;
  const refs = [];
  try {
    const current = localStorage.getItem(STORAGE_KEY);
    raw = current ?? localStorage.getItem(OLD_STORAGE_KEY);
    if (raw === null) return { refs };
    const rows = JSON.parse(raw);
    if (!Array.isArray(rows)) throw new Error("Invalid library");
    const seedIds = current === null ? new Set(seedRefs.map(r => r.id)) : null;
    const ids = new Set();
    let invalid = 0;
    for (const [position, row] of rows.entries()) {
      try {
        if (seedIds && (row.example || seedIds.has(row.id) || String(row.id).startsWith("seed-"))) continue;
        if (!row || !(row.title || row.name || row.url || row.external_url) || row.id === "") throw new Error();
        if (row.id == null) row.id = "legacy-" + position;
        if (!["string", "number"].includes(typeof row.id)) throw new Error();
        const ref = normalizeRef(index, row);
        if (typeof ref.title !== "string" || !ref.title.trim() || ids.has(ref.id)) throw new Error();
        ids.add(ref.id);
        refs.push(ref);
      } catch {
        invalid++;
      }
    }
    if (!invalid) return { refs, originals: current === null ? refs : rows };
  } catch {
    if (raw === undefined) return { refs, error: "Browser storage is unavailable. Allow site storage and reload." };
  }
  return { refs, raw, error: "Some browser saves are unreadable. Editing is paused. Use Share → Download recovery copy." };
}

export async function updateLocalLibrary(index, seedRefs, { add = [], removeId } = {}) {
  if (!globalThis.navigator?.locks) {
    throw new Error("Safe editing requires a browser with Web Locks. Open this site on HTTPS or localhost.");
  }
  // Apply only this tab's change to the latest library. A storage event alone
  // cannot protect two tabs that start writing at the same time.
  return navigator.locks.request(STORAGE_KEY, () => {
    const library = readLocalLibrary(index, seedRefs);
    if (library.error) throw new Error(library.error);
    const ids = new Set(library.refs.map(r => r.id));
    const added = [];
    for (const ref of add) {
      if (ids.has(ref.id)) continue;
      added.push(ref);
      ids.add(ref.id);
    }
    const refs = [...added, ...library.refs.filter(r => r.id !== removeId)];
    if (added.length || ids.has(removeId)) {
      try {
        // Preserve fields from other versions on records we didn't edit.
        const retained = (library.originals || []).filter((_, i) => library.refs[i].id !== removeId);
        localStorage.setItem(STORAGE_KEY, JSON.stringify([...added, ...retained]));
      } catch (error) {
        throw new Error(error.name === "QuotaExceededError"
          ? "Browser storage is full. Free space and retry your changes."
          : "Could not save changes. Check site storage permissions and retry.");
      }
    }
    return { refs, added };
  });
}

export function scoreBrief(index, refs, { goalId = "", beat = "", intensity = "", moods = new Set(), briefText = "" }) {
  const goal = goalId ? index.opMap.get(goalId) : null;
  const keywords = String(briefText || "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 3 && !STOPWORDS.has(w));

  const scoredTechs = index.flat
    .map((f) => {
      const t = f.technique;
      let score = 0;
      const reasons = [];
      if (goal && f.operation.id === goalId) {
        score += 4;
        reasons.push(`${goal.name.toLowerCase()} intent`);
      }
      if (beat && (t.beats || []).includes(beat)) {
        score += 3;
        reasons.push(`${beat} beat`);
      }
      if (intensity && t.intensity === intensity) {
        score += 2.5;
        reasons.push(`${intensity} intensity`);
      }
      const moodHits = (t.moods || []).filter((m) => moods.has(m));
      if (moodHits.length) {
        score += moodHits.length * 2;
        reasons.push(`mood: ${moodHits.join(", ")}`);
      }
      const hay = [
        t.name,
        t.definition,
        t.communicates,
        t.trigger || t.use_when,
        f.domain.choose_when,
        t.example_prompt,
      ]
        .join(" ")
        .toLowerCase();
      const kwHits = [...new Set(keywords.filter((w) => hay.includes(w)))];
      if (kwHits.length) {
        score += kwHits.length * 1.5;
        reasons.push(`matches “${kwHits.slice(0, 3).join("”, “")}”`);
      }
      return { f, id: t.id, score, reasons };
    })
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score);

  const top = scoredTechs.slice(0, 6);
  const scoreMap = new Map(scoredTechs.map((s) => [s.id, s.score]));
  const matchedTechIds = new Set(top.map((s) => s.id));
  const matchedSaves = refs
    .map((r) => ({ ref: r, matched: r.technique_ids.filter((id) => matchedTechIds.has(id)) }))
    .filter((x) => x.matched.length)
    .sort((a, b) => b.matched.length - a.matched.length);

  return { top, scoreMap, matchedTechIds, matchedSaves };
}

export function computeFilterMatches(index, saves, query = "", briefResult = null) {
  const q = String(query || "").trim().toLowerCase();
  const briefSet = briefResult?.matchedTechIds || null;

  if (!q && !briefSet) {
    return { matched: null, countLabel: "" };
  }

  const matched = new Set();
  let countLabel = "";

  if (q) {
    const words = q.split(/\s+/).filter(Boolean);
    const pathNames = new Map();
    let techHits = 0;
    let saveHits = 0;
    for (const f of index.flat) {
      if (briefSet && !briefSet.has(f.technique.id)) continue;
      pathNames.set(f.technique.id, [f.technique.name, f.domain.name, f.operation.name].join(" ").toLowerCase());
      const hay = [
        f.technique.name,
        f.technique.definition,
        f.technique.communicates,
        f.technique.trigger || f.technique.use_when,
        f.technique.avoid_when || f.technique.watch_out,
        f.operation.name,
        f.domain.name,
        f.domain.choose_when,
        f.technique.intensity,
        ...(f.technique.beats || []),
        ...(f.technique.moods || []),
      ]
        .join(" ")
        .toLowerCase();
      if (words.every((w) => hay.includes(w))) {
        matched.add(`tech:${f.technique.id}`);
        matched.add(`dom:${f.domainKey}`);
        matched.add(`op:${f.operation.id}`);
        techHits++;
      }
    }
    for (const s of saves) {
      if (briefSet && !s.technique_ids.some((id) => briefSet.has(id))) continue;
      const hay = [s.title, s.creator, s.notes, s.url, ...(s.tags || [])].join(" ").toLowerCase();
      const paths = s.technique_ids.map(id => pathNames.get(id)).filter(Boolean);
      if (words.every(w => hay.includes(w) || paths.some(path => path.includes(w)))) {
        matched.add(`save:${s.id}`);
        saveHits++;
        for (const tid of s.technique_ids) {
          if (briefSet && !briefSet.has(tid)) continue;
          const f = index.techMap.get(tid);
          if (f) {
            matched.add(`tech:${tid}`);
            matched.add(`dom:${f.domainKey}`);
            matched.add(`op:${f.operation.id}`);
          }
        }
      }
    }
    countLabel = `${techHits}T · ${saveHits}S`;
  } else if (briefSet) {
    for (const tid of briefSet) {
      const f = index.techMap.get(tid);
      if (!f) continue;
      matched.add(`tech:${tid}`);
      matched.add(`dom:${f.domainKey}`);
      matched.add(`op:${f.operation.id}`);
    }
    for (const { ref } of briefResult.matchedSaves) {
      matched.add(`save:${ref.id}`);
    }
    countLabel = `${briefSet.size} paths`;
  }

  return { matched, countLabel };
}

export function isKeyEligible(filterSet, key) {
  return filterSet == null || (Boolean(key) && filterSet.has(key));
}

export function createEligibilityPolicy(index, saves, query = "", briefResult = null, visualIds = null, categoryKey = null) {
  const q = String(query || "").trim();
  const searchActive = Boolean(q);
  const briefTechIds = briefResult?.matchedTechIds || null;
  const briefActive = briefTechIds !== null;
  const base = computeFilterMatches(index, saves, query, briefResult);
  const { countLabel } = base;
  let matched = base.matched;
  if (visualIds) {
    // Only retain paths to surviving saves, including secondary moves that
    // qualified under the brief. An empty intersection stays restrictive.
    matched = new Set();
    for (const ref of saves) {
      if (!visualIds.has(ref.id) || !isKeyEligible(base.matched, "save:" + ref.id)) continue;
      matched.add("save:" + ref.id);
      for (const id of ref.technique_ids) {
        const path = index.techMap.get(id);
        if (!path || !isKeyEligible(base.matched, "tech:" + id)) continue;
        matched.add("tech:" + id);
        matched.add("dom:" + path.domainKey);
        matched.add("op:" + path.operation.id);
      }
    }
  }
  if (categoryKey) {
    // A category filters the surviving saves independently of which move matched the Brief.
    const selected = index.flat.filter(({ technique, domainKey, operation }) =>
      categoryKey === `tech:${technique.id}` || categoryKey === `dom:${domainKey}` ||
      categoryKey === `op:${operation.id}`);
    const ids = new Set(selected.map(({ technique }) => technique.id));
    const combined = new Set([categoryKey]);
    const addPath = ({ technique, domainKey, operation }) => {
      combined.add(`tech:${technique.id}`);
      combined.add(`dom:${domainKey}`);
      combined.add(`op:${operation.id}`);
    };
    for (const ref of saves) {
      const key = `save:${ref.id}`;
      if (!isKeyEligible(matched, key) || !ref.technique_ids.some(id => ids.has(id))) continue;
      combined.add(key);
      for (const id of ref.technique_ids) {
        const path = index.techMap.get(id);
        if (path && (ids.has(id) || isKeyEligible(matched, `tech:${id}`))) addPath(path);
      }
    }
    // Keep the selected label and its ancestors available even with zero matches.
    if (categoryKey.startsWith("tech:")) selected.forEach(addPath);
    if (categoryKey.startsWith("dom:") && selected.length) combined.add(`op:${selected[0].operation.id}`);
    matched = combined;
  }
  const restricted = matched !== null;

  const isEligible = (key) => isKeyEligible(matched, key);
  const filterEligibleKeys = (keys) => [...keys].filter(isEligible);

  const saveById = new Map(saves.map((s) => [s.id, s]));
  const eligibleSaveCount = restricted
    ? saves.reduce((n, s) => n + (matched.has(`save:${s.id}`) ? 1 : 0), 0)
    : saves.length;
  const eligibleTechCount = restricted
    ? index.flat.reduce((n, f) => n + (matched.has(`tech:${f.technique.id}`) ? 1 : 0), 0)
    : index.flat.length;

  const topReasonById = new Map(
    (briefResult?.top || []).map((entry) => [entry.id, entry])
  );

  function getEligibleDescendants(categoryKey) {
    if (!categoryKey || !isEligible(categoryKey)) {
      return { techIds: [], saveIds: [], keys: [] };
    }
    let techIds = [];
    if (categoryKey.startsWith("op:")) {
      const op = index.opMap.get(categoryKey.slice(3));
      if (op) {
        techIds = op.domains.flatMap((d) => d.techniques.map((t) => t.id));
      }
    } else if (categoryKey.startsWith("dom:")) {
      const dom = index.domMap.get(categoryKey.slice(4));
      if (dom) {
        techIds = dom.domain.techniques.map((t) => t.id);
      }
    } else if (categoryKey.startsWith("tech:")) {
      const tid = categoryKey.slice(5);
      if (index.techMap.has(tid)) techIds = [tid];
    } else {
      return { techIds: [], saveIds: [], keys: [] };
    }

    const eligibleTechIds = techIds.filter((tid) => isEligible(`tech:${tid}`));
    const eligibleTechSet = new Set(eligibleTechIds);
    const domKeys = new Set();
    for (const tid of eligibleTechIds) {
      const f = index.techMap.get(tid);
      if (f && isEligible(`dom:${f.domainKey}`)) domKeys.add(`dom:${f.domainKey}`);
    }
    const saveIds = saves
      .filter((s) => isEligible(`save:${s.id}`) && s.technique_ids.some((tid) => eligibleTechSet.has(tid)))
      .map((s) => s.id);

    const keys = [
      ...(categoryKey.startsWith("op:") ? [...domKeys] : []),
      ...eligibleTechIds.map((tid) => `tech:${tid}`),
      ...saveIds.map((id) => `save:${id}`),
    ];
    return { techIds: eligibleTechIds, saveIds, keys };
  }

  function getSaveQualification(refOrId) {
    const ref = typeof refOrId === "string" ? saveById.get(refOrId) : refOrId;
    if (!ref) {
      return {
        eligible: false,
        restricted,
        viaPrimary: false,
        viaSecondary: false,
        primaryTechId: "",
        primaryOpId: "",
        primaryOpName: "",
        primaryGroupDim: false,
        searchMatched: false,
        matchedMoves: [],
        secondaryMoves: [],
      };
    }
    const primaryTechId = ref.technique_ids?.[0] || "";
    const primaryEntry = primaryTechId ? index.techMap.get(primaryTechId) : null;
    const primaryOpId = primaryEntry?.operation.id || "";
    const primaryOpName = primaryEntry?.operation.name || "";
    const eligible = isEligible(`save:${ref.id}`);

    if (!restricted) {
      return {
        eligible: true,
        restricted: false,
        viaPrimary: true,
        viaSecondary: false,
        primaryTechId,
        primaryOpId,
        primaryOpName,
        primaryGroupDim: false,
        searchMatched: false,
        matchedMoves: [],
        secondaryMoves: [],
      };
    }
    if (!eligible) {
      return {
        eligible: false,
        restricted: true,
        viaPrimary: false,
        viaSecondary: false,
        primaryTechId,
        primaryOpId,
        primaryOpName,
        primaryGroupDim: Boolean(primaryOpId && !isEligible(`op:${primaryOpId}`)),
        searchMatched: false,
        matchedMoves: [],
        secondaryMoves: [],
      };
    }

    const matchedMoves = briefActive
      ? (ref.technique_ids || [])
          .map((tid, idx) => {
            if (!briefTechIds.has(tid)) return null;
            const f = index.techMap.get(tid);
            if (!f) return null;
            const ranked = topReasonById.get(tid);
            return {
              id: tid,
              name: f.technique.name,
              opId: f.operation.id,
              opName: f.operation.name,
              domKey: f.domainKey,
              domName: f.domain.name,
              isPrimary: idx === 0,
              score: ranked?.score ?? briefResult?.scoreMap?.get(tid) ?? 0,
              reasons: ranked?.reasons || [],
            };
          })
          .filter(Boolean)
      : [];

    const secondaryMoves = matchedMoves.filter((m) => !m.isPrimary);
    const viaPrimary = briefActive ? matchedMoves.some((m) => m.isPrimary) : searchActive;
    const viaSecondary = briefActive && !viaPrimary && secondaryMoves.length > 0;
    const primaryGroupDim = Boolean(primaryOpId && !isEligible(`op:${primaryOpId}`));

    return {
      eligible: true,
      restricted: true,
      viaPrimary,
      viaSecondary,
      primaryTechId,
      primaryOpId,
      primaryOpName,
      primaryGroupDim,
      searchMatched: searchActive,
      matchedMoves,
      secondaryMoves,
    };
  }

  return {
    matched,
    restricted,
    briefActive,
    searchActive,
    briefTechIds,
    countLabel,
    eligibleSaveCount,
    eligibleTechCount,
    isEligible,
    filterEligibleKeys,
    getEligibleDescendants,
    getSaveQualification,
  };
}

/* ---------- Import / Export ---------- */
function walkInstagram(node, found) {
  if (Array.isArray(node)) {
    node.forEach((item) => walkInstagram(item, found));
    return;
  }
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node.string_list_data)) {
    for (const entry of node.string_list_data) {
      if (entry && entry.href) {
        found.push({
          title: node.title || entry.value || entry.href,
          url: entry.href,
          source_post: entry.href,
          notes: "",
          creator: "",
          provenance: "Instagram saved export",
          saved_context: entry.timestamp ? `Instagram export · ${entry.timestamp}` : "Instagram export",
        });
      }
    }
  }
  Object.values(node).forEach((v) => walkInstagram(v, found));
}

export function parseImportedJson(data) {
  if (data && Array.isArray(data.resources)) {
    return data.resources.map((r) => r && ({
      ...r,
      title: r.title || r.resource_name || "",
      url: r.external_url || r.url || "",
      source_post: r.source_post_url || r.source_post || "",
      creator: typeof r.creator_username === "string" && r.creator_username ? `@${r.creator_username.replace(/^@/, "")}` : r.creator || "",
      provenance: r.provenance || "imported from ux-resources JSON",
      saved_context: r.resource_type || r.saved_context || "",
    }));
  }
  if (data && Array.isArray(data.references)) {
    return data.references.map(r => r && ({ ...r, provenance: r.provenance || "imported from references JSON" }));
  }
  if (Array.isArray(data) && !data.some(x => x?.string_list_data)) {
    return data.map((x) => x && ({
      id: x.id,
      title: x.title || x.name || "",
      url: x.url || x.external_url || x.href || "",
      notes: x.notes || x.caption || "",
      creator: x.creator || x.username || "",
      source_post: x.source_post || x.source_post_url || "",
      image_url: x.image_url || "",
      technique_ids: x.technique_ids || x.techniqueIds || [],
      provenance: "imported from JSON",
      saved_context: x.saved_context || "",
    }));
  }
  const found = [];
  walkInstagram(data, found);
  return found;
}

export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') inQuotes = false;
      else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      if (row.some((v) => v.trim())) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((v) => v.trim())) rows.push(row);
  if (!rows.length) return [];
  const headers = rows[0].map((h) => h.toLowerCase().trim());
  const pick = (r, cands) => {
    for (const c of cands) {
      const idx = headers.indexOf(c);
      if (idx >= 0 && r[idx]) return r[idx].trim();
    }
    return "";
  };
  return rows
    .slice(1)
    .map((r) => ({
      title: pick(r, ["title", "name", "resource_name"]),
      url: pick(r, ["url", "resource_url", "external_url", "href", "link"]),
      image_url: pick(r, ["image_url", "thumbnail_url", "preview_url"]),
      notes: pick(r, ["notes", "description", "caption"]),
      creator: pick(r, ["creator", "creators_who_showed_it", "username", "creator_username"]),
      source_post: pick(r, ["source_post", "source_posts", "source_post_url"]).split(";")[0].trim(),
      provenance: pick(r, ["provenance", "how_found"]) || "imported from CSV",
      saved_context: pick(r, ["saved_context", "category", "resource_type"]),
    }));
}

export function prepareImport(index, rows, existingRefs) {
  const ids = new Set(existingRefs.map(r => r.id));
  const items = [];
  const skipped = [];
  for (const [i, raw] of rows.entries()) {
    try {
      if (!raw || !(raw.title || safeHttpUrl(raw.url, false))) throw new Error("Missing title or URL");
      if (raw.id != null && !["string", "number"].includes(typeof raw.id)) throw new Error("Invalid ID");
      const ref = normalizeRef(index, raw);
      if (typeof ref.title !== "string" || !ref.title.trim()) throw new Error("Invalid title");
      if (ids.has(ref.id)) {
        skipped.push({ row: i + 1, title: ref.title, reason: "Duplicate ID" });
        continue;
      }
      const suggestions = ref.technique_ids.length
        ? ref.technique_ids.map(id => ({ id }))
        : suggestTechniques(index, [ref.title, ref.notes, ref.url].join(" "), 3);
      items.push({ row: i + 1, ref, suggestions, include: true, tags: new Set(suggestions.map(s => s.id)) });
      ids.add(ref.id);
    } catch {
      skipped.push({ row: i + 1, title: String(raw?.title || ""), reason: "Invalid record" });
    }
  }
  return { items, skipped };
}

export function buildExportPayload(index, refs) {
  return {
    title: "Visual Taxonomy — exported references",
    version: "1.0.0",
    exportedAt: new Date().toISOString(),
    taxonomyVersion: index.taxonomy.version,
    references: refs.map(({ origin, ...ref }) => ({
      ...ref,
      techniques: ref.technique_ids.map((id) => {
        const f = index.techMap.get(id);
        return f ? { id, name: f.technique.name, operation: f.operation.id, domain: f.domain.id } : { id };
      }),
    })),
  };
}

export function exportReferencesJson(index, refs, filename = "visual-taxonomy-references.json") {
  downloadJson(JSON.stringify(buildExportPayload(index, refs), null, 2), filename);
}

export function downloadJson(text, filename) {
  const blob = new Blob([text], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}
