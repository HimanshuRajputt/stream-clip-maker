/** Still pictures for reading off the face camera box, with a grid labelled in source pixels. */
import { copyFileSync, existsSync, mkdtempSync, renameSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { FONT } from "./files.ts";
import type { Rect } from "./layout.ts";
import { capture } from "./proc.ts";

const MAX_W = 1920;
const MAX_H = 1080;
const ZOOM_STEP = 20;
/** Source pixels around the box in the picture that checks it. */
const AROUND = 40;
const LINE = 2;
/** Smallest room for a label between two grid lines, in picture pixels. */
const LABEL_ROOM = 60;

/** "x,y,w,h" as four numbers. */
export function parseBox(text: string, option: string): number[] {
  const parts = text.split(",").map((part) => part.trim());
  const numbers = parts.map(Number);
  if (parts.length !== 4 || parts.some((part) => !part) || !numbers.every(Number.isInteger)) {
    throw new Error(`${option} needs four whole numbers: x,y,w,h. For example: ${option} 1500,840,420,240`);
  }
  return numbers;
}

/** Source pixels between two grid lines on the whole picture. */
export const gridStep = (h: number): number => (h > 1440 ? 200 : 100);

export function checkZoom(value: number[], w: number, h: number): Rect {
  const [x, y, zw, zh] = value as Rect;
  if (x < 0 || y < 0 || zw < 32 || zh < 32 || x + zw > w || y + zh > h) {
    throw new Error(`--zoom must be a part of the ${w}x${h} picture, at least 32x32. Got ${value.join(",")}.`);
  }
  return [x, y, zw, zh];
}

export interface Grid {
  /** The part of the source that is shown. */
  area: Rect;
  /** Size of the picture that is written. */
  outW: number;
  outH: number;
  /** Source pixels between two lines. */
  step: number;
}

export function gridOf(w: number, h: number, zoom?: Rect): Grid {
  const area: Rect = zoom ?? [0, 0, w, h];
  const fit = Math.min(MAX_W / area[2], MAX_H / area[3]);
  // The whole picture is only ever made smaller, a part of it larger.
  const scale = zoom ? fit : Math.min(1, MAX_W / area[2]);
  const even = (n: number) => 2 * Math.round(n / 2);
  return { area, outW: even(area[2] * scale), outH: even(area[3] * scale), step: zoom ? ZOOM_STEP : gridStep(h) };
}

/**
 * The filter that draws the grid. x labels run along the top and the middle row, y labels along the
 * left and the middle column. A label says which of the two it is, such as x500 or y300. Only
 * numbers and fixed words go into it.
 */
export function gridFilter(grid: Grid): string {
  const { area, outW, outH, step } = grid;
  const [ax, ay, aw, ah] = area;
  const scale = outW / aw;
  const every = Math.max(1, Math.ceil(LABEL_ROOM / (step * scale)));
  const lines = (from: number, length: number) => {
    const found: { value: number; at: number; labelled: boolean }[] = [];
    for (let value = Math.ceil(from / step) * step; value < from + length; value += step) {
      found.push({ value, at: Math.round((value - from) * scale), labelled: (value / step) % every === 0 });
    }
    return found;
  };
  const line = (x: number, y: number, w: number, h: number) =>
    `drawbox=x=${x}:y=${y}:w=${w}:h=${h}:color=yellow@0.7:t=fill`;
  const label = (value: string, x: string, y: string) =>
    `drawtext=fontfile=font.ttf:text='${value}':fontsize=20:fontcolor=white:box=1:boxcolor=black@0.75:` +
    `boxborderw=3:x=${x}:y=${y}`;

  const across = lines(ax, aw);
  const down = lines(ay, ah);
  return [
    // exact=1 keeps an odd edge where it is, so the labels stay true.
    ...(ax || ay || aw !== outW || ah !== outH
      ? ["format=yuv444p", `crop=${aw}:${ah}:${ax}:${ay}:exact=1`, `scale=${outW}:${outH}`]
      : []),
    ...across.map(({ at }) => line(Math.max(0, at - 1), 0, LINE, outH)),
    ...down.map(({ at }) => line(0, Math.max(0, at - 1), outW, LINE)),
    ...across
      .filter((l) => l.labelled)
      .flatMap(({ value, at }) => [
        label(`x${value}`, `${at}+4`, "4"),
        label(`x${value}`, `${at}+4`, `${Math.round(outH / 2)}+4`),
      ]),
    ...down
      .filter((l) => l.labelled)
      // The first line down would only cover the x labels of the top row.
      .filter((l) => l.at > 0)
      .flatMap(({ value, at }) => [
        label(`y${value}`, "4", `${at}+4`),
        label(`y${value}`, `${Math.round(outW / 2)}+4`, `${at}+4`),
      ]),
  ].join(",");
}

/** Writes one frame of `source` at `at` seconds through `filter` into `output`. */
async function still(ffmpeg: string, source: string, at: number, filter: string, output: string): Promise<void> {
  // ffmpeg runs in this folder, so no path gets into the filter string.
  const dir = mkdtempSync(join(dirname(output), ".job-"));
  try {
    copyFileSync(FONT, join(dir, "font.ttf"));
    const none = `I could not take a picture at ${at.toFixed(1)} s. Try an earlier time with --at.`;
    try {
      await capture(
        ffmpeg,
        [
          ...["-hide_banner", "-nostdin", "-v", "error", "-ss", String(at), "-i", resolve(source)],
          ...["-map", "0:v:0", "-vf", filter, "-frames:v", "1", "-update", "1", "-q:v", "3"],
          ...["-pix_fmt", "yuvj444p", "still.jpg"],
        ],
        { cwd: dir },
      );
    } catch (error) {
      throw new Error(`${none}\n${(error as Error).message}`, { cause: error });
    }
    if (!existsSync(join(dir, "still.jpg"))) throw new Error(none);
    renameSync(join(dir, "still.jpg"), output);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export const rulerPicture = (ffmpeg: string, source: string, at: number, grid: Grid, output: string) =>
  still(ffmpeg, source, at, gridFilter(grid), output);

/** The box with 40 px around it, outlined in red just outside the box. */
export function checkFilter(box: Rect, w: number, h: number): string {
  const [x, y, bw, bh] = box;
  const left = Math.max(0, x - AROUND);
  const top = Math.max(0, y - AROUND);
  const width = Math.min(w, x + bw + AROUND) - left;
  const height = Math.min(h, y + bh + AROUND) - top;
  const t = 3;
  return (
    // exact=1 keeps an odd left edge where it is, so the outline sits on the box.
    `format=yuv444p,crop=${width}:${height}:${left}:${top}:exact=1,` +
    `drawbox=x=${x - left - t}:y=${y - top - t}:w=${bw + 2 * t}:h=${bh + 2 * t}:color=red:t=${t}`
  );
}

export const checkPicture = (
  ffmpeg: string,
  source: string,
  at: number,
  box: Rect,
  w: number,
  h: number,
  output: string,
) => still(ffmpeg, source, at, checkFilter(box, w, h), output);
