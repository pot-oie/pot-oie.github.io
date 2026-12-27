import { inspectTargets, writeBatch } from "./contentWrites.mjs";
import sharp from "sharp";
import { stringify } from "yaml";
import { generateMusicSlug } from "./musicMetadata.mjs";

function yaml(data) {
  return stringify(data, { lineWidth: 0 });
}

function trackMetadata(track, title, artist, recordedAt, details) {
  const query = encodeURIComponent(`${title} ${artist}`);
  return yaml({
    title,
    artist,
    ...details,
    recordedAt,
    audioPreview: track.previewUrl || "",
    links: {
      spotify: details.albumId
        ? track.external_urls?.spotify || ""
        : `https://open.spotify.com/search/${query}`,
      netease: `https://music.163.com/#/search/m/?s=${query}`,
      qqMusic: `https://y.qq.com/n/ryqq/search?w=${query}`,
    },
  });
}

export function planSingle(track, recordedAt) {
  const slug = generateMusicSlug(track.trackName, track.trackId, track.storefront);
  return {
    kind: "single",
    slug,
    cover: `src/assets/music/${slug}.jpg`,
    files: [{
      name: `src/content/music/${slug}.yaml`,
      content: trackMetadata(track, track.trackName, track.artistName, recordedAt, {
        coverImage: `../../assets/music/${slug}.jpg`,
      }),
    }],
  };
}

export function planAlbum(album, tracks, recordedAt) {
  const slug = generateMusicSlug(album.collectionName, album.collectionId, album.storefront);
  const coverImage = `../../assets/music/${slug}/cover.jpg`;
  const files = [{
    name: `src/content/albums/${slug}.yaml`,
    content: yaml({
      title: album.collectionName,
      artist: album.artistName,
      coverImage,
      releaseDate: album.releaseDate?.split("T")[0] || recordedAt,
    }),
  }];
  const frontmatter = yaml({
    title: `《${album.collectionName}》`,
    description: "在这里输入专辑简评...",
    pubDate: recordedAt,
    draft: true,
    category: "life",
    lifeCategory: "album",
    heroImage: coverImage,
    albumId: slug,
  });
  let review = `---
${frontmatter}---
import TrackControl from "../../components/TrackControl.astro";
import ScoreBox from "../../components/ScoreBox.astro";

<ScoreBox score={0.0} label="整专表现" />

`;

  const numbers = new Set();
  for (const track of tracks) {
    const number = track.trackNumber;
    if (!Number.isInteger(number) || number < 1 || numbers.has(number)) {
      throw new Error(`Invalid or duplicate album track number: ${number}`);
    }
    numbers.add(number);
    const title = track.trackName || track.trackCensoredName || "Unknown Track";
    const artist = track.artistName || album.artistName;
    const trackSlug = generateMusicSlug(title, track.trackId, album.storefront);
    const prefix = String(number).padStart(2, "0");
    const id = `${slug}/${prefix}-${trackSlug}`;
    files.push({
      name: `src/content/music/${id}.yaml`,
      content: trackMetadata(track, title, artist, recordedAt, {
        albumId: slug,
        trackNumber: number,
      }),
    });
    // Treat punctuation in remote track names as plain MDX heading text.
    const heading = title.replace(/[\r\n]+/g, " ").replace(/[\\`*_{}[\]<>$&~|]/g, "\\$&");
    review += `### ${prefix}. ${heading} <TrackControl trackId="${id}" />\n\n`;
    review += '<ScoreBox score={0.0} label="单曲评分" />\n\n';
  }
  files.push({ name: `src/content/blog/${slug}.mdx`, content: review });
  return { kind: "album", slug, cover: `src/assets/music/${slug}/cover.jpg`, files };
}

export async function downloadCover(fetchImage, artworkUrl) {
  const response = await fetchImage(artworkUrl.replace("100x100bb", "1000x1000bb"));
  if (!response.ok) throw new Error(`Cover download failed (${response.status})`);
  const buffer = Buffer.from(await response.arrayBuffer());
  if (!buffer.length) throw new Error("Empty cover image");
  // A proxy may return an HTML error page with HTTP 200.
  await sharp(buffer, { failOn: "warning" }).raw().toBuffer();
  return buffer;
}

/**
 * Check the entire import before downloading artwork. Albums are create-only.
 * @param {string} root
 * @param {ReturnType<typeof planSingle> | ReturnType<typeof planAlbum>} plan
 * @param {{loadCover: () => Promise<Buffer>, confirmOverwrite?: (paths: string[]) => boolean | Promise<boolean>, dryRun?: boolean}} options
 */
export async function saveMusicPlan(root, plan, { loadCover, confirmOverwrite, dryRun = false }) {
  const files = [{ name: plan.cover }, ...plan.files];
  const existing = await inspectTargets(root, files.map(({ name }) => name));

  if (dryRun) {
    for (const { name } of files) {
      console.log(`${existing.has(name) ? "EXISTS" : "CREATE"} ${name}`);
    }
    return false;
  }
  if (existing.size) {
    const conflicts = [...existing.keys()];
    if (plan.kind !== "single") {
      throw new Error(`Album import stopped. Already exists: ${conflicts.join(", ")}`);
    }
    if ((await confirmOverwrite?.(conflicts)) !== true) return false;
  }

  const cover = await loadCover();
  await writeBatch(root, [{ name: plan.cover, content: cover }, ...plan.files], existing);
  return true;
}
