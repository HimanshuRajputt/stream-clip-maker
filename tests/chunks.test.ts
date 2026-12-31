import assert from "node:assert/strict";
import { test } from "node:test";
import { planChunks } from "../skills/make-clips/scripts/lib/chunks.ts";

const RATE = 16000;
const noise = (seconds: number) => new Int16Array(seconds * RATE).map((_, i) => (i % 2 ? 8000 : -8000));

test("short audio is one chunk, and audio with no speech is none", () => {
  assert.deepEqual(planChunks(20, [{ t0: 1, t1: 5 }], noise(20)), [{ t0: 0, t1: 20 }]);
  assert.deepEqual(planChunks(60, [], noise(60)), []);
});

test("the cut is in the middle of the longest pause from 8 to 27 s", () => {
  const speech = [
    { t0: 0, t1: 10 },
    { t0: 10.3, t1: 20 },
    { t0: 22, t1: 40 },
  ];
  assert.deepEqual(planChunks(40, speech, noise(40)), [
    { t0: 0, t1: 21 },
    { t0: 21, t1: 40 },
  ]);
});

test("with no pause the cut is in the quietest 200 ms of the last 10 s", () => {
  const samples = noise(40);
  samples.fill(0, 22 * RATE, 22.2 * RATE);
  samples.fill(0, 12 * RATE, 13 * RATE); // earlier than the search range
  const [first, second] = planChunks(40, [{ t0: 0, t1: 40 }], samples);
  assert.ok(Math.abs(first!.t1 - 22.1) < 0.02, `cut at ${first!.t1}`);
  assert.equal(second!.t0, first!.t1);
  assert.equal(second!.t1, 40);
});

test("chunks stay within 27 s, keep all speech and drop the silent ones", () => {
  const speech = [
    { t0: 1, t1: 3 },
    { t0: 100, t1: 140 },
  ];
  const chunks = planChunks(150, speech, noise(150));
  assert.ok(chunks.every((c) => c.t1 - c.t0 <= 27));
  assert.ok(chunks.every((c) => speech.some((s) => s.t0 < c.t1 && s.t1 > c.t0)));
  for (const { t0, t1 } of speech) {
    const covered = chunks.reduce((sum, c) => sum + Math.max(0, Math.min(t1, c.t1) - Math.max(t0, c.t0)), 0);
    assert.ok(Math.abs(covered - (t1 - t0)) < 1e-9);
  }
});
