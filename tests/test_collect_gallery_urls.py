"""Offline unit tests for scripts/collect_gallery_urls.py (zero network calls)."""

from __future__ import annotations

import json
import sys
import tempfile
import unittest
from unittest.mock import patch
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import collect_gallery_urls as cg  # noqa: E402


class TestGalleryCollector(unittest.TestCase):
    def test_clean_and_normalize_url_strips_tracking(self) -> None:
        raw = "https://www.Example.com/work/?ref=minimal.gallery&utm_source=feed&keep=1#top"
        self.assertEqual(cg.clean_url(raw), "https://www.Example.com/work/?keep=1")
        self.assertEqual(cg.normalize_url(raw), "example.com/work")

    def test_robot_parser_blocks_disallowed_paths(self) -> None:
        robots = "User-agent: *\nDisallow: /api/\nDisallow: /private/\n"
        rp = cg.build_robot_parser("https://example.com/", robots)
        self.assertTrue(rp.can_fetch(cg.USER_AGENT, "https://example.com/"))
        self.assertFalse(rp.can_fetch(cg.USER_AGENT, "https://example.com/api/items"))
        rp_open = cg.build_robot_parser("https://example.com/", None)
        self.assertTrue(rp_open.can_fetch(cg.USER_AGENT, "https://example.com/anything"))

    def test_bot_gate_detection(self) -> None:
        self.assertTrue(cg.is_bot_gate("<title>Just a moment...</title> cf-browser-verification"))
        self.assertFalse(cg.is_bot_gate("<html><title>Minimal Gallery</title><body>Studio</body></html>"))

    def test_parse_minimal_html_filters_internal_and_assets(self) -> None:
        html = """
        <a href="https://atmos.earth/?ref=minimal.gallery">Atmos</a>
        <a href="https://minimal.gallery/about/?ref=minimal.gallery">About</a>
        <a href="https://cdn.example.com/style.css?ref=minimal.gallery">CSS</a>
        <a href="https://studio.example/?ref=minimal.gallery">Studio Example</a>
        """
        items = cg.parse_minimal_html(html, today="2026-12-27")
        self.assertEqual([i["url"] for i in items], ["https://atmos.earth/", "https://studio.example/"])
        self.assertEqual([i["title"] for i in items], ["Atmos", "Studio Example"])

    def test_parse_deadsimple_html_uses_img_alt(self) -> None:
        html = """
        <a href="https://soff.es/?ref=deadsimplesites" target="_blank">
          <img alt="Screenshot of Sam Soffes" src="thumb.jpg">
        </a>
        <a href="https://x.com/deadsimple?ref=deadsimplesites">X</a>
        """
        items = cg.parse_deadsimple_html(html, today="2026-12-27")
        self.assertEqual(len(items), 1)
        self.assertEqual(items[0]["url"], "https://soff.es/")
        self.assertEqual(items[0]["title"], "Sam Soffes")

    def test_parse_hoverstates_html_pairs_rss_notes(self) -> None:
        rss = """<?xml version="1.0" encoding="UTF-8"?>
        <rss version="2.0"><channel><item>
          <title>Soft Labor</title>
          <link>https://hoverstat.es/features/soft-labor</link>
          <description><![CDATA[Fuzzy typography SVG editorial interaction.]]></description>
        </item></channel></rss>"""
        html = """
        <a href="https://www.softlabor.biz/" class="link truncate">www.softlabor.biz</a>
        <a href="https://othermeans.us/" class="link truncate">othermeans.us</a>
        """
        meta = cg.parse_hoverstates_rss(rss)
        items = cg.parse_hoverstates_html(html, rss_meta=meta, today="2026-12-27")
        self.assertEqual(len(items), 2)
        self.assertEqual(items[0]["title"], "Soft Labor")
        self.assertIn("Fuzzy typography", items[0]["notes"])
        self.assertEqual(items[0]["gallery_url"], "https://hoverstat.es/features/soft-labor")

    def test_dedupe_against_entries_and_archive(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            t = Path(tmp)
            e_dir = t / "entries" / "demo"
            e_dir.mkdir(parents=True)
            (e_dir / "index.md").write_text(
                '---\ntitle: "Demo"\nsource: "https://existing.example/"\n---\n',
                encoding="utf-8",
            )
            archive = t / "ux-resources.json"
            archive.write_text(json.dumps([{"url": "https://www.archived.example/path"}]), encoding="utf-8")
            existing = cg.load_existing_keys(e_dir.parent, archive)
            kept, skipped = cg.dedupe_candidates(
                [
                    {"url": "https://existing.example/?ref=minimal.gallery", "title": "Dup1"},
                    {"url": "https://archived.example/path/", "title": "Dup2"},
                    {"url": "https://fresh.example/", "title": "Fresh"},
                    {"url": "https://www.fresh.example/", "title": "DupInBatch"},
                ],
                existing,
            )
            self.assertEqual(skipped, 3)
            self.assertEqual([k["title"] for k in kept], ["Fresh"])

    def test_failed_robots_check_stops_discovery(self):
        for status in (0, 403, 429, 503):
            with patch.object(cg, "fetch_text", return_value=(status, "", "")) as fetch:
                self.assertEqual(cg.collect_source("minimal", 1, "")[0], [])
                fetch.assert_called_once()

    def test_sitemap_only_credits_featured_destination(self):
        home = cg.GALLERIES["minimal"]["home"]
        pages = [
            f"<sitemapindex><loc>{home}wp-sitemap-posts-post-1.xml</loc></sitemapindex>",
            f"<urlset><loc>{home}old/</loc><loc>{home}new/</loc></urlset>",
            '<h1>New</h1><a class="single-post-gallery-button" href="https://new.example/?ref=minimal.gallery">Visit</a>'
            '<a href="https://related.example/?ref=minimal.gallery">Related</a>',
        ]
        with patch.object(cg, "fetch_text", side_effect=[(200, "", page) for page in pages]):
            rows = cg.minimal_posts(cg.build_robot_parser(home, None), 0, "", 1)
        self.assertEqual([(r["url"], r["gallery_url"]) for r in rows], [("https://new.example/", home + "new/")])

    def test_partial_title_does_not_transfer_notes(self):
        html = '<a href="https://art.example/" class="link">art.example</a>'
        rows = cg.parse_hoverstates_html(html, {"art studio": {"notes": "unrelated"}})
        self.assertEqual(rows[0]["notes"], "")

    def test_format_csv(self) -> None:
        out = cg.format_csv([{
            "url": "https://fresh.example/",
            "title": "Fresh, Studio",
            "source_gallery": "minimal",
            "gallery_url": "https://minimal.gallery/",
            "gallery_tags": ["minimal", "type"],
            "notes": "",
            "discovered_date": "2026-12-27",
        }])
        self.assertIn('"Fresh, Studio"', out)
        self.assertIn('"minimal,type"', out)


if __name__ == "__main__":
    unittest.main()
