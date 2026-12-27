"""Verify the release tree locally. Never fetch external URLs."""

import gzip
import hashlib
from io import BytesIO
import zlib
import json
import re
import subprocess
from collections import Counter
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urljoin, urlsplit
from xml.etree import ElementTree


def pagefind_payload(path):
    """Pagefind 1.x names compressed records after their unprefixed content."""
    try:
        raw = gzip.decompress(path.read_bytes())
    except (OSError, EOFError, zlib.error) as exc:
        raise ValueError(f"{path}: missing or invalid gzip data") from exc
    payload = raw.removeprefix(b"pagefind_dcd")
    suffix = path.stem.rsplit("_", 1)[-1]
    # Pagefind formats each SHA-1 byte as hex without zero padding.
    content_id = "".join(f"{byte:x}" for byte in hashlib.sha1(payload, usedforsecurity=False).digest())
    if (not raw.startswith(b"pagefind_dcd") or not payload
            or not re.fullmatch("[a-f0-9]{7,40}", suffix)
            or not content_id.startswith(suffix)):
        raise ValueError(f"{path}: invalid Pagefind content or filename")
    return payload


def pagefind_shards(metadata, page_count):
    # The pinned Pagefind 1.4 metadata starts with a CBOR array containing
    # version, pages, then [first term, last term, shard ID] records.
    stream = BytesIO(pagefind_payload(metadata))

    def take(n):
        data = stream.read(n)
        if len(data) != n:
            raise ValueError("truncated Pagefind metadata")
        return data

    def length(kind):
        major, size = divmod(take(1)[0], 32)
        if major != kind or size > 26:
            raise ValueError("unexpected Pagefind metadata format")
        return size if size < 24 else int.from_bytes(take(1 << (size - 24)), "big")

    def string():
        return take(length(3)).decode("utf-8")

    if length(4) != 5 or not string().startswith("1.") or length(4) != page_count:
        raise ValueError("unexpected Pagefind version or page count")
    for _ in range(page_count):
        if length(4) != 2:
            raise ValueError("invalid Pagefind page record")
        string()
        length(0)
    count = length(4)
    if not count:
        raise ValueError("missing Pagefind index references")
    for _ in range(count):
        if length(4) != 3:
            raise ValueError("invalid Pagefind index reference")
        string()
        string()
        shard = string()
        if not re.fullmatch(r"[\w-]+_[0-9a-f]{7,40}", shard):
            raise ValueError("invalid Pagefind index ID")
        yield shard


def css_urls(text):
    # Do not parse nested url(%23filter) inside inline SVG data URIs as files.
    text = re.sub(r"""url\(\s*(["'])data:.*?\1\s*\)""", "", text, flags=re.I | re.S)
    for match in re.finditer(r"""url\(\s*['"]?([^'")]+?)['"]?\s*\)""", text, re.I):
        if not match[1].startswith(("#", "data:")):
            yield match[1]


class Page(HTMLParser):
    def __init__(self, file):
        super().__init__()
        self.ids = set()
        self.links = set()
        self.styles = False
        self.feed(file.read_text(encoding="utf-8"))
        self.close()

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        self.styles = tag == "style"
        for key in ("href", "src"):
            if key in attrs and (attrs[key] or "").strip() in ("", "#"):
                self.links.add("")
        if attrs.get("id"):
            self.ids.add(attrs["id"])
        for key in ("src", "href", "poster", "data-cover"):
            if attrs.get(key):
                self.links.add(attrs[key])
        if attrs.get("srcset") and "data:" not in attrs["srcset"]:
            for part in attrs["srcset"].split(","):
                if part.strip():
                    self.links.add(part.split()[0])
        if attrs.get("style"):
            self.links.update(css_urls(attrs["style"]))
        if tag == "meta" and (attrs.get("property") or attrs.get("name")) in ("og:image", "twitter:image"):
            self.links.add(attrs.get("content") or "")

    def handle_endtag(self, tag):
        if tag == "style":
            self.styles = False

    def handle_data(self, data):
        if self.styles:
            self.links.update(css_urls(data))


def check_dist(root, contract):
    files = {"/" + p.relative_to(root).as_posix(): p for p in root.rglob("*") if p.is_file()}
    pages = {name: Page(file) for name, file in files.items() if name.endswith(".html")}
    site = urlsplit(contract["site"])
    errors = []
    drafts = set(contract["drafts"])

    def check_link(source, href, *, required_local=False):
        base = urljoin(site.geturl(), source.removesuffix("index.html"))
        url = urlsplit(urljoin(base, href))
        if required_local and (not href or urlsplit(href).netloc != site.netloc or url.scheme != site.scheme):
            errors.append(f"{source}: expected absolute site URL, got {href!r}")
            return
        if url.scheme not in ("http", "https") or url.netloc != site.netloc:
            return
        path = unquote(url.path)
        target = path if path in files else path.rstrip("/") + "/index.html"
        if target.removesuffix("index.html") in drafts:
            errors.append(f"{source} -> {href} (draft)")
        if target not in files or not files[target].stat().st_size:
            errors.append(f"{source} -> {href} (missing target or empty file)")
        elif target in pages and url.fragment and unquote(url.fragment) not in pages[target].ids:
            errors.append(f"{source} -> {href} (missing anchor)")
        return target

    for name, page in pages.items():
        if name.removesuffix("index.html") in drafts:
            errors.append(f"Published draft: {name}")
        for link in sorted(page.links):
            if not link:
                errors.append(f"{name} (empty or placeholder URL)")
            else:
                check_link(name, link)
    for name, file in files.items():
        if name.endswith(".css"):
            for link in set(css_urls(file.read_text(encoding="utf-8"))):
                check_link(name, link)
        if name.endswith((".html", ".xml")) and contract["placeholder"] in file.read_text(encoding="utf-8"):
            errors.append(f"Unfinished template placeholder: {name}")

    channel = ElementTree.parse(root / "rss.xml").find("channel")
    if channel is None or (channel.findtext("link") or "").rstrip("/") != site.geturl().rstrip("/"):
        raise SystemExit("Missing or incorrect RSS channel link")
    items = channel.findall("item")
    guids = Counter()
    for item in items:
        guid = (item.findtext("guid") or "").strip()
        if not guid or len(item.findall("guid")) != 1:
            errors.append(f"rss.xml: expected one GUID for {item.findtext('title')}")
        guids[guid] += 1
        expected_date = contract["feedDates"].get(guid)
        if not expected_date or item.findtext("pubDate") != expected_date:
            errors.append(f"rss.xml: unexpected GUID or publication date for {guid}, expected {expected_date}")
        check_link("/rss.xml", (item.findtext("link") or "").strip(), required_local=True)
    for guid in sorted(contract["feedDates"].keys() - guids.keys()):
        errors.append(f"rss.xml: missing entry for {guid}")
    for guid, count in guids.items():
        if count > 1:
            errors.append(f"rss.xml: duplicate GUID {guid} ({count} entries)")
    if not items or "/index.html" not in pages:
        errors.append("Missing home page or empty RSS feed")

    found = set()
    index = ElementTree.parse(root / "sitemap-index.xml")
    for loc in index.findall("{*}sitemap/{*}loc"):
        name = check_link("/sitemap-index.xml", loc.text or "", required_local=True)
        if name not in files:
            continue
        for entry in ElementTree.parse(files[name]).findall("{*}url/{*}loc"):
            href = entry.text or ""
            check_link(name, href, required_local=True)
            path = unquote(urlsplit(href).path)
            if path in found:
                errors.append(f"Duplicate sitemap URL: {path}")
            found.add(path)
    expected = set(contract["sitemap"])
    if not found or found != expected:
        errors.append(f"Sitemap mismatch: missing {sorted(expected-found)}, unexpected {sorted(found-expected)}")

    check_link("/", "/pagefind/pagefind.js")
    manifest = json.loads((root / "pagefind/pagefind-entry.json").read_text(encoding="utf-8"))
    languages = manifest["languages"].values()
    for lang in languages:
        meta = check_link("/", f"/pagefind/pagefind.{lang['hash']}.pf_meta")
        if meta in files:
            try:
                for shard in pagefind_shards(files[meta], lang["page_count"]):
                    pagefind_payload(root / "pagefind/index" / (shard + ".pf_index"))
            except ValueError as exc:
                errors.append(f"{meta}: {exc}")
        check_link("/", f"/pagefind/wasm.{lang['wasm'] or 'unknown'}.pagefind")
    # Pagefind 1.x stores a gzip-compressed, prefixed JSON document per page.
    indexed = set()
    for fragment in (root / "pagefind/fragment").glob("*.pf_fragment"):
        data = json.loads(gzip.decompress(fragment.read_bytes()).removeprefix(b"pagefind_dcd"))
        url = data["url"]
        check_link("/pagefind/", url)
        indexed.add(unquote(urlsplit(url).path))
    if len(indexed) != sum(lang["page_count"] for lang in languages) or expected != indexed:
        errors.append(f"Pagefind count or coverage mismatch: missing {sorted(expected-indexed)}, unexpected {sorted(indexed-expected)}")
    if errors:
        raise SystemExit("\n".join(errors))
    print(f"Checked {len(pages)} HTML pages, {len(items)} unique RSS entries, "
          f"{len(found)} sitemap URLs, {len(indexed)} indexed pages and {len(drafts)} draft exclusions.")


if __name__ == "__main__":
    contract = subprocess.check_output(["node", "--import", "tsx", "scripts/dist-contract.ts"], text=True)
    check_dist(Path("dist"), json.loads(contract))
