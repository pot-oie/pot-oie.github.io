"""Immutable static releases. Run via python3 - over SSH or directly on the host."""

import argparse
import ctypes
import fcntl
import hashlib
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile


RELEASE = re.compile(r"[a-f0-9]{40}-[1-9][0-9]*-[1-9][0-9]*")
REQUIRED = ("index.html", "rss.xml", "pagefind/pagefind.js", "sitemap-index.xml")


def require(condition, message):
    if not condition:
        raise ValueError(message)


def digest(directory):
    """Hash the relative paths and content of the full tree, independent of mode and mtime."""
    require(directory.is_dir() and not directory.is_symlink(), "Expected a real release directory")
    tree = hashlib.sha256()
    for path in sorted(directory.rglob("*")):
        require(not path.is_symlink(), f"Unexpected symlink: {path}")
        if path.is_dir():
            continue
        require(path.is_file(), f"Expected a regular file: {path}")
        checksum = hashlib.sha256()
        with path.open("rb") as source:
            for block in iter(lambda: source.read(1024 * 1024), b""):
                checksum.update(block)
        tree.update(path.relative_to(directory).as_posix().encode() + b"\0" + checksum.digest())
    for name in REQUIRED:
        require((directory / name).is_file() and (directory / name).stat().st_size, f"Missing {name}")
    return tree.hexdigest()


def exchange(first, second):
    """One-time migration of an existing nonempty directory without an outage."""
    libc = ctypes.CDLL(None, use_errno=True)
    paths = (os.fsencode(first), os.fsencode(second))
    if sys.platform == "darwin":
        result = libc.renamex_np(*paths, 2)  # RENAME_SWAP
    else:
        require(hasattr(libc, "renameat2"), "Bootstrap requires renameat2(RENAME_EXCHANGE)")
        result = libc.renameat2(-100, paths[0], -100, paths[1], 2)
    if result != 0:
        raise OSError(ctypes.get_errno(), "Atomic exchange failed, current site unchanged")


ARTICLE = "blog/leetcode05/index.html"


def health_paths(directory):
    """Probe the actual release, including late-loaded search assets."""
    paths = set(REQUIRED) | {ARTICLE, "pagefind/pagefind-entry.json"}
    for name in ("index.html", ARTICLE):
        html = (directory / name).read_text(encoding="utf-8")
        assets = re.findall(r'(?:(?:href|src)=")/(_astro/[\w.-]+\.(?:css|m?js))"', html)
        paths.update(assets)
    for ext in (".css", ".js"):
        require(any(p.startswith("_astro/") and p.endswith(ext) for p in paths), f"Missing {ext} asset")
    for pattern in ("pagefind/*.pf_meta", "pagefind/index/*.pf_index", "pagefind/*.pagefind"):
        matches = list(directory.glob(pattern))
        require(matches, f"No files for {pattern}")
        paths.update(p.relative_to(directory).as_posix() for p in matches)
    for name in paths:
        require((directory / name).is_file() and (directory / name).stat().st_size, f"Missing {name}")
    return sorted(paths)


def probe(directory, port=None):
    # Bypass CDNs and proxies while retaining the production TLS name and certificate check.
    origin = f"http://127.0.0.1:{port}" if port else "https://passpot.cn"
    for name in health_paths(directory):
        url = origin + "/" + name.removesuffix("index.html")
        expected = (directory / name).read_bytes()
        response = subprocess.check_output([
            "curl", "-q", "--silent", "--show-error", "--noproxy", "*", "--max-time", "5",
            "--resolve", "passpot.cn:443:127.0.0.1", "--write-out", "%{http_code}", url,
        ])
        require(response == expected + b"200", f"Unexpected HTTP status or content for {url}")


def make_readable(directory):
    # Only touch a newly uploaded, verified public tree, never the legacy root.
    directory.chmod(0o755)
    for path in directory.rglob("*"):
        path.chmod(0o755 if path.is_dir() else 0o644)


class Releases:
    def __init__(self, root, health=probe):
        self.health = health
        self.live = root / "passpot"
        self.store = root / "passpot-releases"
        self.fallback = self.store / ".previous"
        if not self.store.exists():
            self.store.mkdir()
            self.store.chmod(0o711)
        require(not self.store.is_symlink(), "Release store cannot be a symlink")

    def preflight(self):
        require(os.access(self.live.parent, os.W_OK | os.X_OK), "Cannot replace the live directory entry")
        require(self.store.stat().st_mode & 0o001, "Nginx needs traversal on the release store")
        require(shutil.which("curl"), "Missing curl for HTTP probes")

    def current(self):
        if self.live.is_symlink():
            target = self.live.resolve(strict=True)
            require(target.parent == self.store and self.valid(target.name), "Unmanaged live symlink")
            return target.name
        return "legacy" if self.live.exists() else None

    @staticmethod
    def valid(name):
        return name == "legacy" or RELEASE.fullmatch(name)

    def marker(self, name):
        return self.store / f".{name}.sha256"

    def stage(self, name):
        require(RELEASE.fullmatch(name), "Invalid release ID")
        self.preflight()
        require(not (self.store / name).exists(), "Release already exists")
        (self.store / f".incoming-{name}").mkdir()

    def publish(self, name, expected):
        require(RELEASE.fullmatch(name), "Invalid release ID")
        incoming = self.store / f".incoming-{name}"
        final = self.store / name
        require(not os.path.lexists(final), "Release already exists")
        require(digest(incoming) == expected, "Upload digest mismatch")
        make_readable(incoming)
        incoming.rename(final)
        self.marker(name).write_text(expected)
        self.switch(name, publishing=True)

    def switch(self, name, *, publishing=False):
        require(self.valid(name), "Invalid release ID")
        target = self.store / name
        require(digest(target) == self.marker(name).read_text(), "Release digest mismatch")
        self.preflight()
        previous = self.current()
        health_paths(target)
        if previous == name:
            self.health(target)
            return
        if publishing and previous:
            # Confirm that the recovery target is healthy before making a change.
            if self.live.is_symlink():
                require(digest(self.live.resolve()) == self.marker(previous).read_text(), "Previous release changed")
            self.health(self.live)
        # A manual rollback must remain possible even if the active site is broken.
        # Only expose a healthy, previously published tree to the Nginx fallback.
        old_fallback = self.fallback.readlink() if self.fallback.is_symlink() else None
        self.set_fallback(self.store / previous if publishing and previous else None)
        try:
            self.activate(name, previous)
        except Exception:
            self.set_fallback(old_fallback)
            raise
        try:
            self.health(target)
        except Exception as failure:
            if previous is None:
                raise RuntimeError("First release failed HTTP checks, no previous site available") from failure
            print(f"HTTP check failed for {name}. Restoring {previous}", file=sys.stderr)
            recovery = self.store / previous
            require(digest(recovery) == self.marker(previous).read_text(), "Recovery digest mismatch")
            self.activate(previous, name)
            self.set_fallback(old_fallback)
            try:
                self.health(recovery)
            except Exception as retry:
                raise RuntimeError(f"Restored {previous} but HTTP checks still fail") from retry
            raise RuntimeError(f"HTTP check failed. Restored and verified {previous}") from failure
        print(f"Active release: {name}, previous: {previous}. HTTP checks passed")

    def set_fallback(self, target):
        if target is None:
            if self.fallback.is_symlink():
                self.fallback.unlink()
            return
        with tempfile.TemporaryDirectory(dir=self.store) as temporary:
            link = Path(temporary) / "next"
            link.symlink_to(target, target_is_directory=True)
            os.replace(link, self.fallback)

    def activate(self, name, previous):
        target = self.store / name
        if previous == "legacy" and not self.live.is_symlink():
            legacy = self.store / "legacy"
            require(not os.path.lexists(legacy), "Legacy backup already exists")
            self.marker("legacy").write_text(digest(self.live))
            legacy.symlink_to(target, target_is_directory=True)
            try:
                exchange(self.live, legacy)
            finally:
                if legacy.is_symlink():
                    legacy.unlink()
        else:
            with tempfile.TemporaryDirectory(dir=self.store) as temporary:
                link = Path(temporary) / "next"
                link.symlink_to(target, target_is_directory=True)
                os.replace(link, self.live)

    def versions(self):
        versions = [p.name for p in self.store.iterdir()
                    if self.valid(p.name) and p.is_dir() and not p.is_symlink() and self.marker(p.name).is_file()]
        return sorted(versions, key=lambda name: self.marker(name).stat().st_mtime_ns, reverse=True)

    def prune(self):
        # Explicit operator command only. Keep the live target and the pre-migration site.
        versions = [v for v in self.versions() if v != "legacy"]
        protected = {self.current()}
        if self.fallback.is_symlink():
            protected.add(self.fallback.resolve().name)
        for name in versions[5:]:
            if name not in protected:
                shutil.rmtree(self.store / name)
                self.marker(name).unlink()
                print(f"Removed release: {name}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=Path("/var/www"))
    parser.add_argument("--test-port", type=int, help="Loopback HTTP for isolated rehearsals only")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("digest").add_argument("path", type=Path)
    for action in ("stage", "switch", "publish"):
        command = commands.add_parser(action)
        command.add_argument("name")
        if action == "publish":
            command.add_argument("expected")
    commands.add_parser("check")
    commands.add_parser("list")
    commands.add_parser("prune")
    args = parser.parse_args()
    if args.command == "digest":
        print(digest(args.path))
        return
    root = args.root.resolve(strict=True)
    if args.test_port is not None:
        require(root != Path("/var/www") and 0 < args.test_port < 65536, "Invalid rehearsal root or port")
    if args.command == "check":
        probe(root / "passpot", args.test_port)
        print("HTTP checks passed")
        return
    releases = Releases(root, lambda directory: probe(directory, args.test_port))
    with (releases.store / ".lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        if args.command == "list":
            print("Current:", releases.current())
            print(*releases.versions(), sep="\n")
        elif args.command == "prune":
            releases.prune()
        elif args.command == "publish":
            releases.publish(args.name, args.expected)
        elif args.command == "stage":
            releases.stage(args.name)
        else:
            releases.switch(args.name)


if __name__ == "__main__":
    main()
