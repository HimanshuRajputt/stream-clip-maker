import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const CLIP = join(import.meta.dirname, "..", "skills", "make-clips", "scripts", "clip.mjs");
const NAMES = ["doctor", "setup", "get", "listen", "sheets", "ruler", "peek", "make", "look", "demo"];

test("lists the ten commands from a folder with a space in its name", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "with a space "));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const copy = join(dir, "clip.mjs");
  copyFileSync(CLIP, copy);
  const { status, stdout } = spawnSync(process.execPath, [copy], { cwd: dir, encoding: "utf8" });
  assert.equal(status, 0);
  const listed = [...stdout.matchAll(/^ {2}(\w+) +\S/gm)].map((m) => m[1]);
  assert.deepEqual(listed, NAMES);
});

test("an unknown command fails with the list", () => {
  for (const name of ["render", "../lib/proc", "toString"]) {
    const { status, stderr } = spawnSync(process.execPath, [CLIP, name], { encoding: "utf8" });
    assert.equal(status, 1, name);
    assert.match(stderr, /Unknown command/);
    assert.doesNotMatch(stderr, /^\s+at /m);
  }
});

test("an old Node gets a plain message", () => {
  const fake = 'Object.defineProperty(process,"versions",{value:{...process.versions,node:"20.1.0"}})';
  const { status, stderr } = spawnSync(
    process.execPath,
    ["--import", `data:text/javascript,${encodeURIComponent(fake)}`, CLIP],
    { encoding: "utf8" },
  );
  assert.equal(status, 1);
  assert.equal(stderr.trim(), "This needs Node 24 or newer. You have 20.1.0.");
});
