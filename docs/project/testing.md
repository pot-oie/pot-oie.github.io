# Testing and release checks

Use the Node version in `.node-version` and Python 3.9+ on macOS or Linux.
Install once with `npm ci` and `npx playwright install --only-shell chromium`.
Linux workers can add `--with-deps`. No service credentials are needed for
the checks.

## Layers

| Change | Minimum local check | Coverage |
| --- | --- | --- |
| Domain logic, importer or ops helper | `npm test` | Node fixtures and Python temporary directories, including simulated SSH, stale uploads and rollback |
| Frontmatter, references, media | `npm run check:content` then `npm run verify` | Source relations, types, actual build, Pagefind and generated links |
| Astro templates or shared types | `npm run check` and `npm run typecheck` | Astro diagnostics, synchronized collection types, TypeScript |
| Keyboard, navigation, dialog, player | `npm run build`, `npm run test:browser`, `npm run check:a11y` | Production pages, real Chromium, transitions, automated accessibility audit |
| Shared CSS, assets, interactive demos | `npm run quality` | All of the above plus the resource comparison in [performance.md](performance.md) |

`npm run verify` performs the non-browser layers and builds once. The release
command `npm run quality` runs verify and then all three browser suites
against that output. CI also exercises dates in America/Los_Angeles before a
UTC build. The preview uses loopback port 4387 and rejects a server already
on that port. Individual browser commands expect an existing fresh `dist/`.

## Build output

`scripts/dist-contract.ts` reads Astro's origin, sitemap exclusions and the
draft inventory using the content scanner. `scripts/check-dist.py` checks
local URLs, fragment IDs, downloads, responsive images, CSS assets, social
images and scripts. It rejects empty or placeholder destinations, unfinished
album descriptions and draft leaks. RSS must have one unique GUID and an
absolute local URL per expected entry. Every RSS publication instant is
compared with the raw MDX or YAML date independently of Astro's cache.
Sitemap and Pagefind fragment coverage must match the indexable pages
exactly. Pagefind metadata and runtime files must be present. The home
page must exist. External destinations are outside this offline check.
The checker reads Pagefind 1.4 gzip/JSON fragments and the CBOR metadata
prefix to locate every referenced index shard. It validates the compression,
signature and Pagefind content ID of metadata and shards. Missing, empty,
corrupt or substituted shards fail the build. Update the reader and its
fixture together on format changes.

## Browser scenarios and fixtures

`tests/browser/flows.spec.ts` covers skip navigation and theme persistence,
mobile menu focus, blog pagination and filters, technical reading and code
controls, Pagefind, desktop and mobile calendars, archive filters, audio
continuity, Watch reviews and series, the annual Space boundary and 404
recovery. Normal motion exercises Lenis. A separate reduced-motion test
checks native heading navigation. The suite checks clipboard contents, random
post selection, stale search responses and analytics, Chinese search, a missing
shard followed by retry, Shanghai midnight with a running clock, day dialog
resize, track position in the viewport and player progress and volume.
Keep stable historical slugs for reading tests. The number of
season-detail links must match the built series directories, including zero
for collections with only overall ratings. Exercise season data separately
with the Watch schema and domain fixtures.

Use temporary files for failed writes and invalid data. Never add fixture
content to the live collections. Local drafts, ignored files and untracked
artwork can change a local build. CI only sees the checkout. A shared
Playwright fixture blocks third-party requests, serves a generated silent WAV
for media, absorbs metrics and fails on uncaught page errors and failed
local Astro, Pagefind or download requests. Navigation cancellations and the
explicitly injected missing-shard response are expected. Each test starts
in a new browser context. This verifies the player without testing storefront
availability.

## Investigation

Use `npx playwright test flows.spec.ts -g "search"` for a focused rerun.
Inspect a failed run with `npx playwright show-trace <path-to-trace.zip>`.
A new Playwright invocation clears `test-results/`. Reports under
`output/quality/` survive across suites. Build Check stores reports and
failure evidence for seven days. Review the [accessibility checklist](accessibility.md)
with keyboard and assistive technology for changed interactions. Deployment
and recovery are documented in [deployment.md](deployment.md).
