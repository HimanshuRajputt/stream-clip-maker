/**
 * Where everything sits, for any source size. The reference numbers are for a source 1080 pixels
 * high and are scaled by height / 1080. All functions are pure.
 */
import type { ProbeResult } from "./probe.ts";

/** "none" is for a stream without a face camera: the game fills the whole clip. */
export type CamMode = "box" | "big" | "tight" | "none";
/** [x, y, width, height] in pixels. */
export type Rect = [x: number, y: number, w: number, h: number];

/** Width of the game crop at source height 1080. */
const GAME_REF = { box: 832, tight: 832, big: 890, none: 608 } as const;
/** Height of the game picture in the 1080x1920 clip. */
export const GAME_H = { box: 1400, tight: 1400, big: 1312, none: 1920 } as const;
/** Height of the camera area above the game picture in the clip. */
export const TOP_H = { box: 520, tight: 520, big: 608, none: 0 } as const;

/** The camera panel of mode "box" for a 16:9 camera. A narrower camera gets a smaller one. */
const BOX_PANEL = { w: 720, h: 402 } as const;
const BACKGROUND_REF_H = 430;
/** Width of one picture on a sheet. */
const CELL_W = 384;
/** Smallest black gap after a picture on a sheet. JPEG blocks are 8 pixels. */
const CELL_GAP = 8;

const even = (n: number) => 2 * Math.floor(n / 2);
/** An even number close to `ref` scaled to the source height. */
const scaled = (ref: number, h: number) => 2 * Math.round((ref * h) / 1080 / 2);

/** Width of the game crop in source pixels. */
export const gameW = (mode: CamMode, h: number): number => scaled(GAME_REF[mode], h);

/** Left edge of the game crop when the edit gives none: centred, on an even pixel. */
export const defaultGameX = (mode: CamMode, w: number, h: number): number => 2 * Math.ceil((w - gameW(mode, h)) / 4);

/** The part of the source that is blurred behind the camera panel. */
export function backgroundCrop(w: number, h: number): Rect {
  return [defaultGameX("big", w, h), 0, gameW("big", h), scaled(BACKGROUND_REF_H, h)];
}

/**
 * The camera panel of mode "box" for a camera picture of `w` x `h`. A shape within 1% of 16:9 fills
 * the usual panel. Otherwise the panel shrinks, so that nothing of the camera is cut off.
 */
export function cameraPanel(w: number, h: number): { outW: number; outH: number } {
  const shape = w / h;
  if (Math.abs(shape / (BOX_PANEL.w / BOX_PANEL.h) - 1) <= 0.01) return { outW: BOX_PANEL.w, outH: BOX_PANEL.h };
  return {
    outW: even(Math.min(BOX_PANEL.w, BOX_PANEL.h * shape)),
    outH: even(Math.min(BOX_PANEL.h, BOX_PANEL.w / shape)),
  };
}

/** The centre of `rect`, trimmed to the shape of `outW` x `outH`. Sides of the result are even. */
export function trimTo(rect: Rect, outW: number, outH: number): Rect {
  const [x, y, w, h] = rect;
  const shape = outW / outH;
  const width = even(Math.min(w, h * shape));
  const height = even(Math.min(h, w / shape));
  return [Math.round(x + (w - width) / 2), Math.round(y + (h - height) / 2), width, height];
}

export interface CellLayout {
  /** One picture on a sheet. */
  cellW: number;
  cellH: number;
  /** From one picture to the next: the picture and its black gap, both multiples of 8. */
  stepX: number;
  stepY: number;
}

export function cellLayout(w: number, h: number): CellLayout {
  const cellH = 2 * Math.round((CELL_W * h) / w / 2);
  return { cellW: CELL_W, cellH, stepX: CELL_W + CELL_GAP, stepY: Math.ceil((cellH + CELL_GAP) / 8) * 8 };
}

export interface Cover {
  /** The black area in one cell, from x0,y0 up to but not including x1,y1. */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** The same area in source pixels, for covering before scaling. */
  source: Rect;
}

/**
 * The black cover over the face camera on a sheet. It is widened to JPEG block edges (multiples of
 * 8), so that no camera border shows and it stays exactly black.
 */
export function coverOf(camera: Rect, w: number, h: number): Cover {
  const [x, y, cw, ch] = camera;
  const { cellH } = cellLayout(w, h);
  // Multiplying before dividing keeps a value on a block edge exactly there.
  const down = (v: number) => Math.floor((v * CELL_W) / (w * 8)) * 8;
  const up = (v: number) => Math.ceil((v * CELL_W) / (w * 8)) * 8;
  const x0 = down(x);
  const y0 = down(y);
  const x1 = Math.min(CELL_W, up(x + cw));
  const y1 = Math.min(cellH, up(y + ch));
  const left = Math.floor((x0 * w) / CELL_W);
  const top = Math.floor((y0 * w) / CELL_W);
  // A cover that reaches the edge of the cell reaches the edge of the source, whatever the rounding.
  const right = x1 === CELL_W ? w : Math.min(w, Math.ceil((x1 * w) / CELL_W));
  const bottom = y1 === cellH ? h : Math.min(h, Math.ceil((y1 * w) / CELL_W));
  return { x0, y0, x1, y1, source: [left, top, right - left, bottom - top] };
}

export interface SourceSize {
  /** Size of the picture as it is played, after any rotation. */
  w: number;
  h: number;
  warnings: string[];
}

const HDR = ["smpte2084", "arib-std-b67"];
/** Kinds of file in which seeking lands on the wrong frame. */
const NOT_EXACT = ["mpegts", "flv"];

/** Refuses a video the layout cannot use. */
export function checkSource(probe: ProbeResult): SourceSize {
  const video = probe.video;
  if (!video || !video.width || !video.height) throw new Error("This file has no picture. Use a video recording.");
  if (probe.format.split(",").some((kind) => NOT_EXACT.includes(kind))) {
    throw new Error(
      "This kind of file cannot be cut exactly. In OBS choose File, Remux Recordings, and give me the new mp4 or mkv.",
    );
  }
  const turned = video.rotation === 90 || video.rotation === 270;
  const w = turned ? video.height : video.width;
  const h = turned ? video.width : video.height;
  if (h > w) {
    throw new Error(`This video is upright (${w}x${h}). Use a landscape recording of your stream.`);
  }
  if (w / h < 1.2) {
    throw new Error(`This video is ${w}x${h}, almost square. The width must be at least 1.2 times the height.`);
  }
  if (h < 480) throw new Error(`This video is only ${h} pixels high. It needs at least 480.`);
  const warnings = HDR.includes(video.colorTransfer ?? "")
    ? ["this video is HDR, so the colours of the clip may look pale; record in SDR if you can"]
    : [];
  return { w, h, warnings };
}
