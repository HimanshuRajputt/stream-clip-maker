import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { loadConfig, parseConfig } from "../skills/make-clips/scripts/lib/config.ts";

const DEFAULTS = { coverCamera: true, keepClear: [], language: "auto", model: "multilingual" };

test("a missing file means the defaults", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "config "));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.deepEqual(loadConfig(dir), DEFAULTS);

  writeFileSync(join(dir, "clipmaker.json"), '\uFEFF{ "language": "hi" }');
  assert.deepEqual(loadConfig(dir), { ...DEFAULTS, language: "hi" });

  writeFileSync(join(dir, "clipmaker.json"), "{ language }");
  assert.throws(() => loadConfig(dir), /not valid JSON/);
});

test("every key", () => {
  const full = { coverCamera: false, keepClear: [[0, 100], [1080, 1920]], language: "en", model: "hinglish" };
  assert.deepEqual(parseConfig(full), full);
  assert.deepEqual(parseConfig({}), DEFAULTS);
});

test("errors name the key", () => {
  assert.throws(
    () => parseConfig({ tools: { ffmpeg: "x" } }),
    /unknown key "tools"; the allowed keys are coverCamera, keepClear, language, model/,
  );
  assert.throws(() => parseConfig({ encoder: "libx264" }), /unknown key "encoder"/);
  assert.throws(() => parseConfig({ version: 1 }), /unknown key "version"/);
  assert.throws(() => parseConfig([]), /object/);
  assert.throws(() => parseConfig({ coverCamera: "yes" }), /coverCamera/);
  for (const keepClear of [1, [[1]], [[0, 1921]], [[-1, 5]], [[10, 10]], [["1", "2"]]]) {
    assert.throws(() => parseConfig({ keepClear }), /keepClear/, JSON.stringify(keepClear));
  }
  for (const language of ["English", "e", "en;rm", "", 4]) {
    assert.throws(() => parseConfig({ language }), /language/, JSON.stringify(language));
  }
  assert.throws(() => parseConfig({ model: "large" }), /model must be multilingual or hinglish/);
  assert.throws(() => parseConfig({ model: "x", language: "x" }), /language[^]*model/);
});
