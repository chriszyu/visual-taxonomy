"use strict";
/* Visual Taxonomy + your saves by technique — vanilla app, no build step,
   works offline. Data: tries data/taxonomy.json and data/references.json
   first (when served over http), and falls back to the snapshots embedded
   in index.html so opening the file directly also works. Seed references
   come from data/references.json; references you add or import live only
   in this browser's localStorage and are merged with the seeds. */

const MOODS = ["bold","playful","premium","trustworthy","urgent","calm","rebellious","nostalgic","technical","human"];
const STORAGE_KEY = "visual-taxonomy-references-v2"; // local (added/imported) only
const OLD_STORAGE_KEY = "visual-taxonomy-references-v1"; // pre-merge: seeds + local mixed

/* Everyday words that point at a technique even when the taxonomy's own
   wording does not use them. Used only for import tag suggestions, and
   shown to the user as the reason for each suggestion. */
const SYNONYMS = {
  "name-as-image": ["typography","typeface","lettering","font"],
  "material-swap": ["ink","liquid","water","glass","wood","paper","clay"],
  "morph-sequence": ["animation","animated","generator","procedural","bloom","morph"],
  "motion-trail": ["motion","scroll","parallax","speed"],
  "chromatic-opposition": ["gradient","palette","colour","color"],
  "texture-contrast": ["gradient","texture","grain","shader"],
  "data-made-visible": ["dashboard","chart","stats","analytics","data"],
  "analogy-diagram": ["map","diagram","taxonomy","index","categories","grid"],
  "iconic-silhouette": ["logo","icon","silhouette","mark"],
  "focal-lighting": ["spotlight","glow","neon"],
  "ritual-cue": ["ceremony","tradition","morning","coffee"],
  "nostalgia-trigger": ["retro","vintage","archive","film"],
  "visual-pun": ["pun","joke","humour","humor"],
  "shared-ritual": ["community","together","shared"],
  "layer-peel": ["unboxing","layers","peel"],
  "x-ray-cutaway": ["cutaway","transparent","inside","exploded"]
};
const STOPWORDS = new Set(("the a an and or of to in on for with is are be this that it its as at by from " +
  "your you when what how one two more most other into over under than then so can could should would " +
  "will just like make made use using used via per etc www http https com org net io design designer " +
  "designers visual visuals image images website websites site sites page pages tool tools resource " +
  "resources free online app apps ui ux").split(" "));

let TAXONOMY = null;
let FLAT = []; // [{operation, domain, technique}]
let SEED_REFERENCES = [];
let localReferences = [];
let pendingImport = []; // parsed references awaiting review
let state = { operationId: null, domainId: null, techniqueId: null, query: "", moods: new Set(),
              savesOperationId: null, savesTechniqueId: null };

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

async function loadJson(httpPath, embeddedId) {
  if (location.protocol.startsWith("http")) {
    try {
      const res = await fetch(httpPath);
      if (res.ok) return await res.json();
    } catch (e) { /* fall through to embedded snapshot */ }
  }
  return JSON.parse($(embeddedId).textContent);
}

function flatten(tax) {
  const out = [];
  for (const op of tax.operations)
    for (const dom of op.domains)
      for (const tech of dom.techniques)
        out.push({ operation: op, domain: dom, technique: tech });
  return out;
}
const byId = (id) => FLAT.find((f) => f.technique.id === id);
const pathOf = (f) => `${f.operation.name} → ${f.domain.name} → ${f.technique.name}`;

/* ---------- Reference model (one shape everywhere) ---------- */
function normaliseRef(raw, origin) {
  const techniqueIds = raw.technique_ids || raw.techniqueIds ||
    (raw.techniques || []).map((t) => (typeof t === "string" ? t : t.id)).filter(Boolean);
  return {
    id: raw.id || "ref-" + Math.random().toString(36).slice(2, 10),
    title: raw.title || raw.name || raw.resource_name || raw.url || raw.external_url || "Untitled reference",
    url: raw.url || raw.external_url || "",
    source_post: raw.source_post || raw.source_post_url || "",
    image_url: raw.image_url || raw.thumbnail_url || raw.preview_url || "",
    image_link_url: raw.image_link_url || raw.url || raw.external_url || raw.source_post || raw.source_post_url || "",
    image_alt: raw.image_alt || raw.title || raw.name || raw.resource_name || "",
    creator: raw.creator || "",
    notes: raw.notes || "",
    technique_ids: [...new Set(techniqueIds)].filter((id) => byId(id)),
    provenance: raw.provenance || "",
    saved_context: raw.saved_context || "",
    origin: origin || raw.origin || "local"
  };
}
const allReferences = () => [...localReferences, ...SEED_REFERENCES];
const refsForTechnique = (id) => allReferences().filter((r) => r.technique_ids.includes(id));

function loadLocalReferences() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw).map((r) => normaliseRef(r, "local"));
    // Migrate pre-merge storage: it mixed seed examples with user references.
    const old = localStorage.getItem(OLD_STORAGE_KEY);
    if (old) {
      const seedIds = new Set(SEED_REFERENCES.map((r) => r.id));
      const migrated = JSON.parse(old)
        .filter((r) => !r.example && !seedIds.has(r.id) && !String(r.id).startsWith("seed-"))
        .map((r) => normaliseRef(r, "local"));
      saveLocalReferences(migrated);
      return migrated;
    }
  } catch (e) { /* storage unavailable; work in memory */ }
  return [];
}
function saveLocalReferences(refs) {
  localReferences = refs;
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(refs)); } catch (e) { /* ignore */ }
}

/* ---------- Tabs ---------- */
const TABS = ["browse", "saves", "translate", "add"];
document.querySelectorAll(".tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach((t) => {
      t.classList.toggle("is-active", t === tab);
      t.setAttribute("aria-selected", String(t === tab));
    });
    TABS.forEach((name) => { $("panel-" + name).hidden = name !== tab.dataset.tab; });
  });
});
function showTab(name) { document.querySelector(`.tab[data-tab="${name}"]`).click(); }

/* Clicking a technique anywhere filters Your saves to matching references. */
function filterSavesByTechnique(id) {
  const f = byId(id);
  if (!f) return;
  state.savesTechniqueId = id;
  state.savesOperationId = f.operation.id;
  renderSaves();
  showTab("saves");
}

/* ---------- Browse ---------- */
function renderOperations() {
  $("operationList").innerHTML = TAXONOMY.operations.map((op) => `
    <button type="button" class="option ${op.id === state.operationId ? "is-active" : ""}" data-op="${op.id}">
      <span class="name">${esc(op.name)}</span>
      <span class="sub">${esc(op.question)}</span>
    </button>`).join("");
  $("operationList").querySelectorAll("[data-op]").forEach((b) =>
    b.addEventListener("click", () => selectOperation(b.dataset.op)));
}
function currentOperation() { return TAXONOMY.operations.find((o) => o.id === state.operationId); }
function currentDomain() { return currentOperation()?.domains.find((d) => d.id === state.domainId); }

function renderDomains() {
  const op = currentOperation();
  $("domainList").innerHTML = op.domains.map((dom) => `
    <button type="button" class="option ${dom.id === state.domainId ? "is-active" : ""}" data-dom="${dom.id}">
      <span class="name">${esc(dom.name)}</span>
      <span class="sub">${esc(dom.description)}</span>
    </button>`).join("");
  $("domainList").querySelectorAll("[data-dom]").forEach((b) =>
    b.addEventListener("click", () => selectDomain(b.dataset.dom)));
}

function techniqueButton(f, showPath) {
  const n = refsForTechnique(f.technique.id).length;
  return `
    <button type="button" class="option ${f.technique.id === state.techniqueId ? "is-active" : ""}" data-tech="${f.technique.id}">
      ${showPath ? `<span class="path">${esc(f.operation.name)} → ${esc(f.domain.name)}</span>` : ""}
      <span class="name">${esc(f.technique.name)}${n ? ` <span class="save-count" title="${n} of your saves use this">${n} save${n === 1 ? "" : "s"}</span>` : ""}</span>
      <span class="sub">${esc(f.technique.communicates)}</span>
    </button>`;
}
function wireTechniqueButtons(container) {
  container.querySelectorAll("[data-tech]").forEach((b) =>
    b.addEventListener("click", () => selectTechnique(b.dataset.tech)));
}

function renderTechniques() {
  const list = $("techniqueList");
  if (state.query) {
    const q = state.query.toLowerCase();
    const hits = FLAT.filter((f) => {
      const t = f.technique;
      const hay = [t.name, t.definition, t.communicates, t.use_when, t.watch_out,
        f.operation.name, f.domain.name, ...(t.moods || [])].join(" ").toLowerCase();
      return q.split(/\s+/).every((word) => hay.includes(word));
    });
    $("techniqueHint").textContent = hits.length
      ? `${hits.length} technique${hits.length === 1 ? "" : "s"} match “${state.query}”, across all operations.`
      : `Nothing matches “${state.query}”. Try a mechanism word like “shadow”, “ritual”, or “scale”.`;
    $("searchCount").textContent = hits.length ? `${hits.length} match${hits.length === 1 ? "" : "es"}` : "No matches";
    list.innerHTML = hits.map((f) => techniqueButton(f, true)).join("");
  } else {
    $("searchCount").textContent = "";
    const dom = currentDomain();
    $("techniqueHint").textContent = `${currentOperation().name} in the ${dom.name} domain.`;
    list.innerHTML = dom.techniques
      .map((t) => techniqueButton({ operation: currentOperation(), domain: dom, technique: t }, false)).join("");
  }
  wireTechniqueButtons(list);
}

function referenceCard(ref, highlightTechniqueId) {
  const tags = ref.technique_ids.map((id) => {
    const f = byId(id);
    if (!f) return "";
    const hl = id === highlightTechniqueId ? " tag-highlight" : "";
    return `<button type="button" class="tag${hl}" data-filter-tech="${id}" title="${esc(pathOf(f))} — show your saves using this">${esc(f.technique.name)}</button>`;
  }).join("");
  const imageLink = ref.image_link_url || ref.url || ref.source_post;
  const image = ref.image_url
    ? (imageLink
      ? `<a class="ref-image-link" href="${esc(imageLink)}" target="_blank" rel="noopener noreferrer" aria-label="Open ${esc(ref.title)} at its external source"><img class="ref-image" src="${esc(ref.image_url)}" alt="${esc(ref.image_alt || ref.title)}" loading="lazy"></a>`
      : `<img class="ref-image" src="${esc(ref.image_url)}" alt="${esc(ref.image_alt || ref.title)}" loading="lazy">`)
    : "";
  const links = [
    ref.url && ref.url !== ref.source_post
      ? `<a href="${esc(ref.url)}" target="_blank" rel="noopener noreferrer">Open resource</a>` : "",
    ref.source_post
      ? `<a href="${esc(ref.source_post)}" target="_blank" rel="noopener noreferrer">Source post</a>` : ""
  ].filter(Boolean).join(" · ");
  return `
    <article class="result-card ref-card">
      ${image}
      <div class="ref-head">
        <div>
          <span class="example-badge">${ref.origin === "seed" ? "Seed save" : ref.origin === "example" ? "Example" : "Yours"}</span>
          <h3>${esc(ref.title)}</h3>
          ${ref.creator ? `<p class="muted ref-creator">${esc(ref.creator)}</p>` : ""}
        </div>
        ${ref.origin === "local"
          ? `<button type="button" class="btn btn-ghost btn-danger" data-delete="${esc(ref.id)}">Delete</button>` : ""}
      </div>
      ${ref.notes ? `<p>${esc(ref.notes)}</p>` : ""}
      <p class="ref-tags">${tags}</p>
      ${links ? `<p class="ref-links">${links}</p>` : ""}
      ${(ref.provenance || ref.saved_context)
        ? `<p class="muted ref-meta">${esc([ref.provenance, ref.saved_context].filter(Boolean).join(" · "))}</p>` : ""}
    </article>`;
}
function wireReferenceCards(container) {
  container.querySelectorAll("[data-filter-tech]").forEach((b) =>
    b.addEventListener("click", () => filterSavesByTechnique(b.dataset.filterTech)));
  container.querySelectorAll("[data-delete]").forEach((b) => b.addEventListener("click", () => {
    saveLocalReferences(localReferences.filter((r) => r.id !== b.dataset.delete));
    renderSaves(); renderTechniques(); renderDetail();
  }));
}

function renderDetail() {
  const f = byId(state.techniqueId);
  const panel = $("detailPanel");
  if (!f) { panel.innerHTML = `<p class="muted">Select a technique to see what it communicates, when to use it, and a prompt to try.</p>`; return; }
  const t = f.technique;
  const saves = refsForTechnique(t.id);
  panel.innerHTML = `
    <p class="path">${esc(f.operation.name)} → ${esc(f.domain.name)}</p>
    <h3>${esc(t.name)}</h3>
    <p>${esc(t.definition)}</p>
    <dl>
      <div><dt>What it communicates</dt><dd class="communicates">${esc(t.communicates)}</dd></div>
      <div><dt>Use when</dt><dd>${esc(t.use_when)}</dd></div>
      <div><dt>Watch out</dt><dd>${esc(t.watch_out)}</dd></div>
      <div><dt>Try it — brief to visual</dt><dd class="prompt">${esc(t.example_prompt)}</dd></div>
      <div><dt>Moods</dt><dd>${(t.moods || []).map((m) => `<span class="tag" aria-hidden="true">${esc(m)}</span>`).join("")}</dd></div>
      <div><dt>From your saves</dt><dd>${saves.length
        ? `${saves.map((r) => esc(r.title)).join(", ")}<br>
           <button type="button" class="btn btn-ghost btn-small" data-saves-for="${t.id}">Show ${saves.length} save${saves.length === 1 ? "" : "s"} using ${esc(t.name)}</button>`
        : `<span class="muted">None of your classified saves use this yet.</span>`}</dd></div>
    </dl>`;
  panel.querySelectorAll("[data-saves-for]").forEach((b) =>
    b.addEventListener("click", () => filterSavesByTechnique(b.dataset.savesFor)));
}

function selectOperation(id) {
  state.operationId = id;
  state.domainId = currentOperation().domains[0].id;
  state.techniqueId = currentDomain().techniques[0].id;
  renderOperations(); renderDomains(); renderTechniques(); renderDetail();
}
function selectDomain(id) {
  state.domainId = id;
  state.techniqueId = currentDomain().techniques[0].id;
  renderDomains(); renderTechniques(); renderDetail();
}
function selectTechnique(id) {
  const f = byId(id);
  if (!f) return;
  state.operationId = f.operation.id;
  state.domainId = f.domain.id;
  state.techniqueId = id;
  renderOperations(); renderDomains(); renderTechniques(); renderDetail();
}

$("searchInput").addEventListener("input", (e) => {
  state.query = e.target.value.trim();
  $("clearSearch").hidden = !state.query;
  renderTechniques();
});
$("clearSearch").addEventListener("click", () => {
  $("searchInput").value = ""; state.query = ""; $("clearSearch").hidden = true;
  renderTechniques();
});

/* ---------- Your saves by technique ---------- */
function renderSaves() {
  const refs = allReferences();
  // Operation filter chips with counts
  const chips = [`<button type="button" class="chip" data-saves-op="" aria-pressed="${!state.savesOperationId && !state.savesTechniqueId}">All (${refs.length})</button>`]
    .concat(TAXONOMY.operations.map((op) => {
      const n = refs.filter((r) => r.technique_ids.some((id) => byId(id)?.operation.id === op.id)).length;
      return `<button type="button" class="chip" data-saves-op="${op.id}" aria-pressed="${state.savesOperationId === op.id && !state.savesTechniqueId}">${esc(op.name)} (${n})</button>`;
    }));
  $("savesFilters").innerHTML = chips.join("");
  $("savesFilters").querySelectorAll("[data-saves-op]").forEach((b) => b.addEventListener("click", () => {
    state.savesOperationId = b.dataset.savesOp || null;
    state.savesTechniqueId = null;
    renderSaves();
  }));

  // Technique filter dropdown (only techniques with saves, plus current)
  const usedIds = [...new Set(refs.flatMap((r) => r.technique_ids))];
  if (state.savesTechniqueId && !usedIds.includes(state.savesTechniqueId)) usedIds.push(state.savesTechniqueId);
  $("savesTechniqueSelect").innerHTML = `<option value="">Any technique</option>` + usedIds
    .map((id) => byId(id)).filter(Boolean)
    .sort((a, b) => pathOf(a).localeCompare(pathOf(b)))
    .map((f) => `<option value="${f.technique.id}" ${f.technique.id === state.savesTechniqueId ? "selected" : ""}>${esc(pathOf(f))} (${refsForTechnique(f.technique.id).length})</option>`)
    .join("");

  const activeTech = state.savesTechniqueId ? byId(state.savesTechniqueId) : null;
  $("savesFilterNote").innerHTML = activeTech
    ? `Showing saves using <strong>${esc(activeTech.technique.name)}</strong> (${esc(pathOf(activeTech))}).
       <button type="button" class="btn btn-ghost btn-small" id="clearSavesFilter">Clear filter</button>`
    : state.savesOperationId
      ? `Showing saves with a technique under <strong>${esc(TAXONOMY.operations.find((o) => o.id === state.savesOperationId).name)}</strong>.`
      : `Every classified save, grouped by the operation its techniques belong to. Click any technique tag to filter.`;
  $("clearSavesFilter")?.addEventListener("click", () => {
    state.savesTechniqueId = null; state.savesOperationId = null; renderSaves();
  });

  const list = $("savesList");
  if (activeTech) {
    const hits = refsForTechnique(activeTech.technique.id);
    list.innerHTML = hits.length
      ? hits.map((r) => referenceCard(r, activeTech.technique.id)).join("")
      : `<p class="muted empty">No classified saves use ${esc(activeTech.technique.name)} yet — import some saves or classify a reference to fill this in.</p>`;
  } else if (state.savesOperationId) {
    const hits = refs.filter((r) => r.technique_ids.some((id) => byId(id)?.operation.id === state.savesOperationId));
    list.innerHTML = hits.length
      ? hits.map((r) => referenceCard(r, null)).join("")
      : `<p class="muted empty">No classified saves under this operation yet.</p>`;
  } else {
    // Grouped by operation; a reference appears under each operation it uses.
    list.innerHTML = TAXONOMY.operations.map((op) => {
      const hits = refs.filter((r) => r.technique_ids.some((id) => byId(id)?.operation.id === op.id));
      if (!hits.length) return "";
      return `<h3 class="saves-group">${esc(op.name)} <span class="muted">— ${esc(op.question)}</span></h3>` +
        hits.map((r) => referenceCard(r, null)).join("");
    }).join("") || `<p class="muted empty">Nothing classified yet. Import your saves or classify a reference.</p>`;
  }
  wireReferenceCards(list);
}
$("savesTechniqueSelect").addEventListener("change", (e) => {
  if (e.target.value) filterSavesByTechnique(e.target.value);
  else { state.savesTechniqueId = null; renderSaves(); }
});

$("exportBtn").addEventListener("click", () => {
  const payload = {
    title: "Classified references — saves by technique",
    version: "0.2.0",
    exportedAt: new Date().toISOString(),
    taxonomyVersion: TAXONOMY.version,
    references: allReferences().map(({ origin, ...ref }) => ({
      ...ref,
      techniques: ref.technique_ids.map((id) => {
        const f = byId(id);
        return f ? { id, name: f.technique.name, operation: f.operation.name, domain: f.domain.name } : { id };
      })
    }))
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "references.json";
  a.click();
  URL.revokeObjectURL(a.href);
});

/* ---------- Brief translator ---------- */
function renderTranslator() {
  $("goalSelect").innerHTML = TAXONOMY.operations.map((op) =>
    `<option value="${op.id}">${esc(op.name)} — ${esc(op.question)}</option>`).join("");
  $("moodChips").innerHTML = MOODS.map((m) =>
    `<button type="button" class="chip" data-mood="${m}" aria-pressed="false">${m}</button>`).join("");
  $("moodChips").querySelectorAll("[data-mood]").forEach((chip) => {
    chip.addEventListener("click", () => {
      const m = chip.dataset.mood;
      state.moods.has(m) ? state.moods.delete(m) : state.moods.add(m);
      chip.setAttribute("aria-pressed", String(state.moods.has(m)));
    });
  });
}

$("translateForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const goalId = $("goalSelect").value;
  const goal = TAXONOMY.operations.find((o) => o.id === goalId);
  const keywords = $("briefText").value.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 3);
  const scored = FLAT.map((f) => {
    const t = f.technique;
    let score = 0; const reasons = [];
    if (f.operation.id === goalId) { score += 4; reasons.push(`it does the job you picked — ${goal.name.toLowerCase()} (${goal.question.replace(/\?$/, "").toLowerCase()})`); }
    const moodHits = (t.moods || []).filter((m) => state.moods.has(m));
    if (moodHits.length) { score += moodHits.length * 2; reasons.push(`its mood is ${moodHits.join(" and ")}`); }
    const hay = [t.name, t.definition, t.communicates, t.use_when, t.example_prompt].join(" ").toLowerCase();
    const kwHits = [...new Set(keywords.filter((w) => hay.includes(w)))];
    if (kwHits.length) { score += kwHits.length; reasons.push(`it speaks to “${kwHits.slice(0, 3).join("”, “")}” from your brief`); }
    return { f, score, reasons };
  }).filter((s) => s.score > 0).sort((a, b) => b.score - a.score).slice(0, 5);

  const suggestedIds = scored.map((s) => s.f.technique.id);
  const fromSaves = allReferences()
    .map((r) => ({ ref: r, matched: r.technique_ids.filter((id) => suggestedIds.includes(id)) }))
    .filter((x) => x.matched.length)
    .sort((a, b) => b.matched.length - a.matched.length);

  $("translateResults").innerHTML = (scored.length ? scored.map(({ f, score, reasons }) => `
    <article class="result-card">
      <span class="score" title="Match score">score ${score}</span>
      <p class="path">${esc(pathOf(f))}</p>
      <h3>${esc(f.technique.name)}</h3>
      <p>${esc(f.technique.definition)}</p>
      <p class="why"><strong>Why this path:</strong> ${esc(reasons.join("; "))}. It communicates: ${esc(f.technique.communicates)}</p>
      <p class="why"><strong>Try:</strong> ${esc(f.technique.example_prompt)}</p>
      <button type="button" class="btn btn-ghost btn-small" data-view="${f.technique.id}">View in taxonomy</button>
      <button type="button" class="btn btn-ghost btn-small" data-saves-for="${f.technique.id}">Your saves using this (${refsForTechnique(f.technique.id).length})</button>
    </article>`).join("")
    : `<p class="muted empty">No strong matches — try adding a mood word or a keyword from the brief.</p>`)
    + (scored.length ? `
    <h3 class="saves-group">From your saves</h3>
    ${fromSaves.length
      ? fromSaves.map(({ ref, matched }) => referenceCard(ref, matched[0])).join("")
      : `<p class="muted empty">None of your classified saves use these techniques yet — that gap is itself a finding. Import more saves, or classify a reference that does.</p>`}` : "");
  $("translateResults").querySelectorAll("[data-view]").forEach((b) =>
    b.addEventListener("click", () => { showTab("browse"); selectTechnique(b.dataset.view); }));
  $("translateResults").querySelectorAll("[data-saves-for]").forEach((b) =>
    b.addEventListener("click", () => filterSavesByTechnique(b.dataset.savesFor)));
  wireReferenceCards($("translateResults"));
});

/* ---------- Heuristic tag suggestions (transparent keyword matching) ---------- */
function tokenize(text) {
  return (String(text || "").toLowerCase().match(/[a-z0-9]+/g) || [])
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w))
    .map((w) => {
      for (const suffix of ["ing", "ed", "es", "s"])
        if (w.endsWith(suffix) && w.length - suffix.length >= 4) return w.slice(0, -suffix.length);
      return w;
    });
}
let TECHNIQUE_TOKENS = null;
function techniqueTokens() {
  if (TECHNIQUE_TOKENS) return TECHNIQUE_TOKENS;
  TECHNIQUE_TOKENS = FLAT.map((f) => {
    const t = f.technique;
    return {
      id: t.id,
      name: new Set(tokenize(t.name)),
      body: new Set(tokenize([t.definition, t.communicates, t.use_when].join(" "))),
      moods: new Set([...(t.moods || []), ...(SYNONYMS[t.id] || [])])
    };
  });
  return TECHNIQUE_TOKENS;
}
function suggestTechniques(text, limit = 4) {
  const words = new Set(tokenize(text));
  const hits = (techTokens) => [...words].filter((w) =>
    techTokens.has(w) || (w.length >= 4 && [...techTokens].some((t) => t.startsWith(w) || w.startsWith(t))));
  return techniqueTokens().map((tech) => {
    const nameHits = hits(tech.name);
    const bodyHits = hits(tech.body);
    const moodHits = [...words].filter((w) => tech.moods.has(w));
    const score = 3 * nameHits.length + bodyHits.length + 2 * moodHits.length;
    return { id: tech.id, score, matched: [...new Set([...nameHits, ...bodyHits, ...moodHits])].sort() };
  }).filter((s) => s.score >= 2)
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
    .slice(0, limit);
}

/* ---------- Import parsing ---------- */
function walkInstagram(node, found) {
  if (Array.isArray(node)) { node.forEach((item) => walkInstagram(item, found)); return; }
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node.string_list_data)) {
    for (const entry of node.string_list_data) {
      if (entry && entry.href) found.push({
        title: node.title || entry.value || entry.href,
        url: entry.href,
        source_post: entry.href,
        notes: "",
        creator: "",
        provenance: "Instagram saved export",
        saved_context: entry.timestamp ? `Instagram saved export, timestamp ${entry.timestamp}` : "Instagram saved export"
      });
    }
  }
  Object.values(node).forEach((value) => walkInstagram(value, found));
}

function parseImportedJson(data) {
  if (data && Array.isArray(data.resources)) {
    // data/ux-resources.json shape: external_url is the resource, source_post_url is where it was saved.
    return data.resources.map((r) => ({
      ...r,
      title: r.title || r.resource_name || "",
      url: r.external_url || r.url || "",
      source_post: r.source_post_url || r.source_post || "",
      creator: r.creator_username ? "@" + r.creator_username.replace(/^@/, "") : (r.creator || ""),
      provenance: r.provenance || r.how_found || "imported from ux-resources JSON",
      saved_context: r.resource_type || r.saved_context || ""
    }));
  }
  if (data && Array.isArray(data.references)) {
    return data.references.map((r) => ({ ...r, provenance: r.provenance || "imported from references JSON" }));
  }
  if (Array.isArray(data) && data.length && data.every((x) => x && typeof x === "object") &&
      data.some((x) => !x.string_list_data && (x.url || x.href))) {
    return data.map((x) => ({
      title: x.title || x.name || "", url: x.url || x.external_url || x.href || "",
      notes: x.notes || x.caption || "", creator: x.creator || x.username || "",
      source_post: x.source_post || x.source_post_url || "",
      image_url: x.image_url || "", image_link_url: x.image_link_url || "",
      technique_ids: x.technique_ids || x.techniqueIds || [],
      provenance: "imported from JSON", saved_context: x.saved_context || ""
    }));
  }
  const found = [];
  walkInstagram(data, found);
  return found;
}

function parseCsv(text) {
  const rows = [];
  let row = [], field = "", inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') inQuotes = false;
      else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some((v) => v.trim())) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((v) => v.trim())) rows.push(row);
  if (!rows.length) return [];
  const headers = rows[0].map((h) => h.toLowerCase().trim());
  const pick = (r, candidates) => {
    for (const cand of candidates) {
      const idx = headers.indexOf(cand);
      if (idx >= 0 && r[idx]) return r[idx].trim();
    }
    return "";
  };
  return rows.slice(1).map((r) => ({
    title: pick(r, ["title", "name", "resource_name"]),
    url: pick(r, ["url", "resource_url", "external_url", "href", "link"]),
    image_url: pick(r, ["image_url", "thumbnail_url", "preview_url"]),
    image_link_url: pick(r, ["image_link_url"]),
    notes: pick(r, ["notes", "description", "caption"]),
    creator: pick(r, ["creator", "creators_who_showed_it", "username", "creator_username"]),
    source_post: pick(r, ["source_post", "source_posts", "source_post_url"]).split(";")[0].trim(),
    provenance: pick(r, ["provenance", "how_found"]) || "imported from CSV",
    saved_context: pick(r, ["saved_context", "category", "resource_type"])
  })).filter((r) => r.title || r.url);
}

function renderImportReview() {
  const box = $("importReview");
  if (!pendingImport.length) { box.innerHTML = ""; return; }
  box.innerHTML = `
    <div class="results-head">
      <h3 class="results-title">Review ${pendingImport.length} imported reference${pendingImport.length === 1 ? "" : "s"}</h3>
      <span>
        <button type="button" class="btn btn-primary btn-small" id="acceptImport">Save ticked references</button>
        <button type="button" class="btn btn-ghost btn-small" id="discardImport">Discard</button>
      </span>
    </div>
    <p class="muted">Technique tags below are keyword suggestions — the matched words are shown so you can judge them. Untick a reference to skip it, untick a tag to drop it, or add a technique from the dropdown.</p>` +
    pendingImport.map((item, i) => `
    <article class="result-card ref-card" data-import-index="${i}">
      <label class="import-include"><input type="checkbox" data-include checked> Include</label>
      <h3>${esc(item.ref.title)}</h3>
      ${item.ref.url ? `<p class="ref-links"><a href="${esc(item.ref.url)}" target="_blank" rel="noopener noreferrer">${esc(item.ref.url)}</a></p>` : ""}
      ${item.ref.notes ? `<p>${esc(item.ref.notes)}</p>` : ""}
      ${item.suggestions.length
        ? `<p>${item.suggestions.map((s) => `
            <label class="tag tag-check"><input type="checkbox" data-suggested="${s.id}" checked>
              ${esc(byId(s.id)?.technique.name || s.id)} <span class="muted">(${esc(s.matched.join(", "))})</span></label>`).join("")}</p>`
        : `<p class="muted">No technique suggested from its keywords — add one below, or save it untagged and classify later.</p>`}
      <label class="muted">Add technique
        <select data-add-technique>
          <option value="">— none —</option>
          ${FLAT.map((f) => `<option value="${f.technique.id}">${esc(pathOf(f))}</option>`).join("")}
        </select>
      </label>
    </article>`).join("");

  $("discardImport").addEventListener("click", () => { pendingImport = []; renderImportReview(); });
  $("acceptImport").addEventListener("click", () => {
    const existingIds = new Set(allReferences().map((r) => r.id));
    const accepted = [];
    box.querySelectorAll("[data-import-index]").forEach((card) => {
      const item = pendingImport[Number(card.dataset.importIndex)];
      if (!card.querySelector("[data-include]").checked) return;
      const techniqueIds = [...card.querySelectorAll("[data-suggested]:checked")].map((c) => c.dataset.suggested);
      const added = card.querySelector("[data-add-technique]").value;
      if (added && !techniqueIds.includes(added)) techniqueIds.push(added);
      const ref = normaliseRef({ ...item.ref, technique_ids: techniqueIds }, "local");
      if (!existingIds.has(ref.id)) { accepted.push(ref); existingIds.add(ref.id); }
    });
    saveLocalReferences([...accepted, ...localReferences]);
    pendingImport = [];
    renderImportReview(); renderSaves(); renderTechniques(); renderDetail();
    $("importStatus").textContent = accepted.length
      ? `Saved ${accepted.length} reference${accepted.length === 1 ? "" : "s"} — see them under “Your saves by technique”.`
      : "Nothing saved (everything was unticked or already present).";
    if (accepted.length) showTab("saves");
  });
}

$("importFile").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  const status = $("importStatus");
  if (!file) return;
  try {
    const text = await file.text();
    let rawRefs;
    if (/\.csv$/i.test(file.name)) rawRefs = parseCsv(text);
    else rawRefs = parseImportedJson(JSON.parse(text));
    rawRefs = rawRefs.filter((r) => r && (r.title || r.url));
    if (!rawRefs.length) {
      status.textContent = "No references found in that file. For an Instagram export, use the saved-posts JSON from Accounts Center → Download your information → Saved.";
      return;
    }
    pendingImport = rawRefs.map((raw) => {
      const ref = normaliseRef(raw, "local");
      const existing = ref.technique_ids.map((id) => ({ id, matched: ["already tagged in file"] }));
      const suggestions = existing.length ? existing
        : suggestTechniques([ref.title, ref.notes, ref.url].join(" "));
      return { ref, suggestions };
    });
    status.textContent = `Parsed ${pendingImport.length} reference${pendingImport.length === 1 ? "" : "s"} from ${file.name}. Review the suggested tags below before saving.`;
    renderImportReview();
  } catch (err) {
    status.textContent = `Could not parse ${file.name}: ${err.message}`;
  } finally {
    e.target.value = "";
  }
});

/* ---------- Classify a reference (manual) ---------- */
function renderTechniqueSelect() {
  $("refTechniques").innerHTML = TAXONOMY.operations.map((op) =>
    op.domains.map((dom) => `
      <optgroup label="${esc(op.name)} → ${esc(dom.name)}">
        ${dom.techniques.map((t) => `<option value="${t.id}">${esc(t.name)}</option>`).join("")}
      </optgroup>`).join("")).join("");
}

$("classifyForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const title = $("refTitle").value.trim();
  const techniqueIds = [...$("refTechniques").selectedOptions].map((o) => o.value);
  const error = $("classifyError");
  if (!title || !techniqueIds.length) {
    error.textContent = "Give the reference a title and pick at least one technique.";
    error.hidden = false; return;
  }
  error.hidden = true;
  saveLocalReferences([normaliseRef({
    id: "ref-" + Date.now().toString(36),
    title,
    url: $("refUrl").value.trim(),
    source_post: $("refSource").value.trim(),
    creator: $("refCreator").value.trim(),
    notes: $("refNotes").value.trim(),
    technique_ids: techniqueIds,
    provenance: "classified by hand"
  }, "local"), ...localReferences]);
  renderSaves(); renderTechniques(); renderDetail();
  e.target.reset();
  showTab("saves");
});

/* ---------- Init ---------- */
Promise.all([
  loadJson("data/taxonomy.json", "taxonomy-embedded"),
  loadJson("data/references.json", "references-embedded")
]).then(([tax, refsData]) => {
  TAXONOMY = tax;
  FLAT = flatten(tax);
  SEED_REFERENCES = (refsData.references || []).map((r) =>
    normaliseRef(r, String(r.provenance || "").startsWith("worked example") ? "example" : "seed"));
  localReferences = loadLocalReferences();
  $("headerStat").innerHTML =
    `<span class="big">${FLAT.length}</span><span class="small">techniques · ${tax.operations.length} operations · ${allReferences().length} classified saves</span>`;
  state.operationId = tax.operations[0].id;
  state.domainId = tax.operations[0].domains[0].id;
  state.techniqueId = tax.operations[0].domains[0].techniques[0].id;
  renderOperations(); renderDomains(); renderTechniques(); renderDetail();
  renderSaves(); renderTranslator(); renderTechniqueSelect();
}).catch((err) => {
  $("detailPanel").innerHTML = `<p class="form-error">Could not load the taxonomy data (${esc(err.message)}). Serve the folder with <code>python3 -m http.server</code> and reload.</p>`;
});
