/**
 * The right source frame for every time, at 60, 30 and 24 fps. A small video carries its frame
 * number in its brightness and is read with the same seek and filter as a clip.
 */
import assert from "node:assert/strict";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { pieceSource } from "../skills/make-clips/scripts/lib/render.ts";
import { FPS, type Piece } from "../skills/make-clips/scripts/lib/timeline.ts";
import { ffmpeg, noMedia, removeFolder, tempFolder } from "./helpers/media.ts";

const [W, H] = [240, 64];
const RATES = [60, 30, 24];
const BOXES = ["mp4", "mkv"];
const STARTS = [0, 1, 7, 61, 121, 299];
const FRAMES = 6;

const piece = (from: number, freeze: boolean): Piece => ({
  freeze,
  from,
  frames: FRAMES,
  at: 0,
  zoom: 1,
  zoomTo: 1,
  focus: [0.5, 0.5],
  grey: false,
});

describe("source frames", { skip: noMedia }, () => {
  let dir: string;
  before(async () => {
    dir = tempFolder("frames");
    for (const rate of RATES) {
      // Three 80 px blocks, each one hexadecimal digit of the frame number.
      const number = `geq=lum='20+13*mod(floor(N/pow(16,floor(X/80))),16)':cb=128:cr=128`;
      for (const box of BOXES) {
        await ffmpeg([
          ...["-f", "lavfi", "-i", `color=c=black:s=${W}x${H}:r=${rate}:d=7,format=yuv420p,${number}`],
          ...["-c:v", "libx264", "-preset", "ultrafast", "-qp", "8", join(dir, `${rate}.${box}`)],
        ]);
      }
    }
  });
  after(() => removeFolder(dir));

  /** The source frame numbers of the frames that a piece gets. */
  async function read(file: string, rate: number, from: number, freeze: boolean): Promise<number[]> {
    const { start, length, filter } = pieceSource(piece(from, freeze), rate === FPS);
    const bytes = await ffmpeg([
      ...["-ss", start.toFixed(6), "-t", length.toFixed(6), "-an", "-i", file],
      ...["-vf", filter, "-f", "rawvideo", "-pix_fmt", "gray", "-fps_mode", "passthrough", "-"],
    ]);
    return Array.from({ length: bytes.length / (W * H) }, (_, i) => {
      const row = i * W * H + W * (H / 2);
      // Full-range grey back to the limited-range value that was written.
      const digit = (x: number) => Math.round(((bytes[row + x]! * 219) / 255 + 16 - 20) / 13);
      return digit(40) + 16 * digit(120) + 256 * digit(200);
    });
  }

  for (const rate of RATES) {
    for (const box of BOXES) {
      test(`${rate} fps in ${box}`, async () => {
        const showing = (k: number) => Math.floor((k * rate) / FPS + 1e-6);
        for (const from of STARTS) {
          const file = join(dir, `${rate}.${box}`);
          const wanted = Array.from({ length: FRAMES }, (_, i) => showing(from + i));
          assert.deepEqual(await read(file, rate, from, false), wanted, `play from frame ${from}`);
          assert.deepEqual(await read(file, rate, from, true), [showing(from)], `freeze of frame ${from}`);
        }
      });
    }
  }
});
