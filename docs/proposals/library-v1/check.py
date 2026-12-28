"""Executable examples for the proposed contract. Only use on synthetic fixtures."""
import hashlib
import json
import shutil
import tempfile
import unittest
from pathlib import Path

from jsonschema import Draft202012Validator, FormatChecker, ValidationError

HERE = Path(__file__).resolve().parent
EXAMPLES = HERE / "examples"


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


SCHEMA = read(HERE / "schema.json")
TAXONOMY = read(HERE.parents[2] / "data/taxonomy.json")
MOVES = {move["id"] for op in TAXONOMY["operations"]
         for domain in op["domains"] for move in domain["techniques"]}


def validate(value, section=None):
    schema = SCHEMA if not section else {
        "$defs": SCHEMA["$defs"], "$ref": f"#/$defs/{section}"
    }
    Draft202012Validator(schema, format_checker=FormatChecker()).validate(value)


def check_links(records, analyses):
    validate(records, "references")
    ids = {record["id"] for record in records}
    if len(ids) != len(records):
        raise ValueError("Duplicate reference ID")
    for record in records:
        if set(record["technique_ids"]) - MOVES:
            raise ValueError("Unknown move")
    for name, rows in analyses.items():
        validate(rows, name)
        if len({row["id"] for row in rows}) != len(rows):
            raise ValueError("Duplicate profile")
        for row in rows:
            if row["id"] not in ids:
                raise ValueError("Orphan profile")
            moves = row.get("candidate_moves", [])
            if set(moves) - MOVES or (moves and row.get("scope") == "missing"):
                raise ValueError("Unsupported proposal")


def inspect_fixture(root):
    manifest = read(root / "manifest.json")
    validate(manifest)
    records = read(root / manifest["references"])
    analyses = {name: read(root / manifest[name]) for name in ("visual", "storytelling")
                if name in manifest}
    check_links(records, analyses)
    missing = []
    digests = {}
    for record in records:
        for field in ("thumbnail", "preview"):
            if field not in record:
                continue
            path = root / record[field]
            if not path.resolve().is_relative_to(root.resolve()):
                raise ValueError("Media escapes library")
            if not path.is_file():
                missing.append(record["id"])
            elif field == "thumbnail":
                digests[record["id"]] = hashlib.sha256(path.read_bytes()).hexdigest()
    stale = [row["id"] for row in analyses.get("visual", [])
             if digests.get(row["id"]) != row["digest"]]
    return manifest, records, analyses, missing, stale


class ContractExamples(unittest.TestCase):
    def setUp(self):
        self.accent = EXAMPLES / "accent"
        self.motion = EXAMPLES / "motion"
        self.manifest, self.records, self.analyses, _, _ = inspect_fixture(self.accent)

    def test_schema_and_empty_library(self):
        Draft202012Validator.check_schema(SCHEMA)
        self.assertEqual(TAXONOMY["version"], self.manifest["taxonomy_version"])
        check_links([], {})

    def test_transfer_and_backup(self):
        with tempfile.TemporaryDirectory() as temp:
            for folder in (self.accent, self.motion):
                before = inspect_fixture(folder)
                self.assertEqual(before[-2:], ([], []))
                archive = shutil.make_archive(str(Path(temp) / folder.name), "zip", folder)
                restored = Path(temp) / "moved" / folder.name
                shutil.unpack_archive(archive, restored)
                self.assertEqual(inspect_fixture(restored), before)

    def test_library_identity_and_provenance(self):
        other, records, *_ = inspect_fixture(self.motion)
        self.assertEqual(self.records[0]["id"], records[0]["id"])
        self.assertNotEqual(self.manifest["library_id"], other["library_id"])
        self.assertEqual(len(self.records[0]["sources"]), 2)
        self.assertEqual(records[0]["technique_ids"], [])

    def test_versions_and_paths(self):
        for field in ("format_version", "taxonomy_version"):
            with self.assertRaises(ValidationError):
                validate({**self.manifest, field: "99.0.0"})
        for path in ("/tmp/file.png", "../file.png", "media/thumbnails/../a.jpg",
                     "media/thumbnails/%2e%2e/x.png", "https://example.org/a.png",
                     "media\\thumbnails\\x.png", "media/thumbnails/a.png?token=example"):
            with self.subTest(path=path), self.assertRaises(ValidationError):
                validate([{**self.records[0], "thumbnail": path}], "references")

    def test_missing_stale_and_linked_media(self):
        with tempfile.TemporaryDirectory() as temp:
            moved = shutil.copytree(self.accent, Path(temp) / "library")
            thumbnail = moved / self.records[0]["thumbnail"]
            thumbnail.rename(Path(temp) / "outside.png")
            self.assertEqual(inspect_fixture(moved)[-2:], (["study-1"], ["study-1"]))
            thumbnail.symlink_to(Path(temp) / "outside.png")
            with self.assertRaisesRegex(ValueError, "escapes"):
                inspect_fixture(moved)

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
