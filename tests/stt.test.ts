import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { dirname } from "node:path";
import { test } from "node:test";
import { cleanWords, parseVad, parseWhisper, timeWords, transcribe, voicedCheck } from "../skills/make-clips/scripts/lib/stt.ts";
import { fakeTools, type FakeWord } from "./helpers/fake-whisper.ts";

const posix = { skip: process.platform === "win32" };

type Token = [text: string | Buffer, dtw: number, p?: number];

/** A JSON file as whisper writes it: raw bytes, so read back as latin1. */
function json(tokens: Token[]): string {
  return JSON.stringify({
    transcription: [
      {
        tokens: tokens.map(([text, dtw, p = 0.9], i) => ({
          text: Buffer.from(text).toString("latin1"),
          offsets: { from: i * 100, to: i * 100 + 100 },
          p,
          t_dtw: dtw,
        })),
      },
    ],
  });
}

test("parses the VAD output, which counts in centiseconds", () => {
  const output = "\nDetected 2 speech segments:\nSpeech segment 0: start = 147.00, end = 589.00\nSpeech segment 1: start = 700.50, end = 812.00\n";
  assert.deepEqual(parseVad(output), [
    { t0: 1.47, t1: 5.89 },
    { t0: 7.005, t1: 8.12 },
  ]);
  assert.deepEqual(parseVad("Detected 0 speech segments:\n"), []);
});

test("tokens become words that end at their last spoken token", () => {
  const { words, timing } = parseWhisper(
    json([
      ["[_BEG_]", -1],
      [" Pur", 120],
      ["ple", 150],
      [" ro", 180, 0.8],
      ["bot", 210, 0.19],
      ["?", 260, 0.5],
      [" Jump", 300],
      [".", 390],
      ["[_TT_500]", -1],
    ]),
  );
  assert.equal(timing, "dtw");
  assert.deepEqual(words.map((w) => w.text), ["Purple", "robot?", "Jump."]);
  // "robot?" ends with "bot", not with the question mark, and takes its lowest spoken token.
  assert.deepEqual(words.map((w) => w.end), [1.5, 2.1, 3]);
  assert.equal(words[1]!.p, 0.19);
});

test("punctuation sticks to the word before it and does not lower its p", () => {
  const { words } = parseWhisper(json([["[_BEG_]", -1], [" yes", 50], [" -", 60, 0.01], [",", 70, 0.01], ["[_TT_552]", -1]]));
  assert.deepEqual(words, [{ text: "yes-,", from: 0, end: 0.5, p: 0.9 }]);
});

test("a character split across tokens is joined", () => {
  const bytes = Buffer.from(" café");
  const { words } = parseWhisper(json([[bytes.subarray(0, 5), 40, 0.8], [bytes.subarray(5), 45, 0.3], [" ok", 60]]));
  assert.deepEqual(words, [
    { text: "café", from: 0, end: 0.45, p: 0.3 },
    { text: "ok", from: 0, end: 0.6, p: 0.9 },
  ]);
});

test("a broken character leaves its word unclear and the words after it", () => {
  const tokens: Token[] = [[" red", 10], [" blue", 20], [Buffer.from([0xe0]), 25], [" green", 30], [" pink", 40]];
  const { words } = parseWhisper(json(tokens));
  assert.deepEqual(words.map((w) => w.text), ["red", "blue", "green", "pink"]);
  assert.deepEqual(words.map((w) => w.p), [0.9, 0, 0.9, 0.9]);
  const atEnd = parseWhisper(json([[" ok", 10], [Buffer.from(" caf\u00e9").subarray(0, 5), 20]]));
  assert.deepEqual(atEnd.words.map((w) => [w.text, w.p]), [["ok", 0.9], ["caf", 0]]);
});

test("a Devanagari full stop is only punctuation", () => {
  assert.equal(parseWhisper(json([[" tea", 10], ["\u0964", 20]])).words[0]!.text, "tea.");
});

test("nan and punctuation at the front of a word are taken out, but not the point of a number", () => {
  const clean = (...texts: string[]) => cleanWords(texts.map((text) => ({ text }))).map((w) => w.text);
  assert.deepEqual(clean("?Yes", "nan", "...So", "nan,", "nanny?", "\u2026ok?", "Nan", "!", "1nan"), [
    "Yes",
    "So",
    "nanny?",
    "ok?",
  ]);
  assert.deepEqual(clean(".50", "cal", "?.5", "...50"), [".50", "cal", "?.5", "...50"]);
});

test("missing or backwards DTW times fall back to token offsets", () => {
  for (const second of [-1, 10]) {
    const { words, timing } = parseWhisper(json([[" one", 50], [" two", second]]));
    assert.equal(timing, "approx");
    assert.deepEqual(words.map((w) => [w.from, w.end]), [[0, 0.1], [0.1, 0.2]]);
  }
});

test("a word starts at the first voiced moment after the word before, or after a pause", () => {
  const voiced = (t: number) => (t >= 1 && t < 2.1) || (t >= 2.5 && t < 4);
  const words = timeWords(
    [
      { text: "a", from: 0, end: 1.5, p: 0.9 },
      { text: "b", from: 0, end: 2, p: 0.39 },
      { text: "c", from: 0, end: 3, p: 0.4 },
    ],
    voiced,
  );
  // "c" starts after the pause, not on the tail of "b".
  assert.deepEqual(words.map((w) => [w.t0, w.t1]), [[1, 1.5], [1.5, 2], [2.5, 3]]);
  assert.deepEqual(words.map((w) => w.unclear), [false, true, false]);
});

test("a word with no time of its own is unclear", () => {
  const said = { from: 0, p: 0.99 };
  const words = timeWords([{ ...said, text: "a", end: 2 }, { ...said, text: "b", end: 2 }], () => true);
  assert.deepEqual(words.map((w) => [w.t0, w.t1, w.unclear]), [[0, 2, false], [2, 2, true]]);
});

test("voiced means loud enough and inside a speech segment", () => {
  const samples = new Int16Array(3 * 16000);
  samples.fill(8000, 16000, 48000);
  const voiced = voicedCheck(samples, [{ t0: 0.5, t1: 2 }]);
  assert.deepEqual([0.7, 1.5, 2.5].map(voiced), [false, true, false]);
});

test("nan still has its own time while words are timed, and is gone from the result", posix, async (t) => {
  // "nan" takes the first 3 s, so the next word must not be shown from the start.
  const { tools, wav } = fakeTools(t, 5, [["nan", 300], ["blue", 340], ["wait", 390]]);
  const { words } = await transcribe(tools, wav, 0);
  assert.deepEqual(words.map((w) => [w.text, w.t0, w.t1]), [["blue", 3, 3.4], ["wait", 3.4, 3.9]]);
});

test("a loop of nan is still seen as a loop", posix, async (t) => {
  const loop: FakeWord[] = [["blue", 40], ...Array.from({ length: 30 }, (): FakeWord => ["nan", 380]), ["wait", 390]];
  const { tools, wav, calls } = fakeTools(t, 5, loop);
  const { words, doubtful } = await transcribe(tools, wav, 0);
  assert.ok(doubtful.length > 0 && calls().length > 1);
  assert.ok(words.every((w) => w.text !== "nan" && w.unclear));
});

test("whisper gets the model, the language and the word time preset", posix, async (t) => {
  const { tools, wav, args } = fakeTools(t, 5);
  await transcribe({ ...tools, language: "auto" }, wav, 0);
  const given = args()[0]!;
  assert.deepEqual(given.slice(0, 8), ["-m", tools.model, "-l", "auto", "-nfa", "--dtw", "large.v3.turbo", "-ojf"]);
});

test("chunks go to whisper 40 at a time and are removed afterwards", posix, async (t) => {
  const { tools, wav, calls } = fakeTools(t, 1200);
  const progress: number[] = [];
  const { words, speech, timing, doubtful } = await transcribe(tools, wav, 100, { progress: (f) => progress.push(f) });
  const sizes = calls().map((call) => call.length);
  assert.equal(sizes[0], 40);
  assert.ok(sizes.length > 1 && sizes.every((size) => size <= 40));
  assert.equal(words.length, sizes.reduce((a, b) => a + b));
  assert.deepEqual([words[0]!.t0, words[0]!.t1], [100, 100.5]);
  assert.ok(words.every((w, i) => i === 0 || w.t0 >= words[i - 1]!.t1));
  assert.equal(timing, "dtw");
  assert.deepEqual(doubtful, []);
  assert.deepEqual(speech, [{ t0: 100, t1: 1300 }]);
  assert.equal(progress.at(-1), 1);
  assert.equal(existsSync(dirname(calls()[0]![0]!)), false);
  assert.match(calls()[0]![0]!, /clipmaker-/);
});

test("a Devanagari word does not stop the transcription", posix, async (t) => {
  const { tools, wav } = fakeTools(t, 5, [["\u0928\u092e", 50]]);
  const { words } = await transcribe(tools, wav, 0);
  assert.equal(words[0]!.text, "\u0928\u092e");
});

/** Words that whisper gave one time: the mark of a loop. */
const LOOP: FakeWord[] = [["yes", 50], ["yes", 50], ["yes", 50], ["yes", 50]];

test("a looping chunk is halved and asked again in one call", posix, async (t) => {
  // Long chunks loop, their halves do not.
  const { tools, wav, calls } = fakeTools(t, 20, [["fine", 50]], LOOP);
  const log: string[] = [];
  const { words, doubtful } = await transcribe(tools, wav, 0, { log: (line) => log.push(line) });
  assert.deepEqual(calls().map((call) => call.length), [1, 2]);
  assert.deepEqual(words.map((w) => [w.text, w.unclear]), [["fine", false], ["fine", false]]);
  assert.deepEqual(doubtful, []);
  assert.match(log.join(), /asking again in 2 smaller parts/);
});

test("a part that still loops after two halvings loses the repeats and is unclear", posix, async (t) => {
  const { tools, wav, calls } = fakeTools(t, 20, LOOP, LOOP);
  const { words, doubtful } = await transcribe(tools, wav, 0);
  assert.deepEqual(calls().map((call) => call.length), [1, 2, 4]);
  // One "yes" in each quarter has a time. The other three have none.
  assert.deepEqual(words.map((w) => [w.text, w.unclear]), Array(4).fill(["yes", true]));
  assert.equal(doubtful.length, 4);
  assert.deepEqual(doubtful[0]!.removed, ["yes", "yes", "yes"]);
});

test("a finished batch is not asked for again", posix, async (t) => {
  const { tools, wav, calls, dir } = fakeTools(t, 5);
  const first = await transcribe(tools, wav, 0, { saveDir: `${dir}/batches` });
  const second = await transcribe(tools, wav, 0, { saveDir: `${dir}/batches` });
  assert.deepEqual(second, first);
  assert.equal(calls().length, 1);
});
