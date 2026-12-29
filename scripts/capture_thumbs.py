#!/usr/bin/env python3
"""Capture lightweight WebP preview thumbnails for curated live-site entries.

Strategy per entry:
  1. Fetch the page HTML and extract `og:image` / `twitter:image` metadata;
     download, validate, and resize it to 640x400 WebP.
  2. If no usable metadata image exists, fall back to a headless screenshot
     (Playwright if installed, otherwise a Chromium/Chrome binary).

Skips instagram.com / reel-only entries and gracefully skips unreachable,
erroring, or bot-gated pages without trying to bypass challenges.

Usage:
  python3 scripts/capture_thumbs.py
  python3 scripts/capture_thumbs.py --force
  python3 scripts/capture_thumbs.py --limit 2
  python3 scripts/capture_thumbs.py --slug aqua-ink --slug mobbin,laws-of-ux
  python3 scripts/capture_thumbs.py --slug aqua-ink --force
"""

from __future__ import annotations

import argparse
import html as html_lib
import io
import ipaddress
import os
import re
import shutil
import subprocess
import sys
import tempfile
import urllib.error
import urllib.request
import urllib.robotparser
from collections import defaultdict
from pathlib import Path
from urllib.parse import urljoin, urlparse

try:
    from PIL import Image
except ImportError:
    Image = None  # macOS fallback uses `sips` to write 640x400 JPEG thumbnails.

ROOT = Path(__file__).resolve().parent.parent
ENTRIES_DIR = ROOT / "entries"
THUMBS_DIR = ROOT / "assets" / "thumbs"

TARGET_W, TARGET_H = 640, 400
IMAGE_EXTS = (".webp", ".avif", ".png", ".jpg", ".jpeg")
SKIP_HOSTS = ("instagram.com", "www.instagram.com")
CHALLENGE_PATTERNS = (
    "just a moment",
    "attention required",
    "checking your browser",
    "verify you are human",
    "enable javascript and cookies to continue",
    "access denied",
    "cloudflare",
    "cf-browser-verification",
    "captcha",
    "ddos-guard",
)
USER_AGENT = (
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)
FETCH_TIMEOUT = 15
MAX_HTML_BYTES = 2_000_000
MAX_IMAGE_BYTES = 12_000_000

# Skip-reason buckets for the end-of-run summary.
REASON_SOCIAL = "reel/social"
REASON_HTTP = "HTTP error"
REASON_BOT = "bot/challenge gate"
REASON_TIMEOUT = "timeout"
REASON_NO_IMAGE = "no usable image"
REASON_OTHER = "other"


class Skip(Exception):
    """Entry skipped for a categorized reason."""

    def __init__(self, reason: str, detail: str = "") -> None:
        super().__init__(detail or reason)
        self.reason = reason
        self.detail = detail


def parse_frontmatter(path: Path) -> dict[str, str]:
    text = path.read_text(encoding="utf-8")
    match = re.match(r"^---\s*\n(.*?)\n---", text, re.DOTALL)
    if not match:
        return {}
    out: dict[str, str] = {}
    for line in match.group(1).splitlines():
        if ":" in line:
            k, v = line.split(":", 1)
            out[k.strip()] = v.strip().strip('"').strip("'")
    return out


def is_bot_gate(title: str, body_snippet: str) -> bool:
    hay = f"{title}\n{body_snippet}".lower()
    return any(p in hay for p in CHALLENGE_PATTERNS)


def validate_http_url(url: str) -> str:
    """Allow only public http/https URLs without embedded credentials."""
    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https"):
        raise Skip(REASON_OTHER, f"unsupported URL scheme: {parsed.scheme or 'none'}")
    if parsed.username or parsed.password:
        raise Skip(REASON_OTHER, "URL with embedded credentials rejected")
    host = (parsed.hostname or "").strip().lower()
    if not host or host == "localhost" or host.endswith(".local"):
        raise Skip(REASON_OTHER, f"local host rejected: {host or url}")
    try:
        ip = ipaddress.ip_address(host)
    except ValueError:
        return url
    if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_multicast or ip.is_unspecified:
        raise Skip(REASON_OTHER, f"non-public IP rejected: {host}")
    return url


class _PublicRedirectHandler(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        validate_http_url(newurl)
        return super().redirect_request(req, fp, code, msg, headers, newurl)


class _NoRedirectHandler(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def check_robots(url: str) -> None:
    """Respect robots.txt without following redirects. Raises Skip on disallow/error."""
    validate_http_url(url)
    parsed = urlparse(url)
    robots_url = f"{parsed.scheme}://{parsed.netloc}/robots.txt"
    req = urllib.request.Request(robots_url, headers={"User-Agent": USER_AGENT})
    opener = urllib.request.build_opener(_NoRedirectHandler())
    try:
        with opener.open(req, timeout=FETCH_TIMEOUT) as resp:
            if resp.status >= 400:
                if resp.status in (404, 410):
                    return
                raise Skip(REASON_BOT, f"robots.txt HTTP {resp.status} for {parsed.netloc}")
            content_type = resp.headers.get_content_type()
            body = resp.read(512_000).decode("utf-8", errors="replace")
    except urllib.error.HTTPError as exc:
        if exc.code in (404, 410):
            return
        if 300 <= exc.code < 400:
            raise Skip(REASON_BOT, f"robots.txt redirect HTTP {exc.code} for {parsed.netloc}") from exc
        raise Skip(REASON_BOT, f"robots.txt HTTP {exc.code} for {parsed.netloc}") from exc
    except (TimeoutError, urllib.error.URLError) as exc:
        raise Skip(REASON_BOT, f"robots.txt check failed for {parsed.netloc}: {exc}") from exc
    if content_type == "text/html" or "<html" in body[:2048].lower():
        raise Skip(REASON_BOT, f"unexpected HTML robots.txt for {parsed.netloc}")
    parser = urllib.robotparser.RobotFileParser()
    parser.parse(body.splitlines())
    if not parser.can_fetch("*", url) or not parser.can_fetch(USER_AGENT, url):
        raise Skip(REASON_BOT, f"disallowed by robots.txt: {url}")


def fetch(url: str, max_bytes: int) -> tuple[bytes, str, str]:
    """GET url; returns (body, final_url, content_type). Raises Skip."""
    validate_http_url(url)
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "*/*"})
    opener = urllib.request.build_opener(_PublicRedirectHandler())
    try:
        with opener.open(req, timeout=FETCH_TIMEOUT) as resp:
            status = resp.status
            if status >= 400:
                raise Skip(REASON_HTTP, f"HTTP {status} from {url}")
            body = resp.read(max_bytes + 1)[:max_bytes]
            return body, resp.geturl(), resp.headers.get_content_type()
    except Skip:
        raise
    except urllib.error.HTTPError as exc:
        raise Skip(REASON_HTTP, f"HTTP {exc.code} from {url}") from exc
    except (TimeoutError, urllib.error.URLError) as exc:
        reason = getattr(exc, "reason", exc)
        if isinstance(reason, TimeoutError) or "timed out" in str(reason).lower():
            raise Skip(REASON_TIMEOUT, f"timeout fetching {url}") from exc
        raise Skip(REASON_OTHER, f"{type(exc).__name__}: {exc} ({url})") from exc


META_RE = re.compile(r"<meta\s+[^>]*>", re.IGNORECASE)
ATTR_RE = re.compile(r"""([\w:-]+)\s*=\s*("[^"]*"|'[^']*')""")
TITLE_RE = re.compile(r"<title[^>]*>(.*?)</title>", re.IGNORECASE | re.DOTALL)


def extract_meta_image(html_text: str, base_url: str) -> str | None:
    """First og:image / twitter:image URL in the page, resolved absolute."""
    wanted = ("og:image:secure_url", "og:image", "twitter:image", "twitter:image:src")
    found: dict[str, str] = {}
    for tag in META_RE.findall(html_text):
        attrs = {k.lower(): html_lib.unescape(v[1:-1]) for k, v in ATTR_RE.findall(tag)}
        key = (attrs.get("property") or attrs.get("name") or "").lower()
        if key in wanted and attrs.get("content") and key not in found:
            found[key] = attrs["content"].strip()
    for key in wanted:
        if found.get(key):
            return urljoin(base_url, found[key])
    return None


def save_webp(img: Image.Image, out_path: Path) -> None:
    """Center-crop to 640x400 aspect, resize, save WebP."""
    img = img.convert("RGB")
    target_ratio = TARGET_W / TARGET_H
    w, h = img.size
    if w / h > target_ratio:
        new_w = int(h * target_ratio)
        left = (w - new_w) // 2
        img = img.crop((left, 0, left + new_w, h))
    else:
        new_h = int(w / target_ratio)
        top = (h - new_h) // 2
        img = img.crop((0, top, w, top + new_h))
    img = img.resize((TARGET_W, TARGET_H), Image.Resampling.LANCZOS)
    img.save(out_path, "WEBP", quality=80, method=6)


def _sips_dims(path: Path) -> tuple[int, int]:
    proc = subprocess.run(
        ["sips", "-g", "pixelWidth", "-g", "pixelHeight", str(path)],
        capture_output=True,
        text=True,
        timeout=15,
    )
    w_m = re.search(r"pixelWidth:\s*(\d+)", proc.stdout)
    h_m = re.search(r"pixelHeight:\s*(\d+)", proc.stdout)
    return (int(w_m.group(1)), int(h_m.group(1))) if (w_m and h_m) else (0, 0)


def save_image(raw_bytes: bytes, out_path: Path) -> Path:
    """Save 640x400 thumbnail via Pillow (WebP) or macOS sips fallback (JPEG)."""
    if Image is not None:
        img = Image.open(io.BytesIO(raw_bytes))
        img.load()
        if min(img.size) < 100:
            raise Skip(REASON_NO_IMAGE, f"image too small {img.size}")
        save_webp(img, out_path)
        return out_path
    if not shutil.which("sips"):
        raise Skip(REASON_OTHER, "Pillow not installed and sips unavailable")
    jpg_out = out_path.with_suffix(".jpg")
    with tempfile.TemporaryDirectory() as tmp:
        src = Path(tmp) / "src"
        src.write_bytes(raw_bytes)
        w, h = _sips_dims(src)
        if min(w, h) < 100:
            raise Skip(REASON_NO_IMAGE, f"image too small ({w}x{h})")
        target_ratio = TARGET_W / TARGET_H
        if w / h > target_ratio:
            crop_h, crop_w = h, int(h * target_ratio)
        else:
            crop_w, crop_h = w, int(w / target_ratio)
        proc = subprocess.run(
            [
                "sips",
                "-c", str(crop_h), str(crop_w),
                "--resampleWidth", str(TARGET_W),
                "-s", "format", "jpeg",
                "-s", "formatOptions", "80",
                str(src),
                "--out", str(jpg_out),
            ],
            capture_output=True,
            text=True,
            timeout=20,
        )
        if proc.returncode != 0 or not jpg_out.exists():
            raise Skip(REASON_OTHER, f"sips failed: {(proc.stderr or proc.stdout).strip()}")
    return jpg_out


def try_meta_image(slug: str, url: str, out_path: Path) -> str:
    """Attempt og:image/twitter:image capture. Returns source label."""
    body, final_url, content_type = fetch(url, MAX_HTML_BYTES)
    if "html" not in content_type and not body.lstrip()[:15].lower().startswith(b"<!doctype"):
        # Source URL is itself an image or non-HTML payload.
        if content_type.startswith("image/"):
            save_image(body, out_path)
            return "direct image"
        raise Skip(REASON_NO_IMAGE, f"non-HTML response ({content_type}) from {url}")
    html_text = body.decode("utf-8", errors="replace")
    title_match = TITLE_RE.search(html_text)
    title = html_lib.unescape(title_match.group(1).strip()) if title_match else ""
    if is_bot_gate(title, html_text[:4000]):
        raise Skip(REASON_BOT, f"bot/challenge page detected ({title!r})")
    image_url = extract_meta_image(html_text, final_url)
    if not image_url:
        raise Skip(REASON_NO_IMAGE, "no og:image/twitter:image metadata")
    validate_http_url(image_url)
    host = urlparse(image_url).netloc.lower()
    if host in SKIP_HOSTS or host.endswith(".instagram.com"):
        raise Skip(REASON_SOCIAL, f"metadata image on social host ({host})")
    img_body, _, img_type = fetch(image_url, MAX_IMAGE_BYTES)
    try:
        save_image(img_body, out_path)
    except Skip:
        raise
    except Exception as exc:
        raise Skip(REASON_NO_IMAGE, f"metadata image not a valid image ({img_type}): {image_url}") from exc
    return f"og:image {image_url}"


def screenshot_playwright(url: str, out_path: Path) -> str:
    validate_http_url(url)
    from playwright.sync_api import sync_playwright

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        context = browser.new_context(
            viewport={"width": 1280, "height": 800},
            device_scale_factor=1,
            color_scheme="dark",
            user_agent=USER_AGENT,
        )
        page = context.new_page()
        try:
            resp = page.goto(url, wait_until="domcontentloaded", timeout=15000)
            status = resp.status if resp else 0
            if status >= 400 or status == 0:
                raise Skip(REASON_HTTP, f"HTTP {status} from {url}")
            try:
                page.wait_for_load_state("networkidle", timeout=7000)
            except Exception:
                pass
            page.wait_for_timeout(1800)
            title = page.title() or ""
            try:
                snippet = (page.locator("body").inner_text(timeout=2000) or "")[:800]
            except Exception:
                snippet = ""
            if is_bot_gate(title, snippet):
                raise Skip(REASON_BOT, f"bot/challenge page detected ({title!r})")
            raw = page.screenshot(type="png", timeout=12000)
        except Skip:
            raise
        except Exception as exc:
            if "timeout" in type(exc).__name__.lower() or "timeout" in str(exc).lower():
                raise Skip(REASON_TIMEOUT, f"screenshot timeout for {url}") from exc
            raise Skip(REASON_OTHER, f"screenshot failed: {type(exc).__name__}: {exc}") from exc
        finally:
            page.close()
            browser.close()
    save_image(raw, out_path)
    return "playwright screenshot"


def find_chromium() -> str | None:
    for candidate in (
        os.environ.get("CHROMIUM_BIN"),
        shutil.which("chromium"),
        shutil.which("chromium-browser"),
        shutil.which("google-chrome"),
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    ):
        if candidate and Path(candidate).exists():
            return candidate
    return None


def screenshot_chromium(url: str, out_path: Path) -> str:
    validate_http_url(url)
    binary = find_chromium()
    if not binary:
        raise Skip(REASON_NO_IMAGE, "no Playwright and no Chromium binary for screenshot fallback")
    with tempfile.TemporaryDirectory() as tmp:
        shot = Path(tmp) / "shot.png"
        cmd = [
            binary,
            "--headless=new",
            "--disable-gpu",
            "--hide-scrollbars",
            "--window-size=1280,800",
            "--virtual-time-budget=12000",
            f"--user-agent={USER_AGENT}",
            f"--screenshot={shot}",
            url,
        ]
        if os.environ.get("CAPTURE_THUMBS_NO_SANDBOX") == "1":
            cmd.insert(3, "--no-sandbox")
        try:
            proc = subprocess.run(cmd, capture_output=True, text=True, timeout=45)
        except subprocess.TimeoutExpired as exc:
            raise Skip(REASON_TIMEOUT, f"screenshot timeout for {url}") from exc
        if not shot.exists() or shot.stat().st_size == 0:
            detail = (proc.stderr or proc.stdout or "").strip().splitlines()
            raise Skip(REASON_OTHER, f"chromium screenshot failed: {detail[-1] if detail else proc.returncode}")
        if shot.stat().st_size < 12_000:
            raise Skip(REASON_NO_IMAGE, f"blank/tiny screenshot ({shot.stat().st_size} B)")
        raw = shot.read_bytes()
    save_image(raw, out_path)
    return "chromium screenshot"


def capture(slug: str, url: str, out_path: Path) -> str:
    """og:image first, screenshot fallback. Returns how it was captured."""
    validate_http_url(url)
    check_robots(url)
    try:
        return try_meta_image(slug, url, out_path)
    except Skip as meta_skip:
        # Hard skips: don't fall through to a screenshot.
        if meta_skip.reason in (REASON_BOT, REASON_HTTP, REASON_SOCIAL):
            raise
        print(f"      {slug}: metadata path skipped ({meta_skip.detail}); trying screenshot")
    try:
        import playwright  # noqa: F401

        return screenshot_playwright(url, out_path)
    except ImportError:
        return screenshot_chromium(url, out_path)


def main() -> int:
    parser = argparse.ArgumentParser(description="Capture 640x400 WebP thumbnails for curated entries.")
    parser.add_argument("--force", action="store_true", help="Re-capture even if thumbnail already exists.")
    parser.add_argument(
        "--slug",
        action="append",
        default=[],
        metavar="SLUG",
        help="Only capture this entry slug (repeatable, comma-separated allowed).",
    )
    parser.add_argument(
        "--limit",
        type=int,
        default=None,
        metavar="N",
        help="Attempt at most N entries this run (keeps batches PR-sized).",
    )
    args = parser.parse_args()
    if args.limit is not None and args.limit < 1:
        parser.error("--limit must be >= 1")

    wanted: set[str] = set()
    for chunk in args.slug:
        wanted.update(s.strip() for s in chunk.split(",") if s.strip())

    THUMBS_DIR.mkdir(parents=True, exist_ok=True)
    targets: list[tuple[str, str]] = []
    skipped: dict[str, list[str]] = defaultdict(list)
    seen: set[str] = set()

    for index_path in sorted(ENTRIES_DIR.glob("*/index.md")):
        slug = index_path.parent.name
        seen.add(slug)
        if wanted and slug not in wanted:
            continue
        fm = parse_frontmatter(index_path)
        url = fm.get("source", "")
        if not url.startswith(("http://", "https://")):
            print(f"SKIP {slug}: no HTTP(S) source URL")
            skipped[REASON_NO_IMAGE].append(slug)
            continue
        host = urlparse(url).netloc.lower()
        if host in SKIP_HOSTS or host.endswith(".instagram.com"):
            print(f"SKIP {slug}: reel/social URL ({host})")
            skipped[REASON_SOCIAL].append(slug)
            continue
        existing = next(
            (THUMBS_DIR / f"{slug}{ext}" for ext in IMAGE_EXTS if (THUMBS_DIR / f"{slug}{ext}").exists()),
            None,
        )
        if existing and not args.force:
            print(f"KEEP {slug}: {existing.relative_to(ROOT)} already exists")
            continue
        targets.append((slug, url))

    for slug in sorted(wanted - seen):
        print(f"SKIP {slug}: no such entry")
        skipped[REASON_OTHER].append(slug)

    if args.limit is not None and len(targets) > args.limit:
        deferred = targets[args.limit :]
        targets = targets[: args.limit]
        print(f"Limit {args.limit}: deferring {len(deferred)} entr{'y' if len(deferred) == 1 else 'ies'} to a later run.")

    captured = 0
    for slug, url in targets:
        out_path = THUMBS_DIR / (f"{slug}.webp" if Image is not None else f"{slug}.jpg")
        try:
            how = capture(slug, url, out_path)
            size_kb = out_path.stat().st_size / 1024
            print(f"OK   {slug}: saved {out_path.relative_to(ROOT)} ({size_kb:.1f} KB) via {how}")
            captured += 1
        except Skip as skip:
            print(f"SKIP {slug}: {skip.detail or skip.reason}")
            skipped[skip.reason].append(slug)
        except Exception as exc:  # never let one entry kill the batch
            print(f"SKIP {slug}: {type(exc).__name__}: {exc}")
            skipped[REASON_OTHER].append(slug)

    total_skipped = sum(len(v) for v in skipped.values())
    print(f"Done: {captured} captured, {total_skipped} skipped.")
    if skipped:
        print("Skipped by reason:")
        for reason in sorted(skipped):
            slugs = skipped[reason]
            print(f"  {reason}: {len(slugs)} ({', '.join(slugs)})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
