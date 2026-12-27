import AxeBuilder from "@axe-core/playwright";
import { mkdir, writeFile } from "node:fs/promises";
import { test, expect, samples } from "./site";

const routes = {
  ...samples, search: "/", results: "/", empty: "/", error: "/", dark: "/blog/",
  mobile: samples.calendar, day: samples.calendar, player: samples.music,
  review: samples.watch, expanded: samples.code, outline: samples.code,
  missing: "/missing-page/",
};

for (const [name, path] of Object.entries(routes)) {
  test("axe " + name, async ({ page }) => {
    if (["mobile", "day", "outline"].includes(name)) await page.setViewportSize({ width: 390, height: 844 });
    if (name === "dark") await page.emulateMedia({ colorScheme: "dark" });
    const response = await page.goto(path);
    expect(response?.status()).toBe(name === "missing" ? 404 : 200);
    if (name === "interactive") {
      const demo = page.locator(".feature-transform-demo").first();
      await demo.scrollIntoViewIfNeeded();
      await expect(demo).toHaveAttribute("data-initialized", "true");
    }
    if (name === "error" || name === "empty") {
      await page.route("**/pagefind/pagefind.js", (route) => route.fulfill({
        contentType: "text/javascript",
        body: name === "empty"
          ? 'export function options() {} export function search() { return { results: [] } }'
          : 'export function options() {} export function search() { throw new Error("offline") }',
      }));
    }
    if (["search", "results", "empty", "error"].includes(name)) {
      await page.getByRole("button", { name: "搜索" }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
    }
    if (["results", "empty", "error"].includes(name)) {
      await page.getByRole("textbox").fill(name === "empty" ? "zzqzxnevermatches" : "Transformer");
      await expect(page.locator(name === "results" ? "#search-results a" : "#search-" + name).first()).toBeVisible();
    }
    if (name === "day") {
      await page.getByRole("gridcell", { name: /8月26日，/ }).press("Enter");
      await expect(page.getByRole("dialog")).toBeVisible();
    }
    if (name === "player") {
      const cover = page.locator("[data-music-item]:visible [data-cover-btn]:enabled").first();
      await cover.press("Enter");
      await expect(cover).toHaveAttribute("aria-pressed", "true");
    }
    if (name === "review" || name === "expanded" || name === "outline") {
      const button = page.getByRole("button", {
        name: name === "review" ? /的短评/ : name === "expanded" ? "展开或折叠代码" : "目录",
        exact: true,
      }).first();
      await button.press("Enter");
      await expect(button).toHaveAttribute("aria-expanded", "true");
    }
    await page.evaluate(async () => {
      await document.fonts.ready;
      // TechPost runs a CSS keyframe animation alongside ordinary transitions.
      // Ignore looping decorative animations that never reach a final frame.
      const pending = document.getAnimations().filter((animation) =>
        animation instanceof CSSTransition ||
        (animation instanceof CSSAnimation && animation.animationName === "fadeIn"));
      await Promise.allSettled(pending.map((animation) => animation.finished));
    });
    const { violations, incomplete } = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    await mkdir("output/quality/axe", { recursive: true });
    await writeFile("output/quality/axe/" + name + ".json", JSON.stringify({ path, violations, incomplete }, null, 2));
    const blocking = [];
    for (const issue of violations) {
      const summary = [name, issue.id, issue.impact, issue.nodes.length, issue.nodes[0].target].join(" ");
      blocking.push(summary);
    }
    expect(blocking).toEqual([]);
  });
}
