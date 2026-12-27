import { link, lstat, mkdir, mkdtemp, readFile, rename, rm, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

// Capture the exact bytes that the user is asked to replace, before network I/O.
export async function inspectTargets(root, names) {
  if (new Set(names).size !== names.length) throw new Error("Duplicate import target");
  const originals = new Map();
  for (const name of names) {
    const file = path.join(root, name);
    const stat = await lstat(file).catch((error) => {
      if (error.code !== "ENOENT") throw error;
    });
    if (!stat) continue;
    if (!stat.isFile()) throw new Error(`Not a regular file: ${name}`);
    originals.set(name, await readFile(file));
  }
  return originals;
}

async function requireUnchanged(file, expected) {
  if (!(await lstat(file)).isFile() || !(await readFile(file)).equals(expected)) {
    throw new Error(`File changed during import: ${file}`);
  }
}

// Atomic visibility per file. A caught error also rolls back completed writes
// without overwriting edits made by another process during the import.
export async function writeBatch(root, files, originals) {
  const staged = [];
  const written = [];
  try {
    for (const { name, content } of files) {
      const file = path.join(root, name);
      const parent = path.dirname(file);
      await mkdir(parent, { recursive: true });
      const dir = await mkdtemp(path.join(parent, ".import-"));
      const temp = path.join(dir, "new");
      const backup = path.join(dir, "old");
      const original = originals.get(name);
      const bytes = Buffer.from(content);
      staged.push({ file, dir, temp, backup, original, bytes });
      if (original) await writeFile(backup, original, { flush: true });
      await writeFile(temp, bytes, { flush: true });
    }
    for (const entry of staged) {
      if (entry.original) {
        await requireUnchanged(entry.file, entry.original);
        await rename(entry.temp, entry.file);
      } else {
        // A hard link publishes the finished file only if the name is still free.
        await link(entry.temp, entry.file);
      }
      written.push(entry);
    }
  } catch (error) {
    const failures = [];
    for (const entry of written.reverse()) {
      try {
        await requireUnchanged(entry.file, entry.bytes);
        if (entry.original) await rename(entry.backup, entry.file);
        else await unlink(entry.file);
      } catch (rollbackError) {
        entry.keep = true;
        failures.push(new Error(`Check recovery files in ${entry.dir}`, { cause: rollbackError }));
      }
    }
    if (failures.length) throw new AggregateError([error, ...failures], "Incomplete rollback");
    throw error;
  } finally {
    for (const entry of staged) {
      if (!entry.keep) await rm(entry.dir, { recursive: true, force: true });
    }
  }
}
