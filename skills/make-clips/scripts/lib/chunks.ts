import { rmsDb } from "./wav.ts";

/** A stretch of time in seconds. */
export interface Span {
  t0: number;
  t1: number;
}

const MIN_S = 8;
const MAX_S = 27;
const SEARCH_S = 10;
const QUIET_S = 0.2;
const MIN_SPLIT_S = 2;

function longestGap(speech: Span[], from: number, to: number): Span | undefined {
  let best: Span | undefined;
  let start = from;
  for (const { t0, t1 } of [...speech, { t0: to, t1: to }]) {
    const end = Math.min(t0, to);
    if (end > start && (!best || end - start > best.t1 - best.t0)) best = { t0: start, t1: end };
    start = Math.max(start, t1);
  }
  return best;
}

function quietest(samples: Int16Array, from: number, to: number): number {
  let best = { t: from, db: Infinity };
  for (let t = from; t + QUIET_S <= to + 1e-9; t += 0.01) {
    const db = rmsDb(samples, t, t + QUIET_S);
    if (db < best.db) best = { t, db };
  }
  return best.t + QUIET_S / 2;
}

const hasSpeech = (speech: Span[], { t0, t1 }: Span) => speech.some((span) => span.t0 < t1 && span.t1 > t0);

/** Halves a chunk at its longest pause near the middle, or else at the quietest point there. */
export function splitChunk({ t0, t1 }: Span, speech: Span[], samples: Int16Array): Span[] {
  if (t1 - t0 < MIN_SPLIT_S) return [];
  const [from, to] = [t0 + (t1 - t0) / 4, t1 - (t1 - t0) / 4];
  const gap = longestGap(speech, from, to);
  const cut = gap ? (gap.t0 + gap.t1) / 2 : quietest(samples, from, to);
  return [
    { t0, t1: cut },
    { t0: cut, t1 },
  ].filter((part) => hasSpeech(speech, part));
}

/** Cuts audio at pauses into pieces of at most 27 s, and drops the pieces with no speech. */
export function planChunks(durationS: number, speech: Span[], samples: Int16Array): Span[] {
  const chunks: Span[] = [];
  let t0 = 0;
  while (t0 < durationS) {
    let t1 = durationS;
    if (durationS - t0 > MAX_S) {
      const gap = longestGap(speech, t0 + MIN_S, t0 + MAX_S);
      t1 = gap ? (gap.t0 + gap.t1) / 2 : quietest(samples, t0 + MAX_S - SEARCH_S, t0 + MAX_S);
    }
    if (hasSpeech(speech, { t0, t1 })) chunks.push({ t0, t1 });
    t0 = t1;
  }
  return chunks;
}
