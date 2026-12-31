import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { findTool } from "../skills/make-clips/scripts/lib/tools.ts";
import { readStream } from "../skills/make-clips/scripts/lib/workspace.ts";
import { clip, tempDir } from "./helpers/fake-whisper.ts";

const ffmpeg = findTool("ffmpeg");
const media = { skip: !process.env.CI && !(ffmpeg && findTool("ffprobe")) && "ffmpeg is not installed" };
const NO_TOOLS = { CLIPMAKER_WHISPER_CLI: "/nothing/cli", CLIPMAKER_WHISPER_VAD: "/nothing/vad" };

/** A work folder with a 20 s stream called "s", key frames every second. */
function folder(t: TestContext): string {
  const dir = tempDir(t);
  execFileSync(ffmpeg!, [
    ...["-v", "error", "-nostdin", "-y", "-f", "lavfi", "-i", "color=c=gray:s=1280x720:r=30:d=20"],
    ...["-f", "lavfi", "-i", "sine=frequency=300:duration=20"],
    ...["-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-g", "30", "-c:a", "aac", "in.mp4"],
  ], { cwd: dir });
  assert.equal(clip(dir, ["get", "in.mp4", "--name", "s"]).status, 0);
  return dir;
}

const file = (dir: string, ...parts: string[]) => join(dir, "streams", "s", ...parts);

test("it waits for the camera box and for listen", media, (t) => {
  const dir = folder(t);
  const noCamera = clip(dir, ["sheets", "s"]);
  assert.equal(noCamera.status, 1);
  assert.match(noCamera.err, /not set yet.*ruler s/s);
  assert.equal(clip(dir, ["ruler", "s", "--set", "1000,500,200,120"]).status, 0);
  const notHeard = clip(dir, ["sheets", "s"]);
  assert.match(notHeard.err, /Run listen s first/);
});

test("ruler shows, saves and checks the camera box", media, (t) => {
  const dir = folder(t);
  const shown = clip(dir, ["ruler", "s"]);
  assert.equal(shown.status, 0, shown.all);
  assert.match(shown.out, /This picture shows your face camera\./);
  assert.match(shown.out, /line every 100\./);
  assert.ok(existsSync(file(dir, "ruler.jpg")));
  assert.match(clip(dir, ["ruler", "s", "--zoom", "900,450,320,200", "--at", "3"]).out, /line every 20\./);

  const bad = clip(dir, ["ruler", "s", "--set", "1200,500,200,120"]);
  assert.match(bad.err, /inside the 1280x720 picture/);
  assert.equal(readStream(dir, "s")!.camera, undefined);
  assert.match(clip(dir, ["ruler", "s", "--at", "30"]).err, /--at must be below 20\.0/);
  assert.match(clip(dir, ["ruler", "s", "--set", "1,2,40,40", "--none"]).err, /only one of/);

  const saved = clip(dir, ["ruler", "s", "--set", "1000,500,200,120"]);
  assert.equal(saved.status, 0, saved.all);
  assert.deepEqual(readStream(dir, "s")!.camera, [1000, 500, 200, 120]);
  assert.ok(existsSync(file(dir, "camera-check.jpg")));
  assert.equal(clip(dir, ["ruler", "s", "--none"]).status, 0);
  assert.equal(readStream(dir, "s")!.camera, null);
  assert.equal(existsSync(file(dir, "camera-check.jpg")), false);
  assert.deepEqual(readdirSync(file(dir)).filter((name) => name.startsWith(".job-")), []);
});

test("sheets, words and hints are written, and it says when nothing is covered", media, (t) => {
  const dir = folder(t);
  clip(dir, ["ruler", "s", "--set", "1000,500,200,120"]);
  clip(dir, ["listen", "s"], NO_TOOLS);
  const run = clip(dir, ["sheets", "s"]);
  assert.equal(run.status, 0, run.all);
  assert.match(run.out, /^Making about 1 sheet with 4 pictures\.\.\.\n4 pictures on 1 sheet:/);
  assert.match(run.out, /The camera is covered in black\./);
  assert.ok(existsSync(file(dir, "sheets", "sheet-01.jpg")));
  assert.equal(readFileSync(file(dir, "words.txt"), "utf8"), "There is no transcript of this stream.\n");
  const hints = readFileSync(file(dir, "hints.txt"), "utf8");
  assert.match(hints, /covers the face camera/);
  assert.match(hints, /movement in the face camera/);
  assert.match(hints, /one mixed sound track/);

  writeFileSync(join(dir, "clipmaker.json"), '{"coverCamera":false}');
  const open = clip(dir, ["sheets", "s"]);
  assert.match(open.out, /face camera is NOT covered/);
  assert.doesNotMatch(readFileSync(file(dir, "hints.txt"), "utf8"), /black rectangle/);

  clip(dir, ["ruler", "s", "--none"]);
  const none = clip(dir, ["sheets", "s"]);
  assert.match(none.out, /no face camera, so nothing in the pictures is covered/);
  assert.doesNotMatch(readFileSync(file(dir, "hints.txt"), "utf8"), /face camera/);
});

test("a part of the stream goes to its own folder", media, (t) => {
  const dir = folder(t);
  clip(dir, ["ruler", "s", "--none"]);
  const run = clip(dir, ["sheets", "s", "--from", "5", "--to", "11"]);
  assert.equal(run.status, 0, run.all);
  assert.ok(existsSync(file(dir, "sheets-5-11", "sheet-01.jpg")));
  assert.equal(existsSync(file(dir, "hints.txt")), false);
  assert.match(clip(dir, ["sheets", "s", "--from", "9", "--to", "9"]).err, /--from must be before --to/);
  assert.match(clip(dir, ["sheets", "s", "--from", "x"]).err, /number of seconds/);
});
