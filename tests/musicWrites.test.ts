import sharp from "sharp";
import { inspectTargets, writeBatch } from "../scripts/lib/contentWrites.mjs";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { parse } from "yaml";
import {
  downloadCover,
  planAlbum,
  planSingle,
  saveMusicPlan,
} from "../scripts/lib/musicWrites.mjs";

const album = { collectionName: 'A "B" Record', artistName: "AC: DC", storefront: "US" };
const track = { trackName: 'A "song" {live}', artistName: album.artistName, trackNumber: 1 };
const date = "2026-08-11";
const loadCover = async () => Buffer.from("new cover");

async function fixture(t: TestContext) {
  const root = await mkdtemp(path.join(os.tmpdir(), "music-create-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

async function put(root: string, name: string, value: string) {
  const file = path.join(root, name);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, value);
}

test("album creation serializes metadata and always starts a draft", async (t) => {
  const root = await fixture(t);
  const plan = planAlbum(album, [track], date);
  await saveMusicPlan(root, plan, { loadCover });
  const [record, song, review] = await Promise.all(
    plan.files.map(({ name }) => readFile(path.join(root, name), "utf8")),
  );
  assert.equal(parse(record).title, album.collectionName);
  assert.equal(parse(song).title, track.trackName);
  assert.equal(parse(song).artist, album.artistName);
  const data = parse(review.split("---")[1]);
  assert.equal(data.draft, true);
  assert.equal(data.albumId, parse(song).albumId);
  assert.equal(data.title, `《${album.collectionName}》`);
  assert.ok(review.includes('\\{live\\}'));
  assert.throws(() => planAlbum(album, [track, track], date), /duplicate/);
});

test("any album collision protects the whole batch, including a handwritten review", async (t) => {
  const plan = planAlbum(album, [track], date);
  const names = [plan.cover, ...plan.files.map(({ name }) => name)];
  for (const name of names) {
    const root = await fixture(t);
    await put(root, name, "original");
    await assert.rejects(saveMusicPlan(root, plan, { loadCover: assert.fail }), /Already exists/);
    assert.equal(await readFile(path.join(root, name), "utf8"), "original");
    assert.deepEqual(names.filter((file) => existsSync(path.join(root, file))), [name]);
  }
});

test("declining single replacement and dry runs leave cover and YAML untouched", async (t) => {
  const root = await fixture(t);
  const plan = planSingle(track, date);
  const names = [plan.cover, plan.files[0].name];
  for (const name of names) await put(root, name, "original");
  const confirmOverwrite = (paths: string[]) => {
    assert.deepEqual(paths, names);
    return false;
  };
  assert.equal(await saveMusicPlan(root, plan, { loadCover: assert.fail, confirmOverwrite }), false);
  assert.equal(await saveMusicPlan(root, plan, { dryRun: true, loadCover: assert.fail }), false);
  for (const name of names) assert.equal(await readFile(path.join(root, name), "utf8"), "original");
  await saveMusicPlan(root, plan, { loadCover, confirmOverwrite: () => true });
  assert.equal(await readFile(path.join(root, plan.cover), "utf8"), "new cover");
  assert.equal(parse(await readFile(path.join(root, names[1]), "utf8")).title, track.trackName);
});

test("cover failures leave no output and concurrent creations are preserved", async (t) => {
  const root = await fixture(t);
  const plan = planSingle(track, date);
  await assert.rejects(saveMusicPlan(root, plan, {
    loadCover: () => downloadCover(async () => new Response(null, { status: 404 }), "https://example.org"),
  }), /404/);
  await assert.rejects(saveMusicPlan(root, plan, {
    loadCover: () => downloadCover(async () => new Response("<html>error</html>"), "https://example.org"),
  }));
  assert.equal(existsSync(path.join(root, "src")), false);

  await put(root, plan.cover, "old cover");
  await assert.rejects(saveMusicPlan(root, plan, {
    confirmOverwrite: () => true,
    loadCover: async () => {
      await put(root, plan.files[0].name, "created while downloading");
      return loadCover();
    },
  }), /EEXIST/);
  assert.equal(await readFile(path.join(root, plan.cover), "utf8"), "old cover");
  assert.equal(await readFile(path.join(root, plan.files[0].name), "utf8"), "created while downloading");
});

test("confirmation does not authorize overwriting later edits", async (t) => {
  const root = await fixture(t);
  const plan = planSingle(track, date);
  const song = plan.files[0].name;
  await put(root, song, "original");
  await assert.rejects(saveMusicPlan(root, plan, {
    confirmOverwrite: () => true,
    loadCover: async () => {
      await put(root, song, "hand edited");
      return loadCover();
    },
  }), /File changed/);
  assert.equal(await readFile(path.join(root, song), "utf8"), "hand edited");
  assert.equal(existsSync(path.join(root, plan.cover)), false);
});

test("a truncated JPEG with readable headers cannot replace a cover", async (t) => {
  const root = await fixture(t);
  const plan = planSingle(track, date);
  const image = await sharp({ create: { width: 512, height: 512, channels: 3, background: "red" } }).jpeg().toBuffer();
  const half = image.subarray(0, image.length / 2);
  await sharp(half).metadata();
  await put(root, plan.cover, "original");
  await assert.rejects(saveMusicPlan(root, plan, {
    confirmOverwrite: () => true,
    loadCover: () => downloadCover(async () => new Response(new Uint8Array(half)), "unused"),
  }));
  assert.equal(await readFile(path.join(root, plan.cover), "utf8"), "original");
  assert.equal(existsSync(path.join(root, plan.files[0].name)), false);
});

test("a failed final write undoes a replaced poster and a newly created poster", async (t) => {
  const root = await fixture(t);
  const names = ["show.webp", "season.webp", "show.yaml"];
  await put(root, names[0], "original");
  const previous = await inspectTargets(root, names);
  await put(root, names[2], "concurrent edit");
  await assert.rejects(writeBatch(root, names.map(name => ({ name, content: "new" })), previous), /EEXIST/);
  assert.equal(await readFile(path.join(root, names[0]), "utf8"), "original");
  assert.equal(existsSync(path.join(root, names[1])), false);
  assert.equal(await readFile(path.join(root, names[2]), "utf8"), "concurrent edit");
});
