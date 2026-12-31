import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import {
  checkFilter,
  checkPicture,
  checkZoom,
  gridFilter,
  gridOf,
  gridStep,
  parseBox,
  rulerPicture,
} from "../skills/make-clips/scripts/lib/ruler.ts";
import { findTool } from "../skills/make-clips/scripts/lib/tools.ts";
import { tempDir } from "./helpers/fake-whisper.ts";

test("a box is four whole numbers", () => {
  assert.deepEqual(parseBox("1500,840, 420 ,240", "--set"), [1500, 840, 420, 240]);
  for (const bad of ["", "1,2,3", "1,2,3,4,5", "1,2,3,x", "1,2,,4", "1.5,2,3,4"]) {
    assert.throws(() => parseBox(bad, "--set"), /--set needs four whole numbers/, bad);
  }
  assert.throws(() => checkZoom([1900, 0, 100, 100], 1920, 1080), /part of the 1920x1080/);
});

test("lines are 100 source pixels apart, 200 above 1440 high, 20 in a closer look", () => {
  assert.equal(gridStep(1080), 100);
  assert.equal(gridStep(1440), 100);
  assert.equal(gridStep(2160), 200);
  assert.deepEqual(gridOf(3840, 2160), { area: [0, 0, 3840, 2160], outW: 1920, outH: 1080, step: 200 });
  assert.deepEqual(gridOf(1280, 720), { area: [0, 0, 1280, 720], outW: 1280, outH: 720, step: 100 });
  assert.deepEqual(gridOf(1920, 1080, [1500, 850, 384, 216]), { area: [1500, 850, 384, 216], outW: 1920, outH: 1080, step: 20 });
});

test("labels are source pixels, also when the picture is made smaller or larger", () => {
  const whole = gridFilter(gridOf(3840, 2160));
  assert.match(whole, /scale=1920:1080/);
  // Source x 2000 is at picture x 1000.
  assert.match(whole, /text='x2000':[^,]*x=1000\+4:y=4(,|$)/);
  assert.match(whole, /text='y1000':[^,]*x=4:y=500\+4/);
  const near = gridFilter(gridOf(1920, 1080, [1500, 840, 384, 216]));
  assert.match(near, /crop=384:216:1500:840:exact=1/);
  assert.match(near, /text='x1600':[^,]*x=500\+4/);
  assert.doesNotMatch(gridFilter(gridOf(1280, 720)), /crop=|scale=/);
});

test("the check picture stays inside the frame", () => {
  assert.match(checkFilter([1484, 806, 400, 224], 1920, 1080), /crop=476:304:1444:766:exact=1,drawbox=x=37:y=37:w=406:h=230:color=red/);
  assert.match(checkFilter([0, 0, 100, 100], 1920, 1080), /crop=140:140:0:0/);
});

const ffmpeg = findTool("ffmpeg");
const media = { skip: !process.env.CI && !ffmpeg && "ffmpeg is not installed" };

/** Red, green and blue of one pixel. */
function rgb(file: string, x: number, y: number): number[] {
  return [
    ...execFileSync(ffmpeg!, [
      ...["-v", "error", "-nostdin", "-i", file, "-vf", `format=rgb24,crop=1:1:${x}:${y}:exact=1`],
      ...["-f", "rawvideo", "-"],
    ]),
  ];
}

test("both pictures are written, and the red line goes around the box", media, async (t) => {
  const dir = tempDir(t);
  execFileSync(ffmpeg!, [
    ...["-v", "error", "-nostdin", "-y", "-f", "lavfi", "-i"],
    "color=c=gray:s=1280x720:r=30:d=2,drawbox=x=500:y=260:w=300:h=170:c=white:t=fill",
    ...["-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "in.mp4"],
  ], { cwd: dir });
  const source = join(dir, "in.mp4");
  await rulerPicture(ffmpeg!, source, 1, gridOf(1280, 720), join(dir, "ruler.jpg"));
  await checkPicture(ffmpeg!, source, 1, [500, 260, 300, 170], 1280, 720, join(dir, "check.jpg"));
  assert.deepEqual(readdirSync(dir).sort(), ["check.jpg", "in.mp4", "ruler.jpg"]);
  const [r, g, b] = rgb(join(dir, "check.jpg"), 38, 100);
  assert.ok(r! > 180 && g! < 80 && b! < 80, `the line is ${r},${g},${b}`);
  const inside = rgb(join(dir, "check.jpg"), 45, 100);
  assert.ok(inside.every((v) => v > 200), `inside is ${inside}`);
  await assert.rejects(rulerPicture(ffmpeg!, source, 50, gridOf(1280, 720), join(dir, "late.jpg")), /no picture|--at/);
});
