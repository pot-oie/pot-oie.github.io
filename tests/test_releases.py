import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

from ops.releases import Releases, REQUIRED, digest, probe


def release(number):
    return f"{'a' * 40}-{number}-1"


def site(directory, content):
    for name in (*REQUIRED, "blog/leetcode05/index.html", "_astro/style.css", "_astro/script.js",
                 "pagefind/pagefind-entry.json", "pagefind/pagefind.en.pf_meta",
                 "pagefind/index/en.pf_index", "pagefind/wasm.en.pagefind"):
        path = directory / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content)
    (directory / "blog/leetcode05/index.html").write_text(
        '<link href="/_astro/style.css"><script src="/_astro/script.js"></script>')
    return digest(directory)


class ReleaseTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve()
        self.releases = Releases(self.root, health=lambda _: None)
        self.live = self.releases.live

    def upload(self, number):
        name = release(number)
        self.releases.stage(name)
        return site(self.releases.store / f".incoming-{name}", name)

    def test_exchange_preserves_existing_site_and_allows_both_rollbacks(self):
        site(self.live, "original")
        metrics = self.root / "metrics.json"
        metrics.write_text("private")
        self.releases.publish(release(1), self.upload(1))
        self.assertTrue(self.live.is_symlink())
        self.assertEqual((self.live / "index.html").read_text(), release(1))
        self.releases.publish(release(2), self.upload(2))
        self.releases.switch(release(1))
        self.assertEqual(self.releases.current(), release(1))
        self.releases.switch("legacy")
        self.assertEqual((self.live / "index.html").read_text(), "original")
        self.releases.switch(release(2))
        self.assertEqual(metrics.read_text(), "private")

    def test_interrupted_upload_or_corrupt_release_never_replaces_live(self):
        self.releases.publish(release(1), self.upload(1))
        checksum = self.upload(2)
        incoming = self.releases.store / f".incoming-{release(2)}"
        (incoming / "other.js").write_text("unexpected")
        with self.assertRaisesRegex(ValueError, "digest mismatch"):
            self.releases.publish(release(2), checksum)
        (incoming / "rss.xml").unlink()
        with self.assertRaisesRegex(ValueError, "Missing rss"):
            self.releases.publish(release(2), checksum)
        self.assertEqual(self.releases.current(), release(1))
        self.releases.publish(release(3), self.upload(3))
        (self.releases.store / release(1) / "index.html").write_text("changed")
        with self.assertRaisesRegex(ValueError, "digest mismatch"):
            self.releases.switch(release(1))
        self.assertEqual(self.releases.current(), release(3))

    def test_failed_bootstrap_and_invalid_inputs_are_safe(self):
        site(self.live, "old")
        checksum = self.upload(1)
        with patch("ops.releases.exchange", side_effect=OSError("unsupported")):
            with self.assertRaises(OSError):
                self.releases.publish(release(1), checksum)
        self.assertFalse(self.live.is_symlink())
        self.assertFalse((self.releases.store / "legacy").exists())
        self.assertEqual((self.live / "index.html").read_text(), "old")
        for bad in ["../passpot", "legacy/..", "a;echo", ".incoming-" + release(1)]:
            with self.assertRaises(ValueError):
                self.releases.switch(bad)
        with self.assertRaises(ValueError):
            self.releases.stage(release(1))
        (self.live / "outside").symlink_to(self.root)
        with self.assertRaisesRegex(ValueError, "symlink"):
            digest(self.live)

    def test_prune_keeps_active_legacy_and_five_newest_releases(self):
        site(self.live, "original")
        for number in range(1, 8):
            self.releases.publish(release(number), self.upload(number))
        self.releases.switch(release(1))
        self.releases.prune()
        self.assertCountEqual(self.releases.versions(), [
            "legacy", release(1), *(release(n) for n in range(3, 8))
        ])

    def test_failed_http_check_recovers_and_rechecks_legacy_and_managed_versions(self):
        site(self.live, "legacy")
        for number in (1, 2):
            previous = self.releases.current()
            checks = []

            def health(directory):
                checks.append((self.live / "index.html").read_text())
                if len(checks) == 2:
                    raise ValueError("HTTP 403")

            self.releases.health = health
            with self.assertRaisesRegex(RuntimeError, "Restored and verified"):
                self.releases.publish(release(number), self.upload(number))
            self.assertEqual(self.releases.current(), previous)
            self.assertEqual(checks, [previous, release(number), previous])
            self.releases.health = lambda _: None
            self.releases.switch(release(number))

    def test_manual_recovery_does_not_require_a_healthy_current_release(self):
        self.releases.publish(release(1), self.upload(1))
        self.releases.publish(release(2), self.upload(2))
        self.assertEqual(self.releases.fallback.resolve(), self.releases.store / release(1))
        (self.live / "index.html").write_text("damaged")
        self.releases.switch(release(1))
        self.assertEqual(self.releases.current(), release(1))
        self.assertFalse(self.releases.fallback.is_symlink())

    def test_health_rejects_wrong_body_and_status(self):
        site(self.live, "original")
        for response in (b"original403", b"old version200"):
            with patch("ops.releases.subprocess.check_output", return_value=response):
                with self.assertRaisesRegex(ValueError, "Unexpected HTTP"):
                    probe(self.live)

    def test_tight_umask_cannot_make_public_files_unreadable(self):
        mask = os.umask(0o077)
        self.addCleanup(os.umask, mask)
        self.releases.publish(release(1), self.upload(1))
        self.assertEqual(self.live.stat().st_mode & 0o777, 0o755)
        self.assertEqual((self.live / "index.html").stat().st_mode & 0o777, 0o644)

    def test_workflow_upload_checks_tip_before_switch_and_supports_rollback(self):
        # Replace all network clients. Feed the actual helper over stdin as in CI.
        site(self.live, "old")
        (self.root / "ops").symlink_to(Path(__file__).resolve().parents[1] / "ops")
        clients = {
            "ssh": '[[ "$1" == -F && "$3" == passpot && "$4" == python3 && "$5" == - ]]\n'
                   'shift 5\nexec python3 - --root "$PWD" "$@"',
            "rsync": 'destination=${!#}\n[[ "$destination" == passpot:/var/www/passpot-releases/.incoming-* ]]\n'
                     'cp -R dist/. "${destination#passpot:/var/www/}"',
            "curl": 'url=${!#}\nfile=${url#https://passpot.cn/}\n'
                    'if [[ -z "$file" || "$file" == */ ]]; then file+=index.html; fi\n'
                    'cat "passpot/$file"; printf 200',
            "gh": 'echo "$TIP"',
        }
        for command, body in clients.items():
            client = self.root / command
            client.write_text("#!/usr/bin/env bash\nset -eu\n" + body + "\n")
            client.chmod(0o700)

        env = {
            "PATH": str(self.root) + os.pathsep + os.environ["PATH"],
            "GITHUB_REPOSITORY": "example/site", "GITHUB_SHA": "a" * 40, "TIP": "a" * 40,
            "ALIYUN_HOST": "example.invalid", "ALIYUN_USER": "test",
            "ALIYUN_KEY": "fake", "ALIYUN_KNOWN_HOSTS": "fake",
            "SITE_DIGEST": site(self.root / "dist", "verified"),
        }

        def invoke(action, name):
            return subprocess.run(["bash", "ops/deploy.sh", action, name], env=env,
                                  cwd=self.root, text=True, capture_output=True)

        result = invoke("publish", release(1))
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual((self.live / "index.html").read_text(), "verified")
        env["TIP"] = "b" * 40
        stale = invoke("publish", release(2))
        self.assertNotEqual(stale.returncode, 0)
        self.assertIn("main changed", stale.stderr)
        env["SITE_DIGEST"] = "0" * 64
        self.assertIn("artifact digest mismatch", invoke("publish", release(3)).stderr)
        self.assertEqual(self.releases.current(), release(1))
        self.assertNotEqual(invoke("switch", "../legacy").returncode, 0)
        self.assertEqual(invoke("switch", "legacy").returncode, 0)
        self.assertEqual((self.live / "index.html").read_text(), "old")
