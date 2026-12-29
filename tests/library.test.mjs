import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  buildExportPayload, buildTaxonomyIndex, computeStoryVector, createEligibilityPolicy,
  loadArchiveSaves, loadCoreData, normalizeExcludedIds, normalizeRef, parseCsv,
  parseImportedJson, libraryReferences, prepareImport, readLocalLibrary, scoreBrief,
  STORAGE_KEY, updateLocalLibrary,
} from "../js/data.js";
import { buildGraphNodes, computeLayout } from "../js/layouts.js";
import { previewUrl, withImages } from "../js/previews.js";

const index = buildTaxonomyIndex(JSON.parse(readFileSync(new URL("../data/taxonomy.json", import.meta.url))));
const record = id => ({ id, title: "Example " + id, technique_ids: ["match-cut"] });
const edit = change => updateLocalLibrary(index, [], change);

// Each test runs with a fresh browser store. Queue requests like an exclusive
// browser lock so these checks also run on Node versions without Web Locks.
function browser(t, raw = "[]") {
  const store = new Map([[STORAGE_KEY, raw]]);
  const storage = {
    getItem: key => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, value),
  };
  let queue = Promise.resolve();
  const locks = {
    request(key, fn) {
      assert.equal(key, STORAGE_KEY);
      const result = queue.then(fn);
      queue = result.catch(() => {});
      return result;
    },
  };
  for (const [key, value] of Object.entries({ localStorage: storage, navigator: { locks } })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original);
      else delete globalThis[key];
    });
  }
  return store;
}

test("review accounts for every row across page boundaries and keeps choices independent", () => {
  const rows = Array.from({ length: 125 }, (_, i) => record("r" + i));
  rows.push(null, record("r60"), { title: "Broken", technique_ids: 42 });
  const { items, skipped } = prepareImport(index, parseImportedJson({ references: rows }), [record("r0")]);
  assert.equal(items.length, 124);
  assert.deepEqual(skipped.map(r => [r.row, r.reason]), [
    [1, "Duplicate ID"], [126, "Invalid record"], [127, "Duplicate ID"], [128, "Invalid record"],
  ]);
  items[0].tags.clear();
  items[60].include = false;
  assert.equal(items.filter(item => item.include).length, 123);
  assert.deepEqual([...items.at(-1).tags], ["match-cut"]);
  assert.equal(items.at(-1).ref.id, "r124");
});

test("a bad CSV or JSON row does not discard valid siblings", () => {
  for (const rows of [
    parseCsv("title,url,notes\nOne,,\n,,bad\nTwo,,"),
    parseImportedJson([{ title: "One" }, null, { title: "Two" }]),
    parseImportedJson({ resources: [{ title: "One" }, null, { title: "Two" }] }),
  ]) {
    const { items, skipped } = prepareImport(index, rows, []);
    assert.deepEqual(items.map(item => item.ref.title), ["One", "Two"]);
    assert.deepEqual(skipped.map(row => row.row), [2]);
  }
});

test("a damaged store can be recovered verbatim and cannot be overwritten", async t => {
  const store = browser(t);
  for (const raw of ["", "bad JSON", "{}", JSON.stringify([record("one"), null, record("two")])]) {
    store.set(STORAGE_KEY, raw);
    const library = readLocalLibrary(index, []);
    assert.equal(library.raw, raw);
    assert.match(library.error, /recovery/);
    if (raw.startsWith("[")) assert.deepEqual(library.refs.map(r => r.id), ["one", "two"]);
    await assert.rejects(edit({ add: [record("new")] }), /unreadable/);
    await assert.rejects(edit({ removeId: "one" }), /unreadable/);
    assert.equal(store.get(STORAGE_KEY), raw);
  }
});

test("failed writes and unavailable storage report errors without changing saves", async t => {
  const raw = JSON.stringify([record("keep")]);
  const store = browser(t, raw);
  localStorage.setItem = () => { throw new DOMException("Full", "QuotaExceededError"); };
  await assert.rejects(edit({ add: [record("new")] }), /full/);
  await assert.rejects(edit({ removeId: "keep" }), /full/);
  localStorage.getItem = () => { throw new Error("Access denied"); };
  await assert.rejects(edit({ add: [record("other")] }), /unavailable/);
  assert.equal(store.get(STORAGE_KEY), raw);
});

test("overlapping edits merge only their changes and skip duplicate IDs", async t => {
  const store = browser(t, JSON.stringify([{ ...record("keep"), extra: 1 }, record("old")]));
  const [, second] = await Promise.all([
    edit({ add: [record("a")] }),
    edit({ add: [record("b"), record("a")] }),
    edit({ removeId: "old" }),
  ]);
  assert.deepEqual(second.added.map(r => r.id), ["b"]);
  const stored = JSON.parse(store.get(STORAGE_KEY));
  assert.deepEqual(stored.map(r => r.id), ["b", "a", "keep"]);
  assert.equal(stored[2].extra, 1);
  navigator.locks = undefined;
  await assert.rejects(edit({ removeId: "keep" }), /Web Locks/);
  assert.deepEqual(JSON.parse(store.get(STORAGE_KEY)), stored);
});

test("legacy saves migrate only on a successful edit, excluding bundled examples", async t => {
  const store = browser(t);
  store.delete(STORAGE_KEY);
  store.set("visual-taxonomy-references-v1", JSON.stringify([record("seed-one"), record("mine")]));
  assert.deepEqual(readLocalLibrary(index, []).refs.map(r => r.id), ["mine"]);
  assert.equal(store.has(STORAGE_KEY), false);
  await edit({ add: [record("new")] });
  assert.deepEqual(JSON.parse(store.get(STORAGE_KEY)).map(r => r.id), ["new", "mine"]);
});

test("full library keeps personal saves and deduplicates archive entries as tabs change", () => {
  const localRefs = [{ ...record("local"), url: "https://www.example.org/" }];
  const seedRefs = [record("curated")];
  const archiveRefs = [record("archive"), { ...record("duplicate"), url: "https://example.org" }];
  const all = libraryReferences({ localRefs, seedRefs, archiveRefs });
  assert.deepEqual(all.map(r => r.id), ["local", "curated", "archive"]);
  const clean = libraryReferences({ localRefs: [], seedRefs, archiveRefs });
  assert.equal(clean.length, 3);
  const restore = prepareImport(index, parseImportedJson({ references: all }), clean);
  assert.deepEqual(restore.items.map(item => item.ref.id), ["local"]);
});

test("search follows secondary moves, routes and intents while respecting all filters", () => {
  const secondary = index.techMap.get("match-cut");
  const saves = ["a", "b"].map(id => normalizeRef(index, {
    id, title: "Studio", technique_ids: ["spatial-index", "match-cut"],
  }));
  const brief = { matchedTechIds: new Set(["match-cut"]) };
  for (const term of [secondary.technique.name, secondary.domain.name, secondary.operation.name]) {
    const result = createEligibilityPolicy(index, saves, "studio " + term, brief, new Set(["a"]), "tech:spatial-index");
    assert(result.isEligible("save:a"));
    assert(!result.isEligible("save:b"));
  }
  assert.equal(createEligibilityPolicy(index, saves, "Spatial Index", brief).eligibleSaveCount, 0);
  assert.equal(createEligibilityPolicy(index, saves, "Match Cut", null, null, "op:reveal").eligibleSaveCount, 0);
});

test("private excludedIds hide curated and archive records across datasets, search, brief, counts, and exports until restored", async t => {
  const taxonomyRaw = JSON.parse(readFileSync(new URL("../data/taxonomy.json", import.meta.url)));
  const curatedHidden = {
    id: "save-hidden-curated", slug: "hidden-curated", title: "Hidden Curated Poster",
    url: "https://hidden.example/curated", technique_ids: ["match-cut"],
  };
  const curatedKept = {
    id: "save-kept-curated", slug: "kept-curated", title: "Kept Curated Poster",
    url: "https://kept.example/curated", technique_ids: ["match-cut"],
  };
  const archivePayload = {
    resources: [
      { id: "ux-resource-901", title: "Hidden Archive Card", external_url: "https://hidden.example/archive", resource_type: "pattern" },
      { id: "ux-resource-902", title: "Duplicate Of Hidden Curated", external_url: "https://www.hidden.example/curated/", resource_type: "pattern" },
      { id: "ux-resource-903", title: "Kept Archive Card", external_url: "https://kept.example/archive", resource_type: "pattern" },
    ],
  };

  let manifest = {
    slugs: ["hidden-curated", "kept-curated"],
    archiveSlugs: ["ux-resource-901", "ux-resource-903"],
    excludedIds: ["save-hidden-curated", "ux-resource-901", "../invalid"],
  };

  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (url === "data/taxonomy.json") return new Response(JSON.stringify(taxonomyRaw));
    if (url === "data/references.json") {
      return new Response(JSON.stringify({ references: [curatedHidden, curatedKept] }), {
        headers: { "X-Preview-Media": "1" },
      });
    }
    if (url === "media/index.json") return new Response(JSON.stringify(manifest));
    if (url === "data/ux-resources.json") return new Response(JSON.stringify(archivePayload));
    throw new Error("Unexpected fetch: " + url);
  };
  t.after(() => { globalThis.fetch = originalFetch; });

  assert.deepEqual([...normalizeExcludedIds(manifest.excludedIds)], ["save-hidden-curated", "ux-resource-901"]);

  // Hidden pass: both curated and archive records omitted everywhere, duplicate does not leak back in.
  const first = await loadCoreData();
  const firstArchive = await loadArchiveSaves(first.index, first.seedRefs, first.archiveSlugs);
  const firstAll = libraryReferences({
    localRefs: [], seedRefs: first.seedRefs, archiveRefs: firstArchive.saves, excludedIds: first.excludedIds,
  });
  assert.deepEqual(firstAll.map(r => r.id), ["save-kept-curated", "ux-resource-903"]);
  assert.deepEqual(withImages(firstAll).map(r => r.id), ["save-kept-curated", "ux-resource-903"]);
  assert.equal(createEligibilityPolicy(first.index, firstAll, "Hidden").eligibleSaveCount, 0);
  const hiddenBrief = scoreBrief(first.index, firstAll, { goalId: "progress", briefText: "match cut" });
  assert.deepEqual(hiddenBrief.matchedSaves.map(m => m.ref.id), ["save-kept-curated"]);
  assert.deepEqual(buildExportPayload(first.index, firstAll).references.map(r => r.id), ["save-kept-curated", "ux-resource-903"]);
  assert.equal(previewUrl(first.seedRefs.find(r => r.id === "save-hidden-curated"), "small"), "");
  assert.equal(previewUrl(firstArchive.saves.find(r => r.id === "ux-resource-901"), "small"), "");
  // Underlying source records remain intact for restoration.
  assert.equal(first.seedRefs.length, 2);

  // Restore pass: clearing excludedIds brings back both records and their private previews.
  manifest = { ...manifest, excludedIds: [] };
  const restored = await loadCoreData();
  const restoredArchive = await loadArchiveSaves(restored.index, restored.seedRefs, restored.archiveSlugs);
  const restoredAll = libraryReferences({
    localRefs: [], seedRefs: restored.seedRefs, archiveRefs: restoredArchive.saves, excludedIds: restored.excludedIds,
  });
  assert.deepEqual(restoredAll.map(r => r.id), ["save-hidden-curated", "save-kept-curated", "ux-resource-901", "ux-resource-903"]);
  assert.deepEqual(withImages(restoredAll).map(r => r.id), ["save-hidden-curated", "save-kept-curated", "ux-resource-901", "ux-resource-903"]);
  assert.deepEqual(buildExportPayload(restored.index, restoredAll).references.map(r => r.id), ["save-hidden-curated", "save-kept-curated", "ux-resource-901", "ux-resource-903"]);
});

test("unclassified imports and archive entries keep empty techniques, stay reorder-stable, and remain reachable in every view", async t => {
  // 1. prepareImport keeps confirmed tags separate from suggestions and leaves empty selections empty.
  const prepared = prepareImport(index, [
    { id: "imp-explicit", title: "Explicit", technique_ids: ["match-cut"] },
    { id: "imp-empty", title: "Spatial map directory archive", notes: "grid layout index" },
    { id: "imp-plain", title: "Plain mystery bookmark", notes: "zzz" },
  ], []);
  assert.deepEqual([...prepared.items[0].tags], ["match-cut"]);
  assert.deepEqual(prepared.items[0].suggestions, []);
  assert.deepEqual([...prepared.items[1].tags], []);
  assert.ok(prepared.items[1].suggestions.length > 0);
  assert.deepEqual([...prepared.items[2].tags], []);
  assert.equal(prepared.items[2].ref.technique_ids.length, 0);

  // 2. Round-trip export -> import preserves empty technique_ids and explicit ones without leaking suggestions.
  const unclassifiedArchive = normalizeRef(index, {
    id: "ux-unclassified", title: "Unclassified Archive", notes: "grid layout index",
    technique_ids: [], suggested_technique_ids: ["spatial-index"], matched_keywords: ["grid"],
  }, "archive");
  const classifiedSave = normalizeRef(index, {
    id: "save-classified", title: "Classified Save", technique_ids: ["match-cut"],
  }, "seed");
  const exported = buildExportPayload(index, [unclassifiedArchive, classifiedSave]);
  assert.deepEqual(exported.references[0].technique_ids, []);
  assert.equal("suggested_technique_ids" in exported.references[0], false);
  assert.equal("matched_keywords" in exported.references[0], false);
  assert.equal("auto_tagged" in exported.references[0], false);
  const reimported = prepareImport(index, parseImportedJson(exported), []);
  assert.deepEqual([...reimported.items[0].tags], []);
  assert.deepEqual(reimported.items[0].ref.technique_ids, []);
  assert.deepEqual([...reimported.items[1].tags], ["match-cut"]);

  // 3. Reorder stability + no invented techniques in loadArchiveSaves (fresh dynamic import resets archiveCache).
  const originalFetch = globalThis.fetch;
  const rowsA = [
    { id: "ux-r1", title: "Mystery One", external_url: "https://one.example", notes: "zzz" },
    { id: "ux-r2", title: "Mystery Two", external_url: "https://two.example", notes: "qqq" },
    { id: "ux-r3", title: "Font Gallery", external_url: "https://three.example", notes: "typography poster" },
    { id: "ux-r4", title: "Explicit Archive", external_url: "https://four.example", technique_ids: ["match-cut"] },
  ];
  const loadWithOrder = async (resources, tag) => {
    globalThis.fetch = async (url) => {
      if (url === "data/ux-resources.json") return new Response(JSON.stringify({ resources }));
      throw new Error("Unexpected fetch: " + url);
    };
    const mod = await import(`../js/data.js?reorder=${tag}`);
    return (await mod.loadArchiveSaves(index, [])).saves;
  };
  t.after(() => { globalThis.fetch = originalFetch; });
  const orderA = await loadWithOrder(rowsA, "a");
  const orderB = await loadWithOrder([...rowsA].reverse(), "b");
  const mapA = new Map(orderA.map(r => [r.id, r]));
  const mapB = new Map(orderB.map(r => [r.id, r]));
  for (const id of ["ux-r1", "ux-r2", "ux-r3"]) {
    assert.deepEqual(mapA.get(id).technique_ids, [], id);
    assert.deepEqual(mapB.get(id).technique_ids, [], id);
    assert.deepEqual(mapA.get(id).suggested_technique_ids, mapB.get(id).suggested_technique_ids, id);
  }
  assert.deepEqual(mapA.get("ux-r4").technique_ids, ["match-cut"]);
  assert.deepEqual(mapB.get("ux-r4").technique_ids, ["match-cut"]);

  // 4. Unclassified saves stay neutral (no Orient assignment), excluded from unrelated Briefs,
  // searchable by "unclassified", and reachable with finite targets in all 4 views.
  assert.equal(computeStoryVector(index, "save", unclassifiedArchive).domIdx, -1);
  const saves = [classifiedSave, unclassifiedArchive];
  const nodes = buildGraphNodes(index, saves);
  assert.equal(nodes.find(n => n.key === "save:ux-unclassified").opId, "unclassified");
  const orientBrief = scoreBrief(index, saves, { goalId: "orient", briefText: "landmark" });
  assert.ok(!orientBrief.matchedSaves.some(m => m.ref.id === "ux-unclassified"));
  const searchPolicy = createEligibilityPolicy(index, saves, "unclassified");
  assert.ok(searchPolicy.isEligible("save:ux-unclassified"));
  assert.ok(!searchPolicy.isEligible("save:save-classified"));
  for (const [view, opts] of [
    ["radial", {}],
    ["radial", { imagesOnly: true }],
    ["flow", {}],
    ["orbit", { focusKey: "save:save-classified" }],
    ["orbit", { focusKey: "tech:match-cut" }],
    ["matrix", {}],
    ["matrix", { byColor: true, profiles: new Map() }],
  ]) {
    const res = computeLayout(view, index, saves, nodes, opts);
    const tUn = res.targets.get("save:ux-unclassified");
    assert.ok(tUn && Number.isFinite(tUn.x) && Number.isFinite(tUn.y) && tUn.w > 0 && tUn.h > 0, `${view} target`);
  }
});
