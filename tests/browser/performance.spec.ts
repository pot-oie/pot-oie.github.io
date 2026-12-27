import { mkdir, readFile, writeFile } from "node:fs/promises";
import { test, expect, samples } from "./site";

const baselineFile = "tests/browser/performance.json";
const pages = ["home", "article", "code", "interactive", "music", "watch", "edition"] as const;
const categories = ["html", "js", "css", "image", "font", "other"] as const;
type Sizes = Record<typeof categories[number], number>;
const measured: Record<string, Sizes> = {};

test.use({ trace: "off", reducedMotion: "no-preference" });

for (const name of pages) {
  test("cold desktop " + name, async ({ page }) => {
    const failures: string[] = [];
    page.on("response", (response) => {
      if (!response.ok() && response.status() >= 400) failures.push(response.url());
    });
    await page.addInitScript(() => {
      performance.setResourceTimingBufferSize(2000);
      const vitals = { lcpMs: 0, cls: 0 };
      Object.assign(window, { vitals });
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) vitals.lcpMs = Math.round(entry.startTime);
      }).observe({ type: "largest-contentful-paint", buffered: true });
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if ("hadRecentInput" in entry && !entry.hadRecentInput && "value" in entry) {
            vitals.cls += Number(entry.value);
          }
        }
      }).observe({ type: "layout-shift", buffered: true });
    });
    const response = await page.goto(samples[name]);
    expect(response?.status()).toBe(200);
    if (name === "interactive") {
      const demo = page.locator(".feature-transform-demo").first();
      await demo.scrollIntoViewIfNeeded();
      await expect(demo).toHaveAttribute("data-initialized", "true");
    }
    await page.evaluate(() => document.fonts.ready.then(() => true));
    await page.waitForLoadState("networkidle");
    const report = await page.evaluate(() => {
      const bytes = { html: 0, js: 0, css: 0, image: 0, font: 0, other: 0 };
      const entries = [...performance.getEntriesByType("navigation"), ...performance.getEntriesByType("resource")] as PerformanceResourceTiming[];
      const resources = [];
      for (const entry of entries) {
        const url = new URL(entry.name);
        if (url.origin !== location.origin || url.pathname === "/__metrics") continue;
        const path = url.pathname;
        const kind = entry.entryType === "navigation" ? "html"
          : /\.m?js$/i.test(path) ? "js"
          : /\.css$/i.test(path) ? "css"
          : /\.(png|webp|svg|jpe?g|gif|avif|ico)$/i.test(path) ? "image"
          : /\.(woff2?|ttf|otf)$/i.test(path) ? "font" : "other";
        bytes[kind] += entry.encodedBodySize;
        resources.push({ path, kind, bytes: entry.encodedBodySize });
      }
      return { bytes, resources, ...((window as any).vitals as { lcpMs: number; cls: number }) };
    });
    expect(failures).toEqual([]);
    expect(report.bytes.html).toBeGreaterThan(0);
    expect(report.bytes.js).toBeGreaterThan(0);
    measured[name] = report.bytes;
    await mkdir("output/quality/performance", { recursive: true });
    await writeFile("output/quality/performance/" + name + ".json", JSON.stringify(report, null, 2));
    console.log(name, JSON.stringify(report.bytes), "LCP ms", report.lcpMs, "initial layout shift", report.cls.toFixed(3));
    if (process.env.UPDATE_PERF_BASELINE === "1") return;
    const baseline = JSON.parse(await readFile(baselineFile, "utf8"))[name] as Sizes;
    for (const category of categories) {
      const current = report.bytes[category];
      const previous = baseline[category];
      expect(Number.isFinite(previous)).toBeTruthy();
      if (current > previous + Math.max(previous * 0.15, 16 * 1024)) {
        console.warn("::warning::" + name + " " + category + " increased from " + previous + " to " + current + " bytes");
      }
    }
  });
}

test.afterAll(async () => {
  if (process.env.UPDATE_PERF_BASELINE === "1" && Object.keys(measured).length === pages.length) {
    await writeFile(baselineFile, JSON.stringify(measured, null, 2) + "\n");
  }
});
