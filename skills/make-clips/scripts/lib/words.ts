/** The spoken words of a stream, as `listen` writes them into words.json. */
import { existsSync, readFileSync } from "node:fs";

export interface Word {
  text: string;
  /** Start and end in seconds of the stream. */
  t0: number;
  t1: number;
  /** How sure the speech model is, 0 to 1. */
  p: number;
  unclear: boolean;
  speaker: "me" | "npc" | "joke";
}

/** The words in time order. A missing file or an empty list gives []: a transcript is optional. */
export function loadWords(file: string): Word[] {
  if (!existsSync(file)) return [];
  let words: Word[] | undefined;
  try {
    words = (JSON.parse(readFileSync(file, "utf8")) as { words?: Word[] } | null)?.words;
  } catch (error) {
    throw new Error(`${file} is not valid JSON: ${(error as Error).message}`);
  }
  const good = (w: Word) => typeof w?.text === "string" && Number.isFinite(w.t0) && Number.isFinite(w.t1) && w.t1 >= w.t0;
  if (!Array.isArray(words) || !words.every(good)) throw new Error(`No usable words in ${file}. Run listen again.`);
  return words.map((w) => ({ ...w, speaker: w.speaker ?? "me" })).sort((a, b) => a.t0 - b.t0);
}
