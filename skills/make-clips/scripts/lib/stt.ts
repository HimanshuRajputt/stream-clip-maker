import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { planChunks, splitChunk, type Span } from "./chunks.ts";
import { writeFileAtomic } from "./files.ts";
import { run } from "./proc.ts";
import { dropRepeats, isSuspicious } from "./repeats.ts";
import { readWav, rmsDb, SAMPLE_RATE, writeWav } from "./wav.ts";
import type { Word } from "./words.ts";

export type Timing = "dtw" | "approx";

/** The programs and models that turn sound into words. */
export interface SttTools {
  whisperCli: string;
  /** whisper-vad-speech-segments. Without it there is no transcript. */
  whisperVad: string;
  model: string;
  vadModel: string;
  /** "auto" or a code such as "en". */
  language: string;
}

export interface Transcript {
  words: Word[];
  speech: Span[];
  timing: Timing;
  doubtful: Doubt[];
}

/** A part where whisper still seemed to repeat itself after being asked again. */
export interface Doubt extends Span {
  /** Where the repeats began. */
  at: number;
  removed: string[];
}

/** A word as whisper gives it. `from` is the earliest it can start, 0 when unknown. */
export interface RawWord {
  text: string;
  from: number;
  end: number;
  p: number;
}

interface Token {
  text: string;
  offsets: { from: number; to: number };
  p: number;
  t_dtw: number;
}

const BATCH = 40;
const MAX_SPLITS = 2;
const UNCLEAR_BELOW = 0.4;
/** Stop consonants make short silences inside words, so only a longer one counts as a pause. */
const PAUSE_FRAMES = 15;

/**
 * Takes out what the model writes but nobody said: the word "nan", and punctuation at the front of a
 * word, which belongs to the one before it.
 */
export function cleanWords<T extends { text: string }>(words: T[]): T[] {
  return words.flatMap((word) => {
    // Punctuation right before a digit belongs to it, as in ".50".
    const text = word.text.replace(/^[.,?!/\u2026]+(?=$|[^.,?!/\u2026\d])/, "").trim();
    return !text || text.toLowerCase().replace(/[^\p{L}\p{M}]/gu, "") === "nan" ? [] : [{ ...word, text }];
  });
}

/** Reads the output of whisper-vad-speech-segments, which counts in centiseconds. */
export function parseVad(output: string): Span[] {
  return [...output.matchAll(/start = ([\d.]+), end = ([\d.]+)/g)].map((match) => ({
    t0: Number(match[1]) / 100,
    t1: Number(match[2]) / 100,
  }));
}

/**
 * Turns one `-ojf` JSON file into words. `json` must be read as latin1: a character can be split
 * across two tokens, so token texts are bytes that only decode once they are joined.
 */
export function parseWhisper(json: string): { words: RawWord[]; timing: Timing } {
  const { transcription } = JSON.parse(json) as { transcription: { tokens: Token[] }[] };
  const tokens = transcription.flatMap((segment) => segment.tokens).filter((token) => !token.text.startsWith("[_"));
  const dtw = tokens.every((token, i) => token.t_dtw >= 0 && token.t_dtw >= (tokens[i - 1]?.t_dtw ?? 0));

  // Join the tokens that share a character.
  const units: { text: string; from: number; end: number; p: number }[] = [];
  let bytes = "";
  let from = 0;
  let end = 0;
  let p = 1;
  const flush = (probability: number) => {
    // Devanagari full stops are only punctuation.
    const text = Buffer.from(bytes, "latin1")
      .toString("utf8")
      .replace(/\ufffd/g, "")
      .replace(/[\u0964\u0965]/g, ".");
    units.push({ text, from, end, p: probability });
    bytes = "";
    p = 1;
  };
  for (const token of tokens) {
    // A space cannot continue a character, so a broken one is given up there, as unclear.
    if (bytes && token.text.startsWith(" ")) flush(0);
    if (!bytes) from = dtw ? 0 : token.offsets.from / 1000;
    bytes += token.text;
    end = dtw ? token.t_dtw / 100 : token.offsets.to / 1000;
    p = Math.min(p, token.p);
    if (!Buffer.from(bytes, "latin1").toString("utf8").includes("\ufffd")) flush(p);
  }
  if (bytes) flush(0);

  // A leading space starts a new word. Punctuation never moves a word's end or lowers its p.
  const groups: (typeof units)[] = [];
  for (const unit of units) {
    if (unit.text.startsWith(" ") || !groups.length) groups.push([unit]);
    else groups.at(-1)!.push(unit);
  }
  const words: RawWord[] = [];
  for (const group of groups) {
    const text = group.map((unit) => unit.text).join("").trim();
    const spoken = group.filter((unit) => /[\p{L}\p{N}]/u.test(unit.text));
    // A character that was lost leaves its word unclear.
    const lost = group.some((unit) => unit.p === 0);
    if (!spoken.length) {
      const previous = words.at(-1);
      if (previous) {
        previous.text += text;
        if (lost) previous.p = 0;
      }
      continue;
    }
    words.push({
      text,
      from: spoken[0]!.from,
      end: spoken.at(-1)!.end,
      p: lost ? 0 : Math.min(...spoken.map((unit) => unit.p)),
    });
  }
  // Not cleaned here: the words nobody said still count when words are timed and checked for repeats.
  return { words, timing: dtw ? "dtw" : "approx" };
}

/** True where the audio holds voice: inside a speech segment and not near silent. */
export function voicedCheck(samples: Int16Array, speech: Span[]): (t: number) => boolean {
  const frames: number[] = [];
  for (let i = 0; i * 0.01 < samples.length / SAMPLE_RATE; i++) frames.push(rmsDb(samples, i * 0.01, (i + 1) * 0.01));
  const loud = frames.toSorted((a, b) => a - b)[Math.floor(frames.length * 0.95)] ?? -100;
  const threshold = Math.max(-60, loud - 30);
  const voiced = frames.map(() => false);
  for (const { t0, t1 } of speech) {
    for (let i = Math.round(t0 * 100); i < Math.min(frames.length, Math.round(t1 * 100)); i++) {
      voiced[i] = frames[i]! > threshold;
    }
  }
  return (t) => voiced[Math.round(t * 100)] ?? false;
}

/** The first voiced moment from `lower`, or after the last pause before `end`. */
function wordStart(lower: number, end: number, voiced: (t: number) => boolean): number {
  let start: number | undefined;
  let silent = 0;
  for (let frame = Math.round(lower * 100); frame < Math.round(end * 100); frame++) {
    if (!voiced(frame / 100)) {
      silent++;
      continue;
    }
    if (start === undefined || silent >= PAUSE_FRAMES) start = Math.max(lower, frame / 100);
    silent = 0;
  }
  return start ?? lower;
}

/** Gives each word its start. Times are relative to the audio `voiced` looks at. */
export function timeWords(words: RawWord[], voiced: (t: number) => boolean): Word[] {
  let previousEnd = 0;
  return words.map(({ text, from, end, p }) => {
    const lower = Math.max(previousEnd, from);
    const t0 = wordStart(lower, end, voiced);
    previousEnd = Math.max(t0, end);
    // No time left in the audio for a word is the mark of one whisper repeated or made up.
    const unclear = p < UNCLEAR_BELOW || previousEnd <= t0;
    return { text, t0, t1: previousEnd, p, unclear, speaker: "me" };
  });
}

async function findSpeech(tools: SttTools, wav: string, signal?: AbortSignal): Promise<Span[]> {
  const output: string[] = [];
  await run(tools.whisperVad, ["-vm", tools.vadModel, "-f", wav, "-np"], {
    signal,
    onStdoutLine: (line) => output.push(line),
  });
  return parseVad(output.join("\n"));
}

export interface TranscribeOptions {
  signal?: AbortSignal;
  progress?: (fraction: number) => void;
  log?: (message: string) => void;
  /** Where finished batches are kept, so a stopped run does not start again from zero. */
  saveDir?: string;
}

/** What whisper made of one stretch of audio. Word times are relative to its start. */
interface Heard {
  span: Span;
  words: Word[];
  timing: Timing;
}

/** True where the audio holds voice, for the times inside one span. */
type VoicedOf = (span: Span) => (t: number) => boolean;

/** Runs whisper once over all the spans, so the model loads once. */
async function listen(
  tools: SttTools,
  spans: Span[],
  samples: Int16Array,
  voicedOf: VoicedOf,
  signal?: AbortSignal,
): Promise<Heard[]> {
  const dir = mkdtempSync(join(tmpdir(), "clipmaker-"));
  try {
    const bases = spans.map((span, i) => {
      const base = join(dir, `${i}`);
      const part = samples.subarray(Math.round(span.t0 * SAMPLE_RATE), Math.round(span.t1 * SAMPLE_RATE));
      // whisper.cpp does badly with less than a second, so a short piece is padded with silence.
      const padded = new Int16Array(Math.max(part.length, 1.1 * SAMPLE_RATE));
      padded.set(part);
      writeWav(`${base}.wav`, padded);
      return base;
    });
    await run(
      tools.whisperCli,
      // Both speech models are built on large-v3-turbo, so they share the preset for word times.
      ["-m", tools.model, "-l", tools.language, "-nfa", "--dtw", "large.v3.turbo", "-ojf"].concat(
        bases.flatMap((base) => ["-f", `${base}.wav`, "-of", base]),
      ),
      { signal },
    );
    return spans.map((span, i) => {
      const { words, timing } = parseWhisper(readFileSync(`${bases[i]}.json`, "latin1"));
      const inside = words.map((word) => ({ ...word, end: Math.min(word.end, span.t1 - span.t0) }));
      const voiced = voicedOf(span);
      return { span, timing, words: timeWords(inside, (t) => voiced(t + span.t0)) };
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function voicedSeconds({ t0, t1 }: Span, voiced: (t: number) => boolean): number {
  let frames = 0;
  for (let i = Math.round(t0 * 100); i < Math.round(t1 * 100); i++) if (voiced(i / 100)) frames++;
  return frames / 100;
}

/**
 * Words of the chunks, with `offsetS` added to every time. `speech` and `chunks` are on the clock of
 * `samples`.
 */
async function transcribeChunks(
  tools: SttTools,
  chunks: Span[],
  samples: Int16Array,
  speech: Span[],
  voicedOf: VoicedOf,
  offsetS: number,
  { signal, progress, log, saveDir }: TranscribeOptions,
): Promise<Omit<Transcript, "speech">> {
  const shift = (t: number) => Math.round((t + offsetS) * 1000) / 1000;

  const recognise = async (batch: Span[], name: string): Promise<Heard[]> => {
    const file = saveDir && join(saveDir, `${name}.json`);
    if (file && existsSync(file)) return JSON.parse(readFileSync(file, "utf8")) as Heard[];
    const result = await listen(tools, batch, samples, voicedOf, signal);
    if (file) {
      mkdirSync(saveDir, { recursive: true });
      writeFileAtomic(file, JSON.stringify(result));
    }
    return result;
  };

  // A part where whisper seems to loop is cut in two and asked again, at most twice.
  const heard: (Heard & { suspicious: boolean })[] = [];
  let pending = chunks;
  for (let split = 0; pending.length; split++) {
    const again: Span[] = [];
    for (let first = 0; first < pending.length; first += BATCH) {
      const batch = pending.slice(first, first + BATCH);
      for (const result of await recognise(batch, `${split}-${first}`)) {
        const suspicious = isSuspicious(result.words, voicedSeconds(result.span, voicedOf(result.span)));
        const parts = suspicious && split < MAX_SPLITS ? splitChunk(result.span, speech, samples) : [];
        if (parts.length) again.push(...parts);
        else heard.push({ ...result, suspicious });
      }
      if (split === 0) progress?.((first + batch.length) / pending.length);
    }
    if (again.length) log?.(`Whisper seemed to repeat itself: asking again in ${again.length} smaller parts`);
    pending = again;
  }

  const words: Word[] = [];
  const doubtful: Doubt[] = [];
  for (const { span, suspicious, timing, ...result } of heard.sort((a, b) => a.span.t0 - b.span.t0)) {
    let kept = result.words;
    if (suspicious) {
      // Offsets are too rough to say that a word has no time of its own, so nothing is removed then.
      const cleaned = timing === "dtw" ? dropRepeats(kept) : { kept, removed: [] };
      const first = cleaned.removed[0] ?? kept.find((word) => word.t1 <= word.t0);
      const doubt = {
        t0: shift(span.t0),
        t1: shift(span.t1),
        at: shift(span.t0 + (first?.t0 ?? 0)),
        removed: cleaned.removed.map((word) => word.text),
      };
      doubtful.push(doubt);
      log?.(
        `Repeated words are unclear at ${doubt.at} s. Removed ${doubt.removed.length} with no time of their own` +
          (doubt.removed.length ? `: ${doubt.removed.join(" ")}` : ""),
      );
      kept = cleaned.kept.map((word) => ({ ...word, unclear: true }));
    }
    for (const word of kept) words.push({ ...word, t0: shift(span.t0 + word.t0), t1: shift(span.t0 + word.t1) });
  }
  const timing = heard.some((part) => part.timing === "approx") ? "approx" : "dtw";
  return { words: cleanWords(words), timing, doubtful };
}

/** Words and speech of a 16 kHz mono wav, with `offsetS` added to every time. */
export async function transcribe(
  tools: SttTools,
  wav: string,
  offsetS: number,
  options: TranscribeOptions = {},
): Promise<Transcript> {
  const samples = readWav(wav);
  const speech = await findSpeech(tools, wav, options.signal);
  const voiced = voicedCheck(samples, speech);
  const shift = (t: number) => Math.round((t + offsetS) * 1000) / 1000;
  const chunks = planChunks(samples.length / SAMPLE_RATE, speech, samples);
  const heard = await transcribeChunks(tools, chunks, samples, speech, () => voiced, offsetS, options);
  const spoken = speech.map((s) => ({ t0: shift(s.t0), t1: shift(s.t1) }));
  return { words: heard.words, speech: spoken, timing: heard.timing, doubtful: heard.doubtful };
}
