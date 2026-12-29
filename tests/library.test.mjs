import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  buildTaxonomyIndex, createEligibilityPolicy, normalizeRef, parseCsv, parseImportedJson,
  libraryReferences, prepareImport, readLocalLibrary, STORAGE_KEY, updateLocalLibrary,
} from "../js/data.js";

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
