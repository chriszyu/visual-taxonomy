#!/usr/bin/env python3
"""Collect outbound live-site URLs from audited curated design galleries (Issue #37).

Stdlib only. Collects destination creator URLs and public text metadata ONLY —
never downloads or hotlinks gallery-hosted thumbnails. Enforces robots.txt,
detects bot/challenge gates without bypassing them, strips tracking parameters,
and deduplicates against entries/*/index.md and data/ux-resources.json.

Audited Phase 1 galleries:
  - minimal:     https://minimal.gallery/      (robots.txt Allow /, RSS + WP sitemap)
  - deadsimple:  https://deadsimplesites.com/  (robots.txt Allow /, Content-Signal: use=reference)
  - hoverstates: https://www.hoverstat.es/     (no robots.txt, RSS /rss.xml + HTML index)
  - siteinspire: https://www.siteinspire.com/  (audit only: returned HTTP 429 during pilot)

Usage:
  python3 scripts/collect_gallery_urls.py --audit
  python3 scripts/collect_gallery_urls.py --source all --limit 28 --out candidates.json
  python3 scripts/collect_gallery_urls.py --source minimal --format csv --limit 10
"""

from __future__ import annotations

import argparse
import csv
import html as html_lib
import io
import json
import re
import sys
import time
import urllib.error
import urllib.request
import urllib.robotparser
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterable
from urllib.parse import parse_qsl, urlencode, urljoin, urlparse, urlunparse

ROOT = Path(__file__).resolve().parent.parent
ENTRIES_DIR = ROOT / "entries"
ARCHIVE_PATH = ROOT / "data" / "ux-resources.json"

USER_AGENT = "VisualTaxonomyPilot/1.0 (+https://github.com/chriszyu/visual-taxonomy/issues/37)"
FETCH_TIMEOUT = 15
MAX_BYTES = 1_500_000

TRACKING_PARAMS = frozenset({
    "ref", "ref_src", "ref_url", "source", "fbclid", "gclid", "mc_cid", "mc_eid",
})
SKIP_HOSTS = frozenset({
    "instagram.com", "www.instagram.com", "twitter.com", "x.com", "bsky.app",
    "threads.net", "linkedin.com", "facebook.com", "youtube.com", "youtu.be",
    "vimeo.com", "tiktok.com", "github.com", "fonts.googleapis.com",
    "fonts.gstatic.com", "rocketcdn.me", "buymeacoffee.com", "ko-fi.com",
})
CHALLENGE_PATTERNS = (
    "just a moment",
    "attention required",
    "checking your browser",
    "verify you are human",
    "enable javascript and cookies to continue",
    "cf-browser-verification",
    "captcha",
    "ddos-guard",
)

GALLERIES = {
    "minimal": {
        "name": "Minimal Gallery",
        "home": "https://minimal.gallery/",
        "feed": "https://minimal.gallery/feed/",
        "sitemap": "https://minimal.gallery/sitemap.xml",
        "status": "open",
        "notes": "robots.txt Allow / (except /wp-admin/); RSS + WP sitemap",
    },
    "deadsimple": {
        "name": "Dead Simple Sites",
        "home": "https://deadsimplesites.com/",
        "feed": "",
        "sitemap": "https://deadsimplesites.com/sitemap.xml",
        "status": "open",
        "notes": "robots.txt Allow / (Content-Signal: search=yes,ai-train=no,use=reference)",
    },
    "hoverstates": {
        "name": "Hoverstat.es",
        "home": "https://www.hoverstat.es/",
        "feed": "https://www.hoverstat.es/rss.xml",
        "sitemap": "",
        "status": "open",
        "notes": "robots.txt 404 (no restrictions); RSS /rss.xml + HTML index",
    },
    "siteinspire": {
        "name": "Siteinspire",
        "home": "https://www.siteinspire.com/",
        "feed": "",
        "sitemap": "",
        "status": "rate-limited",
        "notes": "robots.txt Allow / & /mcp (blocks /api/, /account/, AI trainers); HTTP 429 on HTML/feeds",
    },
}

FIELDS = ("url", "title", "source_gallery", "gallery_url", "gallery_tags", "notes", "discovered_date")


def is_bot_gate(text: str) -> bool:
    hay = text[:5000].lower()
    return any(p in hay for p in CHALLENGE_PATTERNS)


def clean_url(url: str) -> str:
    """Drop tracking query parameters and URL fragments while keeping real path/query."""
    parsed = urlparse(url.strip())
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        return ""
    kept_q = [
        (k, v)
        for k, v in parse_qsl(parsed.query, keep_blank_values=False)
        if k.lower() not in TRACKING_PARAMS and not k.lower().startswith("utm_")
    ]
    cleaned = parsed._replace(query=urlencode(kept_q), fragment="")
    return urlunparse(cleaned)


def normalize_url(url: str) -> str:
    """Canonical dedupe key matching scripts/sync_entries.py."""
    cleaned = clean_url(url)
    if not cleaned:
        return ""
    parsed = urlparse(cleaned)
    host = parsed.netloc.lower()
    if host.startswith("www."):
        host = host[4:]
    path = parsed.path.rstrip("/")
    return f"{host}{path}"


def is_creator_host(url: str, gallery_host: str) -> bool:
    host = urlparse(url).netloc.lower()
    if host.startswith("www."):
        host = host[4:]
    gh = gallery_host.lower()
    if gh.startswith("www."):
        gh = gh[4:]
    if not host or host == gh or host.endswith("." + gh):
        return False
    if any(host == s or host.endswith("." + s) for s in SKIP_HOSTS):
        return False
    # Skip static asset URLs (stylesheets, fonts, images, scripts).
    path = urlparse(url).path.lower()
    if path.endswith((".css", ".js", ".woff", ".woff2", ".png", ".jpg", ".jpeg", ".webp", ".svg", ".ico", ".xml", ".json", ".webmanifest")):
        return False
    return True


def strip_tags(raw: str) -> str:
    return re.sub(r"\s+", " ", html_lib.unescape(re.sub(r"<[^>]+>", " ", raw))).strip()


def load_existing_keys(entries_dir: Path = ENTRIES_DIR, archive_path: Path = ARCHIVE_PATH) -> set[str]:
    keys: set[str] = set()
    if entries_dir.is_dir():
        for md in entries_dir.glob("*/index.md"):
            text = md.read_text(encoding="utf-8", errors="replace")
            m = re.match(r"^---\s*\n(.*?)\n---", text, re.DOTALL)
            if not m:
                continue
            for line in m.group(1).splitlines():
                if ":" in line:
                    k, v = line.split(":", 1)
                    if k.strip() in ("source", "source_post"):
                        val = v.strip().strip('"').strip("'")
                        nk = normalize_url(val)
                        if nk:
                            keys.add(nk)
    if archive_path.is_file():
        try:
            data = json.loads(archive_path.read_text(encoding="utf-8"))
            items = data if isinstance(data, list) else data.get("resources", data.get("items", []))
            for item in items:
                if isinstance(item, dict):
                    for field in ("url", "source", "source_post"):
                        nk = normalize_url(str(item.get(field) or ""))
                        if nk:
                            keys.add(nk)
        except Exception:
            pass
    return keys


def fetch_text(url: str, max_bytes: int = MAX_BYTES) -> tuple[int, str, str]:
    """Fetch URL with honest User-Agent. Returns (status, content_type, text)."""
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "*/*"})
    try:
        with urllib.request.urlopen(req, timeout=FETCH_TIMEOUT) as resp:
            raw = resp.read(max_bytes)
            return resp.status, resp.headers.get_content_type(), raw.decode("utf-8", errors="replace")
    except urllib.error.HTTPError as exc:
        return exc.code, "", ""
    except (TimeoutError, urllib.error.URLError):
        return 0, "", ""


def build_robot_parser(home_url: str, robots_text: str | None) -> urllib.robotparser.RobotFileParser:
    rp = urllib.robotparser.RobotFileParser()
    rp.set_url(urljoin(home_url, "/robots.txt"))
    if robots_text is None:
        rp.allow_all = True
    else:
        rp.parse(robots_text.splitlines())
    return rp


def parse_minimal_html(html_text: str, today: str = "") -> list[dict]:
    """Extract outbound `?ref=minimal.gallery` links from Minimal Gallery index HTML."""
    out: list[dict] = []
    seen: set[str] = set()
    anchor_re = re.compile(r'<a\s+[^>]*href="([^"]*ref=minimal\.gallery[^"]*)"[^>]*>(.*?)</a>', re.I | re.S)
    for raw_href, inner in anchor_re.findall(html_text):
        url = clean_url(html_lib.unescape(raw_href))
        if not url or not is_creator_host(url, "minimal.gallery"):
            continue
        nk = normalize_url(url)
        if nk in seen:
            continue
        seen.add(nk)
        title = strip_tags(inner)
        if not title:
            alt_m = re.search(r'alt="([^"]+)"', inner, re.I)
            title = html_lib.unescape(alt_m.group(1)).strip() if alt_m else urlparse(url).netloc
        out.append({
            "url": url,
            "title": title,
            "source_gallery": "minimal",
            "gallery_url": "https://minimal.gallery/",
            "gallery_tags": ["minimal"],
            "notes": "",
            "discovered_date": today,
        })
    return out


def parse_deadsimple_html(html_text: str, today: str = "") -> list[dict]:
    """Extract outbound `?ref=deadsimplesites` cards from Dead Simple Sites index HTML."""
    out: list[dict] = []
    seen: set[str] = set()
    anchor_re = re.compile(r'<a\s+[^>]*href="([^"]*ref=deadsimplesites[^"]*)"[^>]*>(.*?)</a>', re.I | re.S)
    for raw_href, inner in anchor_re.findall(html_text):
        url = clean_url(html_lib.unescape(raw_href))
        if not url or not is_creator_host(url, "deadsimplesites.com"):
            continue
        nk = normalize_url(url)
        if nk in seen:
            continue
        seen.add(nk)
        title = ""
        alt_m = re.search(r'alt="Screenshot of ([^"]+)"', inner, re.I)
        if alt_m:
            title = html_lib.unescape(alt_m.group(1)).strip()
        if not title:
            title = strip_tags(inner) or urlparse(url).netloc
        out.append({
            "url": url,
            "title": title,
            "source_gallery": "deadsimple",
            "gallery_url": "https://deadsimplesites.com/",
            "gallery_tags": ["minimal", "dead-simple"],
            "notes": "",
            "discovered_date": today,
        })
    return out


def parse_hoverstates_rss(xml_text: str) -> dict[str, dict]:
    """Map normalized title -> {title, gallery_url, notes, date} from Hoverstat.es RSS."""
    meta: dict[str, dict] = {}
    try:
        root = ET.fromstring(xml_text)
    except ET.ParseError:
        return meta
    for item in root.findall(".//item"):
        title = (item.findtext("title") or "").strip()
        link = (item.findtext("link") or "").strip()
        desc = strip_tags(item.findtext("description") or "")
        pub = (item.findtext("pubDate") or "").strip()
        if title:
            meta[title.lower()] = {"gallery_url": link, "notes": desc, "pubDate": pub}
    return meta


def parse_hoverstates_html(html_text: str, rss_meta: dict[str, dict] | None = None, today: str = "") -> list[dict]:
    """Extract outbound creator links paired with optional RSS descriptions from Hoverstat.es."""
    out: list[dict] = []
    seen: set[str] = set()
    rss_meta = rss_meta or {}
    # Each feature article/card lists an external link with class="link truncate" (or plain external <a>).
    anchor_re = re.compile(r'<a\s+[^>]*href="(https?://[^"]+)"[^>]*class="[^"]*link[^"]*"[^>]*>(.*?)</a>', re.I | re.S)
    matches = anchor_re.findall(html_text)
    if not matches:
        matches = re.findall(r'<a\s+[^>]*href="(https?://[^"]+)"[^>]*>(.*?)</a>', html_text, re.I | re.S)
    for raw_href, inner in matches:
        url = clean_url(html_lib.unescape(raw_href))
        if not url or not is_creator_host(url, "hoverstat.es"):
            continue
        nk = normalize_url(url)
        if nk in seen:
            continue
        seen.add(nk)
        label = strip_tags(inner)
        host_stem = urlparse(url).netloc.lower().removeprefix("www.").split(".")[0]
        title = label if label and not label.startswith(("http", "www.")) else urlparse(url).netloc.removeprefix("www.")
        gallery_url = "https://www.hoverstat.es/"
        notes = ""
        # Partial matches can credit another site's editorial notes.
        matches_by_title = [
            (key, info) for key, info in rss_meta.items()
            if re.sub(r"[^a-z0-9]", "", key) == host_stem or key == label.lower()
        ]
        if len(matches_by_title) == 1:
            key, info = matches_by_title[0]
            title = key.title()
            gallery_url = info.get("gallery_url") or gallery_url
            notes = info.get("notes") or ""
        out.append({
            "url": url,
            "title": title,
            "source_gallery": "hoverstates",
            "gallery_url": gallery_url,
            "gallery_tags": ["experimental", "interactive"],
            "notes": notes,
            "discovered_date": today,
        })
    return out


def dedupe_candidates(candidates: Iterable[dict], existing_keys: set[str]) -> tuple[list[dict], int]:
    kept: list[dict] = []
    seen = set(existing_keys)
    skipped = 0
    for c in candidates:
        nk = normalize_url(c.get("url", ""))
        if not nk or nk in seen:
            skipped += 1
            continue
        seen.add(nk)
        kept.append(c)
    return kept, skipped


def format_csv(rows: list[dict]) -> str:
    buf = io.StringIO()
    writer = csv.DictWriter(buf, fieldnames=FIELDS)
    writer.writeheader()
    for r in rows:
        copy = dict(r)
        copy["gallery_tags"] = ",".join(r.get("gallery_tags") or [])
        writer.writerow({k: copy.get(k, "") for k in FIELDS})
    return buf.getvalue()


def minimal_posts(rp, delay: float, today: str, limit: int) -> list[dict]:
    """Read only recent post pages, counting attempts even for duplicate destinations."""
    home = GALLERIES["minimal"]["home"]

    def read(url: str) -> str:
        if not url.startswith(home) or not rp.can_fetch(USER_AGENT, url):
            return ""
        time.sleep(delay)
        status, _, body = fetch_text(url)
        if status in (404, 410):
            return ""
        if status != 200 or is_bot_gate(body):
            raise ValueError(f"stopped at {url} (HTTP {status} or challenge)")
        return body

    items = []
    try:
        index = ET.fromstring(read(GALLERIES["minimal"]["sitemap"]))
        maps = [loc.text for loc in index.findall(".//{*}loc")
                if loc.text and re.fullmatch(r"https://minimal[.]gallery/wp-sitemap-posts-post-[0-9]+[.]xml", loc.text)]
        if not maps:
            return []
        posts = ET.fromstring(read(maps[-1]))
        urls = [loc.text for loc in posts.findall(".//{*}loc") if loc.text]
        for url in reversed(urls[-limit:]):
            body = read(url)
            featured = re.findall(r'<a\s+[^>]*class="single-post-gallery-button"[^>]*>.*?</a>', body, re.I | re.S)
            heading = re.search(r"<h1[^>]*>(.*?)</h1>", body, re.I | re.S)
            for item in parse_minimal_html("".join(featured), today):
                if heading:
                    item["title"] = strip_tags(heading.group(1))
                item["gallery_url"] = url
                items.append(item)
    except (ET.ParseError, ValueError) as exc:
        print(f"Minimal Gallery sitemap: {exc}", file=sys.stderr)
    return items


def collect_source(name: str, delay: float, today: str, post_limit: int = 0) -> tuple[list[dict], str]:
    info = GALLERIES[name]
    if info["status"] != "open":
        return [], f"SKIP {name}: {info['notes']}"
    home = info["home"]
    r_status, _, r_text = fetch_text(urljoin(home, "/robots.txt"), 50_000)
    if r_status not in (200, 404, 410) or is_bot_gate(r_text):
        return [], f"SKIP {name}: robots.txt unavailable or gated (HTTP {r_status})"
    rp = build_robot_parser(home, r_text if r_status == 200 else None)
    if not rp.can_fetch(USER_AGENT, home):
        return [], f"SKIP {name}: disallowed by robots.txt"
    delay = max(delay, rp.crawl_delay(USER_AGENT) or 0)
    time.sleep(delay)

    rss_meta: dict[str, dict] = {}
    if name == "hoverstates" and info["feed"] and rp.can_fetch(USER_AGENT, info["feed"]):
        f_status, _, f_text = fetch_text(info["feed"], 200_000)
        if f_status not in (200, 404, 410) or is_bot_gate(f_text):
            return [], f"SKIP {name}: feed unavailable or gated (HTTP {f_status})"
        if f_status == 200:
            rss_meta = parse_hoverstates_rss(f_text)
        time.sleep(delay)

    status, _, body = fetch_text(home)
    if status != 200:
        return [], f"SKIP {name}: HTTP {status}"
    if is_bot_gate(body):
        return [], f"SKIP {name}: bot/challenge gate detected"

    if name == "minimal":
        items = parse_minimal_html(body, today=today)
        if post_limit:
            items = minimal_posts(rp, delay, today, post_limit) + items
    elif name == "deadsimple":
        items = parse_deadsimple_html(body, today=today)
    elif name == "hoverstates":
        items = parse_hoverstates_html(body, rss_meta=rss_meta, today=today)
    else:
        items = []
    return items, f"OK   {name}: {len(items)} outbound URLs"


def main() -> int:
    parser = argparse.ArgumentParser(description="Collect outbound creator URLs from Phase 1 galleries.")
    parser.add_argument("--source", default="all", choices=["all", *GALLERIES.keys()])
    parser.add_argument("--limit", type=int, default=30, help="Maximum total deduplicated URLs to output.")
    parser.add_argument("--delay", type=float, default=1.0, help="Seconds between requests per gallery.")
    parser.add_argument("--format", choices=("json", "csv"), default="json")
    parser.add_argument("--out", type=Path, default=None, help="Output file path (stdout if omitted).")
    parser.add_argument("--audit", action="store_true", help="Print Phase 1 gallery readiness summary and exit.")
    parser.add_argument("--minimal-posts", type=int, default=0, choices=range(26),
                        help="Also inspect up to 25 recent Minimal Gallery sitemap posts.")
    args = parser.parse_args()

    if args.audit:
        for key, g in GALLERIES.items():
            print(f"{key:12s} [{g['status']:12s}] {g['home']} — {g['notes']}")
        return 0

    if args.limit < 1:
        parser.error("--limit must be >= 1")

    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    sources = ["minimal", "deadsimple", "hoverstates"] if args.source == "all" else [args.source]
    all_raw: list[dict] = []
    for src in sources:
        items, msg = collect_source(src, max(1, args.delay), today, args.minimal_posts)
        print(msg, file=sys.stderr)
        all_raw.extend(items)

    existing = load_existing_keys()
    # Interleave across sources so --limit samples evenly across galleries.
    by_src: dict[str, list[dict]] = {}
    for item in all_raw:
        by_src.setdefault(item["source_gallery"], []).append(item)
    interleaved: list[dict] = []
    idx = 0
    while any(idx < len(v) for v in by_src.values()):
        for src in sources:
            lst = by_src.get(src, [])
            if idx < len(lst):
                interleaved.append(lst[idx])
        idx += 1

    deduped, dupes = dedupe_candidates(interleaved, existing)
    selected = deduped[: args.limit]
    print(f"Collected {len(all_raw)} raw, {dupes} duplicate/invalid skipped, {len(selected)} returned.", file=sys.stderr)

    payload = json.dumps(selected, indent=2, ensure_ascii=False) + "\n" if args.format == "json" else format_csv(selected)
    if args.out:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(payload, encoding="utf-8")
        print(f"Wrote {args.out}", file=sys.stderr)
    else:
        sys.stdout.write(payload)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
