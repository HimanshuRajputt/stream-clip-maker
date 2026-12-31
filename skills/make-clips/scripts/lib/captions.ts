/** The words that are shown: fixed, dropped, masked, moved to output time, then drawn by ass.ts. */
import { buildAss, drawable } from "./ass.ts";
import type { Edit } from "./edit.ts";
import { assTime, cutTimes, EPS, mapRange, type Span, type Timeline } from "./timeline.ts";
import type { Word } from "./words.ts";

/** A word of the transcript, or one of the words of a fix. */
type Said = Word & { fixed?: boolean };

const inside = (w: { t0: number; t1: number }, [a, b]: [number, number]) => {
  const middle = (w.t0 + w.t1) / 2;
  return middle >= a && middle <= b;
};

/** The words of the stream after drops and fixes, still in stream time. */
export function editedWords(scan: Word[], captions: Edit["captions"]): Said[] {
  const kept: Said[] =
    captions.from === "none"
      ? []
      : scan.filter(
          (w) => !captions.drop.some((d) => inside(w, d)) && !captions.fix.some((f) => inside(w, [f.t0, f.t1])),
        );
  const fixed = captions.fix.flatMap((fix) => {
    const words = fix.text.split(" ");
    const step = (fix.t1 - fix.t0) / words.length;
    return words.map((text, i): Said => ({
      text,
      t0: fix.t0 + i * step,
      t1: fix.t0 + (i + 1) * step,
      speaker: "me",
      p: 1,
      unclear: false,
      fixed: true,
    }));
  });
  return [...kept, ...fixed].sort((a, b) => a.t0 - b.t0);
}

/** "darn!" becomes "d***!". */
export const mask = (text: string) => text.replace(/[\p{L}\p{N}](?:.*[\p{L}\p{N}])?/u, (word) => `${[...word][0]}***`);

export function maskBeeped(words: Said[], beeps: [number, number][]): Said[] {
  return words.map((w) => {
    const beeped = beeps.some(([a, b]) => inside(w, [a, b]) || inside({ t0: a, t1: b }, [w.t0, w.t1]));
    return beeped ? { ...w, text: mask(w.text) } : w;
  });
}

/** Output spans of a transcript word count if its middle was kept; a word of a fix if any of it was. */
function spanOf(timeline: Timeline, word: Said): Span | null {
  const middle = (word.t0 + word.t1) / 2;
  // A freeze holds no speech, so only played pieces count.
  const played = { ...timeline, pieces: timeline.pieces.filter((p) => !p.freeze) };
  if (!word.fixed && !mapRange(played, middle - EPS, middle + EPS).length) return null;
  const spans = mapRange(played, word.t0, Math.max(word.t1, word.t0 + 2 * EPS));
  return spans[0] ?? null;
}

export interface CaptionEvent {
  t0: number;
  t1: number;
  text: string;
  size: number;
  /** The ASS line, at the given height. */
  line: string;
}

const seconds = (stamp: string) => stamp.split(":").reduce((sum, part) => sum * 60 + Number(part), 0);

/** The caption events of the clip, and the ASS header with the caption style. */
export function captionEvents(
  scan: Word[],
  edit: Edit,
  timeline: Timeline,
  y: number,
): { header: string; events: CaptionEvent[]; warnings: string[] } {
  const problems: string[] = [];
  const warnings: string[] = [];
  for (const fix of edit.captions.fix) {
    const words = editedWords([], { from: "none", drop: [], fix: [fix] });
    const lost = words.filter((w) => !spanOf(timeline, w));
    if (lost.length === words.length) {
      problems.push(`caption fix "${fix.text}" (${fix.t0} to ${fix.t1}) is wholly in a removed part`);
    } else if (lost.length) {
      warnings.push(`caption fix "${fix.text}": "${lost.map((w) => w.text).join(" ")}" is cut away and not shown`);
    }
  }

  const shown = maskBeeped(editedWords(scan, edit.captions), edit.beeps).flatMap((word) => {
    const span = word.speaker === "npc" ? null : spanOf(timeline, word);
    if (!span) return [];
    if (!drawable(word.text)) {
      problems.push(`Anton cannot draw the word ${JSON.stringify(word.text)} at ${word.t0}; replace it with a fix`);
    }
    return [{ ...word, t0: span.t0, t1: span.t1 }];
  });
  if (problems.length) throw new Error(`Edit "${edit.id}":\n  ${problems.join("\n  ")}`);
  shown.sort((a, b) => a.t0 - b.t0);

  // The words are already in clip time, so buildAss gets one cut that is the whole clip.
  const ass = buildAss(shown, [{ srcIn: 0, srcOut: timeline.seconds, speed: 1 }]);
  const lines = ass.split("\n");
  const events = lines
    .filter((line) => line.startsWith("Dialogue:"))
    .map((line): CaptionEvent => {
      const [, start, end] = line.split(",");
      const size = /\\pos\(540,1300\)\\fs(\d+)/.exec(line)?.[1];
      if (!size) throw new Error("The captions are not placed as expected. Check captions.ts and ass.ts.");
      return {
        t0: seconds(start!),
        t1: seconds(end!),
        text: line.slice(line.indexOf(",,0,0,0,,") + 9).replace(/\{[^}]*\}/g, ""),
        size: Number(size),
        line: line.replace("\\pos(540,1300)", `\\pos(540,${y})`),
      };
    });
  const first = lines.findIndex((l) => l.startsWith("Dialogue:"));
  // buildAss holds a text a moment after its last word. Here it does not outlive a jump in the
  // stream, unless the same words go on.
  const cuts = cutTimes(timeline);
  for (const [i, event] of events.entries()) {
    const cut = cuts.find((t) => t > event.t0 + EPS && t < event.t1 - EPS);
    if (cut === undefined || events[i + 1]?.text === event.text) continue;
    const fields = event.line.split(",");
    fields[2] = assTime(cut);
    event.line = fields.join(",");
    event.t1 = cut;
  }
  const header = lines.slice(0, first < 0 ? lines.length : first).join("\n").trimEnd();
  return { header, events, warnings };
}
