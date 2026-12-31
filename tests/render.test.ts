/**
 * One real render from a made-up 1080p60 source: white flashes with clicks, a square in the game and
 * a grey box where the face camera would be. Then `peek` and `look` on it.
 */
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { main as look } from "../skills/make-clips/scripts/commands/look.ts";
import { make, type Made } from "../skills/make-clips/scripts/commands/make.ts";
import { main as peek } from "../skills/make-clips/scripts/commands/peek.ts";
import { fitBox, HOOK, STRIP } from "../skills/make-clips/scripts/lib/text.ts";
import { streamPaths } from "../skills/make-clips/scripts/lib/workspace.ts";
import { addStream, ffmpeg, ffprobe, greyFrame, noMedia, removeFolder, tempFolder } from "./helpers/media.ts";

const FLASHES = [2, 8, 14.5];

describe("a rendered clip", { skip: noMedia }, () => {
  let dir: string;
  let clip: Made;

  before(async () => {
    dir = tempFolder("render");
    const paths = streamPaths(dir, "t");
    mkdirSync(paths.edits, { recursive: true });
    const source = join(dir, "source.mkv");
    const flash = FLASHES.map((t) => `between(n,${t * 60},${t * 60 + 1})`).join("+");
    const click = FLASHES.map((t) => `between(t,${t},${t + 0.03})`).join("+");
    await ffmpeg([
      ...["-f", "lavfi", "-i", "color=c=0x202020:s=1920x1080:r=60:d=18,drawbox=x=910:y=490:w=100:h=100:c=white:t=fill," +
        "drawbox=x=1484:y=806:w=400:h=224:c=0xc0c0c0:t=fill," +
        `drawbox=x=0:y=0:w=iw:h=ih:c=white:t=fill:enable='${flash}'`],
      ...["-f", "lavfi", "-i", `aevalsrc='0.5*sin(2*PI*1000*t)*(${click})':s=48000:d=18`],
      ...["-c:v", "libx264", "-preset", "ultrafast", "-qp", "12", "-pix_fmt", "yuv420p", "-c:a", "pcm_s16le", source],
    ]);
    await addStream(dir, "t", source, [1484, 806, 400, 224]);
    writeFileSync(paths.words, JSON.stringify({ words: [{ text: "hello", t0: 1.2, t1: 1.6, p: 1, speaker: "me" }] }));
    writeFileSync(
      join(paths.edits, "t.json"),
      JSON.stringify({
        id: "t",
        segments: [{ in: 1, out: 4, zoomTo: 1.2 }, { in: 7, out: 9 }, { freeze: 9, dur: 0.5, grey: true }, { in: 14, out: 16 }],
        hook: { text: "test hook" },
        strips: [{ text: "Box: a strip", from: 7, to: 8.8 }],
        captions: { from: "scan" },
        sfx: [{ kind: "boom", at: 9, db: -8 }],
      }),
    );
    clip = await make(dir, "t", "t");
  });
  after(() => removeFolder(dir));

  const frame = (n: number) => greyFrame(clip.output, n);

  /** The unbroken run of pixels that pass `is` through (x, y), along one axis. */
  function runThrough(image: Buffer, x: number, y: number, axis: "x" | "y", is: (v: number) => boolean) {
    const at = (p: number) => image[axis === "x" ? y * 1080 + p : p * 1080 + x]!;
    let lo = axis === "x" ? x : y;
    let hi = lo;
    assert.ok(is(at(lo)), `nothing at ${x},${y}`);
    while (lo > 0 && is(at(lo - 1))) lo--;
    while (hi < (axis === "x" ? 1079 : 1919) && is(at(hi + 1))) hi++;
    return { lo, hi: hi + 1 };
  }

  const white = (v: number) => v > 225;

  test("the clip has every frame and the right length and loudness", async () => {
    const info = await ffprobe(["-count_frames", "-show_streams", "-show_format", clip.output]);
    assert.equal(clip.frames, 450);
    assert.equal(Number(info.streams[0].nb_read_frames), 450);
    assert.ok(Math.abs(Number(info.format.duration) - 7.5) < 0.05, info.format.duration);
    assert.ok(clip.lufs !== null && clip.lufs > -16 && clip.lufs < -13, `${clip.lufs} LUFS`);
    assert.equal(clip.cameraInGame, false);
  });

  test("picture and sound stay together after the cuts and the freeze", async () => {
    // Brightness of a plain part of the game panel, one byte per frame.
    const light = await ffmpeg(["-i", clip.output, "-vf", "crop=100:100:0:1700,scale=1:1", "-f", "rawvideo", "-pix_fmt", "gray", "-"]);
    const flashes = [...light.keys()].filter((i) => light[i]! > 200 && !(light[i - 1]! > 200));
    assert.deepEqual(flashes, [60, 240, 360]);

    const bytes = await ffmpeg(["-i", clip.output, "-map", "0:a", "-af", "pan=mono|c0=c0", "-f", "f32le", "-"]);
    const sound = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.length / 4);
    for (const at of [1, 4, 6]) {
      let i = Math.round((at - 0.1) * 48000);
      while (Math.abs(sound[i]!) < 0.1) i++;
      assert.ok(Math.abs(i / 48000 - at) < 0.002, `click at ${i / 48000} s, expected ${at}`);
    }
    const peak = (a: number, b: number) => sound.slice(a * 48000, b * 48000).reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    assert.ok(peak(4.6, 4.95) < 0.01, "no voice just before the freeze");
    assert.ok(peak(5.0, 5.2) > 0.2, "the boom is in the freeze");
  });

  test("the hook box sits where it was put, pops in, and holds centred capitals", async () => {
    const fit = fitBox("TEST HOOK", HOOK);
    const image = await frame(30);
    const top = 600 - fit.height / 2;
    const column = runThrough(image, Math.round(540 - fit.width / 2) + 10, 600, "y", white);
    const row = runThrough(image, 540, Math.round(top) + 8, "x", white);
    assert.ok(Math.abs(column.lo - top) <= 2 && Math.abs(column.hi - top - fit.height) <= 2, `box y ${column.lo} to ${column.hi}`);
    assert.ok(Math.abs(row.hi - row.lo - fit.width) <= 2 && Math.abs(row.lo + row.hi - 1080) <= 2, `box x ${row.lo} to ${row.hi}`);

    const dark: { x: number; y: number }[] = [];
    for (let y = column.lo + 3; y < column.hi - 3; y++) {
      for (let x = row.lo + 3; x < row.hi - 3; x++) if (image[y * 1080 + x]! < 90) dark.push({ x, y });
    }
    const xs = dark.map((p) => p.x);
    const ys = dark.map((p) => p.y);
    const margins = [Math.min(...xs) - row.lo, row.hi - 1 - Math.max(...xs), Math.min(...ys) - column.lo, column.hi - 1 - Math.max(...ys)];
    const [left, right, above, below] = margins as [number, number, number, number];
    assert.ok(Math.abs(left - right) <= 6 && Math.abs(above - below) <= 3, `uneven padding ${margins}`);

    const first = runThrough(await frame(0), 540, Math.round(top) + 20, "x", white);
    assert.ok(first.hi - first.lo < fit.width * 0.93, "the first frame is not scaled down");
  });

  test("the strip box is at y 900 while its words are kept", async () => {
    const fit = fitBox("Box: a strip", STRIP);
    const x = Math.round(540 - fit.width / 2) + 10;
    const column = runThrough(await frame(210), x, 900, "y", white);
    assert.ok(Math.abs(column.lo - (900 - fit.height / 2)) <= 2, `strip top ${column.lo}`);
    assert.ok(Math.abs(column.hi - column.lo - fit.height) <= 2);
    assert.ok(!white((await frame(150))[900 * 1080 + x]!), "shown before its time");
  });

  test("the slow push grows the game from 1 to 1.2", async () => {
    // The square is in the middle of the game panel; its row is clear of every text.
    const width = async (n: number) => {
      const { lo, hi } = runThrough(await frame(n), 540, 1220, "x", (v) => v > 128);
      return hi - lo;
    };
    for (const [n, wanted] of [[0, 130], [90, 143], [179, 156], [200, 130]] as const) {
      const got = await width(n);
      assert.ok(Math.abs(got - wanted) <= 2, `frame ${n}: ${got}, expected ${wanted}`);
    }
  });

  test("a finished clip is kept until the edit changes", async () => {
    assert.equal(clip.cached, false);
    assert.equal((await make(dir, "t", "t")).cached, true);
  });

  /** A pixel of a sheet, at a place in its first cell. */
  const inFirstCell = async (file: string, x: number, y: number) => {
    const { streams } = await ffprobe(["-show_streams", file]);
    return (await greyFrame(file))[(4 + y) * streams[0].width + 4 + x]!;
  };

  test("peek blacks out the face camera unless asked to show it", async (t) => {
    t.mock.method(console, "log", () => {});
    const sheet = join(streamPaths(dir, "t").peek, "1-3.jpg");
    // The middle of the camera box in a cell of 480 pixels for 1920.
    const [x, y] = [(1484 + 200) / 4, (806 + 112) / 4].map(Math.round) as [number, number];
    await peek(["t", "1", "3", "1", "--folder", dir]);
    assert.ok((await inFirstCell(sheet, x, y)) < 12, "the camera is visible");
    // Also right at the edge of the box.
    assert.ok((await inFirstCell(sheet, Math.ceil(1484 / 4), Math.ceil(806 / 4))) < 24);
    await peek(["t", "1", "3", "1", "--show-camera", "--folder", dir]);
    assert.ok((await inFirstCell(sheet, x, y)) > 150);
  });

  test("peek refuses a long range or a high rate", async () => {
    await assert.rejects(peek(["t", "0", "121", "--folder", dir]), /at most 120 seconds/);
    await assert.rejects(peek(["t", "0", "5", "11", "--folder", dir]), /at most 10 frames/);
    await assert.rejects(peek(["t", "5", "4", "--folder", dir]), /Usage/);
  });

  test("look blacks out the camera panel unless asked to show it", async (t) => {
    t.mock.method(console, "log", () => {});
    const sheet = join(streamPaths(dir, "t").look, "t.jpg");
    // The middle of the camera panel in a cell of 250 pixels for 1080.
    const [x, y] = [540, 90 + 207].map((v) => Math.round((v * 250) / 1080)) as [number, number];
    await look(["t", "t", "--folder", dir]);
    assert.ok((await inFirstCell(sheet, x, y)) < 12, "the camera is visible");
    await look(["t", "t", "--show-camera", "--folder", dir]);
    assert.ok((await inFirstCell(sheet, x, y)) > 150);
  });

  test("look refuses when the camera is in the game picture or has moved", async (t) => {
    t.mock.method(console, "log", () => {});
    const paths = streamPaths(dir, "t");
    writeFileSync(
      join(paths.edits, "wide.json"),
      JSON.stringify({ id: "wide", segments: [{ in: 1, out: 7 }], gameX: 1000 }),
    );
    const wide = await make(dir, "t", "wide");
    assert.equal(wide.cameraInGame, true);
    assert.ok(wide.warnings.includes("the face camera is inside the game picture; change gameX"));
    await assert.rejects(look(["t", "wide", "--folder", dir]), /inside the game picture.*--show-camera/s);
    await look(["t", "wide", "--show-camera", "--folder", dir]);

    await addStream(dir, "t", join(dir, "source.mkv"), [1450, 806, 400, 224]);
    await assert.rejects(look(["t", "t", "--folder", dir]), /camera box has changed/);
    await addStream(dir, "t", join(dir, "source.mkv"), [1484, 806, 400, 224]);
  });
});
