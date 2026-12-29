import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";
import { deflateSync } from "node:zlib";
import {
  assertOutsideRepo,
  checkRobots,
  classifyFrame,
  decodePngPixels,
  findChromeBinary,
  isPathAllowedByRobots,
  loadLedger,
  measureFrame,
  normalizeDestinationUrl,
  outputFilenameForKey,
  parseRobotsTxt,
  runCaptureBatch,
  validateOriginUrl,
  writePngAtomically,
} from "../scripts/capture_gallery_viewports.mjs";

const CRC_TABLE = new Uint32Array(256).map((_, i) => {
  let c = i;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const tag = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([tag, data])), 0);
  return Buffer.concat([len, tag, data, crc]);
}

function makeSyntheticPng(width, height, pixelFn) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (width * 4 + 1);
    raw[rowStart] = 0; // filter None
    for (let x = 0; x < width; x++) {
      const [r, g, b, a = 255] = pixelFn(x, y);
      const p = rowStart + 1 + x * 4;
      raw[p] = r;
      raw[p + 1] = g;
      raw[p + 2] = b;
      raw[p + 3] = a;
    }
  }
  return Buffer.concat([
    signature,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function withTempDir(fn) {
  const dir = mkdtempSync(join(tmpdir(), "vt-78-test-"));
  return Promise.resolve()
    .then(() => fn(dir))
    .finally(() => rmSync(dir, { recursive: true, force: true }));
}

function startServer(handler) {
  const server = http.createServer(handler);
  return new Promise((resolvePromise) => {
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolvePromise({
        server,
        url: `http://127.0.0.1:${addr.port}`,
        close: () => new Promise((r) => server.close(r)),
      });
    });
  });
}

describe("repo boundary and origin validation", () => {
  it("refuses outputs and logs inside the repository", () => {
    const fakeRepo = resolve("/tmp/fake-vt-repo");
    assert.throws(() => assertOutsideRepo(join(fakeRepo, "private/out"), fakeRepo), /outside the repository/);
    assert.throws(() => assertOutsideRepo(fakeRepo, fakeRepo), /outside the repository/);
    const expectedOutside = join(realpathSync("/tmp"), "outside-vt-data/log.jsonl");
    assert.equal(assertOutsideRepo("/tmp/outside-vt-data/log.jsonl", fakeRepo), expectedOutside);
  });

  it("normalizes destination URLs and validates origins strictly", () => {
    assert.equal(
      normalizeDestinationUrl("HTTPS://Example.COM:443/work/?utm_source=x&b=2&ref=abc&a=1#top"),
      "https://example.com/work?a=1&b=2",
    );
    assert.equal(validateOriginUrl("https://example.org/page").ok, true);
    assert.equal(validateOriginUrl("http://example.org/page").reason, "unsupported-scheme");
    assert.equal(validateOriginUrl("https://user:pass@example.org/page").reason, "embedded-credentials");
    assert.equal(validateOriginUrl("https://example.org:8443/page").reason, "unsupported-port");
    assert.equal(validateOriginUrl("http://127.0.0.1:8080/").reason, "unsupported-scheme");
    assert.equal(validateOriginUrl("https://127.0.0.1/").reason, "private-host");
    assert.equal(validateOriginUrl("http://127.0.0.1:8080/", { allowLocalHttp: true }).ok, true);
    assert.equal(validateOriginUrl("https://10.0.0.5/", { allowLocalHttp: true }).reason, "private-host");
  });
});

describe("robots.txt parser and live preflight", () => {
  it("handles disallow, longest-prefix allow override, pacing, and Content-Signal", () => {
    const rules = [
      "User-agent: *",
      "Disallow: /private",
      "Allow: /private/public",
      "Content-Signal: use=reference",
      "User-agent: VisualTaxonomyPilot/1.0",
      "Crawl-delay: 5",
    ].join("\n");
    const parsed = parseRobotsTxt(rules);
    assert.equal(parsed.contentSignalUseReference, true);
    assert.equal(isPathAllowedByRobots(parsed, "/private/secret", ["*"]).allowed, false);
    assert.equal(isPathAllowedByRobots(parsed, "/private/public/index.html", ["*"]).allowed, true);
    const pilotVerdict = isPathAllowedByRobots(parsed, "/ok");
    assert.equal(pilotVerdict.allowed, false);
    assert.equal(pilotVerdict.reason, "robots-pacing");
    assert.equal(pilotVerdict.crawlDelay, 5);
  });

  it("handles 404, 503, 302 redirect, HTML body, and disallow over local HTTP", async () => {
    const cases = {
      "/404": (res) => res.writeHead(404).end(),
      "/503": (res) => res.writeHead(503).end(),
      "/302": (res) => res.writeHead(302, { Location: "/other" }).end(),
      "/html": (res) => res.writeHead(200, { "Content-Type": "text/html" }).end("<html>nope</html>"),
      "/disallow": (res) => res.writeHead(200, { "Content-Type": "text/plain" }).end("User-agent: *\nDisallow: /\n"),
      "/allow": (res) => res.writeHead(200, { "Content-Type": "text/plain" }).end("User-agent: *\nAllow: /\n"),
    };
    let mode = "/404";
    const srv = await startServer((req, res) => {
      if (req.url === "/robots.txt") return cases[mode](res);
      res.writeHead(200).end("ok");
    });
    try {
      mode = "/404";
      assert.equal((await checkRobots(`${srv.url}/`, { allowLocalHttp: true })).ok, true);
      mode = "/allow";
      assert.equal((await checkRobots(`${srv.url}/`, { allowLocalHttp: true })).ok, true);
      mode = "/503";
      assert.equal((await checkRobots(`${srv.url}/`, { allowLocalHttp: true })).reason, "robots-http-503");
      mode = "/302";
      assert.equal((await checkRobots(`${srv.url}/`, { allowLocalHttp: true })).reason, "robots-redirect-302");
      mode = "/html";
      assert.equal((await checkRobots(`${srv.url}/`, { allowLocalHttp: true })).reason, "robots-html");
      mode = "/disallow";
      assert.equal((await checkRobots(`${srv.url}/`, { allowLocalHttp: true })).reason, "robots-disallow");
    } finally {
      await srv.close();
    }
  });
});

describe("PNG pixel metrics and sparse-vs-blank classification", () => {
  it("distinguishes blank, sparse minimalist, and normal frames", () => {
    const blankPng = makeSyntheticPng(100, 100, () => [255, 255, 255]);
    const blankMetrics = measureFrame(decodePngPixels(blankPng));
    assert.deepEqual(classifyFrame(blankMetrics, 0), { status: "blank", frame_density: "blank" });

    // Minimalist white page with a thin crisp dark wordmark band (~2% of pixels).
    const sparsePng = makeSyntheticPng(100, 100, (x, y) =>
      y >= 46 && y <= 49 && x >= 15 && x <= 85 && x % 3 !== 0 ? [18, 18, 22] : [255, 255, 255],
    );
    const sparseMetrics = measureFrame(decodePngPixels(sparsePng));
    assert.deepEqual(classifyFrame(sparseMetrics, 24), { status: "captured", frame_density: "sparse" });

    // Normal multi-color composition.
    const normalPng = makeSyntheticPng(100, 100, (x, y) => [
      Math.floor((x / 100) * 240),
      Math.floor((y / 100) * 200),
      ((x + y) % 50) * 4,
    ]);
    const normalMetrics = measureFrame(decodePngPixels(normalPng));
    assert.deepEqual(classifyFrame(normalMetrics, 200), { status: "captured", frame_density: "normal" });
  });
});

describe("interrupted-write recovery and resumable ledger", () => {
  it("cleans stale temp files, repairs truncated JSONL tails, and skips prior completions", async () => {
    await withTempDir(async (dir) => {
      const outDir = join(dir, "out");
      const logPath = join(dir, "ledger.jsonl");
      mkdirSync(outDir, { recursive: true });
      writeFileSync(join(outDir, ".tmp-12345-ab.png"), "partial");
      const doneRow = { key: "https://a.example/", status: "captured" };
      const retryRow = { key: "https://b.example/", status: "retry" };
      writeFileSync(logPath, `${JSON.stringify(doneRow)}\n${JSON.stringify(retryRow)}\n{"key":"https://c.examp`);

      const ledger = loadLedger(logPath, outDir, 2);
      assert.equal(ledger.interruptedCleaned, 2);
      assert.deepEqual(readdirSync(outDir), []);
      assert.equal(ledger.doneKeys.has("https://a.example/"), true);
      assert.equal(ledger.doneKeys.has("https://b.example/"), false);
      assert.equal(ledger.entries.length, 2);
      assert.doesNotThrow(() => readFileSync(logPath, "utf8").trim().split("\n").map(JSON.parse));

      const png = makeSyntheticPng(20, 20, () => [12, 34, 56]);
      const result = writePngAtomically(outDir, "raw-test123.png", png, 20, 20);
      assert.equal(existsSync(result.path), true);
      assert.equal(result.sha256, createHash("sha256").update(png).digest("hex"));
      assert.throws(() => writePngAtomically(outDir, "../escape.png", png, 20, 20), /invalid-output-filename/);
    });
  });
});

const chromeAvailable = Boolean(findChromeBinary());

describe("live local-HTTP headless Chrome isolated-context integration", { skip: !chromeAvailable }, () => {
  it("isolates contexts, retries transient 503, catches blank & robots disallow, and resumes idempotently", async () => {
    const flakyHits = new Map();
    const cookiesSeen = [];
    const srv = await startServer((req, res) => {
      if (req.url === "/robots.txt") {
        return res
          .writeHead(200, { "Content-Type": "text/plain" })
          .end("User-agent: *\nDisallow: /blocked\n");
      }
      cookiesSeen.push({ path: req.url, cookie: req.headers.cookie || "" });
      if (req.url === "/site-a") {
        res.writeHead(200, {
          "Content-Type": "text/html",
          "Set-Cookie": "vt_iso=secret-a; Path=/",
        });
        return res.end(
          "<!doctype html><body style='margin:0;background:#111;color:#fff;font:600 64px sans-serif;padding:80px'>Context A Specimen<div style='margin-top:40px;width:600px;height:300px;background:linear-gradient(120deg,#d94f4f,#4a88e8)'></div></body>",
        );
      }
      if (req.url === "/site-b") {
        res.writeHead(200, { "Content-Type": "text/html" });
        return res.end(
          "<!doctype html><body style='margin:0;background:#fff;color:#111;font:500 32px sans-serif;padding:60px'>Minimalist editorial specimen with generous whitespace.</body>",
        );
      }
      if (req.url === "/flaky") {
        const count = (flakyHits.get(req.url) || 0) + 1;
        flakyHits.set(req.url, count);
        if (count === 1) return res.writeHead(503).end("temporary failure");
        res.writeHead(200, { "Content-Type": "text/html" });
        return res.end(
          "<!doctype html><body style='margin:0;background:#f7f5f0;color:#191919;font:400 28px Georgia,serif;padding:72px'>Recovered sparse editorial layout after transient retry.</body>",
        );
      }
      if (req.url === "/blank") {
        res.writeHead(200, { "Content-Type": "text/html" });
        return res.end("<!doctype html><body style='margin:0;background:#fff'></body>");
      }
      res.writeHead(404).end();
    });

    try {
      await withTempDir(async (dir) => {
        const snapshotPath = join(dir, "snapshot.json");
        const outDir = join(dir, "captures");
        const logPath = join(dir, "ledger.jsonl");
        const snapshot = {
          version: "test-snap-1",
          candidates: [
            { normalized_url: `${srv.url}/site-a`, reviewable: true, sources: [{ url: `${srv.url}/site-a`, record: { title: "Site A", gallery_url: "local" } }] },
            { normalized_url: `${srv.url}/site-b`, reviewable: true, sources: [{ url: `${srv.url}/site-b`, record: { title: "Site B", gallery_url: "local" } }] },
            { normalized_url: `${srv.url}/flaky`, reviewable: true, sources: [{ url: `${srv.url}/flaky`, record: { title: "Flaky", gallery_url: "local" } }] },
            { normalized_url: `${srv.url}/blocked`, reviewable: true, sources: [{ url: `${srv.url}/blocked`, record: { title: "Blocked", gallery_url: "local" } }] },
            { normalized_url: `${srv.url}/blank`, reviewable: true, sources: [{ url: `${srv.url}/blank`, record: { title: "Blank", gallery_url: "local" } }] },
          ],
        };
        writeFileSync(snapshotPath, JSON.stringify(snapshot));

        const baseOpts = {
          snapshotPath,
          outDir,
          logPath,
          width: 640,
          height: 400,
          settleMs: 150,
          hostDelayMs: 0,
          maxRetries: 2,
          allowLocalHttp: true,
          allowTempInTest: true,
        };

        // Pass 1: site-a captured, site-b captured (sparse, no cookie leak!), flaky -> retry, blocked -> deferred, blank -> retry.
        const pass1 = await runCaptureBatch(baseOpts);
        assert.equal(pass1.batch_size, 5);
        assert.equal(pass1.attempted, 5);
        assert.equal(pass1.usable_frames, 2);
        assert.equal(pass1.sparse_frames, 1);
        assert.equal(pass1.blank_frames, 1);
        assert.equal(pass1.deferred, 1);
        assert.equal(pass1.deferred_by_reason["robots-disallow"], 1);
        assert.equal(existsSync(join(outDir, outputFilenameForKey(`${srv.url}/site-a`))), true);
        assert.equal(existsSync(join(outDir, outputFilenameForKey(`${srv.url}/site-b`))), true);

        const siteBCookie = cookiesSeen.find((c) => c.path === "/site-b")?.cookie || "";
        assert.equal(siteBCookie, "", "Cookies must not leak across isolated browser contexts");

        // Pass 2: resumes skipping site-a, site-b, and blocked; retries flaky (succeeds!) and blank (check-blank).
        const pass2 = await runCaptureBatch(baseOpts);
        assert.equal(pass2.skipped_prior, 3);
        assert.equal(pass2.attempted, 2);
        assert.equal(pass2.retried, 2);
        assert.equal(pass2.usable_frames, 1);
        assert.equal(pass2.blank_frames, 1);
        assert.equal(pass2.deferred, 1);
        assert.equal(pass2.deferred_by_reason["blank-frame"], 1);

        // Pass 3: everything complete — zero network/browser attempts.
        const pass3 = await runCaptureBatch(baseOpts);
        assert.equal(pass3.skipped_prior, 5);
        assert.equal(pass3.attempted, 0);
      });
    } finally {
      await srv.close();
    }
  });
});
