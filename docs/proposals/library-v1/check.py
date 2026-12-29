"""Executable examples for the proposed contract. Only use on synthetic fixtures."""
import hashlib
import json
import os
import shutil
import stat
import tempfile
import unittest
from pathlib import Path
from zipfile import ZipFile

from jsonschema import Draft202012Validator, FormatChecker, ValidationError

HERE = Path(__file__).resolve().parent
EXAMPLES = HERE / "examples"


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def read_jsonl(path):
    rows = []
    for line in path.read_text(encoding="utf-8").splitlines():
        if line.strip():
            rows.append(json.loads(line))
    return rows


SCHEMA = read(HERE / "schema.json")
TAXONOMY_PATH = HERE.parents[2] / "data/taxonomy.json"
TAXONOMY = read(TAXONOMY_PATH)
MOVES = {move["id"] for op in TAXONOMY["operations"]
         for domain in op["domains"] for move in domain["techniques"]}


def validate(value, section=None):
    schema = SCHEMA if not section else {
        "$defs": SCHEMA["$defs"], "$ref": f"#/$defs/{section}"
    }
    Draft202012Validator(schema, format_checker=FormatChecker()).validate(value)


def assert_safe_regular_file(root, rel_path):
    """Reject symlinks on any path component (internal or external), non-regular files, and hardlinks."""
    root_resolved = root.resolve()
    parts = Path(rel_path).parts
    if not parts or Path(rel_path).is_absolute() or ".." in parts:
        raise ValueError("Unsafe relative path")
    cursor = root
    for part in parts:
        cursor = cursor / part
        if cursor.is_symlink():
            raise ValueError(f"Symlink refused: {rel_path}")
    resolved = cursor.resolve()
    if not resolved.is_relative_to(root_resolved):
        raise ValueError("Media escapes library")
    if not cursor.exists():
        return None
    flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0)
    fd = os.open(cursor, flags)
    try:
        info = os.fstat(fd)
        if not stat.S_ISREG(info.st_mode):
            raise ValueError(f"Non-regular file refused: {rel_path}")
        if info.st_nlink != 1:
            raise ValueError(f"Hardlink refused: {rel_path}")
        with os.fdopen(fd, "rb", closefd=False) as handle:
            return handle.read()
    finally:
        os.close(fd)


def check_links(records, analyses, review_events=None, allowed_moves=MOVES):
    validate(records, "references")
    ids = {record["id"] for record in records}
    if len(ids) != len(records):
        raise ValueError("Duplicate reference ID")
    for record in records:
        if set(record["technique_ids"]) - allowed_moves:
            raise ValueError("Unknown move")
    for name, rows in analyses.items():
        validate(rows, name)
        if name == "visual":
            if len({(row["id"], row.get("source_field", "thumbnail")) for row in rows}) != len(rows):
                raise ValueError("Duplicate visual profile")
        elif name == "storytelling":
            if len({row["proposal_id"] for row in rows}) != len(rows):
                raise ValueError("Duplicate proposal ID")
        for row in rows:
            if row["id"] not in ids:
                raise ValueError("Orphan profile")
            moves = row.get("candidate_moves", [])
            if set(moves) - allowed_moves or (moves and row.get("scope") == "missing"):
                raise ValueError("Unsupported proposal")
    if review_events is not None:
        seen_events = set()
        for event in review_events:
            validate(event, "review_event")
            if event["event_id"] in seen_events:
                raise ValueError("Duplicate review event ID")
            seen_events.add(event["event_id"])
            if event["reference_id"] not in ids:
                raise ValueError("Orphan review event")
            if set(event["candidate_moves"]) - allowed_moves:
                raise ValueError("Unknown move in review event")


def inspect_fixture(root, taxonomy_path=None):
    manifest_bytes = assert_safe_regular_file(root, "manifest.json")
    if manifest_bytes is None:
        raise ValueError("Missing manifest.json")
    manifest = json.loads(manifest_bytes.decode("utf-8"))
    validate(manifest)

    if taxonomy_path is not None:
        tax = read(taxonomy_path)
        allowed_moves = {m["id"] for op in tax["operations"]
                         for d in op["domains"] for m in d["techniques"]}
    else:
        bundled = assert_safe_regular_file(root, "taxonomy.json")
        if bundled is not None:
            tax = json.loads(bundled.decode("utf-8"))
            allowed_moves = {m["id"] for op in tax["operations"]
                             for d in op["domains"] for m in d["techniques"]}
        else:
            allowed_moves = MOVES

    refs_bytes = assert_safe_regular_file(root, manifest["references"])
    records = json.loads(refs_bytes.decode("utf-8"))
    analyses = {}
    for name in ("visual", "storytelling"):
        if name in manifest:
            raw = assert_safe_regular_file(root, manifest[name])
            analyses[name] = json.loads(raw.decode("utf-8"))
    review_events = None
    if "review" in manifest:
        raw_review = assert_safe_regular_file(root, manifest["review"])
        review_events = [json.loads(line) for line in raw_review.decode("utf-8").splitlines() if line.strip()]

    check_links(records, analyses, review_events=review_events, allowed_moves=allowed_moves)

    missing = []
    digests = {}
    for record in records:
        for field in ("thumbnail", "preview"):
            if field not in record:
                continue
            data = assert_safe_regular_file(root, record[field])
            if data is None:
                missing.append(record["id"])
            else:
                digests[(record["id"], field)] = hashlib.sha256(data).hexdigest()

    stale_visual = [
        row["id"] for row in analyses.get("visual", [])
        if digests.get((row["id"], row.get("source_field", "thumbnail"))) != row["digest"]
    ]
    stale_story = [
        row["proposal_id"] for row in analyses.get("storytelling", [])
        if row.get("scope") != "missing"
        and row.get("media_digest") not in (
            digests.get((row["id"], "thumbnail")),
            digests.get((row["id"], "preview")),
        )
    ]
    return manifest, records, analyses, missing, stale_visual, stale_story


class ContractExamples(unittest.TestCase):
    def setUp(self):
        self.accent = EXAMPLES / "accent"
        self.motion = EXAMPLES / "motion"
        self.manifest, self.records, self.analyses, _, _, _ = inspect_fixture(self.accent)

    def test_schema_and_empty_library(self):
        Draft202012Validator.check_schema(SCHEMA)
        self.assertEqual(TAXONOMY["version"], self.manifest["taxonomy_version"])
        check_links([], {}, review_events=[])

    def test_transfer_and_offline_backup_with_taxonomy(self):
        with tempfile.TemporaryDirectory() as temp:
            for folder in (self.accent, self.motion):
                before = inspect_fixture(folder)
                self.assertEqual(before[-3:], ([], [], []))
                archive = Path(temp) / f"{folder.name}.zip"
                with ZipFile(archive, "w") as zf:
                    for item in folder.rglob("*"):
                        if item.is_file():
                            zf.write(item, item.relative_to(folder))
                    zf.write(TAXONOMY_PATH, "taxonomy.json")
                restored = Path(temp) / "moved" / folder.name
                with ZipFile(archive, "r") as zf:
                    zf.extractall(restored)
                # Verify offline restore validates against the bundled taxonomy.json.
                self.assertTrue((restored / "taxonomy.json").is_file())
                self.assertEqual(inspect_fixture(restored), before)

    def test_library_identity_and_provenance(self):
        other, records, *_ = inspect_fixture(self.motion)
        self.assertEqual(self.records[0]["id"], records[0]["id"])
        self.assertNotEqual(self.manifest["library_id"], other["library_id"])
        self.assertEqual(len(self.records[0]["sources"]), 2)
        self.assertEqual(records[0]["technique_ids"], [])

    def test_versions_paths_avif_and_safe_urls(self):
        for field in ("format_version", "taxonomy_version"):
            with self.assertRaises(ValidationError):
                validate({**self.manifest, field: "99.0.0"})
        # .avif is aligned with scripts/preview.mjs.
        validate([{**self.records[0], "thumbnail": "media/thumbnails/strip.avif"}], "references")
        for path in ("/tmp/file.png", "../file.png", "media/thumbnails/../a.jpg",
                     "media/thumbnails/%2e%2e/x.png", "https://example.org/a.png",
                     "media\\thumbnails\\x.png", "media/thumbnails/a.png?token=example"):
            with self.subTest(path=path), self.assertRaises(ValidationError):
                validate([{**self.records[0], "thumbnail": path}], "references")
        for bad_url in (
            "https://user:pass@example.org/pin",
            "https://example.org/pin?X-Amz-Signature=deadbeef",
            "https://example.org/pin?a=1&token=secret",
        ):
            bad_source = {**self.records[0]["sources"][0], "url": bad_url}
            with self.subTest(url=bad_url), self.assertRaises(ValidationError):
                validate([{**self.records[0], "sources": [bad_source]}], "references")

    def test_missing_stale_symlinks_and_hardlinks(self):
        with tempfile.TemporaryDirectory() as temp:
            moved = shutil.copytree(self.accent, Path(temp) / "library")
            thumbnail = moved / self.records[0]["thumbnail"]
            outside = Path(temp) / "outside.png"
            thumbnail.rename(outside)
            self.assertEqual(inspect_fixture(moved)[-3:], (["study-1"], ["study-1"], ["p-synthetic-1"]))
            # External symlink refused.
            thumbnail.symlink_to(outside)
            with self.assertRaisesRegex(ValueError, "Symlink refused"):
                inspect_fixture(moved)
            thumbnail.unlink()
            # Internal symlink pointing inside library also refused.
            thumbnail.symlink_to(moved / "manifest.json")
            with self.assertRaisesRegex(ValueError, "Symlink refused"):
                inspect_fixture(moved)
            thumbnail.unlink()
            # Hardlink refused.
            os.link(outside, thumbnail)
            with self.assertRaisesRegex(ValueError, "Hardlink refused"):
                inspect_fixture(moved)
            thumbnail.unlink()
            # Symlinked directory refused.
            media_dir = moved / "media"
            shutil.move(str(media_dir), str(Path(temp) / "real-media"))
            media_dir.symlink_to(Path(temp) / "real-media")
            with self.assertRaisesRegex(ValueError, "Symlink refused"):
                inspect_fixture(moved)

    def test_competing_proposals_and_review_fk(self):
        p1 = self.analyses["storytelling"][0]
        p2 = {**p1, "proposal_id": "p-synthetic-2", "model": "second-reviewer", "candidate_moves": ["scale-dominance"]}
        check_links(self.records, {"storytelling": [p1, p2]})
        with self.assertRaisesRegex(ValueError, "Duplicate proposal"):
            check_links(self.records, {"storytelling": [p1, p1]})
        review = read_jsonl(self.accent / "review/editorial.jsonl")
        check_links(self.records, self.analyses, review_events=review)
        with self.assertRaisesRegex(ValueError, "Orphan review event"):
            check_links(self.records, self.analyses, review_events=[{**review[0], "reference_id": "missing-id"}])

    def test_public_export_allowlist(self):
        exported = {
            "format_version": "1.0.0",
            "taxonomy_version": "2.0.0",
            "exported_at": "2026-01-01T00:00:00Z",
            "references": [{
                "public_id": "pub-1",
                "title": "One red endpoint",
                "technique_ids": ["chromatic-anchor"],
                "medium": "illustration",
                "credit": "Example Studio",
                "url": "https://example.org/pin",
            }],
        }
        validate(exported, "public_export")
        for leaked_field in ("notes", "provenance", "collection", "id"):
            bad = {**exported, "references": [{**exported["references"][0], leaked_field: "private"}]}
            with self.subTest(field=leaked_field), self.assertRaises(ValidationError):
                validate(bad, "public_export")

    def test_reject_invalid_links(self):
        with self.assertRaisesRegex(ValueError, "Duplicate reference"):
            check_links(self.records * 2, {})
        with self.assertRaisesRegex(ValueError, "Unknown move"):
            check_links([{**self.records[0], "technique_ids": ["made-up"]}], {})
        with self.assertRaisesRegex(ValueError, "Orphan"):
            check_links([], self.analyses)
        self.analyses["storytelling"][0]["scope"] = "missing"
        with self.assertRaisesRegex(ValueError, "Unsupported"):
            check_links(self.records, self.analyses)

    def test_incoming_unclassified_sources(self):
        batch = read(EXAMPLES / "batch.json")
        validate(batch, "batch")
        item, unavailable = batch["items"]
        self.assertEqual(item["source"]["platform"], "pinterest")
        self.assertEqual(unavailable["source"]["platform"], "instagram")
        self.assertNotIn("technique_ids", item)
        unavailable["file"] = "media/fallback.jpg"
        with self.assertRaises(ValidationError):
            validate(batch, "batch")


if __name__ == "__main__":
    unittest.main()
