import type { Word } from "./words.ts";

// Whisper can loop: it writes words that are not in the audio, and they get no time of their own.
// Measured on this model: normal speech had no such words, loops had 13 to 84 in a row.
const STALL_RUN = 3;
// Normal speech gave 3 to 4 words per voiced second and a very fast voice 8. A loop gave 19.
const MAX_RATE = 10;
const RATE_MIN_WORDS = 12;

const timeless = (word: Word) => word.t1 <= word.t0;
const letters = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, "");

/** Runs of words with no time of their own, as [from, to) indexes. */
function stalls(words: Word[]): [from: number, to: number][] {
  const runs: [number, number][] = [];
  let from = 0;
  for (let i = 0; i <= words.length; i++) {
    if (i < words.length && timeless(words[i]!)) continue;
    if (i - from >= STALL_RUN) runs.push([from, i]);
    from = i + 1;
  }
  return runs;
}

export function isSuspicious(words: Word[], voicedS: number): boolean {
  return stalls(words).length > 0 || (words.length >= RATE_MIN_WORDS && words.length > MAX_RATE * voicedS);
}

/** Whether words[start..to) only says again what came just before it. */
function repeatsBefore(words: Word[], start: number, to: number): boolean {
  const same = (i: number, earlier: number) => {
    const [word, before] = [letters(words[i]!.text), letters(words[earlier]!.text)];
    // The last word of a loop is often cut off half way.
    return word === before || (i === words.length - 1 && before.startsWith(word));
  };
  for (let period = 1; period <= start; period++) {
    let i = start;
    while (i < to && same(i, i - period)) i++;
    if (i === to) return true;
  }
  return false;
}

/** Takes out repeats that have no time of their own. A word with its own time always stays. */
export function dropRepeats(words: Word[]): { kept: Word[]; removed: Word[] } {
  const gone = new Set<Word>();
  for (const [from, to] of stalls(words)) {
    for (let start = from; to - start >= STALL_RUN; start++) {
      if (!repeatsBefore(words, start, to)) continue;
      for (const word of words.slice(start, to)) gone.add(word);
      break;
    }
  }
  return { kept: words.filter((word) => !gone.has(word)), removed: [...gone] };
}
