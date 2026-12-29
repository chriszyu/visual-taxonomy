#!/usr/bin/env node
/**
 * Resumable, measurable private gallery viewport capture worker (Issue #78).
 *
 * Zero external npm dependencies (Node 22+/24 ESM + system Chrome over CDP).
 * Reads an immutable inventory snapshot, enforces origin and robots.txt rules,
 * captures initial viewports in fresh isolated browser contexts, verifies PNG
 * integrity and sparse-vs-blank pixel metrics, stages atomically with crash
 * recovery, writes per-item records only to a private JSONL ledger outside Git,
 * and prints aggregate-only JSON metrics to stdout.
 */

import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import {
  appendFileSync,
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import http from "node:http";
import https from "node:https";
import { tmpdir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { inflateSync } from "node:zlib";

export const USER_AGENT =
  "VisualTaxonomyPilot/1.0 (+https://github.com/chriszyu/visual-taxonomy/issues/37)";
const DEFAULT_ROBOTS_TIMEOUT_MS = 7000;
const MAX_ROBOTS_BYTES = 512 * 1024;
const DEFAULT_WIDTH = 1400;
const DEFAULT_HEIGHT = 900;
const DEFAULT_HOST_DELAY_MS = 1500;
const DEFAULT_NAV_TIMEOUT_MS = 15000;
const DEFAULT_CAPTURE_TIMEOUT_MS = 32000;
const DEFAULT_SETTLE_MS = 2200;
const DEFAULT_MAX_RETRIES = 2;

const TRACKING_PARAMS = new Set([
  "ref",
  "ref_src",
  "ref_url",
  "source",
  "fbclid",
  "gclid",
  "mc_cid",
  "mc_eid",
]);

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

const GATE_PATTERN =
  /captcha|verify you are human|access denied|just a moment|attention required|checking your browser|sign in to continue|subscribe to continue|no screenshots|do not screenshot|no reproduction|reproduction prohibited|not permitted|do not copy/i;
const RESTRICTIVE_LINK_PATTERN = /no[\s_-]*screenshot|usage[\s_-]*rights|reproduction/i;
const LEGAL_LINK_PATTERN = /terms|legal|copyright|usage rights/i;
const RETRYABLE_REASON_PATTERN =
  /timeout|timed out|ERR_CONNECTION_RESET|ERR_CONNECTION_CLOSED|ERR_NETWORK_CHANGED|ERR_EMPTY_RESPONSE|HTTP 50[234]|HTTP 429|blank-frame/i;

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
].filter(Boolean);

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function realish(targetPath) {
  const abs = resolve(targetPath);
  const parts = [];
  let cursor = abs;
  while (!existsSync(cursor)) {
    const parent = dirname(cursor);
    if (parent === cursor) break;
    parts.unshift(cursor.slice(parent.length).replace(/^[/\\]/, ""));
    cursor = parent;
  }
  const base = existsSync(cursor) ? realpathSync(cursor) : cursor;
  return parts.length ? join(base, ...parts) : base;
}

export function assertOutsideRepo(targetPath, repoRoot = REPO_ROOT) {
  const absTarget = realish(targetPath);
  const absRepo = realish(repoRoot);
  if (absTarget === absRepo || absTarget.startsWith(absRepo + sep)) {
    throw new Error("Keep private capture outputs and ledgers outside the repository.");
  }
  return absTarget;
}

export function normalizeDestinationUrl(rawUrl) {
  const url = new URL(rawUrl);
  url.protocol = url.protocol.toLowerCase();
  url.hostname = url.hostname.toLowerCase();
  url.hash = "";
  if ((url.protocol === "https:" && url.port === "443") || (url.protocol === "http:" && url.port === "80")) {
    url.port = "";
  }
  const kept = [];
  for (const [k, v] of url.searchParams.entries()) {
    const lower = k.toLowerCase();
    if (TRACKING_PARAMS.has(lower) || lower.startsWith("utm_")) continue;
    kept.push([k, v]);
  }
  kept.sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
  url.search = "";
  for (const [k, v] of kept) url.searchParams.append(k, v);
  if (url.pathname.length > 1 && url.pathname.endsWith("/")) {
    url.pathname = url.pathname.slice(0, -1);
  }
  return url.toString();
}

function isLoopbackHost(hostname) {
  const h = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  return h === "127.0.0.1" || h === "localhost" || h === "::1";
}

function isPrivateOrLocalHost(hostname) {
  const h = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (isLoopbackHost(h) || h.endsWith(".local")) return true;
  if (/^10\./.test(h) || /^192\.168\./.test(h) || /^169\.254\./.test(h)) return true;
  if (/^127\./.test(h) || h === "0.0.0.0") return true;
  const match172 = h.match(/^172\.(\d+)\./);
  if (match172 && Number(match172[1]) >= 16 && Number(match172[1]) <= 31) return true;
  if (/^(fc|fd|fe80:)/.test(h)) return true;
  return false;
}

export function validateOriginUrl(rawUrl, { allowLocalHttp = false } = {}) {
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    return { ok: false, reason: "invalid-url" };
  }
  if (url.username || url.password) {
    return { ok: false, reason: "embedded-credentials" };
  }
  const loopback = isLoopbackHost(url.hostname);
  if (url.protocol === "http:") {
    if (!(allowLocalHttp && loopback)) return { ok: false, reason: "unsupported-scheme" };
  } else if (url.protocol !== "https:") {
    return { ok: false, reason: "unsupported-scheme" };
  }
  if (url.port && !(allowLocalHttp && loopback)) {
    return { ok: false, reason: "unsupported-port" };
  }
  if (!loopback && isPrivateOrLocalHost(url.hostname)) {
    return { ok: false, reason: "private-host" };
  }
  if (loopback && !allowLocalHttp) {
    return { ok: false, reason: "private-host" };
  }
  return { ok: true, url };
}

function robotsPatternToRegex(pattern) {
  const anchoredEnd = pattern.endsWith("$");
  const body = anchoredEnd ? pattern.slice(0, -1) : pattern;
  const escaped = body.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
  return new RegExp("^" + escaped + (anchoredEnd ? "$" : ""));
}

function matchAgentGroup(groups, agent) {
  const target = agent.toLowerCase();
  let exact = null;
  let wildcard = null;
  for (const group of groups) {
    const names = group.agents.map((a) => a.toLowerCase());
    if (names.includes(target)) exact = group;
    else if (names.includes("*")) wildcard = group;
  }
  return exact || wildcard;
}

export function parseRobotsTxt(text, userAgents = ["*", "VisualTaxonomyPilot/1.0"]) {
  const groups = [];
  let current = null;
  let sawRule = false;

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim();
    if (!line) continue;
    const colon = line.indexOf(":");
    if (colon === -1) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const val = line.slice(colon + 1).trim();
    if (key === "user-agent") {
      if (!current || sawRule) {
        current = { agents: [], rules: [], crawlDelay: null, requestRate: null };
        groups.push(current);
        sawRule = false;
      }
      current.agents.push(val);
    } else if (current) {
      sawRule = true;
      if (key === "allow" && val) {
        current.rules.push({ allow: true, pattern: val });
      } else if (key === "disallow") {
        if (val) current.rules.push({ allow: false, pattern: val });
      } else if (key === "crawl-delay" && val) {
        const n = Number(val);
        current.crawlDelay = Number.isFinite(n) && n > 0 ? n : val;
      } else if (key === "request-rate" && val) {
        current.requestRate = val;
      }
    }
  }

  const contentSignalUseReference = /content-signal[^\n]*use\s*=\s*reference/i.test(text);
  let crawlDelay = null;
  let requestRate = null;
  for (const agent of userAgents) {
    const group = matchAgentGroup(groups, agent);
    if (!group) continue;
    if (group.crawlDelay != null && crawlDelay == null) crawlDelay = group.crawlDelay;
    if (group.requestRate != null && requestRate == null) requestRate = group.requestRate;
  }
  return { groups, crawlDelay, requestRate, contentSignalUseReference };
}

export function isPathAllowedByRobots(parsed, pathWithQuery, userAgents = ["*", "VisualTaxonomyPilot/1.0"]) {
  let crawlDelay = null;
  let requestRate = null;
  for (const agent of userAgents) {
    const group = matchAgentGroup(parsed.groups, agent);
    if (!group) continue;
    if (group.crawlDelay != null && crawlDelay == null) crawlDelay = group.crawlDelay;
    if (group.requestRate != null && requestRate == null) requestRate = group.requestRate;
    let bestLen = -1;
    let bestAllow = true;
    for (const rule of group.rules) {
      const re = robotsPatternToRegex(rule.pattern);
      if (!re.test(pathWithQuery)) continue;
      const len = rule.pattern.length;
      if (len > bestLen || (len === bestLen && rule.allow)) {
        bestLen = len;
        bestAllow = rule.allow;
      }
    }
    if (!bestAllow) {
      return {
        allowed: false,
        reason: "robots-disallow",
        crawlDelay,
        requestRate,
        contentSignalUseReference: parsed.contentSignalUseReference,
      };
    }
  }
  if (crawlDelay != null || requestRate != null) {
    return {
      allowed: false,
      reason: "robots-pacing",
      crawlDelay,
      requestRate,
      contentSignalUseReference: parsed.contentSignalUseReference,
    };
  }
  return {
    allowed: true,
    reason: null,
    crawlDelay: null,
    requestRate: null,
    contentSignalUseReference: parsed.contentSignalUseReference,
  };
}

function fetchRobotsRaw(robotsUrl, timeoutMs) {
  return new Promise((resolvePromise, rejectPromise) => {
    const parsed = new URL(robotsUrl);
    const transport = parsed.protocol === "https:" ? https : http;
    const req = transport.request(
      parsed,
      { method: "GET", headers: { "User-Agent": USER_AGENT } },
      (res) => {
        const chunks = [];
        let total = 0;
        let overflow = false;
        res.on("data", (chunk) => {
          total += chunk.length;
          if (total > MAX_ROBOTS_BYTES) {
            overflow = true;
            req.destroy();
            return;
          }
          chunks.push(chunk);
        });
        res.on("end", () => {
          if (overflow) return rejectPromise(new Error("robots-oversized"));
          resolvePromise({
            status: res.statusCode || 0,
            contentType: String(res.headers["content-type"] || ""),
            body: Buffer.concat(chunks).toString("utf8"),
          });
        });
        res.on("error", rejectPromise);
      },
    );
    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error("robots-timeout"));
    });
    req.on("error", rejectPromise);
    req.end();
  });
}

export async function checkRobots(rawUrl, options = {}) {
  const originCheck = validateOriginUrl(rawUrl, { allowLocalHttp: options.allowLocalHttp });
  if (!originCheck.ok) {
    return { ok: false, reason: originCheck.reason, signal: false };
  }
  const target = originCheck.url;
  const robotsUrl = `${target.protocol}//${target.host}/robots.txt`;
  let res;
  try {
    res = await fetchRobotsRaw(robotsUrl, options.timeoutMs || DEFAULT_ROBOTS_TIMEOUT_MS);
  } catch (err) {
    return {
      ok: false,
      reason: err.message === "robots-timeout" ? "robots-timeout" : `robots-error: ${err.message}`,
      signal: false,
    };
  }

  if (res.status >= 300 && res.status < 400) {
    return { ok: false, reason: `robots-redirect-${res.status}`, signal: false };
  }
  let rules = "";
  if (res.status === 404 || res.status === 410) {
    rules = "";
  } else if (res.status >= 200 && res.status < 300) {
    if (/text\/html/i.test(res.contentType) || /<html/i.test(res.body.slice(0, 2048))) {
      return { ok: false, reason: "robots-html", signal: false };
    }
    rules = res.body;
  } else {
    return { ok: false, reason: `robots-http-${res.status}`, signal: false };
  }

  const parsed = parseRobotsTxt(rules);
  const verdict = isPathAllowedByRobots(parsed, target.pathname + target.search);
  return {
    ok: verdict.allowed,
    reason: verdict.reason,
    signal: verdict.contentSignalUseReference,
    crawlDelay: verdict.crawlDelay,
    requestRate: verdict.requestRate,
  };
}

export function outputFilenameForKey(normalizedUrl) {
  const hash = createHash("sha256").update(normalizedUrl).digest("hex").slice(0, 18);
  return `raw-${hash}.png`;
}

export function loadSnapshot(snapshotPath) {
  const raw = readFileSync(snapshotPath);
  const snapshotSha256 = createHash("sha256").update(raw).digest("hex");
  const data = JSON.parse(raw.toString("utf8"));
  const version = data.version || "unversioned";
  const list = Array.isArray(data.candidates) ? data.candidates : Array.isArray(data) ? data : [];
  const items = [];
  for (const entry of list) {
    if (entry.reviewable === false) continue;
    const primarySource = Array.isArray(entry.sources) && entry.sources[0] ? entry.sources[0] : null;
    const record = primarySource?.record || entry;
    const url = primarySource?.url || record.url || entry.url;
    if (!url) continue;
    let normalizedUrl;
    try {
      normalizedUrl = normalizeDestinationUrl(entry.normalized_url || url);
    } catch {
      normalizedUrl = entry.normalized_url || url;
    }
    items.push({
      key: normalizedUrl,
      url,
      credit: record.title || entry.title || "",
      source: record.gallery_url || record.source_gallery || entry.source || "",
      sourceGallery: record.source_gallery || "",
      version,
    });
  }
  return { version, snapshotSha256, items };
}

export function loadLedger(logPath, outDir, maxRetries = DEFAULT_MAX_RETRIES) {
  let interruptedCleaned = 0;

  if (outDir && existsSync(outDir)) {
    for (const name of readdirSync(outDir)) {
      if (name.startsWith(".tmp-") && name.endsWith(".png")) {
        try {
          unlinkSync(join(outDir, name));
          interruptedCleaned++;
        } catch {
          // Ignore races with concurrent cleanup of stale temp files.
        }
      }
    }
  }

  const entries = [];
  if (logPath && existsSync(logPath)) {
    const content = readFileSync(logPath, "utf8");
    const rawLines = content.split("\n");
    const keptLines = [];
    let repaired = false;

    for (let i = 0; i < rawLines.length; i++) {
      const line = rawLines[i];
      if (!line.trim()) continue;
      try {
        entries.push(JSON.parse(line));
        keptLines.push(line);
      } catch {
        // Truncated/corrupt line from an interrupted write.
        interruptedCleaned++;
        repaired = true;
      }
    }

    if (repaired) {
      const tmpLog = join(dirname(logPath), `.tmp-log-${process.pid}-${randomBytes(4).toString("hex")}.jsonl`);
      writeFileSync(tmpLog, keptLines.length ? keptLines.join("\n") + "\n" : "", { mode: 0o600 });
      const fd = openSync(tmpLog, "r+");
      try {
        fsyncSync(fd);
      } finally {
        closeSync(fd);
      }
      renameSync(tmpLog, logPath);
    }
  }

  const attemptsByKey = new Map();
  const doneKeys = new Set();
  for (const row of entries) {
    if (!row || typeof row.key !== "string") continue;
    const list = attemptsByKey.get(row.key) || [];
    list.push(row);
    attemptsByKey.set(row.key, list);
  }
  for (const [key, list] of attemptsByKey.entries()) {
    const latest = list[list.length - 1];
    if (latest.status !== "retry" || list.length >= maxRetries) {
      doneKeys.add(key);
    }
  }

  return { entries, attemptsByKey, doneKeys, interruptedCleaned };
}

export function appendLedgerEntry(logPath, entry) {
  mkdirSync(dirname(logPath), { recursive: true, mode: 0o700 });
  const line = JSON.stringify(entry) + "\n";
  appendFileSync(logPath, line, { mode: 0o600 });
}

function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

export function decodePngPixels(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 33 || !buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new Error("invalid-png-signature");
  }
  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  let palette = null;
  const idatChunks = [];

  while (offset + 8 <= buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString("ascii", offset + 4, offset + 8);
    const start = offset + 8;
    const end = start + length;
    if (end + 4 > buffer.length) throw new Error("truncated-png-chunk");
    const chunk = buffer.subarray(start, end);
    if (type === "IHDR") {
      width = chunk.readUInt32BE(0);
      height = chunk.readUInt32BE(4);
      bitDepth = chunk[8];
      colorType = chunk[9];
      interlace = chunk[12];
    } else if (type === "PLTE") {
      palette = chunk;
    } else if (type === "IDAT") {
      idatChunks.push(chunk);
    } else if (type === "IEND") {
      break;
    }
    offset = end + 4;
  }

  if (!width || !height || bitDepth !== 8 || interlace !== 0) {
    throw new Error("unsupported-png-encoding");
  }
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[colorType];
  if (!channels) throw new Error("unsupported-png-color-type");

  const inflated = inflateSync(Buffer.concat(idatChunks));
  const rowBytes = width * channels;
  const stride = rowBytes + 1;
  if (inflated.length < stride * height) throw new Error("truncated-png-data");

  const raw = Buffer.alloc(rowBytes * height);
  for (let y = 0; y < height; y++) {
    const filter = inflated[y * stride];
    const srcOff = y * stride + 1;
    const dstOff = y * rowBytes;
    for (let x = 0; x < rowBytes; x++) {
      const val = inflated[srcOff + x];
      const left = x >= channels ? raw[dstOff + x - channels] : 0;
      const up = y > 0 ? raw[dstOff - rowBytes + x] : 0;
      const upLeft = y > 0 && x >= channels ? raw[dstOff - rowBytes + x - channels] : 0;
      let decoded = val;
      if (filter === 1) decoded = (val + left) & 255;
      else if (filter === 2) decoded = (val + up) & 255;
      else if (filter === 3) decoded = (val + ((left + up) >> 1)) & 255;
      else if (filter === 4) decoded = (val + paethPredictor(left, up, upLeft)) & 255;
      else if (filter !== 0) throw new Error("unsupported-png-filter");
      raw[dstOff + x] = decoded;
    }
  }

  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const out = i * 4;
    if (colorType === 6) {
      const s = i * 4;
      rgba[out] = raw[s];
      rgba[out + 1] = raw[s + 1];
      rgba[out + 2] = raw[s + 2];
      rgba[out + 3] = raw[s + 3];
    } else if (colorType === 2) {
      const s = i * 3;
      rgba[out] = raw[s];
      rgba[out + 1] = raw[s + 1];
      rgba[out + 2] = raw[s + 2];
      rgba[out + 3] = 255;
    } else if (colorType === 0) {
      const g = raw[i];
      rgba[out] = g;
      rgba[out + 1] = g;
      rgba[out + 2] = g;
      rgba[out + 3] = 255;
    } else if (colorType === 4) {
      const s = i * 2;
      rgba[out] = raw[s];
      rgba[out + 1] = raw[s];
      rgba[out + 2] = raw[s];
      rgba[out + 3] = raw[s + 1];
    } else if (colorType === 3) {
      const idx = raw[i] * 3;
      rgba[out] = palette ? palette[idx] : 0;
      rgba[out + 1] = palette ? palette[idx + 1] : 0;
      rgba[out + 2] = palette ? palette[idx + 2] : 0;
      rgba[out + 3] = 255;
    }
  }
  return { width, height, rgba };
}

export function measureFrame({ width, height, rgba }) {
  const total = width * height;
  const hist = new Uint32Array(256);
  const lumas = new Uint8Array(total);
  const bgBuckets = new Map();

  for (let i = 0; i < total; i++) {
    const o = i * 4;
    const r = rgba[o];
    const g = rgba[o + 1];
    const b = rgba[o + 2];
    const l = Math.round(0.213 * r + 0.715 * g + 0.072 * b);
    lumas[i] = l;
    hist[l]++;
  }

  // Estimate background color from outer border pixels (robust for sparse designs).
  const stepX = Math.max(1, Math.floor(width / 32));
  const stepY = Math.max(1, Math.floor(height / 32));
  const sampleBorder = (x, y) => {
    const o = (y * width + x) * 4;
    const key = `${rgba[o] >> 3},${rgba[o + 1] >> 3},${rgba[o + 2] >> 3}`;
    const prev = bgBuckets.get(key);
    if (prev) prev.count++;
    else bgBuckets.set(key, { count: 1, r: rgba[o], g: rgba[o + 1], b: rgba[o + 2] });
  };
  for (let x = 0; x < width; x += stepX) {
    sampleBorder(x, 0);
    sampleBorder(x, height - 1);
  }
  for (let y = 0; y < height; y += stepY) {
    sampleBorder(0, y);
    sampleBorder(width - 1, y);
  }
  let bg = { count: 0, r: 255, g: 255, b: 255 };
  for (const cand of bgBuckets.values()) {
    if (cand.count > bg.count) bg = cand;
  }

  let entropy = 0;
  let uniqueBuckets = 0;
  for (let b = 0; b < 256; b++) {
    if (!hist[b]) continue;
    uniqueBuckets++;
    const p = hist[b] / total;
    entropy -= p * Math.log2(p);
  }

  let nonBg = 0;
  let edges = 0;
  let edgeComparisons = 0;
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const idx = row + x;
      const o = idx * 4;
      if (
        Math.abs(rgba[o] - bg.r) > 16 ||
        Math.abs(rgba[o + 1] - bg.g) > 16 ||
        Math.abs(rgba[o + 2] - bg.b) > 16
      ) {
        nonBg++;
      }
      if (x + 1 < width) {
        edgeComparisons++;
        if (Math.abs(lumas[idx] - lumas[idx + 1]) > 24) edges++;
      }
      if (y + 1 < height) {
        edgeComparisons++;
        if (Math.abs(lumas[idx] - lumas[idx + width]) > 24) edges++;
      }
    }
  }

  return {
    entropy: Number(entropy.toFixed(4)),
    edgeRatio: Number((edgeComparisons ? edges / edgeComparisons : 0).toFixed(6)),
    nonBgRatio: Number((nonBg / total).toFixed(6)),
    uniqueBuckets,
  };
}

export function classifyFrame(metrics, domTextLength = 0) {
  if (metrics.entropy < 0.08 && metrics.edgeRatio < 0.0015 && metrics.nonBgRatio < 0.003) {
    return { status: "blank", frame_density: "blank" };
  }
  if (
    (metrics.entropy < 0.55 || metrics.nonBgRatio < 0.08) &&
    (metrics.edgeRatio >= 0.0015 || domTextLength >= 20)
  ) {
    return { status: "captured", frame_density: "sparse" };
  }
  return { status: "captured", frame_density: "normal" };
}

export function writePngAtomically(outDir, filename, buffer, expectedWidth, expectedHeight) {
  if (!/^[a-z0-9][a-z0-9_-]*\.png$/.test(filename)) {
    throw new Error("invalid-output-filename");
  }
  const pixels = decodePngPixels(buffer);
  if (expectedWidth && pixels.width !== expectedWidth) throw new Error("unexpected-width");
  if (expectedHeight && pixels.height !== expectedHeight) throw new Error("unexpected-height");

  mkdirSync(outDir, { recursive: true, mode: 0o700 });
  const destination = join(outDir, filename);
  const tmpName = `.tmp-${process.pid}-${randomBytes(6).toString("hex")}.png`;
  const tmpPath = join(outDir, tmpName);
  try {
    const fd = openSync(tmpPath, "w", 0o600);
    try {
      writeFileSync(fd, buffer);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(tmpPath, destination);
    try {
      const dirFd = openSync(outDir, "r");
      try {
        fsyncSync(dirFd);
      } finally {
        closeSync(dirFd);
      }
    } catch {
      // Directory fsync is unsupported on some virtual filesystems.
    }
  } catch (err) {
    try {
      if (existsSync(tmpPath)) unlinkSync(tmpPath);
    } catch {
      // Best-effort cleanup of failed stage.
    }
    throw err;
  }

  const sha256 = createHash("sha256").update(buffer).digest("hex");
  return { path: destination, sha256, pixels };
}

export function detectGateOrTerms(info) {
  const combined = `${info?.title || ""} ${info?.body || ""}`;
  if (GATE_PATTERN.test(combined)) {
    return { blocked: true, reason: "gate-or-prohibition" };
  }
  const links = Array.isArray(info?.links) ? info.links : [];
  if (links.some((pair) => RESTRICTIVE_LINK_PATTERN.test(pair.join(" ")))) {
    return { blocked: true, reason: "restrictive-link" };
  }
  return { blocked: false, hasLegalLink: links.some((pair) => LEGAL_LINK_PATTERN.test(pair.join(" "))) };
}

export function findChromeBinary() {
  return CHROME_CANDIDATES.find((candidate) => existsSync(candidate)) || null;
}

function waitForDevToolsWsUrl(proc, timeoutMs = 10000) {
  return new Promise((resolvePromise, rejectPromise) => {
    let stderr = "";
    const timer = setTimeout(() => {
      rejectPromise(new Error(`chrome-launch-timeout: ${stderr.slice(-200)}`));
    }, timeoutMs);
    const onData = (chunk) => {
      stderr += chunk.toString("utf8");
      const match = stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (match) {
        clearTimeout(timer);
        proc.stderr.off("data", onData);
        resolvePromise(match[1]);
      }
    };
    proc.stderr.on("data", onData);
    proc.once("exit", (code) => {
      clearTimeout(timer);
      rejectPromise(new Error(`chrome-exited-${code}`));
    });
  });
}

export async function launchChromeCdp(options = {}) {
  const chromeBinary = options.chromeBinary || findChromeBinary();
  if (!chromeBinary) throw new Error("chrome-binary-not-found");

  const profileDir = join(tmpdir(), `vt-capture-chrome-${process.pid}-${randomBytes(6).toString("hex")}`);
  mkdirSync(profileDir, { recursive: true, mode: 0o700 });

  const proc = spawn(
    chromeBinary,
    [
      "--headless=new",
      "--disable-gpu",
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-background-networking",
      "--disable-extensions",
      "--disable-sync",
      "--metrics-recording-only",
      "--remote-debugging-port=0",
      `--user-data-dir=${profileDir}`,
      "about:blank",
    ],
    { stdio: ["ignore", "ignore", "pipe"] },
  );

  let ws;
  try {
    const wsUrl = await waitForDevToolsWsUrl(proc);
    ws = new WebSocket(wsUrl);
    await new Promise((resolvePromise, rejectPromise) => {
      ws.addEventListener("open", resolvePromise, { once: true });
      ws.addEventListener("error", () => rejectPromise(new Error("cdp-ws-error")), { once: true });
    });
  } catch (err) {
    proc.kill("SIGKILL");
    rmSync(profileDir, { recursive: true, force: true });
    throw err;
  }

  let nextId = 1;
  const pending = new Map();
  const listeners = new Set();

  ws.addEventListener("message", (event) => {
    const msg = JSON.parse(String(event.data));
    if (msg.id && pending.has(msg.id)) {
      const { resolve: res, reject: rej } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) rej(new Error(msg.error.message || JSON.stringify(msg.error)));
      else res(msg.result);
      return;
    }
    for (const listener of listeners) listener(msg);
  });

  ws.addEventListener("close", () => {
    for (const { reject: rej } of pending.values()) rej(new Error("cdp-closed"));
    pending.clear();
  });

  const send = (method, params = {}, sessionId = undefined) =>
    new Promise((resolvePromise, rejectPromise) => {
      const id = nextId++;
      const payload = sessionId ? { id, method, params, sessionId } : { id, method, params };
      pending.set(id, { resolve: resolvePromise, reject: rejectPromise });
      ws.send(JSON.stringify(payload));
    });

  const onEvent = (fn) => {
    listeners.add(fn);
    return () => listeners.delete(fn);
  };

  const close = async () => {
    try {
      ws.close();
    } catch {
      // Already closed.
    }
    if (!proc.killed) {
      proc.kill("SIGTERM");
      await new Promise((resolvePromise) => {
        const t = setTimeout(() => {
          proc.kill("SIGKILL");
          resolvePromise();
        }, 2000);
        proc.once("exit", () => {
          clearTimeout(t);
          resolvePromise();
        });
      });
    }
    rmSync(profileDir, { recursive: true, force: true });
  };

  return { send, onEvent, close };
}

function delay(ms) {
  return new Promise((resolvePromise) => setTimeout(resolvePromise, ms));
}

export async function captureWithIsolatedContext(cdp, rawUrl, options = {}) {
  const width = options.width || DEFAULT_WIDTH;
  const height = options.height || DEFAULT_HEIGHT;
  const navTimeoutMs = options.navTimeoutMs || DEFAULT_NAV_TIMEOUT_MS;
  const captureTimeoutMs = options.captureTimeoutMs || DEFAULT_CAPTURE_TIMEOUT_MS;
  const settleMs = options.settleMs ?? DEFAULT_SETTLE_MS;
  const allowLocalHttp = Boolean(options.allowLocalHttp);
  const targetUrl = new URL(rawUrl);

  const { browserContextId } = await cdp.send("Target.createBrowserContext", { disposeOnDetach: true });
  let unsubscribe = null;
  let deadlineTimer = null;

  const work = (async () => {
    const { targetId } = await cdp.send("Target.createTarget", {
      url: "about:blank",
      browserContextId,
    });
    const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });

    let mainStatus = null;
    let mainError = null;
    let loadResolve = null;
    const loadPromise = new Promise((resolvePromise) => {
      loadResolve = resolvePromise;
    });

    unsubscribe = cdp.onEvent((msg) => {
      if (msg.sessionId !== sessionId) return;
      if (msg.method === "Fetch.requestPaused") {
        const { requestId, request, resourceType } = msg.params;
        let blocked = false;
        try {
          const dest = new URL(request.url);
          const allowedScheme =
            dest.protocol === "https:" ||
            dest.protocol === "data:" ||
            dest.protocol === "blob:" ||
            (allowLocalHttp && dest.protocol === "http:" && isLoopbackHost(dest.hostname));
          const badType = resourceType === "Media" || resourceType === "WebSocket";
          const crossOriginDoc =
            resourceType === "Document" && dest.origin !== targetUrl.origin && request.url !== "about:blank";
          blocked = !allowedScheme || badType || crossOriginDoc;
        } catch {
          blocked = true;
        }
        const cmd = blocked ? "Fetch.failRequest" : "Fetch.continueRequest";
        const args = blocked ? { requestId, errorReason: "BlockedByClient" } : { requestId };
        cdp.send(cmd, args, sessionId).catch(() => {});
      } else if (msg.method === "Network.responseReceived" && msg.params.type === "Document") {
        if (msg.params.response?.url && mainStatus === null) {
          mainStatus = msg.params.response.status;
        }
      } else if (msg.method === "Network.loadingFailed" && msg.params.type === "Document") {
        mainError = msg.params.errorText || "document-load-failed";
        loadResolve();
      } else if (msg.method === "Page.loadEventFired" || msg.method === "Page.domContentEventFired") {
        loadResolve();
      }
    });

    await cdp.send("Page.enable", {}, sessionId);
    await cdp.send("Network.enable", {}, sessionId);
    await cdp.send("Fetch.enable", { patterns: [{ urlPattern: "*" }] }, sessionId);
    await cdp.send(
      "Emulation.setDeviceMetricsOverride",
      { width, height, deviceScaleFactor: 1, mobile: false },
      sessionId,
    );
    await cdp.send("Emulation.setUserAgentOverride", { userAgent: USER_AGENT }, sessionId);

    const nav = await cdp.send("Page.navigate", { url: targetUrl.href }, sessionId);
    if (nav.errorText) {
      throw new Error(nav.errorText);
    }

    await Promise.race([loadPromise, delay(navTimeoutMs)]);
    if (mainError) throw new Error(mainError);
    if (mainStatus !== null && mainStatus >= 400) throw new Error(`HTTP ${mainStatus}`);

    if (settleMs > 0) await delay(settleMs);

    const evalRes = await cdp.send(
      "Runtime.evaluate",
      {
        returnByValue: true,
        expression: `(() => ({
          href: location.href,
          title: document.title || "",
          body: (document.body?.innerText || "").slice(0, 30000),
          textLength: (document.body?.innerText || "").trim().length,
          links: Array.from(document.links || [], a => [a.innerText || "", a.href || ""])
            .filter(p => /terms|legal|copyright|usage rights|no[\\s_-]*screenshot|reproduction/i.test(p.join(" ")))
            .slice(0, 20),
        }))()`,
      },
      sessionId,
    );
    const info = evalRes.result?.value || {};
    if (info.href && normalizeDestinationUrl(info.href) !== normalizeDestinationUrl(targetUrl.href)) {
      const actual = new URL(info.href);
      if (actual.origin !== targetUrl.origin) {
        throw new Error("cross-origin-redirect");
      }
    }

    const gate = detectGateOrTerms(info);
    if (gate.blocked) {
      return { deferred: true, reason: gate.reason, title: info.title || "" };
    }

    const shot = await cdp.send(
      "Page.captureScreenshot",
      { format: "png", captureBeyondViewport: false },
      sessionId,
    );
    const pngBuffer = Buffer.from(shot.data, "base64");
    return {
      deferred: false,
      pngBuffer,
      title: info.title || "",
      domTextLength: info.textLength || 0,
      hasLegalLink: Boolean(gate.hasLegalLink),
    };
  })();

  const timeoutPromise = new Promise((_, rejectPromise) => {
    deadlineTimer = setTimeout(() => rejectPromise(new Error("capture-timeout")), captureTimeoutMs);
  });

  try {
    return await Promise.race([work, timeoutPromise]);
  } finally {
    clearTimeout(deadlineTimer);
    if (unsubscribe) unsubscribe();
    await cdp.send("Target.disposeBrowserContext", { browserContextId }).catch(() => {});
  }
}

export async function runCaptureBatch(options) {
  const startedAt = Date.now();
  const repoRoot = options.repoRoot || REPO_ROOT;
  const allowLocalHttp = Boolean(options.allowLocalHttp);
  const outDir = allowLocalHttp && options.allowTempInTest
    ? resolve(options.outDir)
    : assertOutsideRepo(options.outDir, repoRoot);
  const logPath = allowLocalHttp && options.allowTempInTest
    ? resolve(options.logPath)
    : assertOutsideRepo(options.logPath, repoRoot);

  mkdirSync(outDir, { recursive: true, mode: 0o700 });

  const width = options.width || DEFAULT_WIDTH;
  const height = options.height || DEFAULT_HEIGHT;
  const hostDelayMs = options.hostDelayMs ?? DEFAULT_HOST_DELAY_MS;
  const maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES;
  const offset = options.offset ?? 0;
  const limit = options.limit ?? 25;
  const onePerHost = Boolean(options.onePerHost);

  const snapshot = loadSnapshot(options.snapshotPath);
  const ledger = loadLedger(logPath, outDir, maxRetries);
  const slice = snapshot.items.slice(offset, offset + limit);

  const seenHosts = new Set();
  for (const row of ledger.entries) {
    if (onePerHost && row.status !== "retry") {
      try {
        seenHosts.add(new URL(row.url).hostname.replace(/^www\./, ""));
      } catch {
        // Ignore unparseable legacy rows.
      }
    }
  }
  const lastHostRequestAt = new Map();

  const metrics = {
    elapsed_ms: 0,
    snapshot_version: snapshot.version,
    snapshot_sha256: snapshot.snapshotSha256,
    batch_size: slice.length,
    skipped_prior: 0,
    attempted: 0,
    written_files: 0,
    usable_frames: 0,
    sparse_frames: 0,
    blank_frames: 0,
    retried: 0,
    deferred: 0,
    deferred_by_reason: {},
    robots_checked: 0,
    interrupted_cleaned: ledger.interruptedCleaned,
  };

  const bumpDeferred = (reason) => {
    const key = String(reason || "unknown").split(":")[0].slice(0, 60);
    metrics.deferred_by_reason[key] = (metrics.deferred_by_reason[key] || 0) + 1;
  };

  const queue = [];
  for (const item of slice) {
    if (ledger.doneKeys.has(item.key)) {
      metrics.skipped_prior++;
      continue;
    }
    const filename = outputFilenameForKey(item.key);
    if (!ledger.attemptsByKey.has(item.key) && existsSync(join(outDir, filename))) {
      // Recover crash between atomic PNG rename and ledger append without overwriting.
      appendLedgerEntry(logPath, {
        key: item.key,
        url: item.url,
        credit: item.credit,
        source: item.source,
        version: snapshot.version,
        snapshot_sha256: snapshot.snapshotSha256,
        file: filename,
        status: "captured",
        recovered: true,
        at: new Date().toISOString(),
      });
      metrics.skipped_prior++;
      continue;
    }
    queue.push(item);
  }

  let cdp = options.cdp || null;
  let ownsCdp = false;
  try {
    for (const item of queue) {
      const priorAttempts = (ledger.attemptsByKey.get(item.key) || []).length;
      if (priorAttempts > 0) metrics.retried++;
      metrics.attempted++;

      const entry = {
        key: item.key,
        url: item.url,
        credit: item.credit,
        source: item.source,
        version: snapshot.version,
        snapshot_sha256: snapshot.snapshotSha256,
        attempt: priorAttempts + 1,
        at: new Date().toISOString(),
      };
      const itemStart = Date.now();

      try {
        const originCheck = validateOriginUrl(item.url, { allowLocalHttp });
        if (!originCheck.ok) {
          entry.status = "deferred";
          entry.reason = originCheck.reason;
          metrics.deferred++;
          bumpDeferred(entry.reason);
          continue;
        }
        const host = originCheck.url.hostname.replace(/^www\./, "");
        if (onePerHost && seenHosts.has(host)) {
          entry.status = "deferred";
          entry.reason = "repeat-host-deferred";
          metrics.deferred++;
          bumpDeferred(entry.reason);
          continue;
        }

        const lastAt = lastHostRequestAt.get(host) || 0;
        const waitMs = hostDelayMs - (Date.now() - lastAt);
        if (waitMs > 0) await delay(waitMs);
        lastHostRequestAt.set(host, Date.now());

        const robots = await checkRobots(item.url, {
          allowLocalHttp,
          timeoutMs: options.robotsTimeoutMs,
        });
        metrics.robots_checked++;
        entry.robots = { ok: robots.ok, reason: robots.reason, signal: robots.signal };
        if (!robots.ok) {
          entry.status = "deferred";
          entry.reason = robots.reason;
          metrics.deferred++;
          bumpDeferred(entry.reason);
          if (onePerHost) seenHosts.add(host);
          continue;
        }

        if (!cdp) {
          cdp = await launchChromeCdp({ chromeBinary: options.chromeBinary });
          ownsCdp = true;
        }

        const captured = await captureWithIsolatedContext(cdp, item.url, {
          width,
          height,
          navTimeoutMs: options.navTimeoutMs,
          captureTimeoutMs: options.captureTimeoutMs,
          settleMs: options.settleMs,
          allowLocalHttp,
        });

        if (captured.deferred) {
          entry.status = "deferred";
          entry.reason = captured.reason;
          entry.title = captured.title;
          metrics.deferred++;
          bumpDeferred(entry.reason);
          if (onePerHost) seenHosts.add(host);
          continue;
        }

        const filename = outputFilenameForKey(item.key);
        const written = writePngAtomically(outDir, filename, captured.pngBuffer, width, height);
        const frameMetrics = measureFrame(written.pixels);
        const verdict = classifyFrame(frameMetrics, captured.domTextLength);

        entry.file = filename;
        entry.sha256 = written.sha256;
        entry.title = captured.title;
        entry.has_legal_link = captured.hasLegalLink;
        entry.metrics = frameMetrics;
        entry.frame_density = verdict.frame_density;
        metrics.written_files++;

        if (verdict.status === "blank") {
          entry.reason = "blank-frame";
          metrics.blank_frames++;
          if (entry.attempt < maxRetries) {
            entry.status = "retry";
          } else {
            entry.status = "check-blank";
            metrics.deferred++;
            bumpDeferred("blank-frame");
          }
        } else {
          entry.status = "captured";
          metrics.usable_frames++;
          if (verdict.frame_density === "sparse") metrics.sparse_frames++;
        }
        if (onePerHost) seenHosts.add(host);
      } catch (err) {
        const reason = String(err?.message || err).split("\n")[0].slice(0, 180);
        entry.reason = reason;
        const canRetry = RETRYABLE_REASON_PATTERN.test(reason) && entry.attempt < maxRetries;
        entry.status = canRetry ? "retry" : "deferred";
        if (!canRetry) {
          metrics.deferred++;
          bumpDeferred(reason);
        }
      } finally {
        entry.seconds = Number(((Date.now() - itemStart) / 1000).toFixed(3));
        appendLedgerEntry(logPath, entry);
      }
    }
  } finally {
    if (ownsCdp && cdp) await cdp.close();
  }

  metrics.elapsed_ms = Date.now() - startedAt;
  return metrics;
}

function parseArgs(argv) {
  const opts = {
    offset: 0,
    limit: 25,
    maxRetries: DEFAULT_MAX_RETRIES,
    hostDelayMs: DEFAULT_HOST_DELAY_MS,
    width: DEFAULT_WIDTH,
    height: DEFAULT_HEIGHT,
    onePerHost: false,
    allowLocalHttp: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--snapshot") opts.snapshotPath = argv[++i];
    else if (arg === "--out-dir") opts.outDir = argv[++i];
    else if (arg === "--log") opts.logPath = argv[++i];
    else if (arg === "--offset") opts.offset = Number(argv[++i]);
    else if (arg === "--limit") opts.limit = Number(argv[++i]);
    else if (arg === "--max-retries") opts.maxRetries = Number(argv[++i]);
    else if (arg === "--host-delay-ms") opts.hostDelayMs = Number(argv[++i]);
    else if (arg === "--width") opts.width = Number(argv[++i]);
    else if (arg === "--height") opts.height = Number(argv[++i]);
    else if (arg === "--settle-ms") opts.settleMs = Number(argv[++i]);
    else if (arg === "--nav-timeout-ms") opts.navTimeoutMs = Number(argv[++i]);
    else if (arg === "--capture-timeout-ms") opts.captureTimeoutMs = Number(argv[++i]);
    else if (arg === "--one-per-host") opts.onePerHost = true;
    else if (arg === "--allow-local-http") opts.allowLocalHttp = true;
    else throw new Error(`Unknown argument: ${arg}`);
  }
  if (!opts.snapshotPath || !opts.outDir || !opts.logPath) {
    throw new Error("Required: --snapshot <file> --out-dir <dir> --log <file.jsonl>");
  }
  return opts;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  runCaptureBatch(parseArgs(process.argv.slice(2)))
    .then((summary) => {
      // Public stdout reports aggregate metrics only.
      console.log(JSON.stringify(summary, null, 2));
    })
    .catch((err) => {
      console.error(err.message || err);
      process.exitCode = 1;
    });
}
