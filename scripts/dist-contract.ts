import { readdir } from "node:fs/promises";
import path from "node:path";
import { slug } from "github-slugger";
import config, { shouldIncludeInSitemap } from "../astro.config.mjs";
import { albumReviewPrompt } from "../src/utils/blogDraft";
import { parseContentDate, siteMidnight } from "../src/utils/siteDate.mjs";
import type { MusicIntegrityDiagnostic } from "../src/utils/musicIntegrity";
import { checkBlogContent } from "./lib/blogContentFiles";
import { readRecords } from "./lib/musicContentFiles";

// Read the source independently from Astro's cached collection store.
const drafts: string[] = [];
const feedDates: Record<string, string> = {};
function expectDate(guid: string, raw: unknown) {
  const date = parseContentDate(raw);
  if (!date || guid in feedDates) throw new Error("Invalid date or duplicate source GUID: " + guid);
  feedDates[guid] = new Date(siteMidnight(date)).toUTCString();
}

const { entries } = await checkBlogContent(process.cwd());
for (const { id, data, rawData } of entries) {
  const route = id.replace(/^src\/content\/blog\//, "/blog/").replace(/\.mdx?$/, "/");
  if (data.draft) drafts.push(route);
  else expectDate(new URL(route, config.site).href, rawData.pubDate);
}

const diagnostics: MusicIntegrityDiagnostic[] = [];
for (const kind of ["music", "watch"]) {
  const records = await readRecords("src/content/" + kind, (path, raw) => {
    // Astro's glob loader derives IDs from slugged path segments.
    const id = typeof raw.slug === "string" ? raw.slug
      : path.split("/").map((part) => slug(part)).join("/").replace(/\/index$/, "");
    const guid = kind === "watch" && Array.isArray(raw.seasons)
      ? new URL("/watch/series/" + id + "/", config.site).href
      : "passpot:" + kind + ":" + encodeURIComponent(id);
    return { guid, day: kind === "music" ? raw.recordedAt : raw.finishedDate ?? raw.releaseDate };
  }, diagnostics);
  for (const { guid, day } of records) {
    if (kind === "watch" && day === undefined) continue;
    expectDate(guid, day);
  }
}
if (diagnostics.length) throw new Error(JSON.stringify(diagnostics));

const sitemap = (await readdir("dist", { recursive: true }))
  .filter((file) => path.basename(file) === "index.html")
  .map((file) => "/" + file.replaceAll(path.sep, "/").slice(0, -"index.html".length))
  .filter(shouldIncludeInSitemap);
console.log(JSON.stringify({ site: config.site, drafts, sitemap, feedDates, placeholder: albumReviewPrompt }));
