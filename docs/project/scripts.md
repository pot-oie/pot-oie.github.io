# Scripts

Project scripts are defined in `package.json`. Content automation scripts live in `scripts`.

## NPM Scripts

- `npm run quality` runs the release checks. See [testing.md](testing.md)
  for Chromium setup. `npm run test:browser`, `npm run check:a11y` and
  `npm run perf` run individual suites against an existing build.
- `npm run verify` runs the non-browser portion of the checks. It runs
  Astro diagnostics with content sync, `tsc --noEmit`, tests, one production
  build and the output checks. Use the Node version in `.node-version` and
  Python 3.9 or newer with the standard library.
- `npm run check` checks Astro templates, scripts and project types.
  The checker and its language server are pinned together for compatibility
  with Astro 5. Run the full check when updating this pair.
- `npm run typecheck` syncs Astro types before a standalone TypeScript check.
- `npm run check:dist` runs `scripts/check-dist.py` on an existing build.
  The Node helper `scripts/dist-contract.ts` supplies source-side expectations.
  Checks cover local links and fragments, assets, drafts, placeholders, RSS
  identifiers, source publication dates, sitemap and Pagefind coverage.
  No network is needed.
- `npm run dev`: start Astro development server.
- `npm run build` validates the content, runs `astro build --force` and
  then generates the Pagefind index with `pagefind --site dist`. Forcing
  a fresh content store prevents an old schema or build timezone from
  leaving stale calendar dates. Astro can still reuse generated images.
- `npm run check:content`: validate Blog relationships and references plus
  Album/Music cross-collection references and album track-number uniqueness.
- `npm test`: run the Node test suite through the lightweight `tsx` TypeScript
  loader, then run Python analytics, release and output-check fixtures.
- `npm run preview`: preview the built site.
- `npm run astro`: run Astro CLI.
- `npm run new`: run `scripts/new.mjs`.
- `npm run update`: run `scripts/update-music.mjs`.
- `npm run album`: run `scripts/fetch-album.mjs`.

The release scripts `ops/deploy.sh` and `ops/releases.py` are documented
in [deployment.md](deployment.md). They are separate from local builds.

## Content Scripts

`scripts/new.mjs` is an interactive content manager for movie, series, and
music records. Movie and series creation use TMDB through `TMDB_API_KEY` and a
proxy configured by `PROXY_URL`, then write YAML records under
`src/content/watch`.

TMDB search uses Chinese metadata for the display title and English metadata
for poster selection, with original-language fallback. Watch creation writes
editable YAML with placeholder ratings and reviews. Movie drafts start with `rating: 0` and an empty review.
They also include the required `finishedDate` and never emit `seasons`, matching
the movie branch of the strict Watch union.
Series drafts exclude Season 0, give the first regular season a `rating: 0`
placeholder, mark every later regular season `to-watch`, and leave reviews
empty. They never emit a top-level `rating`. They include a commented
`finishedDate` template, download available
regular-season posters, and write an optional `posterImage` on the matching
season. The author replaces numeric placeholders for every season already
started. Every generated season includes a commented `# shortReview: ""`
template that the author can uncomment and fill in.

`scripts/new.mjs` writes standalone Music records with a `recordedAt` listening
date and their own cover. Music search merges CN, HK, TW, JP, KR, and US iTunes
storefronts, prioritizing JP or KR for Japanese or Korean input. Shared slug
generation uses Pinyin for Chinese, lightweight Kana/Hangul romanization for
Japanese/Korean, and the iTunes identifier when no safe Latin slug is possible.
Track and album selectors use a fixed eight-row scrolling viewport so terminal
resizing cannot expand the prompt into stale, previously clipped rows.

`scripts/update-music.mjs` parses YAML documents, fills absent or empty
`audioPreview` fields and preserves existing nonempty previews. Use
`npm run update -- --dry-run` to inspect matches without writing. It searches the same storefront set and only accepts a
preview when title and artist metadata produce a reliable match.

`scripts/fetch-album.mjs` searches the shared storefront set, fetches album
data, writes the authoritative album record under `src/content/albums`, and
writes nested tracks using `albumId`,
`trackNumber`, and `recordedAt`, and creates a linked Blog review draft. Album
tracks inherit the album cover instead of duplicating `coverImage`. If the
selected storefront exposes album metadata but no tracks, lookup retries the
same collection across every supported storefront. It also performs a second,
larger search using the selected album title plus artist, then tries reliable
same-title, same-artist regional collection IDs before failing. Because Apple's
lookup endpoint sometimes returns only the album wrapper, each attempt can also
recover tracks through a song search filtered back to the exact collection ID.

`scripts/check-blog-content.ts` is the `check:content` entry point. It scans
Blog MDX plus Album/Music YAML sources and delegates pure
metadata checks to `src/utils/blogIntegrity.ts`. It prints actionable
`entry [field] message` diagnostics and exits nonzero when errors exist.
Warnings do not block builds. Its filesystem adapter is
`scripts/lib/blogContentFiles.ts`; Album/Music files use
`scripts/lib/musicContentFiles.ts` and `src/utils/musicIntegrity.ts`. Internal
blog links are checked against the
exact published article and archive route set; archive paths and page counts
come from `src/utils/blogRoutes.ts`, so nonexistent categories and out-of-range
pages fail validation.

### Safe content imports

Music and Watch use `scripts/lib/contentWrites.mjs` to snapshot existing
files, stage complete replacements alongside their destinations and publish
each with a rename or exclusive hard link. A caught failure undoes prior
writes unless a concurrent edit intervenes. Inspect any reported
`.import-*` recovery folders before removing them. A process crash can
interrupt a multi-file batch. Each individual replacement remains atomic.
Movies and series include all available posters in the overwrite prompt.
`npm run new -- --dry-run` works for all three categories. Poster download
or conversion failure cancels the batch. Imports report errors with a
nonzero status.

`scripts/lib/musicWrites.mjs` prepares the YAML, cover path and any review
before writing. Run `npm run album -- --dry-run` or choose Music in
`npm run new -- --dry-run` to list the target paths and conflicts after
metadata lookup without downloading artwork or writing files.

- Album import stops if any target already exists. This protects edited
  reviews, track records and artwork. Each new review starts with `draft: true`.
- Music covers must fully decode before any file is published.
- Single import lists existing cover and YAML paths in one confirmation
  before downloading either replacement. Declining leaves both unchanged.
- The writer uses exclusive creation for new files. It checks confirmed
  replacements for edits and attempts to undo its writes if a later file fails.

## Analytics Script

`scripts/analytics/aggregate_metrics.py` uses only the Python standard library.
It reads the current and rotated
`/var/log/nginx/passpot-metrics.log*` JSONL files, validates the anonymous event
contract, keeps a 30-calendar-day window, and atomically writes
`/var/lib/passpot/metrics.json`. It supports `.gz` rotations, repeatable
`--log-glob`, `--period-days`, `--timezone`, and an optional output `--group`.

The production cron and manual installation instructions live under
`ops/passpot-metrics/`. Tests use only isolated fixtures and temporary output.

## Maintenance Notes

- Copy `.env.example` to `.env` for local content automation that needs external APIs or a proxy.
- When adding a script, document its purpose, inputs, and outputs here.
- If a script changes content schema expectations, update `docs/project/content-model.md`.
- If a script needs secrets or environment variables, document them here and in deployment notes when relevant.
- Content integrity checks must stay deterministic and must not require network
  access.
