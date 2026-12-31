import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { loadWords } from "../skills/make-clips/scripts/lib/words.ts";

test("words in time order; no transcript is fine", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "words "));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "words.json");
  assert.deepEqual(loadWords(file), []);

  writeFileSync(file, JSON.stringify({ words: [], speech: [] }));
  assert.deepEqual(loadWords(file), []);

  const word = (text: string, t0: number) => ({ text, t0, t1: t0 + 0.3, p: 0.9, unclear: false });
  writeFileSync(file, JSON.stringify({ words: [word("two", 2), word("one", 1)] }));
  assert.deepEqual(
    loadWords(file).map((w) => [w.text, w.speaker]),
    [["one", "me"], ["two", "me"]],
  );

  for (const broken of ["{}", "null", '{"words":[{"text":"a"}]}', "nope"]) {
    writeFileSync(file, broken);
    assert.throws(() => loadWords(file), /words\.json/, broken);
  }
});
