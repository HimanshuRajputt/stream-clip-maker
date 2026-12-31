import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { readWav, rmsDb, wavBytes, writeWav } from "../skills/make-clips/scripts/lib/wav.ts";
import { tempDir } from "./helpers/fake-whisper.ts";

test("samples come back as they were written", (t) => {
  const file = join(tempDir(t), "a.wav");
  const samples = Int16Array.from([0, 100, -100, 32767, -32768]);
  writeWav(file, samples);
  assert.deepEqual(readWav(file), samples);
});

test("only 16 kHz mono 16-bit wav is read", (t) => {
  const file = join(tempDir(t), "b.wav");
  const bytes = wavBytes(new Int16Array(10));
  bytes.writeUInt16LE(2, 22);
  writeFileSync(file, bytes);
  assert.throws(() => readWav(file), /16 kHz mono/);
  writeFileSync(file, "not a wav");
  assert.throws(() => readWav(file), /Not a wav/);
});

test("loudness is in dB below full scale", () => {
  assert.equal(rmsDb(new Int16Array(16000)), -100);
  assert.ok(Math.abs(rmsDb(new Int16Array(16000).fill(16384)) - -6.02) < 0.01);
});
