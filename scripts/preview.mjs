// node scripts/preview.mjs <external media directory> or --build to stage public files only
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { readFile, copyFile, mkdir, realpath, stat } from "node:fs/promises";
import { dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import worker from "../worker/index.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const read = (file) => readFile(join(root, file), "utf8");
const { references } = JSON.parse(await read("data/references.json"));
const files = new Set([
  "index.html", "styles.css", "favicon.svg", "data/taxonomy.json", "data/references.json",
  "js/app.js", "js/dom-cards.js", "js/dossier.js", "js/graph-engine.js", "js/layouts.js", "js/data.js",
  "js/glyphs.js", "js/canvas-renderer.js", "js/sound.js", "js/previews.js", "js/category-highlight.js", "js/visual.js",
  ...references.map(r => r.image_url).filter(p => /^(assets\/thumbs|entries\/[\w-]+)\/[\w-]+\.(webp|jpe?g|avif|png)$/.test(p)),
]);
if (process.argv[2] === "--build") {
  // Require a fresh destination so stale files cannot be included.
  await mkdir(join(root, "dist"));
  for (const file of files) {
    const dest = join(root, "dist", file);
    await mkdir(dirname(dest), { recursive: true });
    await copyFile(join(root, file), dest);
  }
  process.exit(0);
}

const media = await realpath(resolve(process.argv[2] || join(root, "../private-media")));
if ((media + sep).startsWith(root)) throw Error("Keep the private media directory outside the repository.");
let privateLib = null;
try {
  const candidate = await realpath(resolve(process.argv[3] || join(dirname(media), "private-library")));
  if ((candidate + sep).startsWith(root)) throw Error("Keep the private library directory outside the repository.");
  privateLib = candidate;
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}
const types = {
  ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".json": "application/json",
  ".webp": "image/webp", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png",
  ".avif": "image/avif", ".svg": "image/svg+xml",
};
const readMedia = async (directory, key) => {
  try {
    const path = await realpath(join(directory, key));
    if (dirname(path) !== directory) return null;
    return { body: await readFile(path) };
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return null;
  }
};
const jsonCache = new Map();
const readJsonCached = async (directory, key) => {
  const cacheKey = `${directory}\0${key}`;
  try {
    const path = await realpath(join(directory, key));
    if (dirname(path) !== directory) return null;
    const { mtimeMs } = await stat(path);
    const cached = jsonCache.get(cacheKey);
    if (cached && cached.mtimeMs === mtimeMs) return cached;
    const data = JSON.parse(await readFile(path, "utf8"));
    const entry = { mtimeMs, data };
    jsonCache.set(cacheKey, entry);
    return entry;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    jsonCache.delete(cacheKey);
    return null;
  }
};
const RECORD_ID_RE = /^[a-z0-9][a-z0-9_-]{0,127}$/i;
const validIds = (list) => (Array.isArray(list) ? list.filter(id => typeof id === "string" && RECORD_ID_RE.test(id)) : []);
const archiveFolder = join(media, "muse-archive-previews");
let derivedCache = null;
async function getArchiveIndexState() {
  const mainEntry = await readJsonCached(media, "index.json");
  const archiveEntry = await readJsonCached(archiveFolder, "index.json");
  const cacheKey = `${mainEntry?.mtimeMs ?? "none"}|${archiveEntry?.mtimeMs ?? "none"}`;
  if (derivedCache && derivedCache.cacheKey === cacheKey) return derivedCache;
  const excludedIds = [...new Set([
    ...validIds(mainEntry?.data?.excludedIds),
    ...validIds(archiveEntry?.data?.excludedIds),
  ])];
  const excludedSet = new Set(excludedIds);
  const archiveSlugs = archiveEntry
    ? (archiveEntry.data.slugs || []).filter(id => /^ux-resource-\d+$/.test(id) && !excludedSet.has(id))
    : [];
  derivedCache = {
    cacheKey,
    mainEntry,
    archiveEntry,
    excludedIds,
    archiveSlugs,
    archiveSlugSet: new Set(archiveSlugs),
  };
  return derivedCache;
}
async function get(key) {
  if (key === "index.json") {
    const state = await getArchiveIndexState();
    if (!state.mainEntry && !state.archiveEntry) return null;
    return {
      body: JSON.stringify({
        ...(state.mainEntry?.data || { slugs: [] }),
        ...(state.archiveEntry ? { archiveSlugs: state.archiveSlugs } : {}),
        ...(state.excludedIds.length ? { excludedIds: state.excludedIds } : {}),
      }),
    };
  }
  const file = await readMedia(media, key);
  if (file || !/^ux-resource-\d+-(small|large)\.webp$/.test(key)) return file;
  const state = await getArchiveIndexState();
  if (!state.archiveEntry) return null;
  const id = key.replace(/-(small|large)\.webp$/, "");
  return state.archiveSlugSet.has(id) ? readMedia(archiveFolder, key) : null;
}
const env = {
  PREVIEW_PASSWORD: randomBytes(32).toString("hex"),
  MEDIA: { get, head: get },
  ASSETS: {
    async fetch(request) {
      const file = new URL(request.url).pathname.slice(1) || "index.html";
      const head = request.method === "HEAD";
      if (file === "data/references.json" && privateLib) {
        const pubData = JSON.parse(await read("data/references.json"));
        const privFile = await readMedia(privateLib, "references.json");
        if (privFile) {
          const privRefs = JSON.parse(privFile.body).references || [];
          const seen = new Set((pubData.references || []).map(r => r.id));
          const merged = [...(pubData.references || []), ...privRefs.filter(r => !seen.has(r.id))];
          const body = JSON.stringify({ ...pubData, references: merged });
          return new Response(head ? null : body, { headers: { "Content-Type": "application/json" } });
        }
      }
      if (file === "data/ux-resources.json" && privateLib) {
        const ux = await readMedia(privateLib, "ux-resources.json");
        if (!ux) return new Response(null, { status: 404 });
        return new Response(head ? null : ux.body, { headers: { "Content-Type": "application/json" } });
      }
      if (!files.has(file)) {
        if (privateLib && /^assets\/thumbs\/[a-z0-9_-]+\.(webp|jpe?g|avif|png)$/i.test(file)) {
          const thumb = await readMedia(join(privateLib, "thumbs"), file.slice(14));
          if (thumb) return new Response(head ? null : thumb.body, { headers: { "Content-Type": types[extname(file).toLowerCase()] } });
        }
        return new Response(null, { status: 404 });
      }
      return new Response(head ? null : await readFile(join(root, file)),
        { headers: { "Content-Type": types[extname(file)] } });
    },
  },
};

// Local preview trusts this computer. No worker password or remote R2 access required.
const host = "127.0.0.1";
const port = Number(process.env.PORT || 8732);
createServer(async (req, res) => {
  const site = req.headers["sec-fetch-site"];
  // Allow a top-level link from the review page, never a cross-site media request.
  const landing = req.headers["sec-fetch-dest"] === "document" && req.url.split("?")[0] === "/";
  if (req.headers.host !== host + ":" + port || (!landing && site && !["same-origin", "none"].includes(site))) {
    return res.writeHead(403).end();
  }
  try {
    const request = new Request("https://preview.local" + req.url, {
      method: req.method, headers: { Authorization: "Basic " + btoa("preview:" + env.PREVIEW_PASSWORD) },
    });
    const result = await worker.fetch(request, env);
    res.writeHead(result.status, Object.fromEntries(result.headers));
    res.end(Buffer.from(await result.arrayBuffer()));
  } catch (error) {
    console.error(error);
    res.writeHead(500).end();
  }
}).listen(port, host, () => console.log("Local preview http://" + host + ":" + port + "/"));
