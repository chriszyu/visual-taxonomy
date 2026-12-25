#!/usr/bin/env python3
"""Sync entries/*/index.md into data/references.json.

Stdlib only. Validates every entry's frontmatter, technique IDs against
data/taxonomy.json, duplicate slugs/canonical URLs, and links lightweight
preview thumbnails from assets/thumbs/<slug>.webp (or local images inside
entries/<slug>/).

Usage:
  python3 scripts/sync_entries.py          # regenerate data/references.json
  python3 scripts/sync_entries.py --check  # validate without writing
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parent.parent
ENTRIES_DIR = ROOT / "entries"
TAXONOMY_PATH = ROOT / "data" / "taxonomy.json"
REFERENCES_PATH = ROOT / "data" / "references.json"
THUMBS_DIR = ROOT / "assets" / "thumbs"

IMAGE_EXTS = (".webp", ".avif", ".png", ".jpg", ".jpeg")


def parse_scalar(value: str) -> str:
    value = value.strip()
    if len(value) >= 2 and value[0] == value[-1] and value[0] in ('"', "'"):
        return value[1:-1]
    return value


def parse_frontmatter(text: str, path: Path) -> tuple[dict, str]:
    match = re.match(r"^---\s*\n(.*?)\n---\s*\n?(.*)$", text, re.DOTALL)
    if not match:
        raise ValueError(f"{path}: missing YAML frontmatter")
    raw_fm, body = match.group(1), match.group(2)
    data: dict = {}
    for line in raw_fm.splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        if ":" not in line:
            raise ValueError(f"{path}: invalid frontmatter line: {line!r}")
        key, val = line.split(":", 1)
        key = key.strip()
        val = val.strip()
        if val.startswith("[") and val.endswith("]"):
            inner = val[1:-1].strip()
            items = [parse_scalar(x) for x in inner.split(",") if x.strip()] if inner else []
            data[key] = items
        else:
            data[key] = parse_scalar(val)
    return data, body


def parse_sections(body: str) -> dict[str, str]:
    sections: dict[str, list[str]] = {}
    current: str | None = None
    for line in body.splitlines():
        heading = re.match(r"^#{2,3}\s+(.+?)\s*$", line)
        if heading:
            current = heading.group(1).strip().lower()
            sections[current] = []
        elif current is not None:
            sections[current].append(line)
    return {k: "\n".join(v).strip() for k, v in sections.items()}


def normalize_url(url: str) -> str:
    if not url:
        return ""
    parsed = urlparse(url.strip())
    host = parsed.netloc.lower().removeprefix("www.")
    path = parsed.path.rstrip("/")
    return f"{host}{path}"


def find_thumbnail(slug: str, entry_dir: Path) -> str:
    for ext in IMAGE_EXTS:
        candidate = THUMBS_DIR / f"{slug}{ext}"
        if candidate.is_file():
            return f"assets/thumbs/{candidate.name}"
    for name in ("preview", "thumb", "thumbnail", "cover"):
        for ext in IMAGE_EXTS:
            candidate = entry_dir / f"{name}{ext}"
            if candidate.is_file():
                return f"entries/{slug}/{candidate.name}"
    return ""


def load_valid_techniques() -> dict[str, dict]:
    taxonomy = json.loads(TAXONOMY_PATH.read_text(encoding="utf-8"))
    valid: dict[str, dict] = {}
    for op in taxonomy.get("operations", []):
        for dom in op.get("domains", []):
            for tech in dom.get("techniques", []):
                tid = tech["id"]
                if tid in valid:
                    raise ValueError(f"Duplicate technique id in taxonomy.json: {tid}")
                valid[tid] = {
                    "operation": op["id"],
                    "domain": dom["id"],
                    "name": tech["name"],
                }
    return valid


def build_references() -> tuple[dict, list[str]]:
    errors: list[str] = []
    valid_techs = load_valid_techniques()

    if not ENTRIES_DIR.is_dir():
        return {"title": "Curated references", "version": "1.0.0", "references": []}, [
            f"Missing directory: {ENTRIES_DIR}"
        ]

    seen_slugs: set[str] = set()
    seen_urls: dict[str, str] = {}
    refs: list[dict] = []

    for index_path in sorted(ENTRIES_DIR.glob("*/index.md")):
        slug = index_path.parent.name
        rel_path = f"entries/{slug}/index.md"
        if not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", slug):
            errors.append(f"{rel_path}: slug must be lowercase kebab-case")
        if slug in seen_slugs:
            errors.append(f"{rel_path}: duplicate slug {slug!r}")
        seen_slugs.add(slug)

        try:
            fm, body = parse_frontmatter(index_path.read_text(encoding="utf-8"), index_path)
        except ValueError as exc:
            errors.append(str(exc))
            continue

        title = str(fm.get("title", "")).strip()
        source = str(fm.get("source", "")).strip()
        source_post = str(fm.get("source_post", "")).strip()
        creator = str(fm.get("creator", "")).strip()
        medium = str(fm.get("medium", "web")).strip() or "web"
        tags = fm.get("tags", [])
        techniques = fm.get("techniques", [])
        added_by = str(fm.get("added_by", "")).strip()
        date_saved = str(fm.get("date_saved", "")).strip()

        if not title:
            errors.append(f"{rel_path}: missing required 'title'")
        if not source:
            errors.append(f"{rel_path}: missing required 'source'")
        if not isinstance(tags, list):
            errors.append(f"{rel_path}: 'tags' must be a YAML list")
            tags = []
        if not isinstance(techniques, list) or not techniques:
            errors.append(f"{rel_path}: 'techniques' must be a non-empty YAML list")
            techniques = []

        for tid in techniques:
            if tid not in valid_techs:
                errors.append(f"{rel_path}: unknown technique id {tid!r}")

        norm_url = normalize_url(source)
        if norm_url:
            if norm_url in seen_urls:
                errors.append(
                    f"{rel_path}: duplicate canonical source URL {source!r} (also in {seen_urls[norm_url]})"
                )
            seen_urls[norm_url] = rel_path

        sections = parse_sections(body)
        what_it_is = sections.get("what it is", "")
        why_it_works = sections.get("why it works", "")
        when_to_use = sections.get("when to reference / when to avoid", "")

        thumb = find_thumbnail(slug, index_path.parent)
        image_link = source or source_post

        refs.append(
            {
                "id": f"save-{slug}",
                "slug": slug,
                "entry_path": rel_path,
                "title": title,
                "url": source,
                "source_post": source_post,
                "image_url": thumb,
                "image_link_url": image_link,
                "creator": creator,
                "medium": medium,
                "tags": tags,
                "technique_ids": techniques,
                "notes": what_it_is,
                "what_it_is": what_it_is,
                "why_it_works": why_it_works,
                "when_to_use": when_to_use,
                "provenance": f"curated entry · {added_by}" if added_by else "curated entry",
                "saved_context": f"Saved {date_saved}" if date_saved else "",
                "added_by": added_by,
                "date_saved": date_saved,
            }
        )

    payload = {
        "title": "Curated references — saves by technique",
        "version": "1.0.0",
        "note": "Generated from entries/*/index.md by scripts/sync_entries.py. Do not edit by hand.",
        "references": refs,
    }
    return payload, errors


def main() -> int:
    parser = argparse.ArgumentParser(description="Sync entries/*/index.md into data/references.json")
    parser.add_argument("--check", action="store_true", help="Validate without modifying data/references.json")
    args = parser.parse_args()

    payload, errors = build_references()
    if errors:
        for err in errors:
            print(f"ERROR: {err}", file=sys.stderr)
        return 1

    rendered = json.dumps(payload, indent=2, ensure_ascii=False) + "\n"
    if args.check:
        if not REFERENCES_PATH.is_file():
            print(f"ERROR: {REFERENCES_PATH} does not exist. Run python3 scripts/sync_entries.py", file=sys.stderr)
            return 1
        existing = REFERENCES_PATH.read_text(encoding="utf-8")
        if existing != rendered:
            print(
                "ERROR: data/references.json is out of sync with entries/*/index.md. "
                "Run python3 scripts/sync_entries.py",
                file=sys.stderr,
            )
            return 1
        count = len(payload["references"])
        with_thumbs = sum(1 for r in payload["references"] if r["image_url"])
        print(f"OK: {count} curated entries valid and synced ({with_thumbs} with thumbnails).")
        return 0

    REFERENCES_PATH.write_text(rendered, encoding="utf-8")
    count = len(payload["references"])
    with_thumbs = sum(1 for r in payload["references"] if r["image_url"])
    print(f"Wrote {REFERENCES_PATH.relative_to(ROOT)} ({count} entries, {with_thumbs} with thumbnails).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
