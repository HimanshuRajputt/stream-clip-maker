import assert from "node:assert/strict";
import { test } from "node:test";
import {
  backgroundCrop,
  cameraPanel,
  cellLayout,
  checkSource,
  coverOf,
  defaultGameX,
  GAME_H,
  gameW,
  TOP_H,
  trimTo,
  type CamMode,
} from "../skills/make-clips/scripts/lib/layout.ts";
import type { ProbeResult, VideoInfo } from "../skills/make-clips/scripts/lib/probe.ts";

/** Source size, then [width, left] for box, big and none. */
const ROWS: [number, number, [number, number], [number, number], [number, number]][] = [
  [1920, 1080, [832, 544], [890, 516], [608, 656]],
  [1280, 720, [554, 364], [594, 344], [406, 438]],
  [2560, 1440, [1110, 726], [1186, 688], [810, 876]],
  [3840, 2160, [1664, 1088], [1780, 1030], [1216, 1312]],
  [3440, 1440, [1110, 1166], [1186, 1128], [810, 1316]],
  [1440, 1080, [832, 304], [890, 276], [608, 416]],
];

test("game crop for every source size", () => {
  for (const [w, h, box, big, none] of ROWS) {
    const got = (mode: CamMode) => [gameW(mode, h), defaultGameX(mode, w, h)];
    assert.deepEqual([got("box"), got("tight"), got("big"), got("none")], [box, box, big, none], `${w}x${h}`);
  }
});

test("background crop and the heights of the clip", () => {
  assert.deepEqual(backgroundCrop(1920, 1080), [516, 0, 890, 430]);
  assert.deepEqual(backgroundCrop(1280, 720), [344, 0, 594, 286]);
  assert.deepEqual(GAME_H, { box: 1400, tight: 1400, big: 1312, none: 1920 });
  for (const mode of ["box", "tight", "big", "none"] as const) assert.equal(TOP_H[mode] + GAME_H[mode], 1920);
});

test("camera panel", () => {
  assert.deepEqual(cameraPanel(400, 224), { outW: 720, outH: 402 });
  assert.deepEqual(cameraPanel(320, 180), { outW: 720, outH: 402 });
  assert.deepEqual(cameraPanel(400, 300), { outW: 536, outH: 402 });
  assert.deepEqual(cameraPanel(300, 500), { outW: 240, outH: 402 });
  assert.deepEqual(cameraPanel(300, 300), { outW: 402, outH: 402 });
  assert.deepEqual(cameraPanel(600, 200), { outW: 720, outH: 240 });
});

test("centre trim to a panel shape", () => {
  assert.deepEqual(trimTo([1484, 806, 400, 224], 1080, 608), [1486, 806, 396, 224]);
  assert.deepEqual(trimTo([0, 0, 400, 400], 720, 402), [0, 89, 400, 222]);
});

test("sheet cell and camera cover", () => {
  assert.deepEqual(cellLayout(1920, 1080), { cellW: 384, cellH: 216, stepX: 392, stepY: 224 });
  assert.deepEqual(cellLayout(3440, 1440), { cellW: 384, cellH: 160, stepX: 392, stepY: 168 });
  assert.deepEqual(coverOf([1484, 806, 400, 224], 1920, 1080), {
    x0: 296,
    y0: 160,
    x1: 384,
    y1: 208,
    source: [1480, 800, 440, 240],
  });
});

test("the cover holds the whole camera wherever it is", () => {
  const sizes = [
    [1920, 1080],
    [1280, 720],
    [1366, 768],
    [2560, 1440],
    [3440, 1440],
    [1920, 1082],
  ] as const;
  for (const [w, h] of sizes) {
    const { cellW, cellH } = cellLayout(w, h);
    for (const [x, y] of [[0, 0], [w - 300, h - 170], [Math.floor(w / 3), Math.floor(h / 3)], [1, h - 171]] as const) {
      const cover = coverOf([x, y, 300, 170], w, h);
      const [sx, sy, sw, sh] = cover.source;
      const where = `${w}x${h} at ${x},${y}`;
      assert.ok(sx <= x && sy <= y && sx + sw >= x + 300 && sy + sh >= y + 170, where);
      assert.ok(sx >= 0 && sy >= 0 && sx + sw <= w && sy + sh <= h, where);
      assert.ok(cover.x0 >= 0 && cover.y0 >= 0 && cover.x1 <= cellW && cover.y1 <= cellH, where);
      assert.equal(cover.x0 % 8, 0, where);
      assert.equal(cover.y0 % 8, 0, where);
    }
  }
});

const video = (width: number, height: number, more: Partial<VideoInfo> = {}): ProbeResult => ({
  durationS: 10,
  format: "matroska,webm",
  video: {
    codec: "h264",
    width,
    height,
    fps: 60,
    avgFps: 60,
    rFps: 60,
    rotation: 0,
    colorTransfer: null,
    ...more,
  },
  audio: [],
});

test("which videos can be used", () => {
  assert.deepEqual(checkSource(video(1920, 1080)), { w: 1920, h: 1080, warnings: [] });
  assert.deepEqual(checkSource(video(1440, 1080)).w, 1440);
  assert.deepEqual(checkSource(video(1080, 1920, { rotation: 90 })), { w: 1920, h: 1080, warnings: [] });
  assert.throws(() => checkSource(video(1920, 1080, { rotation: 270 })), /upright/);
  assert.throws(() => checkSource(video(1080, 1920)), /upright/);
  assert.throws(() => checkSource(video(1000, 900)), /almost square/);
  assert.throws(() => checkSource(video(720, 400)), /480/);
  assert.throws(() => checkSource({ durationS: 10, format: "wav", video: null, audio: [] }), /no picture/);
  for (const format of ["mpegts", "flv"]) {
    assert.throws(() => checkSource({ ...video(1920, 1080), format }), /cannot be cut exactly.*Remux Recordings/);
  }
  assert.deepEqual(checkSource({ ...video(1920, 1080), format: "mov,mp4,m4a,3gp,3g2,mj2" }).warnings, []);
  for (const colorTransfer of ["smpte2084", "arib-std-b67"]) {
    assert.match(checkSource(video(1920, 1080, { colorTransfer })).warnings[0]!, /HDR/);
  }
});
