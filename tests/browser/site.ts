import { expect, test as base } from "@playwright/test";

// A local PCM clip exercises the real media element without depending on a storefront.
function silentWav() {
  const length = 8_000 * 30;
  const data = Buffer.alloc(44 + length, 128);
  data.write("RIFF", 0);
  data.writeUInt32LE(36 + length, 4);
  data.write("WAVEfmt ", 8);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20);
  data.writeUInt16LE(1, 22);
  data.writeUInt32LE(8000, 24);
  data.writeUInt32LE(8000, 28);
  data.writeUInt16LE(1, 32);
  data.writeUInt16LE(8, 34);
  data.write("data", 36);
  data.writeUInt32LE(length, 40);
  return data;
}

export const test = base.extend({
  page: async ({ page, baseURL }, use) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const localAsset = (url: string) => {
      const parsed = new URL(url);
      return parsed.origin === baseURL && /^\/(?:_astro|pagefind|code)\//.test(parsed.pathname);
    };
    page.on("response", (response) => {
      if (localAsset(response.url()) && response.status() >= 400) {
        if (response.status() === 404 && response.headers()["x-test-missing-shard"] === "1") return;
        errors.push(response.status() + " " + response.url());
      }
    });
    page.on("requestfailed", (request) => {
      const reason = request.failure()?.errorText;
      // Navigation can legitimately cancel a lazy asset request.
      if (localAsset(request.url()) && reason !== "net::ERR_ABORTED") {
        errors.push(reason + " " + request.url());
      }
    });
    await page.context().route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === "/__metrics") return route.fulfill({ status: 204 });
      if (route.request().resourceType() === "media") {
        return route.fulfill({ contentType: "audio/wav", body: silentWav() });
      }
      return url.origin === baseURL ? route.continue() : route.abort();
    });
    await use(page);
    expect(errors, "uncaught runtime errors").toEqual([]);
  },
});
export { expect };

export const samples = {
  home: "/",
  blog: "/blog/",
  article: "/blog/life-first-post/",
  code: "/blog/leetcode05/",
  interactive: "/blog/ml-09-classification-to-neural-network/",
  music: "/music/",
  calendar: "/music/25-08/",
  watch: "/watch/",
  space: "/space/",
  edition: "/space/2026/",
};
