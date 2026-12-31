/** Safe file writing, hashes, and where the skill's own files are. */
import { createHash } from "node:crypto";
import { createReadStream, renameSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pipeline } from "node:stream/promises";

/** The folder of the skill: it holds scripts, assets and examples. */
export const SKILL_DIR = resolve(import.meta.dirname, "..", "..");
/** All library code. Part of the key that says whether a clip must be rendered again. */
export const LIB_DIR = import.meta.dirname;
export const EXAMPLES_DIR = join(SKILL_DIR, "examples");
/** The one font of all text in a clip. */
export const FONT = join(SKILL_DIR, "assets", "fonts", "Anton-Regular.ttf");

/**
 * Where to write `file` before renaming it into place. Removes any leftover first, so a child
 * process orphaned by a crash keeps writing to an unlinked file and not into the new one.
 */
export function partialPath(file: string): string {
  const partial = `${file}.partial`;
  rmSync(partial, { force: true });
  return partial;
}

/** The file is either the old one or the new one, never half written. */
export function writeFileAtomic(file: string, data: string): void {
  const partial = partialPath(file);
  writeFileSync(partial, data, { flush: true });
  renameSync(partial, file);
}

export async function sha256File(file: string): Promise<string> {
  const hash = createHash("sha256");
  await pipeline(createReadStream(file), hash);
  return hash.digest("hex");
}
