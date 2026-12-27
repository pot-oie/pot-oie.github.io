import { siteToday } from "../src/utils/siteDate.mjs";
import { downloadCover, planAlbum, saveMusicPlan } from "./lib/musicWrites.mjs";
import path from "path";
import fetch from "node-fetch";
import { fileURLToPath } from "url";
import {
  fetchAlbumTracks,
  searchItunes,
} from "./lib/musicMetadata.mjs";
import {
  intro,
  outro,
  select,
  text,
  spinner,
  isCancel,
  cancel,
} from "@clack/prompts";
import color from "picocolors";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.join(__dirname, "..");

// ================= 辅助函数 =================
function checkCancel(value) {
  if (isCancel(value)) {
    cancel(color.dim("Operation cancelled by user."));
    process.exit(0);
  }
}

async function fetchJson(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Request failed (${response.status}): ${url}`);
  return response.json();
}

// ================= 专辑抓取逻辑 =================
async function handleAlbum() {
  console.clear();
  intro(color.bgBlue(color.bold(color.white("  ALBUM SCRAPER  "))));

  // 1. 输入专辑名称
  const query = await text({
    message: "Album + Artist:",
    placeholder: "e.g. 范特西 周杰伦",
    validate(value) {
      if (value.length === 0) return "Input required";
    },
  });
  checkCancel(query);

  const s = spinner();
  s.start(color.blue("› Searching iTunes Albums (CN / HK / TW / JP / KR / US)..."));

  try {
    const results = await searchItunes(fetchJson, { query, entity: "album", limit: 5 });
    s.stop(color.dim("Album search complete"));

    if (results.length === 0) {
      cancel(color.yellow("No albums found in the supported storefronts."));
      process.exit(0);
    }

    const options = results.map((album) => {
      const year = album.releaseDate ? album.releaseDate.split("-")[0] : "";
      return {
        value: album,
        label: `${album.collectionName} - ${album.artistName}`,
        hint: `${album.storefront} · ${album.trackCount} tracks (${year})`,
      };
    });

    // 2. 选择专辑
    let selectedAlbum = await select({
      message: "Select an album:",
      options: options,
      maxItems: 8,
    });
    checkCancel(selectedAlbum);

    // 3. 用完整专辑名和艺人补搜 regional collection ID，再执行跨区 lookup。
    s.start(color.blue("› Fetching tracklist across storefronts..."));
    const preciseResults = await searchItunes(fetchJson, {
      query: `${selectedAlbum.collectionName} ${selectedAlbum.artistName}`,
      entity: "album",
      limit: 20,
    });
    const resolvedAlbum = await fetchAlbumTracks(
      fetchJson,
      selectedAlbum,
      [...results, ...preciseResults],
    );
    selectedAlbum = {
      ...resolvedAlbum.album,
      storefront: resolvedAlbum.storefront,
    };
    const tracks = resolvedAlbum.tracks;
    s.stop(color.dim(`Fetched ${tracks.length} tracks (${resolvedAlbum.storefront})`));

    const today = siteToday();
    const plan = planAlbum(selectedAlbum, tracks, today);
    const saved = await saveMusicPlan(PROJECT_ROOT, plan, {
      dryRun: process.argv.includes("--dry-run"),
      loadCover: () => downloadCover(fetch, selectedAlbum.artworkUrl100),
    });
    if (!saved) return outro("Dry run complete. No files written.");

    console.log(color.cyan(`  MDX draft: src/content/blog/${plan.slug}.mdx`));
    console.log(color.cyan(`  Album folder: ${plan.slug}/ (${tracks.length} tracks)`));
    outro(color.green("Album scraping complete!"));
  } catch (error) {
    s.stop(color.red("Album import failed"));
    console.error(error);
    process.exitCode = 1;
  }
}

handleAlbum();
