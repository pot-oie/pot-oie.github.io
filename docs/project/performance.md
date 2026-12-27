# Performance baseline

Run `npm run build` then `npm run perf`. Playwright launches the production
preview on loopback. Each route uses a fresh Chromium context at 1440 × 900
in light mode with normal motion, no throttling, service workers blocked and
third-party requests intercepted. The suite waits for fonts and network idle.
The interactive sample also scrolls to the first feature transform demo and
waits for its deferred import.

## Initial measurements

The table shows rounded KiB of encoded response bodies from the repository
build on macOS arm64 with Node 24.11.0. Exact bytes live in
`tests/browser/performance.json`. HTML includes inline code. The other
columns cover separately requested assets. The local preview's compression
and browser loading decisions can differ from production.

| Sample | HTML | JS | CSS | Images | Fonts |
| --- | ---: | ---: | ---: | ---: | ---: |
| Home | 18 | 27 | 133 | 534 | 710 |
| Life first post | 8 | 20 | 134 | 11 | 175 |
| LeetCode 05 | 23 | 23 | 134 | 11 | 977 |
| ML 09 with 3D demo | 24 | 209 | 136 | 553 | 830 |
| Music | 29 | 27 | 133 | 49 | 682 |
| Watch | 14 | 17 | 133 | 1971 | 811 |
| Space 2026 | 12 | 4 | 111 | 0 | 707 |

Watch poster delivery and Chinese font subsets are the largest initial
costs in these samples. The 3D article includes a deferred Three.js bundle.
Space has an independent stylesheet and loads additional media in later
chapters. Compare each route with its own baseline. Keep heavy demo code
lazy and out of the shared shell.

## Policy

- Warn when a category grows by more than both 15% and 16 KiB over the
  recorded value. Changes to text, poster choices, lazy-loading thresholds
  and browser versions can move these numbers. Inspect the per-resource
  list in `output/quality/performance/<sample>.json` before drawing conclusions.
- Byte growth and timings alone never block a release. Broken pages,
  failed resource responses, missing baseline data and invalid measurements
  fail the check. The report includes the last observed LCP and the sum of
  initial layout shifts without recent input. These short laboratory samples
  cannot stand in for field Web Vitals or full-session CLS.
- Rebuild with a clean checkout and repeat the measurement before accepting
  a deliberate change. Run `UPDATE_PERF_BASELINE=1 npm run perf` locally,
  review the JSON diff and update this table with the reason for the change.
  A partial suite cannot overwrite the reference. CI only compares.
  Introduce a blocking size budget only after observing normal variance and
  documenting any exception for a specific page and asset class.
