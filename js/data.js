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

export const OP_COLORS = {
  differentiate: { obsidian: "#d94f4f", paper: "#b83232" },
  infer: { obsidian: "#4a88e8", paper: "#225ec2" },
  emphasize: { obsidian: "#d49a3a", paper: "#a97112" },
  connect: { obsidian: "#35a89a", paper: "#187f73" },
  transform: { obsidian: "#df6d4a", paper: "#bf4a27" },
  reveal: { obsidian: "#6ea66e", paper: "#417a41" },
};

const STORAGE_KEY = "visual-taxonomy-references-v2";
const OLD_STORAGE_KEY = "visual-taxonomy-references-v1";

const SYNONYMS = {
  "name-as-image": ["typography", "typeface", "lettering", "font", "type"],
  "material-swap": ["ink", "liquid", "water", "glass", "wood", "paper", "clay", "3d"],
  "morph-sequence": ["animation", "animated", "generator", "procedural", "bloom", "morph", "svg"],
  "motion-trail": ["motion", "scroll", "parallax", "speed", "easing", "transition"],
  "chromatic-opposition": ["gradient", "palette", "colour", "color", "contrast", "swatch"],
  "texture-contrast": ["gradient", "texture", "grain", "shader", "noise", "pattern", "mesh"],
  "data-made-visible": ["dashboard", "chart", "stats", "analytics", "data", "visualization"],
  "analogy-diagram": ["map", "diagram", "taxonomy", "index", "categories", "grid", "system", "library", "directory", "archive"],
  "iconic-silhouette": ["logo", "icon", "icons", "silhouette", "mark", "vector", "symbol"],
  "focal-lighting": ["spotlight", "glow", "neon", "lighting", "3d", "render"],
  "ritual-cue": ["ceremony", "tradition", "morning", "coffee", "flow", "onboarding"],
  "nostalgia-trigger": ["retro", "vintage", "archive", "film", "editorial", "poster"],
  "visual-pun": ["pun", "joke", "humour", "humor", "playful"],
  "shared-ritual": ["community", "together", "shared", "showcase"],
  "layer-peel": ["unboxing", "layers", "peel", "figma", "component", "components", "template"],
  "x-ray-cutaway": ["cutaway", "transparent", "inside", "exploded", "wireframe", "inspect"],
  "scale-break": ["hero", "landing", "editorial", "headline", "oversized"],
  "rhythm-matching": ["spacing", "grid", "layout", "system", "tokens", "motion"],
  "cause-and-effect-chain": ["flow", "prototype", "interaction", "microinteraction", "workflow", "ai"],
  "isolation-in-negative-space": ["minimal", "minimalist", "whitespace", "clean", "background"],
  "ceremonial-framing": ["award", "showcase", "gallery", "portfolio", "curated", "inspiration"],
  "process-as-proof": ["case", "study", "breakdown", "tutorial", "guide", "research", "principles", "ux"],
  "before-after-reframe": ["compare", "redesign", "accessibility", "audit", "contrast"],
  "repetition-with-one-break": ["pattern", "patterns", "shapes", "generative", "variation"],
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
      body: new Set(tokenize([t.definition, t.communicates, t.use_when].join(" "))),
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
  [/font|type|typo|serif|sans|letter/, "name-as-image"],
  [/color|colour|palette|gradient|swatch/, "chromatic-opposition"],
  [/icon|logo|svg|vector|illustrat|shape/, "iconic-silhouette"],
  [/animat|motion|scroll|parallax|gsap|framer|lottie/, "motion-trail"],
  [/3d|shader|webgl|three|blender|spline/, "material-swap"],
  [/component|system|token|figma|kit|library|ui\b/, "layer-peel"],
  [/ai\b|prompt|agent|claude|gpt|generat/, "morph-sequence"],
  [/inspo|inspir|gallery|award|showcase|curat|collect/, "ceremonial-framing"],
  [/ux|research|law|principle|guide|book|learn|article/, "process-as-proof"],
  [/mockup|template|landing|portfolio|hero/, "scale-break"],
  [/grid|layout|spacing|tool|plugin|resource/, "analogy-diagram"],
];

function fallbackTechniqueForArchive(text, idx) {
  const lower = String(text || "").toLowerCase();
  for (const [re, techId] of ARCHIVE_TYPE_FALLBACKS) {
    if (re.test(lower)) return techId;
  }
  const defaults = [
    "analogy-diagram",
    "process-as-proof",
    "ceremonial-framing",
    "data-made-visible",
    "scale-break",
    "rhythm-matching",
  ];
  return defaults[idx % defaults.length];
}

export function normalizeRef(index, raw, origin = "local") {
  const rawTechs = raw.technique_ids || raw.techniqueIds || raw.techniques || [];
  const techIds = [
    ...new Set(
      rawTechs
        .map((t) => (typeof t === "string" ? t : t?.id))
        .filter((id) => id && index.techMap.has(id))
    ),
  ];

  const url = safeHttpUrl(raw.url || raw.external_url || "", false);
  const sourcePost = safeHttpUrl(raw.source_post || raw.source_post_url || "", false);
  const imageUrl = safeHttpUrl(raw.image_url || raw.thumbnail_url || raw.preview_url || "", true);
  const imageLinkUrl = safeHttpUrl(raw.image_link_url || url || sourcePost || "", false) || url || sourcePost;
  const creator = raw.creator || (raw.creator_username ? `@${raw.creator_username.replace(/^@/, "")}` : "");

  return {
    id: raw.id || "ref-" + Math.random().toString(36).slice(2, 10),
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
  const localRefs = loadLocalReferences(index, seedRefs);
  return { index, seedRefs, localRefs };
}

let archiveCache = null;

export async function loadArchiveSaves(index, existingRefs) {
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
  return { totalRaw: (archiveCache.resources || []).length, saves: out };
}

export function loadLocalReferences(index, seedRefs = []) {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      return JSON.parse(raw).map((r) => normalizeRef(index, r, "local"));
    }
    const old = localStorage.getItem(OLD_STORAGE_KEY);
    if (old) {
      const seedIds = new Set(seedRefs.map((r) => r.id));
      const migrated = JSON.parse(old)
        .filter((r) => !r.example && !seedIds.has(r.id) && !String(r.id).startsWith("seed-"))
        .map((r) => normalizeRef(index, r, "local"));
      saveLocalReferences(migrated);
      return migrated;
    }
  } catch {
    // storage disabled
  }
  return [];
}

export function saveLocalReferences(refs) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(refs));
  } catch {
    // storage full / disabled
  }
}

export function scoreBrief(index, refs, { goalId, moods, briefText }) {
  const goal = index.opMap.get(goalId);
  const keywords = String(briefText || "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 3 && !STOPWORDS.has(w));

  const scoredTechs = index.flat
    .map((f) => {
      const t = f.technique;
      let score = 0;
      const reasons = [];
      if (goalId && f.operation.id === goalId) {
        score += 4;
        reasons.push(`${goal.name.toLowerCase()} operation`);
      }
      const moodHits = (t.moods || []).filter((m) => moods.has(m));
      if (moodHits.length) {
        score += moodHits.length * 2;
        reasons.push(`mood: ${moodHits.join(", ")}`);
      }
      const hay = [t.name, t.definition, t.communicates, t.use_when, t.example_prompt].join(" ").toLowerCase();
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
    return data.resources.map((r) => ({
      ...r,
      title: r.title || r.resource_name || "",
      url: r.external_url || r.url || "",
      source_post: r.source_post_url || r.source_post || "",
      creator: r.creator_username ? `@${r.creator_username.replace(/^@/, "")}` : r.creator || "",
      provenance: r.provenance || "imported from ux-resources JSON",
      saved_context: r.resource_type || r.saved_context || "",
    }));
  }
  if (data && Array.isArray(data.references)) {
    return data.references.map((r) => ({
      ...r,
      provenance: r.provenance || "imported from references JSON",
    }));
  }
  if (Array.isArray(data) && data.length && data.every((x) => x && typeof x === "object")) {
    return data.map((x) => ({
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
    }))
    .filter((r) => r.title || r.url);
}

export function exportReferencesJson(index, refs) {
  const payload = {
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
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "visual-taxonomy-references.json";
  a.click();
  URL.revokeObjectURL(a.href);
}
