/** Stream time and output time. Everything sits on the 60 fps frame grid, so nothing can drift. */
import type { Segment } from "./edit.ts";

export const FPS = 60;
export const RATE = 48000;
export const SAMPLES_PER_FRAME = RATE / FPS;
/** Half a frame: less than this is no time at all. */
export const EPS = 0.5 / FPS;

export interface Piece {
  freeze: boolean;
  /** First source frame, or the frozen one. */
  from: number;
  frames: number;
  /** First output frame. */
  at: number;
  zoom: number;
  zoomTo: number;
  focus: [number, number];
  /** Left edge of the game crop for this piece only. */
  gameX?: number;
  /** Gamma of the game panel, for dark scenes. */
  bright?: number;
  /** A closer camera crop for this piece only. */
  face?: [number, number, number, number];
  grey: boolean;
}

export interface Span {
  t0: number;
  t1: number;
}

export interface Timeline {
  pieces: Piece[];
  frames: number;
  seconds: number;
}

export function buildTimeline(segments: Segment[]): Timeline {
  let at = 0;
  const pieces = segments.map((s): Piece => {
    const freeze = "freeze" in s;
    const from = freeze ? Math.floor(s.freeze * FPS + 1e-6) : Math.round(s.in * FPS);
    const frames = freeze ? Math.round(s.dur * FPS) : Math.round(s.out * FPS) - from;
    const zoom = s.zoom ?? 1;
    const piece: Piece = {
      freeze,
      from,
      frames,
      at,
      zoom,
      zoomTo: freeze ? zoom : (s.zoomTo ?? zoom),
      focus: s.focus ?? [0.5, 0.5],
      gameX: s.gameX,
      bright: s.bright,
      face: s.face,
      grey: freeze && (s.grey ?? false),
    };
    at += frames;
    return piece;
  });
  return { pieces, frames: at, seconds: at / FPS };
}

/**
 * The output spans of a stream range: clipped at cuts, neighbours joined. A freeze counts if the range
 * starts at or before its moment and goes on after it. Empty if all of the range was cut away.
 */
export function mapRange({ pieces }: Timeline, t0: number, t1: number): Span[] {
  const spans: Span[] = [];
  for (const piece of pieces) {
    const start = piece.from / FPS;
    const at = piece.at / FPS;
    if (piece.freeze) {
      if (t0 < start + EPS && t1 > start + EPS) spans.push({ t0: at, t1: at + piece.frames / FPS });
      continue;
    }
    const lo = Math.max(t0, start);
    const hi = Math.min(t1, start + piece.frames / FPS);
    if (hi - lo > EPS) spans.push({ t0: at + lo - start, t1: at + hi - start });
  }
  spans.sort((a, b) => a.t0 - b.t0);
  const joined: Span[] = [];
  for (const span of spans) {
    const last = joined.at(-1);
    if (last && span.t0 - last.t1 < EPS) last.t1 = Math.max(last.t1, span.t1);
    else joined.push({ ...span });
  }
  return joined;
}

/**
 * The output time of one moment of the stream, or null if it was cut away. A freeze of that very moment
 * wins, so an effect at the freeze's time starts with the still picture.
 */
export function mapPoint({ pieces }: Timeline, t: number): number | null {
  const frozen = pieces.find((p) => p.freeze && Math.abs(t - p.from / FPS) < EPS);
  if (frozen) return frozen.at / FPS;
  const inside = (p: Piece) => !p.freeze && t > p.from / FPS - EPS && t < (p.from + p.frames) / FPS - EPS;
  // The last moment of a segment counts too, if no other one holds it.
  const ends = (p: Piece) => !p.freeze && Math.abs(t - (p.from + p.frames) / FPS) < EPS;
  const piece = pieces.find(inside) ?? pieces.find(ends);
  return piece ? piece.at / FPS + Math.max(0, t - piece.from / FPS) : null;
}

/** A time on the frame grid as ASS writes it: rounded down to a centisecond, so it acts on that frame. */
export function assTime(seconds: number): string {
  const cs = Math.floor((Math.round(seconds * FPS) * 100) / FPS);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${Math.floor(cs / 360000)}:${two(Math.floor(cs / 6000) % 60)}:${two(Math.floor(cs / 100) % 60)}.${two(cs % 100)}`;
}

/** The output times where the stream jumps. A freeze, and going on where one left off, is no jump. */
export function cutTimes({ pieces }: Timeline): number[] {
  return pieces
    .slice(1)
    .filter((piece, i) => {
      const last = pieces[i]!;
      const next = last.freeze ? last.from : last.from + last.frames;
      return !piece.freeze && Math.abs(piece.from - next) > 1;
    })
    .map((piece) => piece.at / FPS);
}
