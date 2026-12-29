#!/usr/bin/env python3
"""Validate reviewed Muse ZIPs and optionally add WebP pairs to a private preview."""

import argparse
import contextlib
import io
import json
import os
import re
import tempfile
import unicodedata
from collections import Counter
from pathlib import Path
from zipfile import BadZipFile, ZipFile

try:
    import fcntl
except ImportError:
    fcntl = None

from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parents[1]
SLUG = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*")
FORMATS = {".jpg": "JPEG", ".jpeg": "JPEG", ".png": "PNG", ".webp": "WEBP"}


def unique_object(pairs):
    result = dict(pairs)
    if len(result) != len(pairs):
        raise ValueError("Duplicate JSON key")
    return result


def previews(archive, name, item, refs):
    slug = item["slug"]
    ext = Path(name).suffix.lower()
    if not SLUG.fullmatch(slug) or name != slug + ext or ext not in FORMATS:
        raise ValueError(f"Unexpected image filename {name!r}")
    ref = refs.get(slug)
    if not ref or ref.get("image_url"):
        raise ValueError(f"{slug} is unknown or already has a public image")
    source = item.get("instagram_url") or item.get("source_url")
    if (source != (ref.get("source_post") or ref["url"])
            or unicodedata.normalize("NFC", item["creator"]) != unicodedata.normalize("NFC", ref["creator"])
            or item["move"] not in ref["technique_ids"]
            or item["selection_status"] not in ("observed", "partial")):
        raise ValueError(f"Check source, creator, move and selection for {slug}")

    with Image.open(io.BytesIO(archive.read(name)), formats=[FORMATS[ext]]) as image:
        if (image.format != item["format"] or list(image.size) != item["dimensions"]
                or image.width * image.height > 40_000_000 or getattr(image, "is_animated", False)):
            raise ValueError(f"Check image type and dimensions for {slug}")
        original = ImageOps.exif_transpose(image)
        alpha = "A" in original.getbands() or "transparency" in original.info
        original = original.convert("RGBA" if alpha else "RGB")
        original.info.clear()
        for size, limit, quality in (("small", 160, 85), ("large", 800, 88)):
            thumb = original.copy()
            thumb.thumbnail((limit, limit), Image.Resampling.LANCZOS)
            data = io.BytesIO()
            thumb.save(data, format="WEBP", quality=quality)
            yield f"{slug}-{size}.webp", data.getvalue()


@contextlib.contextmanager
def _media_lock(media: Path):
    """Serialize overlapping writers using a sibling lockfile outside media/."""
    if fcntl is None:
        yield
        return
    media.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    lock_path = media.parent / f".{media.name}.import.lock"
    fd = os.open(lock_path, os.O_CREAT | os.O_RDWR, 0o600)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX)
        yield
    finally:
        try:
            fcntl.flock(fd, fcntl.LOCK_UN)
        finally:
            os.close(fd)


def _fsync_dir(directory: Path) -> None:
    try:
        dir_fd = os.open(directory, os.O_RDONLY)
        try:
            os.fsync(dir_fd)
        finally:
            os.close(dir_fd)
    except OSError:
        pass


def import_previews(paths, media, refs, write=False, selected=None):
    media = media.resolve()
    if media == ROOT or ROOT in media.parents:
        raise ValueError("Keep preview media outside the repository")
    lock_ctx = _media_lock(media) if write else contextlib.nullcontext()
    with lock_ctx:
        index = media / "index.json"
        if index.is_symlink():
            raise ValueError("Refusing a linked index")
        before = index.read_bytes() if index.exists() else None
        existing = json.loads(before, object_pairs_hook=unique_object) if before is not None else {"slugs": []}
        slugs = existing["slugs"]
        if not isinstance(slugs, list) or not all(SLUG.fullmatch(s) for s in slugs):
            raise ValueError("Invalid private index")

        # Check all archives and conflicts before writing anything. Never extract ZIP paths.
        pending, seen, counts = {}, set(), Counter()
        for path in paths:
            with ZipFile(path) as archive:
                names = archive.namelist()
                if (len(names) != len(set(names)) or "manifest.json" not in names
                        or archive.getinfo("manifest.json").file_size > 1_000_000
                        or sum(f.file_size for f in archive.infolist()) > 100_000_000):
                    raise ValueError(f"Invalid or oversized archive {path.name}")
                manifest = json.loads(archive.read("manifest.json"), object_pairs_hook=unique_object)
                if not isinstance(manifest, dict) or not manifest or set(names) - {"manifest.json"} != set(manifest):
                    raise ValueError(f"Manifest does not match files in {path.name}")
                for name, item in manifest.items():
                    slug = item["slug"]
                    if slug in seen:
                        raise ValueError(f"Duplicate selection for {slug}")
                    seen.add(slug)
                    if selected is not None and slug not in selected:
                        continue
                    for filename, data in previews(archive, name, item, refs):
                        dest = media / filename
                        if dest.is_symlink() or (dest.exists() and dest.read_bytes() != data):
                            raise ValueError(f"Refusing to replace {filename}")
                        if not dest.exists():
                            pending[dest] = data
                    counts[item["selection_status"]] += 1

        if selected is not None:
            missing = selected - seen
            if missing:
                raise ValueError(f"Requested slugs absent from archives: {sorted(missing)}")
            seen = selected
        added = sorted(seen.difference(slugs))
        if write and (added or pending):
            media.mkdir(mode=0o700, parents=True, exist_ok=True)
            for dest, data in pending.items():
                with open(dest, "xb", opener=lambda path, flags: os.open(path, flags, 0o600)) as out:
                    out.write(data)
                    out.flush()
                    os.fsync(out.fileno())
            # Publish the index last. A retry can reuse any matching pairs already written.
            if added:
                slugs.extend(added)
                with tempfile.TemporaryDirectory(dir=media) as staging:
                    temp = Path(staging) / "index.json"
                    with open(temp, "w", encoding="utf-8", opener=lambda path, flags: os.open(path, flags, 0o600)) as out:
                        out.write(json.dumps(existing, indent=2) + "\n")
                        out.flush()
                        os.fsync(out.fileno())
                    if (index.read_bytes() if index.exists() else None) != before:
                        raise ValueError("Index changed during import. Recheck and retry.")
                    os.replace(temp, index)
            _fsync_dir(media)
        return counts, len(added), len(pending)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archives", type=Path, nargs="+")
    parser.add_argument("--media", type=Path, required=True, help="External preview directory")
    parser.add_argument("--write", action="store_true", help="Import after visual review")
    parser.add_argument("--slug", action="append", help="Import only this reviewed slug. Repeat for more.")
    args = parser.parse_args()
    refs = json.loads((ROOT / "data/references.json").read_bytes())["references"]
    try:
        counts, added, files = import_previews(
            args.archives, args.media, {r["slug"]: r for r in refs}, args.write, set(args.slug) if args.slug else None)
    except (BadZipFile, KeyError, ValueError, OSError, TypeError) as exc:
        parser.error(str(exc))
    print("Imported" if args.write else "Dry run", f"— {counts['observed']} observed, "
          f"{counts['partial']} partial, {added} new entries, {files} new files")


if __name__ == "__main__":
    main()
