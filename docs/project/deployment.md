# Deployment

The site is built as a static Astro site and deployed to the Aliyun server that hosts `passpot.cn` through GitHub Actions.

## Build Check and deployment

`.github/workflows/ci.yml` owns verification and release. Pull requests to
`main` and manual runs verify by default. A push to `main` deploys automatically.
To release manually, run **Build Check** on `main` and select **Deploy the
verified build to Aliyun**. Dispatches on other refs only run verification.

The Ubuntu build job selects Node from `.node-version`, installs packages
and Chromium, exercises a second timezone and runs `npm run quality`. See
[testing.md](testing.md) for the checks. The job computes a SHA-256 digest
over sorted relative paths and file contents. A release uploads the verified
`dist/` as `site-<commit SHA>` for three days. Reports and browser failure
traces are separate artifacts.

The dependent job checks out the same helper code, downloads that artifact
and verifies the digest. It checks the tip of `main` before upload and again
before requesting activation. Release runs and manual rollbacks share the
`passpot-production` concurrency group. Each remote helper invocation holds
a filesystem lock while operating on version state.

## First deployment prerequisites

Configure these GitHub Actions secrets before the next push to `main`.

- `ALIYUN_HOST` and `ALIYUN_USER` identify the SSH destination.
- `ALIYUN_KEY` contains the deployment private key.
- `ALIYUN_KNOWN_HOSTS` contains the pinned OpenSSH host key as
  `passpot-origin ssh-ed25519 <base64-public-key>`. Both workflows set
  `HostKeyAlias passpot-origin`. Verify rotations through an already trusted
  connection or server console. Keep strict host key checking enabled.

The server needs Python 3.9+, curl, rsync, enough space for multiple full releases,
and a filesystem supporting atomic rename. The deploy account must be able
to create the sibling store and replace the `/var/www/passpot` entry in
`/var/www`. Write access only inside the old site is insufficient. Check
the site's parent permissions without opening unrelated web roots to writes.
The Nginx worker must be able to follow and read the new symlink and its
targets. The metrics aggregate stays at `/var/lib/passpot/metrics.json`.

For the first migration, verify that the old root contains only static files,
including index.html, rss.xml, sitemap-index.xml and pagefind/pagefind.js.
Back it up independently. The helper rejects symlinks inside a release.
On Linux an existing ordinary directory is exchanged with a prepared symlink
using `renameat2(RENAME_EXCHANGE)`. The old directory becomes
`/var/www/passpot-releases/legacy`. An unsupported exchange fails with the
original live root still in place. A fresh installation needs no exchange.

Run `python3 ops/releases.py check` on the server to test the current tree
without switching. The probe connects to Nginx on loopback with the
`passpot.cn` TLS name and verifies the certificate. Each response must have
HTTP 200 and match the local file byte for byte. Probes cover home,
`/blog/leetcode05/`, linked CSS and JavaScript, RSS, sitemap index,
Pagefind entry files, WASM, metadata and index shards. Keep the article
fixture in sync with the site. External DNS and CDN behavior require a
separate check.

For old tabs, optionally replace the existing `/_astro/` location in the
site's Nginx server block with [the fallback locations](../../ops/previous-assets.nginx.conf).
Run `nginx -t` before reloading. They serve missing Astro assets and hashed
Pagefind data from `passpot-releases/.previous` for one successful release.
HTML, feeds and mutable manifests always resolve against the live tree.
Manual recovery clears this pointer to avoid serving the withdrawn version.

## Publish and recover

1. `ops/deploy.sh` streams `ops/releases.py` through SSH and uploads into
   `/var/www/passpot-releases/.incoming-<sha>-<run>-<attempt>/`. The live
   tree is never an rsync destination. An interrupted upload stays inactive.
2. The server verifies the full digest and required files, finalizes the
   release directory and records a checksum outside the public root. It
   normalizes new public directories to 0755 and files to 0644. The store
   requires traversal by Nginx. Under a single lock, publishing checks the
   old site, switches atomically and probes the new site. On failure the
   helper verifies the previous digest, restores that version, probes it
   again and fails the job. With no previous installation there is no
   automatic recovery target. Inspect the error if recovery also fails.
   Manual switches skip the prior-site health requirement so broken sites
   can be recovered. They still verify the requested tree and probe it.
3. Verify the home page, a technical article and its assets, search, RSS and
   the sitemap from a fresh browser. Check Dashboard authentication separately.
4. For recovery use **Roll back site** on `main` with the previous full
   `<40-character SHA>-<run ID>-<attempt>` or `legacy`. It checks the saved
   digest and switches to the existing version without rebuilding. Repeat
   the smoke checks. The next successful main push can publish again.

For server-side inspection or recovery, run the following from a checkout
on the host as the deployment account. Set `RELEASE` to a listed ID before
running the switch.

```sh
python3 ops/releases.py list
python3 ops/releases.py switch "$RELEASE"
```

Monitor space under `/var/www/passpot-releases`. After confirming the rollback
target, an operator can run `python3 ops/releases.py prune` to delete older
completed versions. It keeps the five newest completed versions plus the
active, previous asset fallback and legacy sites. It leaves unfinished uploads alone. Review any
abandoned staging directory against the run log before removing it.
For a rehearsal use a temporary copy of the public tree on the same
filesystem, served by a separate loopback Nginx instance. Use
`--root <temporary-parent> --test-port <port>` before the helper command
and adjust the fallback root in the temporary Nginx config. Verify a normal
publish, a deliberate 503 on the candidate, automatic recovery and a manual
switch to legacy. The test port is rejected on the production root.

Local content automation uses the variables documented in `.env.example`.

## Site Configuration

The canonical site URL is configured in `astro.config.mjs` as:

```js
site: "https://passpot.cn"
```

This value is used by sitemap and RSS-related output.

Canonical links, Open Graph/Twitter URLs, article share-image URLs, and JSON-LD
URLs are also resolved against `Astro.site`. The shared fallback social card is
served from `/og.png`; build-time article images resolve to their generated
absolute `/_astro/...` URLs.

## Maintenance Notes

- Use `npm run quality` locally to reproduce the release checks.
- If deployment target, Node version, build command, workflow behavior, or server process changes, update this document.

## Anonymous Analytics Operations

Analytics does not change the static deployment workflow. Nginx accepts a
write-only empty POST and writes JSONL; root cron runs the standard-library
Python aggregator every ten minutes. No Codex CLI, database, Node service,
Umami, or PostgreSQL is installed on the server.

Manual server files and exact commands live in `ops/passpot-metrics/`. The
server operator must:

1. install `scripts/analytics/aggregate_metrics.py` outside the deployment
   target;
2. create `/var/lib/passpot` as `root:www-data` mode `0750`;
3. install the cron file and generate the first aggregate;
4. add the exact Basic Auth-protected `/dashboard/metrics.json` Nginx location;
5. retain the metrics log for 30 daily rotations without defining duplicate
   logrotate stanzas;
6. run `nginx -t`, reload Nginx, and verify authenticated JSON access.

See `docs/project/analytics.md` for the data contract and privacy boundaries.
