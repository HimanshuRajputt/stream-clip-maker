/** What keeps the face out of the pictures and keeps writes inside the work folder, on made-up video. */
import assert from "node:assert/strict";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { writeSheets } from "../skills/make-clips/scripts/lib/sheet.ts";
import { saveStream, streamPaths } from "../skills/make-clips/scripts/lib/workspace.ts";
import { clip, tempDir } from "./helpers/fake-whisper.ts";
import { addStream, ffmpeg, greyFrame, noMedia } from "./helpers/media.ts";

const media = { skip: noMedia };
const links = { skip: noMedia || (process.platform === "win32" && "links need extra rights on Windows") };

/** A small grey video with a tone; the sound may be longer than the picture. */
async function video(file: string, size = "640x480", seconds = 8, sound = seconds, draw = ""): Promise<void> {
  await ffmpeg([
    ...["-f", "lavfi", "-i", `color=c=gray:s=${size}:r=30:d=${seconds}${draw}`],
    ...(sound ? ["-f", "lavfi", "-i", `sine=frequency=300:duration=${sound}`, "-c:a", "aac"] : []),
    ...["-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", file],
  ]);
}

/** A work folder with the stream "s". */
async function folder(t: TestContext, camera: [number, number, number, number] | null = null) {
  const dir = tempDir(t);
  await video(join(dir, "in.mp4"));
  const stream = await addStream(dir, "s", join(dir, "in.mp4"), camera);
  return { dir, stream, paths: streamPaths(dir, "s") };
}

function writeEdit(dir: string, id: string, more: object): void {
  const { edits } = streamPaths(dir, "s");
  mkdirSync(edits, { recursive: true });
  writeFileSync(join(edits, `${id}.json`), JSON.stringify({ id, ...more }));
}

test("peek covers the camera of a video whose picture got smaller", media, async (t) => {
  const dir = tempDir(t);
  const source = join(dir, "in.mp4");
  // A white "face" where the camera [1484, 806, 400, 224] of a 1920x1080 stream is at 1280x720.
  await video(source, "1280x720", 4, 4, ",drawbox=x=990:y=538:w=266:h=149:c=white:t=fill");
  const stream = await addStream(dir, "s", source, null);
  // As a stream.json from before the file size was kept, which cannot notice the change.
  const { bytes, ...unsized } = stream;
  saveStream(dir, { ...unsized, w: 1920, h: 1080, camera: [1484, 806, 400, 224] });
  const run = clip(dir, ["peek", "s", "0", "1", "1"]);
  assert.equal(run.status, 0, run.all);
  const sheet = join(streamPaths(dir, "s").peek, "0-1.jpg");
  // Four cells of 480 pixels, a margin of 4 and three gaps of 4.
  const width = 4 * 480 + 5 * 4;
  const pixel = (await greyFrame(sheet))[(4 + Math.round(918 / 4)) * width + 4 + Math.round(1684 / 4)]!;
  assert.ok(pixel < 12, `the camera is visible: ${pixel}`);
});

test("a link in place of a file is replaced, not written through", links, async (t) => {
  const { dir, paths } = await folder(t);
  const outside = join(tempDir(t), "outside.txt");
  writeFileSync(outside, "mine");
  writeEdit(dir, "a", { segments: [{ in: 0, out: 6 }] });
  mkdirSync(paths.peek);
  mkdirSync(paths.out);
  symlinkSync(outside, join(paths.peek, "0-1.txt"));
  symlinkSync(outside, join(paths.out, "a.mp4.partial"));

  const peek = clip(dir, ["peek", "s", "0", "1"]);
  assert.equal(peek.status, 0, peek.all);
  const make = clip(dir, ["make", "s", "a"]);
  assert.equal(make.status, 0, make.all);
  assert.equal(readFileSync(outside, "utf8"), "mine");
  assert.equal(readFileSync(join(paths.peek, "0-1.txt"), "utf8"), "no transcript\n");
});

test("a stream folder that is a link is refused", links, async (t) => {
  const { dir, paths } = await folder(t);
  writeEdit(dir, "a", { segments: [{ in: 0, out: 6 }] });
  const outside = tempDir(t);
  writeFileSync(join(outside, "sheet-1.jpg"), "mine");
  const refused = (command: string[]) => {
    const run = clip(dir, command);
    assert.equal(run.status, 1, run.all);
    assert.match(run.err, /is a link to another place, so nothing was done/);
    assert.deepEqual(readdirSync(outside), ["sheet-1.jpg"]);
  };
  for (const [sub, ...command] of [
    ["sheets", "sheets", "s", "--from", "0", "--to", "2"],
    ["sheets-0-2", "sheets", "s", "--from", "0", "--to", "2"],
    ["peek", "peek", "s", "0", "1"],
    ["look", "look", "s", "a"],
    ["out", "make", "s", "a"],
    ["cache", "make", "s", "a"],
  ] as string[][]) {
    const link = join(paths.dir, sub!);
    symlinkSync(outside, link);
    refused(command);
    renameSync(link, join(tempDir(t), "gone"));
  }
  // The stream folder itself, and then "streams".
  for (const link of [paths.dir, join(dir, "streams")]) {
    const moved = `${link} moved`;
    renameSync(link, moved);
    symlinkSync(moved, link);
    refused(["peek", "s", "0", "1"]);
    refused(["ruler", "s", "--none"]);
    renameSync(link, join(tempDir(t), "gone"));
    renameSync(moved, link);
  }
  // The video itself may be anywhere.
  const elsewhere = join(tempDir(t), "rec.mp4");
  copyFileSync(join(dir, "in.mp4"), elsewhere);
  renameSync(join(dir, "in.mp4"), join(dir, "old.mp4"));
  symlinkSync(elsewhere, join(dir, "in.mp4"));
  assert.equal(clip(dir, ["peek", "s", "0", "1"]).status, 0);
});

test("demo does not write its edit through a link that leads nowhere", links, async (t) => {
  const dir = tempDir(t);
  const target = join(tempDir(t), "new-file");
  const { edits } = streamPaths(dir, "demo");
  mkdirSync(edits, { recursive: true });
  symlinkSync(target, join(edits, "demo.json"));
  clip(dir, ["demo"]);
  assert.equal(existsSync(target), false);
});

/** The grid of `peek`, for a video in `dir`. */
const grid = (dir: string, output: string, seconds: number, from = 0) =>
  writeSheets({
    input: ["-ss", String(from), "-i", join(dir, "in.mp4")],
    seconds,
    fps: 2,
    offset: from,
    cellWidth: 100,
    columns: 4,
    rows: 5,
    output,
  });

test("a range that goes on after the last picture gives the pictures there are", media, async (t) => {
  const dir = tempDir(t);
  await video(join(dir, "in.mp4"), "320x240", 3);
  // 12 s at 2 a second would fill two sheets.
  assert.deepEqual(await grid(dir, join(dir, "peek", "0-12"), 12), [join(dir, "peek", "0-12.jpg")]);
  await assert.rejects(grid(dir, join(dir, "peek", "5-6"), 1, 5), /There is no picture in this range\./);
});

test("the pictures of one clip do not remove those of another", media, async (t) => {
  const dir = tempDir(t);
  await video(join(dir, "in.mp4"), "320x240", 13);
  const look = join(dir, "look");
  await grid(dir, join(look, "crash-2"), 1);
  await grid(dir, join(look, "crash"), 12);
  assert.deepEqual(readdirSync(look).sort(), ["crash-2.jpg", "crash.part1.jpg", "crash.part2.jpg"]);
  await grid(dir, join(look, "crash"), 1);
  assert.deepEqual(readdirSync(look).sort(), ["crash-2.jpg", "crash.jpg"]);
});

test("pictures that may show the face are deleted when the box or the setting changes", media, async (t) => {
  const { dir, paths } = await folder(t, [400, 300, 200, 120]);
  const run = (...command: string[]) => {
    const result = clip(dir, command);
    assert.equal(result.status, 0, result.all);
  };
  const pictures = () => readdirSync(paths.dir).filter((name) => /^(sheets|peek|look)/.test(name)).sort();
  const takeSome = () => {
    run("sheets", "s", "--from", "0", "--to", "2");
    run("peek", "s", "0", "1");
    mkdirSync(paths.look, { recursive: true });
  };

  takeSome();
  run("ruler", "s", "--set", "400,300,200,120");
  assert.deepEqual(pictures(), ["look", "peek", "sheets-0-2"], "the same box keeps them");
  run("ruler", "s", "--set", "300,300,200,120");
  assert.deepEqual(pictures(), []);
  takeSome();
  run("ruler", "s", "--none");
  assert.deepEqual(pictures(), []);

  // Made while the camera was not covered, then covered again.
  run("ruler", "s", "--set", "400,300,200,120");
  writeFileSync(join(dir, "clipmaker.json"), '{"coverCamera":false}');
  run("sheets", "s", "--from", "0", "--to", "2");
  run("peek", "s", "0", "1");
  writeFileSync(join(dir, "clipmaker.json"), "{}");
  run("peek", "s", "1", "2");
  assert.deepEqual(pictures(), ["peek"]);
  assert.deepEqual(readdirSync(paths.peek).sort(), ["1-2.jpg", "1-2.txt"]);

  // Covered ones stay when a picture with the face is asked for, and that one goes at the next covered look.
  run("sheets", "s", "--from", "0", "--to", "2");
  run("peek", "s", "0", "1", "--show-camera");
  run("sheets", "s", "--from", "1", "--to", "3");
  assert.deepEqual(pictures(), ["sheets-0-2", "sheets-1-3"]);
});

test("a recording without sound keeps the dings quiet", media, async (t) => {
  const dir = tempDir(t);
  await video(join(dir, "in.mp4"), "640x480", 8, 0);
  await addStream(dir, "s", join(dir, "in.mp4"), null);
  writeEdit(dir, "a", { segments: [{ in: 0, out: 6 }], hook: { text: "quiet one" } });
  const run = clip(dir, ["make", "s", "a"]);
  assert.equal(run.status, 0, run.all);
  assert.doesNotMatch(run.all, /warning/);
  const made = join(streamPaths(dir, "s").out, "a.mp4");
  const samples = await ffmpeg(["-i", made, "-map", "0:a", "-f", "f32le", "-"]);
  const peak = new Float32Array(samples.buffer, samples.byteOffset, samples.length / 4).reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  const db = 20 * Math.log10(peak);
  // The ding is set to -11 dB.
  assert.ok(db > -14 && db < -9, `peak ${db.toFixed(1)} dB`);
});

test("a time after the last picture is named as the problem", media, async (t) => {
  const dir = tempDir(t);
  await video(join(dir, "in.mp4"), "640x480", 8, 10);
  await addStream(dir, "s", join(dir, "in.mp4"), null);
  writeEdit(dir, "a", { segments: [{ in: 0, out: 6 }, { freeze: 9.5, dur: 1 }] });
  const run = clip(dir, ["make", "s", "a"]);
  assert.equal(run.status, 1, run.all);
  assert.match(run.err, /the picture ends before this time; use an earlier one\. The latest time the edit uses is 9\.50 s\./);
});
