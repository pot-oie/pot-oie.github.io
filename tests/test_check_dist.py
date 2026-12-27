import gzip
import hashlib
import json
import runpy
import tempfile
import unittest
from pathlib import Path

check_dist = runpy.run_path(str(Path(__file__).resolve().parents[1] / "scripts/check-dist.py"))["check_dist"]


class CheckDistTest(unittest.TestCase):
    def setUp(self):
        root = tempfile.TemporaryDirectory()
        self.addCleanup(root.cleanup)
        self.dist = Path(root.name)
        (self.dist / "blog").mkdir()
        (self.dist / "blog/index.html").write_text('<h2 id="归一化">Heading</h2>', encoding="utf-8")
        (self.dist / "index.html").write_text(
            '<a href="blog/#%E5%BD%92%E4%B8%80%E5%8C%96">target</a>'
            '<a href="https://other.example/missing">external</a>', encoding="utf-8"
        )
        self.feed = self.dist / "rss.xml"
        self.item = ("<item><guid>post</guid><link>https://example.org/blog/</link>"
                     "<pubDate>Wed, 28 Feb 2024 16:00:00 GMT</pubDate></item>")
        self.write_feed(self.item)
        self.contract = {
            "site": "https://example.org",
            "feedDates": {"post": "Wed, 28 Feb 2024 16:00:00 GMT"},
            "drafts": ["/blog/private/"],
            "sitemap": ["/", "/blog/"],
            "placeholder": "unfinished review",
        }
        (self.dist / "sitemap-index.xml").write_text(
            "<sitemapindex><sitemap><loc>https://example.org/sitemap-0.xml</loc></sitemap></sitemapindex>"
        )
        self.sitemap = self.dist / "sitemap-0.xml"
        self.sitemap.write_text(
            "<urlset><url><loc>https://example.org/</loc></url>"
            "<url><loc>https://example.org/blog/</loc></url></urlset>"
        )
        self.search = self.dist / "pagefind"
        (self.search / "fragment").mkdir(parents=True)
        (self.search / "index").mkdir()
        payload = b"\x81\x81\x82aa\x80"
        shard = "en_" + "".join(f"{b:x}" for b in hashlib.sha1(payload).digest())[:7]
        self.shard = self.search / "index" / (shard + ".pf_index")
        self.shard.write_bytes(gzip.compress(b"pagefind_dcd" + payload))
        meta = (b"\x85e1.4.0\x82\x82a0\x01\x82a1\x01\x81\x83aaazj" + shard.encode() + b"\x80\x80")
        meta_id = "en_" + "".join(f"{b:x}" for b in hashlib.sha1(meta).digest())[:13]
        (self.search / f"pagefind.{meta_id}.pf_meta").write_bytes(gzip.compress(b"pagefind_dcd" + meta))
        (self.search / "pagefind-entry.json").write_text(json.dumps({
            "languages": {"en": {"hash": meta_id, "page_count": 2, "wasm": "en"}},
        }))
        for name in ["pagefind.js", "wasm.en.pagefind"]:
            (self.search / name).write_text("fixture")
        for i, path in enumerate(self.contract["sitemap"]):
            self.write_fragment(i, path)

    def write_fragment(self, index, path):
        (self.search / f"fragment/{index}.pf_fragment").write_bytes(
            gzip.compress(b"pagefind_dcd" + json.dumps({"url": path}).encode())
        )

    def write_feed(self, contents):
        self.feed.write_text(
            f"<rss><channel><link>https://example.org/</link>{contents}</channel></rss>",
            encoding="utf-8",
        )

    def test_validates_local_fragment_and_ignores_external_links(self):
        check_dist(self.dist, self.contract)

    def test_rejects_missing_empty_corrupt_and_swapped_search_shards(self):
        for content in (None, b"", b"bad", gzip.compress(b"pagefind_dcdwrong")):
            with self.subTest(content=content):
                if content is None:
                    self.shard.unlink()
                else:
                    self.shard.write_bytes(content)
                with self.assertRaisesRegex(SystemExit, "pf_index"):
                    check_dist(self.dist, self.contract)

    def test_reports_broken_relative_links_and_anchors(self):
        (self.dist / "index.html").write_text('<a href="toconnect">a</a><a href="/blog/#bad">b</a>')
        with self.assertRaises(SystemExit) as result:
            check_dist(self.dist, self.contract)
        self.assertIn("missing target", str(result.exception))
        self.assertIn("missing anchor", str(result.exception))

    def test_rejects_colliding_or_missing_guids_and_dangling_feed_links(self):
        for content, error in [
            (self.item * 2, "duplicate GUID"),
            (self.item.replace("28 Feb", "27 Feb"), "publication date"),
            (self.item.replace(">post<", ">other<"), "missing entry"),

            (self.item.replace("<guid>post</guid>", ""), "expected one GUID"),
            (self.item.replace("/blog/", "/blog/#wrong"), "missing anchor"),
        ]:
            with self.subTest(error=error):
                self.write_feed(content)
                with self.assertRaisesRegex(SystemExit, error):
                    check_dist(self.dist, self.contract)

    def test_checks_downloads_responsive_images_css_and_script_assets(self):
        (self.dist / "index.html").write_text(
            '<a href="#">pending</a><a download href="/file.zip">file</a><img src="x.jpg" srcset="x.jpg 1x, y.webp 2x">'
            '<script src="/client.js"></script><link rel="stylesheet" href="/style.css">'
        )
        (self.dist / "style.css").write_text("a {background:url('image.png')} @font-face{src:url(font.woff2)}")
        with self.assertRaises(SystemExit) as result:
            check_dist(self.dist, self.contract)
        for asset in ["placeholder URL", "file.zip", "x.jpg", "y.webp", "client.js", "image.png", "font.woff2"]:
            self.assertIn(asset, str(result.exception))

    def test_catches_draft_leaks_even_when_the_output_exists(self):
        (self.dist / "blog/private").mkdir()
        (self.dist / "blog/private/index.html").write_text("unfinished review")
        self.write_feed(self.item.replace("/blog/", "/blog/private/"))
        self.sitemap.write_text(self.sitemap.read_text().replace("/blog/", "/blog/private/"))
        self.write_fragment(1, "/blog/private/")
        with self.assertRaises(SystemExit) as result:
            check_dist(self.dist, self.contract)
        for message in ["Published draft", "placeholder", "/rss.xml ->", "Sitemap mismatch", "/pagefind/ ->"]:
            self.assertIn(message, str(result.exception))

    def test_rejects_external_sitemaps_and_missing_search_files(self):
        self.sitemap.write_text(self.sitemap.read_text().replace("example.org", "example.net"))
        (self.search / "pagefind.js").unlink()
        (self.search / "fragment/0.pf_fragment").unlink()
        with self.assertRaises(SystemExit) as result:
            check_dist(self.dist, self.contract)
        self.assertIn("expected absolute site URL", str(result.exception))
        self.assertIn("pagefind.js", str(result.exception))
        self.assertIn("coverage mismatch", str(result.exception))
