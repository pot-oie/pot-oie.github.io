import { readdir } from "node:fs/promises";
import { test, expect, samples } from "./site";

test("skip link and theme survive navigation and reload", async ({ page }) => {
  await page.goto("/");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "跳到正文" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("main")).toBeFocused();
  await page.getByRole("button", { name: "切换主题" }).click();
  const root = page.locator("html");
  await expect(root).toHaveClass(/dark/);
  await page.getByRole("link", { name: "博客", exact: true }).click();
  await expect(page).toHaveURL(/\/blog\/?$/);
  await expect(root).toHaveClass(/dark/);
  await page.reload();
  await expect(root).toHaveClass(/dark/);
});

test("mobile menu excludes hidden links and restores focus", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const button = page.getByRole("button", { name: "菜单" });
  const menu = page.locator("#mobile-menu");
  await expect(menu).toHaveJSProperty("inert", true);
  await button.press("Enter");
  await expect(button).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Tab");
  await expect(menu.getByRole("link").first()).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(button).toBeFocused();
  await expect(menu).toHaveJSProperty("inert", true);
});

test("blog pagination and category links resolve", async ({ page }) => {
  await page.goto(samples.blog);
  await page.getByRole("link", { name: "下一页" }).click();
  await expect(page).toHaveURL(/\/blog\/page\/2\/$/);
  await page.getByRole("link", { name: /^学习/ }).first().click();
  await expect(page).toHaveURL(/\/blog\/learn\/$/);
  await page.locator('main a[href^="/blog/learn/"]').filter({ hasText: "智能" }).first().click();
  await expect(page).toHaveURL(/\/blog\/learn\/[^/]+\/$/);
});

test("technical article outline, interactive demo, code and series", async ({ page }) => {
  await page.goto(samples.code);
  expect(await page.evaluate(() => Boolean((window as any).lenis))).toBe(true);
  const heading = page.getByRole("heading", { name: /78\. 子集/ }).first();
  await page.locator('a[href="#78-子集"]:visible').first().click();
  await expect(heading).toBeInViewport();
  const slider = page.getByRole("slider", { name: "子集二进制掩码" });
  await slider.press("ArrowRight");
  await expect(page.locator("#sv-i")).toHaveText("6");
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  const copy = page.getByRole("button", { name: "复制代码" }).first();
  const code = copy.locator("xpath=ancestor::div[contains(@class, 'code-block-wrapper')][1]").locator("code .line");
  const expected = await code.allTextContents();
  expect(expected.length).toBeGreaterThan(0);
  await copy.press("Enter");
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(expected.join("\n"));
  const toggle = page.getByRole("button", { name: "展开或折叠代码" }).first();
  await toggle.press("Enter");
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await page.locator('a[href="/blog/leetcode03/"]:visible').first().click();
  await expect(page).toHaveURL(/\/blog\/leetcode03\/$/);
});

test("search clears a pending query, traps focus and opens an indexed article", async ({ page }) => {
  await page.goto("/");
  const trigger = page.getByRole("button", { name: "搜索" });
  const modal = page.getByRole("dialog", { name: "站内搜索" });
  const input = modal.getByRole("textbox");
  await trigger.click();
  await expect(input).toBeFocused();
  await input.fill("leetcode");
  await modal.getByRole("button", { name: "Clear" }).click();
  await expect(input).toHaveValue("");
  await page.keyboard.press("Shift+Tab");
  await expect(modal.getByRole("button", { name: "Close" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await trigger.click();
  await input.fill("Transformer");
  const result = modal.locator('a[href^="/blog/transformer-"]').first();
  await expect(result).toBeVisible();
  await result.click();
  await expect(page).toHaveURL(/\/blog\/transformer-/);
  await expect(modal).toHaveCount(0);
});

test("calendar day follows Shanghai across midnight and archive filters reset", async ({ page }) => {
  await page.clock.install({ time: new Date("2025-08-03T15:59:00Z") });
  await page.goto(samples.calendar);
  const day = page.getByRole("gridcell", { name: /8月4日，/ });
  const yesterday = page.locator('[data-date="2025-08-03"]');
  await expect(yesterday).toHaveAttribute("aria-current", "date");
  await page.clock.fastForward(61_000);
  await expect(yesterday).not.toHaveAttribute("aria-current", "date");
  await expect(day).toHaveAttribute("aria-current", "date");
  await day.focus();
  await expect(day.getByRole("link")).toBeVisible();
  await day.press("Enter");
  await expect(day.getByRole("link")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("#music-track-yong-bei-ji-chang-qing-ge")).toBeInViewport();
  await page.getByRole("combobox", { name: "按收录时间筛选" }).selectOption("2025-08");
  const input = page.getByRole("searchbox");
  await input.fill("Shotgun");
  await expect(page.locator("[data-music-item]:visible")).toHaveCount(1);
  await expect(page.locator("[data-music-item]:visible")).toContainText("Shotgun");
  await page.getByRole("button", { name: "重置" }).click();
  await expect(input).toHaveValue("");
  await expect(page.getByRole("combobox", { name: "按收录时间筛选" })).toHaveValue("");
});

test("mobile day dialog opens by keyboard and restores its trigger", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(samples.calendar);
  const day = page.getByRole("gridcell", { name: /8月26日，/ });
  await day.press("Enter");
  const dialog = page.getByRole("dialog", { name: "当日收录" });
  await expect(dialog.getByRole("link", { name: /Shotgun/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(day).toBeFocused();
  await day.click();
  await expect(dialog).toBeVisible();
  await page.setViewportSize({ width: 900, height: 400 });
  await expect(page.locator("[data-music-day-dialog]")).toHaveJSProperty("open", false);
  await expect(day).toBeFocused();
  await page.setViewportSize({ width: 390, height: 844 });
  await day.click();
  await dialog.getByRole("link", { name: /Shotgun/ }).click();
  await expect(page.locator("#music-track-shotgun")).toBeInViewport();
});

test("audio continues through an Astro transition, with a single player", async ({ page }) => {
  await page.goto(samples.music);
  const track = page.locator('[data-music-item][data-audio-url]:not([data-audio-url=""]):visible').first();
  await track.locator("[data-cover-btn]").press("Enter");
  const player = page.locator("#pot-global-audio");
  await expect(player).toHaveJSProperty("paused", false);
  await expect(track.locator("[data-play-btn]")).toHaveAttribute("aria-pressed", "true");
  const volume = track.getByRole("slider", { name: /^音量/ });
  const progress = track.getByRole("slider", { name: /^播放进度/ });
  await volume.press("ArrowRight");
  await expect(player).toHaveJSProperty("volume", 0.41);
  await expect.poll(() => player.evaluate((el: HTMLAudioElement) => el.duration)).toBe(30);
  await progress.press("PageUp");
  await expect.poll(() => player.evaluate((el: HTMLAudioElement) => el.currentTime)).toBeGreaterThan(2);
  await player.evaluate((el) => el.setAttribute("data-origin", "music"));
  await page.getByRole("link", { name: "博客", exact: true }).click();
  await expect(page).toHaveURL(/\/blog\/?$/);
  await expect(player).toHaveCount(1);
  await expect(player).toHaveAttribute("data-origin", "music");
  await expect(player).toHaveJSProperty("paused", false);
  await page.getByRole("link", { name: "音乐", exact: true }).click();
  await expect(track.locator("[data-cover-btn]")).toHaveAttribute("aria-pressed", "true");
  await expect(volume).toHaveValue("41");
  await expect.poll(async () => Number(await progress.inputValue())).toBeGreaterThanOrEqual(10);
  await expect(player).toHaveJSProperty("volume", 0.41);
  await track.locator("[data-cover-btn]").press("Enter");
  await expect(player).toHaveJSProperty("paused", true);
  await expect(track.locator("[data-play-btn]")).toHaveAttribute("aria-pressed", "false");
});

test("watch reviews dismiss and series open a dedicated page", async ({ page }) => {
  await page.goto(samples.watch);
  const review = page.getByRole("button", { name: /的短评/ }).first();
  await review.press("Enter");
  await expect(review).toHaveAttribute("aria-expanded", "true");
  await review.press("Escape");
  await expect(review).toHaveAttribute("aria-expanded", "false");
  await page.getByRole("link", { name: /^剧集/ }).first().click();
  await expect(page).toHaveURL(/\/watch\/series\/$/);
  await expect(page.locator("main h1")).toContainText("剧集");
  await expect(page.locator('[data-media-type="movie"]')).toHaveCount(0);
  const series = await readdir("dist/watch/series", { withFileTypes: true });
  const details = page.getByRole("link", { name: /的季度记录/ });
  const count = series.filter((entry) => entry.isDirectory()).length;
  await expect(details).toHaveCount(count);
  if (!count) {
    await expect(page.locator('[data-media-type="series"]').first()).toBeVisible();
    return;
  }
  await details.first().click();
  await expect(page).toHaveURL(/\/watch\/series\/[^/]+\/$/);
  await expect(page.locator("main h1")).toBeVisible();
});

test("annual Space uses its own document and returns to the index", async ({ page }) => {
  await page.goto(samples.space);
  await page.getByRole("link", { name: /打开 Space 2026/ }).click();
  await expect(page.locator("#pot-global-audio")).toHaveCount(0);
  await page.getByRole("link", { name: /SPACE INDEX/i }).click();
  await expect(page).toHaveURL(/\/space\/?$/);
  await expect(page.locator("main h1")).toContainText("年鉴");
});

test("Space keeps keyboard focus and the readout on the selected chapter", async ({ page }) => {
  await page.goto(samples.edition);
  const chapters = page.locator("[data-target-chapter]");
  await chapters.first().focus();
  await page.keyboard.press("ArrowRight");
  await expect(chapters.nth(1)).toHaveAttribute("aria-current", "page");
  await expect(chapters.nth(1)).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(chapters.nth(2)).toHaveAttribute("aria-current", "page");
  await expect(chapters.nth(2)).toBeFocused();
  await expect(page.locator("[data-chapter-readout]")).toHaveText("MUSIC");
  await expect(chapters.first()).toContainText("LEARNING");
});

test("unknown URLs serve 404 with a working recovery link", async ({ page }) => {
  expect((await page.goto("/this-route-does-not-exist/"))?.status()).toBe(404);
  await page.getByRole("link", { name: "返回首页" }).click();
  await expect(page).toHaveURL("/");
  await expect(page.locator("main h1")).toBeVisible();
});

test("reduced motion keeps native heading navigation", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(samples.code);
  await page.locator('a[href="#78-子集"]:visible').first().click();
  await expect(page.getByRole("heading", { name: /78\. 子集/ }).first()).toBeInViewport();
  expect(await page.evaluate(() => Boolean((window as any).lenis))).toBe(false);
});

test("random walk chooses from published posts at click time", async ({ page }) => {
  await page.goto("/");
  const link = page.locator("[data-random-posts]");
  const posts = JSON.parse((await link.getAttribute("data-random-posts"))!);
  expect(posts.length).toBeGreaterThan(1);
  await page.evaluate(() => { Math.random = () => 0.999999; });
  await link.click();
  await expect(page).toHaveURL(posts.at(-1));
});

test("Chinese search retrieves a historical article", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "搜索" }).click();
  await page.getByRole("textbox").fill("音乐");
  await expect(page.locator('#search-results a[href^="/blog/"]').first()).toBeVisible();
});

test("cleared or superseded Pagefind requests cannot replace results or emit metrics", async ({ page }) => {
  const outcomes: string[] = [];
  page.on("request", (request) => {
    const event = new URL(request.url()).searchParams.get("event");
    if (event?.startsWith("search_")) outcomes.push(event);
  });
  await page.route("**/pagefind/pagefind.js", (route) => route.fulfill({
    contentType: "text/javascript",
    body: `
      export function options() {}
      export async function search(query) {
        if (query !== "latest") await new Promise(resolve => window.releaseSearch = resolve);
        return { results: [{ data: async () => ({
          url: "/blog/leetcode05/", excerpt: query, meta: { title: query }
        }) }] };
      }`,
  }));
  await page.goto("/");
  await page.getByRole("button", { name: "搜索" }).click();
  const input = page.getByRole("textbox");
  const results = page.locator("#search-results");
  for (const query of ["cleared", "superseded"]) {
    await input.fill(query);
    await page.waitForFunction(() => typeof (window as any).releaseSearch === "function");
    if (query === "cleared") await page.getByRole("button", { name: "Clear" }).click();
    else {
      await input.fill("latest");
      await expect(results).toContainText("latest");
    }
    await page.evaluate(async () => {
      (window as any).releaseSearch();
      delete (window as any).releaseSearch;
      await new Promise(requestAnimationFrame);
    });
    if (query === "cleared") await expect(results).toBeEmpty();
    else await expect(results).toContainText("latest");
    await expect(page.locator("#search-loading")).toBeHidden();
  }
  await expect.poll(() => outcomes).toEqual(["search_success"]);
});

test("a missing index shard reports failure and can be retried", async ({ page }) => {
  await page.route("**/pagefind/index/*.pf_index", (route) => route.fulfill({
    status: 404, body: "Missing shard", headers: { "x-test-missing-shard": "1" },
  }), { times: 1 });
  await page.goto("/");
  await page.getByRole("button", { name: "搜索" }).click();
  const input = page.getByRole("textbox");
  await input.fill("音乐");
  await expect(page.locator("#search-error")).toBeVisible();
  await expect(page.locator("#search-empty")).toBeHidden();
  await input.clear();
  await input.fill("音乐");
  await expect(page.locator("#search-results a").first()).toBeVisible();
});
