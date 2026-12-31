import assert from "node:assert/strict";
import { test } from "node:test";
import { splitChunk } from "../skills/make-clips/scripts/lib/chunks.ts";
import { dropRepeats, isSuspicious } from "../skills/make-clips/scripts/lib/repeats.ts";
import { parseWhisper, timeWords } from "../skills/make-clips/scripts/lib/stt.ts";
import type { Word } from "../skills/make-clips/scripts/lib/words.ts";

const said = (text: string, seconds = 0.25): Word[] =>
  text.split(" ").map((word, i) => ({
    text: word,
    t0: i * seconds,
    t1: (i + 1) * seconds,
    p: 0.9,
    unclear: false,
    speaker: "me",
  }));
const timeless = (text: string, at: number) => said(text).map((word) => ({ ...word, t0: at, t1: at }));
const texts = (words: Word[]) => words.map((w) => w.text).join(" ");

/**
 * Made-up whisper output of a loop: the words of `real` each have their own time, then `extra`
 * more words that say the end of `real` again and all get the time of the last real word.
 */
function looped(real: string[], period: number, extra: number): Word[] {
  const again = Array.from({ length: extra }, (_, i) => real[real.length - period + (i % period)]!);
  const tokens = [...real, ...again].map((word, i) => {
    const dtw = 30 * (Math.min(i, real.length - 1) + 1);
    return { text: ` ${word}`, offsets: { from: 0, to: 0 }, p: 0.9, t_dtw: dtw };
  });
  const json = JSON.stringify({ transcription: [{ tokens }] });
  return timeWords(parseWhisper(json).words, () => true);
}

const sentence = "one purple robot walks over seven small green hills before lunch".split(" ");
const chant = "jump jump jump jump. Stop stop stop stop. Run to the big red door now".split(" ");

test("real repeats have their own time, so they are not suspect and all stay", () => {
  const words = said("go go go go go go");
  assert.equal(isSuspicious(words, 1.5), false);
  assert.deepEqual(dropRepeats(words), { kept: words, removed: [] });
});

test("normal speech is not suspect", () => {
  assert.equal(isSuspicious(said("a b c d e f g h i j k l m n", 0.12), 1.8), false);
  assert.equal(isSuspicious([...said("a b"), ...timeless("c d", 0.5)], 1), false);
});

test("three words with no time, or far more words than the voice holds, are suspect", () => {
  assert.equal(isSuspicious([...said("a b"), ...timeless("c d e", 0.5)], 1), true);
  assert.equal(isSuspicious(said("a b c d e f g h i j k l m n", 0.05), 1.3), true);
});

test("a loop loses only the repeats that have no time", () => {
  const real = [...sentence, ...sentence, ...sentence];
  const words = looped(real, sentence.length, 14);
  assert.equal(words.length, real.length + 14);
  assert.equal(isSuspicious(words, 13.7), true);
  const { kept, removed } = dropRepeats(words);
  assert.equal(removed.length, 14);
  assert.ok(removed.every((w) => w.t1 <= w.t0));
  assert.ok(kept.every((w) => w.t1 > w.t0));
  assert.equal(kept.length, real.length);
});

test("a runaway loop keeps every word with a time of its own", () => {
  const words = looped(chant, 8, 84);
  const { kept, removed } = dropRepeats(words);
  assert.deepEqual([words.length, kept.length, removed.length], [chant.length + 84, chant.length, 84]);
  assert.deepEqual(kept, words.filter((w) => w.t1 > w.t0));
  assert.equal(texts(kept), chant.join(" "));
});

test("words with no time that are not repeats stay", () => {
  const words = [...said("one two three"), ...timeless("four five six", 0.75)];
  assert.deepEqual(dropRepeats(words), { kept: words, removed: [] });
});

test("a doubtful chunk is halved at the pause nearest its middle, or at the quietest point", () => {
  const samples = new Int16Array(20 * 16000).fill(8000);
  samples.fill(0, 9 * 16000, 9.2 * 16000);
  const gap = [
    { t0: 0, t1: 11 },
    { t0: 12, t1: 20 },
  ];
  assert.deepEqual(splitChunk({ t0: 0, t1: 20 }, gap, samples), [
    { t0: 0, t1: 11.5 },
    { t0: 11.5, t1: 20 },
  ]);
  const [first] = splitChunk({ t0: 0, t1: 20 }, [{ t0: 0, t1: 20 }], samples);
  assert.ok(Math.abs(first!.t1 - 9.1) < 0.02, `cut at ${first!.t1}`);
  assert.deepEqual(splitChunk({ t0: 0, t1: 1.5 }, gap, samples), []);
});
