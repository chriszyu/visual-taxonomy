"""Stdlib unit tests for sync_entries.py, generate_taxonomy_index.py, and capture_thumbs.py."""

import http.server
import inspect
import tempfile
import threading
import unittest
from pathlib import Path
from unittest import mock

from scripts import capture_thumbs, generate_taxonomy_index, sync_entries


class SyncEntriesTests(unittest.TestCase):
    def test_parse_frontmatter_scalars_colons_and_lists(self):
        text = (
            "---\n"
            'title: "Alpha: Beta Study"\n'
            "source: https://example.org/work\n"
            'tags: [type, minimal, "high: key"]\n'
            "techniques: [chromatic-anchor, scale-dominance]\n"
            "# comment line\n"
            "---\n"
            "## What it is\n"
            "A focused specimen.\n\n"
            "## Why it works\n"
            "One hue breaks the field.\n"
        )
        fm, body = sync_entries.parse_frontmatter(text, Path("entries/demo/index.md"))
        self.assertEqual(fm["title"], "Alpha: Beta Study")
        self.assertEqual(fm["source"], "https://example.org/work")
        self.assertEqual(fm["tags"], ["type", "minimal", "high: key"])
        self.assertEqual(fm["techniques"], ["chromatic-anchor", "scale-dominance"])
        sections = sync_entries.parse_sections(body)
        self.assertEqual(sections["what it is"], "A focused specimen.")
        self.assertEqual(sections["why it works"], "One hue breaks the field.")

    def test_parse_frontmatter_rejects_missing_fence(self):
        with self.assertRaises(ValueError):
            sync_entries.parse_frontmatter("title: no fence\n", Path("entries/bad/index.md"))

    def test_normalize_url_strips_www_and_trailing_slash(self):
        self.assertEqual(
            sync_entries.normalize_url("HTTPS://www.Example.org/work/"),
            "example.org/work",
        )
        self.assertEqual(sync_entries.normalize_url(""), "")

    def test_build_references_catches_unknown_move_and_duplicate_url(self):
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            entries = base / "entries"
            for slug, move in (("one", "known-move"), ("two", "bad-move")):
                folder = entries / slug
                folder.mkdir(parents=True)
                (folder / "index.md").write_text(
                    "---\n"
                    f"title: {slug}\n"
                    "source: https://example.org/same\n"
                    "tags: [demo]\n"
                    f"techniques: [{move}]\n"
                    "---\n",
                    encoding="utf-8",
                )
            taxonomy = {
                "operations": [
                    {"id": "op", "domains": [{"id": "dom", "techniques": [{"id": "known-move", "name": "Known Move"}]}]}
                ]
            }
            tax_path = base / "taxonomy.json"
            import json
            tax_path.write_text(json.dumps(taxonomy), encoding="utf-8")
            with mock.patch.object(sync_entries, "ENTRIES_DIR", entries), \
                 mock.patch.object(sync_entries, "TAXONOMY_PATH", tax_path), \
                 mock.patch.object(sync_entries, "THUMBS_DIR", base / "thumbs"):
                _, errors = sync_entries.build_references()
            self.assertTrue(any("unknown technique id 'bad-move'" in e for e in errors))
            self.assertTrue(any("duplicate canonical source URL" in e for e in errors))


class GenerateTaxonomyIndexTests(unittest.TestCase):
    def test_render_escapes_html_and_emits_counts(self):
        sample = {
            "version": "2.0.0",
            "operations": [
                {
                    "id": "orient",
                    "name": "Orient <script>alert(1)</script>",
                    "question": "Where am I?",
                    "description": "Set the frame.",
                    "use_when_brief_needs": "Opening clarity.",
                    "sequences": [],
                    "domains": [
                        {
                            "id": "spatial",
                            "name": "Spatial",
                            "description": "Grid & room.",
                            "choose_when": "Reader needs a map.",
                            "techniques": [
                                {
                                    "id": "spatial-index",
                                    "name": "Spatial Index",
                                    "definition": "Lay out options in space.",
                                    "trigger": "Comparing many items.",
                                    "avoid_when": "Only one focal beat.",
                                    "intensity": "minimal",
                                    "beats": ["opening"],
                                    "pairs_with": [],
                                    "sequence": {"before": [], "after": []},
                                }
                            ],
                        }
                    ],
                }
            ],
        }
        html_out = generate_taxonomy_index.render(sample)
        self.assertNotIn("<script>alert(1)</script>", html_out)
        self.assertIn("&lt;script&gt;alert(1)&lt;/script&gt;", html_out)
        self.assertIn("Version 2.0.0 · 1 intents · 1 decision routes · 1 techniques", html_out)
        self.assertIn('id="spatial-index"', html_out)


class CaptureThumbsTests(unittest.TestCase):
    def test_validate_http_url(self):
        self.assertEqual(capture_thumbs.validate_http_url("https://example.com/a.jpg"), "https://example.com/a.jpg")
        for bad in (
            "file:///etc/passwd",
            "ftp://example.com/a.jpg",
            "https://user:pass@example.com/a.jpg",
            "http://127.0.0.1/a.jpg",
            "http://localhost/a.jpg",
            "https://10.0.0.5/a.jpg",
            "https://169.254.169.254/latest/meta-data/",
            "https://printer.local/image.png",
        ):
            with self.subTest(url=bad), self.assertRaises(capture_thumbs.Skip):
                capture_thumbs.validate_http_url(bad)

    def test_extract_meta_image_and_bot_gate(self):
        doc = '<meta property="og:image" content="/preview.png?v=1">'
        self.assertEqual(
            capture_thumbs.extract_meta_image(doc, "https://example.com/page"),
            "https://example.com/preview.png?v=1",
        )
        self.assertTrue(capture_thumbs.is_bot_gate("Just a moment...", ""))
        self.assertFalse(capture_thumbs.is_bot_gate("Studio Archive", "Portfolio work"))

    def test_check_robots_respects_disallow_redirect_and_404(self):
        state = {"mode": "allow"}

        class Handler(http.server.BaseHTTPRequestHandler):
            def do_GET(self):
                if state["mode"] == "404":
                    self.send_response(404)
                    self.end_headers()
                elif state["mode"] == "redirect":
                    self.send_response(302)
                    self.send_header("Location", "/other")
                    self.end_headers()
                elif state["mode"] == "disallow":
                    body = b"User-agent: *\nDisallow: /\n"
                    self.send_response(200)
                    self.send_header("Content-Type", "text/plain")
                    self.send_header("Content-Length", str(len(body)))
                    self.end_headers()
                    self.wfile.write(body)
                else:
                    body = b"User-agent: *\nAllow: /\n"
                    self.send_response(200)
                    self.send_header("Content-Type", "text/plain")
                    self.send_header("Content-Length", str(len(body)))
                    self.end_headers()
                    self.wfile.write(body)

            def log_message(self, *args):
                pass

        server = http.server.HTTPServer(("127.0.0.1", 0), Handler)
        port = server.server_address[1]
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            # Patch validate_http_url only for the loopback test server URL.
            with mock.patch.object(capture_thumbs, "validate_http_url", side_effect=lambda u: u):
                url = f"http://127.0.0.1:{port}/page"
                state["mode"] = "allow"
                capture_thumbs.check_robots(url)
                state["mode"] = "404"
                capture_thumbs.check_robots(url)
                state["mode"] = "disallow"
                with self.assertRaises(capture_thumbs.Skip):
                    capture_thumbs.check_robots(url)
                state["mode"] = "redirect"
                with self.assertRaises(capture_thumbs.Skip):
                    capture_thumbs.check_robots(url)
        finally:
            server.shutdown()
            server.server_close()

    def test_screenshot_playwright_uses_save_image_fallback(self):
        source = inspect.getsource(capture_thumbs.screenshot_playwright)
        self.assertIn("save_image(raw, out_path)", source)
        self.assertNotIn("Image.open(", source)


if __name__ == "__main__":
    unittest.main()
