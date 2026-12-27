"""Synthetic archive tests for the optional Pillow importer."""

import io
import json
import tempfile
import unittest
from pathlib import Path
from zipfile import ZipFile

from PIL import Image

from scripts.import_previews import ROOT, import_previews


class ImportTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.base = Path(tmp.name)
        self.media = self.base / "private"
        self.refs = {"example": dict(creator="Demo", source_post="https://example.org/post",
                                     technique_ids=["match-cut"])}
        self.item = dict(slug="example", creator="Demo", move="match-cut", dimensions=[900, 450],
                         instagram_url="https://example.org/post", format="JPEG", selection_status="partial")

    def batch(self, name="example.jpg", **changes):
        item = {**self.item, **changes}
        path = self.base / "batch.zip"
        data = io.BytesIO()
        Image.new("RGB", (900, 450), "red").save(data, "JPEG", comment=b"private")
        with ZipFile(path, "w") as archive:
            archive.writestr("manifest.json", json.dumps({name: item}))
            archive.writestr(name, data.getvalue())
        return path

    def test_review_then_import_and_retry(self):
        batch = self.batch()
        self.assertEqual(import_previews([batch], self.media, self.refs), ({"partial": 1}, 1, 2))
        self.assertFalse(self.media.exists())
        self.media.mkdir()
        index = self.media / "index.json"
        index.write_text('{"slugs":["prior"],"sample":["prior"]}')
        import_previews([batch], self.media, self.refs, write=True)
        self.assertEqual(json.loads(index.read_text()), {"slugs": ["prior", "example"], "sample": ["prior"]})
        for size, dimensions in (("small", (160, 80)), ("large", (800, 400))):
            with Image.open(self.media / f"example-{size}.webp") as image:
                image.load()
                self.assertEqual(image.size, dimensions)
                self.assertEqual(image.format, "WEBP")
                self.assertNotIn("comment", image.info)
        self.assertEqual(import_previews([batch], self.media, self.refs, write=True), ({"partial": 1}, 0, 0))

    def test_reject_invalid_inputs_before_writing(self):
        for changes in (dict(name="../example.jpg"), dict(instagram_url="https://example.org/other"),
                        dict(creator="Other"), dict(move="other"), dict(dimensions=[100, 100]),
                        dict(format="PNG"), dict(selection_status="skipped")):
            with self.subTest(changes=changes), self.assertRaises(ValueError):
                import_previews([self.batch(**changes)], self.media, self.refs, write=True)
        batch = self.batch()
        with self.assertRaisesRegex(ValueError, "Duplicate selection"):
            import_previews([batch, batch], self.media, self.refs, write=True)
        with self.assertRaisesRegex(ValueError, "outside"):
            import_previews([batch], ROOT / "assets", self.refs, write=True)
        self.refs["example"]["image_url"] = "assets/thumbs/example.webp"
        with self.assertRaisesRegex(ValueError, "public image"):
            import_previews([batch], self.media, self.refs, write=True)
        self.assertFalse(self.media.exists())

    def test_late_archive_error_leaves_prior_batch_unwritten(self):
        first = self.batch().rename(self.base / "first.zip")
        second = self.batch()
        with ZipFile(second, "a") as archive:
            archive.writestr("unlisted.jpg", b"unexpected")
        with self.assertRaisesRegex(ValueError, "Manifest does not match"):
            import_previews([first, second], self.media, self.refs, write=True)
        self.assertFalse(self.media.exists())

    def test_missing_size_can_be_repaired_without_changing_index(self):
        batch = self.batch()
        import_previews([batch], self.media, self.refs, write=True)
        index = self.media / "index.json"
        before = index.read_bytes()
        small = self.media / "example-small.webp"
        small.unlink()
        self.assertEqual(import_previews([batch], self.media, self.refs, write=True), ({"partial": 1}, 0, 1))
        self.assertTrue(small.is_file())
        self.assertEqual(index.read_bytes(), before)

    def test_select_reviewed_entries_only(self):
        first = self.batch().rename(self.base / "first.zip")
        second = self.batch(name="other.jpg", slug="other")
        paths = [first, second]
        with self.assertRaisesRegex(ValueError, "absent"):
            import_previews(paths, self.media, self.refs, True, {"example", "typo"})
        self.assertFalse(self.media.exists())
        import_previews(paths, self.media, self.refs, True, {"example"})
        self.assertEqual(json.loads((self.media / "index.json").read_text())["slugs"], ["example"])
        self.assertFalse((self.media / "other-small.webp").exists())

    def test_existing_pair_conflict_leaves_directory_unchanged(self):
        self.media.mkdir()
        dest = self.media / "example-large.webp"
        dest.write_bytes(b"already here")
        with self.assertRaisesRegex(ValueError, "Refusing to replace"):
            import_previews([self.batch()], self.media, self.refs, write=True)
        self.assertEqual(list(self.media.iterdir()), [dest])
        self.assertEqual(dest.read_bytes(), b"already here")
