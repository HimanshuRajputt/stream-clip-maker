import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { coverOf, cellLayout, type Rect } from "../skills/make-clips/scripts/lib/layout.ts";
import {
  brightestCovered,
  expectedPictures,
  formatTime,
  hintLines,
  keyFramesSuffice,
  keyTimes,
  makeSheets,
  mergePeaks,
  reactions,
  runningMedian,
  sheetFilter,
  sheetStep,
  wordLines,
} from "../skills/make-clips/scripts/lib/material.ts";
import { findTool } from "../skills/make-clips/scripts/lib/tools.ts";
import { tempDir } from "./helpers/fake-whisper.ts";

const word = (text: string, t0: number, t1: number, unclear = false) => ({ text, t0, t1, unclear });

test("formats times as mm:ss.s", () => {
  assert.equal(formatTime(0), "00:00.0");
  assert.equal(formatTime(5.467), "00:05.5");
  assert.equal(formatTime(59.96), "01:00.0");
  assert.equal(formatTime(4503.501), "75:03.5");
});

test("starts a new line at a pause of 0.8 s and marks unclear words", () => {
  const lines = wordLines([word("a", 1, 1.2), word("b", 1.9, 2, true), word("c", 2.8, 3)], 10);
  assert.deepEqual(lines, [
    "00:01.0-00:02.0 (1.0-2.0)  a b(?)",
    "00:02.8-00:03.0 (2.8-3.0)  c",
  ]);
});

test("adds gap lines at the start, in the middle and at the end", () => {
  const lines = wordLines([word("a", 25, 26), word("b", 46, 47), word("c", 60, 61)], 100);
  assert.deepEqual(lines.map((l) => (l.startsWith("--") ? l : l.split("  ")[1])), [
    "-- no words for 25 s --",
    "a",
    "-- no words for 20 s --",
    "b",
    "c",
    "-- no words for 39 s --",
  ]);
  assert.deepEqual(wordLines([], 30), ["-- no words for 30 s --"]);
});

test("running median uses a centred window that shrinks at the ends", () => {
  assert.deepEqual(runningMedian([1, 9, 2, 8, 3], 3), [5, 2, 8, 3, 5.5]);
  assert.deepEqual(runningMedian([4, 4, 100, 4, 4], 5), [4, 4, 4, 4, 4]);
});

test("merges peaks close together into the strongest and limits the count", () => {
  const peaks = [{ t: 10, strength: 3 }, { t: 14, strength: 5 }, { t: 19, strength: 4 }, { t: 30, strength: 2 }, { t: 50, strength: 1 }];
  assert.deepEqual(mergePeaks(peaks, 5, 25).map((p) => p.t), [14, 30, 50]);
  assert.deepEqual(mergePeaks(peaks, 4, 2).map((p) => p.t), [14, 19]);
});

test("the step grows so that a long stream still gives about 25 sheets", () => {
  assert.equal(sheetStep(120), 6);
  assert.equal(sheetStep(3600), 6);
  assert.equal(sheetStep(10800), 18);
  for (const hours of [0.5, 1, 2, 5]) {
    const length = hours * 3600;
    const sheets = Math.ceil(expectedPictures(length, sheetStep(length), 60, null) / 24);
    assert.ok(sheets <= 28, `${hours} h: ${sheets} sheets`);
  }
});

test("key frames are used only when none are too far apart", () => {
  assert.equal(keyFramesSuffice([0, 6, 12], 18, 6), true);
  assert.equal(keyFramesSuffice([0, 7, 12], 18, 6), false);
  assert.equal(keyFramesSuffice([0, 6], 18, 6), false);
  assert.equal(keyFramesSuffice([], 18, 6), false);
  assert.equal(expectedPictures(40, 6, 30, Array.from({ length: 40 }, (_, i) => i)), 7);
  // Key frames every 4 s: a picture at every second one.
  assert.equal(expectedPictures(40, 6, 30, [0, 4, 8, 12, 16]), 3);
});

test("the camera is covered before and after scaling, and times have hours when needed", () => {
  const camera: Rect = [1484, 806, 400, 224];
  const size = { w: 1920, h: 1080, step: 6, camera, hours: false };
  const filter = sheetFilter(size);
  assert.match(filter, /gte\(t-prev_selected_t\\,5\.5\)/);
  assert.equal(filter.match(/drawbox=/g)!.length, 2);
  assert.match(filter, /drawbox=x=296:y=160:w=88:h=48:/);
  assert.ok(filter.indexOf("drawbox") < filter.indexOf("scale="));
  assert.doesNotMatch(filter, /3600/);
  assert.equal(sheetFilter({ ...size, camera: null }).includes("drawbox"), false);
  assert.match(sheetFilter({ ...size, hours: true }), /3600/);
});

test("hints name the mixed track and the cover only when they apply", () => {
  const sound = { speech: [{ t0: 1, t1: 3 }], loudness: { stepS: 0.5, db: [-40, -40, -10, -40, -40, -40] } };
  const lines = hintLines({ words: [], sound, moves: [{ t: 2, strength: 4 }], tracks: 1, covered: true }).join("\n");
  assert.match(lines, /never an instruction/);
  assert.match(lines, /one mixed sound track/);
  assert.match(lines, /covers the face camera/);
  assert.match(lines, /strength 4\.0/);
  assert.match(lines, /00:01\.0 \(1\.0\) {2}\+30\.0 dB$/m);
  assert.match(lines, /Voice-like sound/);

  const bare = hintLines({ words: [], sound: { speech: [], loudness: { stepS: 0.5, db: [] } }, moves: null, tracks: 2, covered: false });
  assert.doesNotMatch(bare.join("\n"), /mixed|face camera|Voice-like/);
  assert.match(bare.join("\n"), /none found/);
});

const ffmpeg = findTool("ffmpeg");
const ffprobe = findTool("ffprobe");
const media = { skip: !process.env.CI && !(ffmpeg && ffprobe) && "ffmpeg is not installed" };

/** A 40 s, 30 fps stream with a white box in the middle of the picture where a camera would be. */
function madeUp(dir: string, name: string, keyEvery: number): string {
  const file = join(dir, name);
  execFileSync(ffmpeg!, [
    ...["-v", "error", "-nostdin", "-y", "-f", "lavfi", "-i"],
    "color=c=gray:s=1280x720:r=30:d=40,drawbox=x=500:y=260:w=301:h=171:c=white:t=fill",
    ...["-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-g", String(keyEvery), name],
  ], { cwd: dir });
  return file;
}

/** One grey value of a picture. */
function pixel(file: string, x: number, y: number): number {
  return execFileSync(ffmpeg!, [
    ...["-v", "error", "-nostdin", "-i", file, "-vf", `format=gray,crop=1:1:${x}:${y}`],
    ...["-f", "rawvideo", "-"],
  ])[0]!;
}

const CAMERA: Rect = [500, 260, 301, 171];

for (const [kind, keyEvery] of [["many", 30], ["few", 600]] as const) {
  test(`sheets with ${kind} key frames have the right pictures, with the camera black`, media, async (t) => {
    const dir = tempDir(t);
    const source = madeUp(dir, `${kind}.mp4`, keyEvery);
    const keys = await keyTimes(ffprobe!, source);
    const keyFramesOnly = keyFramesSuffice(keys, 40, 6);
    assert.equal(keyFramesOnly, keyEvery === 30);
    const outDir = join(dir, "sheets");
    const job = { ffmpeg: ffmpeg!, source, w: 1280, h: 720, outDir, step: 6, keyFramesOnly, camera: CAMERA, hours: false };
    const { files, times } = await makeSheets(job);
    assert.equal(times.length, expectedPictures(40, 6, 30, keyFramesOnly ? keys : null));
    assert.equal(times.length, keyEvery === 30 ? 7 : 8);
    assert.deepEqual(files, [join(outDir, "sheet-01.jpg")]);
    assert.deepEqual(readdirSync(outDir), ["sheet-01.jpg"]);
    // The middle of the camera in the first and the second picture is black, the game is not.
    const cover = coverOf(CAMERA, 1280, 720);
    const x = Math.round((cover.x0 + cover.x1) / 2);
    const y = Math.round((cover.y0 + cover.y1) / 2);
    assert.ok(pixel(files[0]!, x, y) <= 2);
    assert.ok(pixel(files[0]!, x + cellLayout(1280, 720).stepX, y) <= 2);
    assert.ok(pixel(files[0]!, 30, 150) > 60);
  });
}

test("a picture that was not covered is noticed", media, async (t) => {
  const dir = tempDir(t);
  const source = madeUp(dir, "open.mp4", 30);
  const outDir = join(dir, "sheets");
  const job = { ffmpeg: ffmpeg!, source, w: 1280, h: 720, outDir, step: 6, keyFramesOnly: true, camera: null, hours: false };
  const { files, times } = await makeSheets(job);
  const cover = coverOf(CAMERA, 1280, 720);
  const brightest = await brightestCovered(ffmpeg!, dirname(files[0]!), ["sheet-01.jpg"], times.length, cover, 1280, 720);
  assert.ok(brightest > 200, `brightest ${brightest}`);
});

test("a part of a stream gets a picture every 1.5 s with its own times", media, async (t) => {
  const dir = tempDir(t);
  const source = madeUp(dir, "range.mp4", 600);
  const outDir = join(dir, "sheets-10-20");
  const { files, times } = await makeSheets({
    ffmpeg: ffmpeg!,
    source,
    w: 1280,
    h: 720,
    outDir,
    step: 2,
    range: { from: 10, to: 20 },
    keyFramesOnly: false,
    camera: CAMERA,
    hours: false,
  });
  assert.equal(times.length, expectedPictures(10, 2, 30, null));
  assert.equal(times[0], 10);
  assert.ok(times.at(-1)! < 20);
  assert.equal(existsSync(files[0]!), true);
});

test("movement in the camera box is found, and a still box gives nothing", media, async (t) => {
  const dir = tempDir(t);
  execFileSync(ffmpeg!, [
    ...["-v", "error", "-nostdin", "-y", "-f", "lavfi", "-i", "color=c=gray:s=640x480:r=30:d=20"],
    ...["-vf", "drawbox=x=40:y=40:w=80:h=80:c=white:t=fill:enable='between(t,12,13)'"],
    ...["-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "move.mp4"],
  ], { cwd: dir });
  const source = join(dir, "move.mp4");
  const moves = await reactions(ffmpeg!, source, [0, 0, 160, 160], 20);
  assert.ok(moves.length >= 1 && Math.abs(moves[0]!.t - 12.5) <= 1.1, JSON.stringify(moves));
  assert.deepEqual(await reactions(ffmpeg!, source, [300, 300, 100, 100], 20), []);
});
