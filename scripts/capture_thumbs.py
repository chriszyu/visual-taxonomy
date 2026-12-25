#!/usr/bin/env python3
"""Capture lightweight WebP preview thumbnails for curated live-site entries.

Uses Playwright (Chromium) + Pillow. Skips instagram.com / reel-only entries
and gracefully skips any unreachable, erroring, or bot-gated pages without
trying to bypass challenges.

Usage:
  python3 scripts/capture_thumbs.py
  python3 scripts/capture_thumbs.py --force
"""

from __future__ import annotations

import argparse
import io
import re
import sys
from pathlib import Path
from urllib.parse import urlparse

from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
ENTRIES_DIR = ROOT / "entries"
THUMBS_DIR = ROOT / "assets" / "thumbs"

TARGET_W, TARGET_H = 640, 400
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
    if any(p in hay for p in ("just a moment", "checking your browser", "verify you are human", "attention required", "cf-browser-verification")):
        return True
    if "access denied" in title.lower() or "captcha" in title.lower():
        return True
    return False


def main() -> int:
    parser = argparse.ArgumentParser(description="Capture 640x400 WebP thumbnails for curated entries.")
    parser.add_argument("--force", action="store_true", help="Re-capture even if thumbnail already exists.")
    args = parser.parse_args()

    THUMBS_DIR.mkdir(parents=True, exist_ok=True)
    targets: list[tuple[str, str]] = []

    for index_path in sorted(ENTRIES_DIR.glob("*/index.md")):
        slug = index_path.parent.name
        fm = parse_frontmatter(index_path)
        url = fm.get("source", "")
        if not url.startswith(("http://", "https://")):
            print(f"SKIP {slug}: no HTTP(S) source URL")
            continue
        host = urlparse(url).netloc.lower()
        if host in SKIP_HOSTS or host.endswith(".instagram.com"):
            print(f"SKIP {slug}: reel/social URL ({host})")
            continue
        out_path = THUMBS_DIR / f"{slug}.webp"
        if out_path.exists() and not args.force:
            print(f"KEEP {slug}: {out_path.relative_to(ROOT)} already exists")
            continue
        targets.append((slug, url))

    if not targets:
        print("No thumbnails to capture.")
        return 0

    captured = 0
    skipped = 0

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        context = browser.new_context(
            viewport={"width": 1280, "height": 800},
            device_scale_factor=1,
            color_scheme="dark",
            user_agent=(
                "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
                "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
            ),
        )
        for slug, url in targets:
            out_path = THUMBS_DIR / f"{slug}.webp"
            page = context.new_page()
            try:
                resp = page.goto(url, wait_until="domcontentloaded", timeout=15000)
                status = resp.status if resp else 0
                if status >= 400 or status == 0:
                    print(f"SKIP {slug}: HTTP {status} from {url}")
                    skipped += 1
                    continue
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
                    print(f"SKIP {slug}: bot/challenge page detected ({title!r})")
                    skipped += 1
                    continue

                raw = page.screenshot(type="png", timeout=12000)
                img = Image.open(io.BytesIO(raw)).convert("RGB")
                img = img.resize((TARGET_W, TARGET_H), Image.Resampling.LANCZOS)
                img.save(out_path, "WEBP", quality=80, method=6)
                size_kb = out_path.stat().st_size / 1024
                print(f"OK   {slug}: saved {out_path.relative_to(ROOT)} ({size_kb:.1f} KB) — title={title!r}")
                captured += 1
            except Exception as exc:
                print(f"SKIP {slug}: {type(exc).__name__}: {exc}")
                skipped += 1
            finally:
                page.close()
        browser.close()

    print(f"Done: {captured} captured, {skipped} skipped.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
