/** Draws the spoken words as an ASS subtitle file: a few words at a time, the current one highlighted. */

export interface CaptionWord {
  text: string;
  t0: number;
  t1: number;
  speaker?: string;
}

/** A part of the source that is kept, and how fast it is played. */
export interface Cut {
  srcIn: number;
  srcOut: number;
  speed: number;
}

const WIDTH = 1080;
const HEIGHT = 1920;
const MARGIN = 90;
const OUTLINE = 10;
/** Where the captions stand and how large they are. */
const PLAIN = { x: WIDTH / 2, y: 1300, size: 180, width: WIDTH - 2 * MARGIN };
const PAUSE_S = 0.4;
const HOLD_CS = 30;
/** Keeps words with the same start time on screen for at least a frame or two. */
const MIN_EVENT_CS = 5;

// ASS colours are &HBBGGRR&, so the marigold #ffbd1f is 1FBDFF.
const WHITE = "FFFFFF";
const MARIGOLD = "1FBDFF";

// Anton's advance widths for ASCII 32 to 126, in font units.
const ADVANCE = [
  480, 469, 878, 1119, 946, 2164, 1065, 438, 596, 596, 926, 728, 484, 637, 468, 830, 1012, 677, 1012, 1012, 1012, 1012,
  1012, 1012, 1012, 1012, 495, 502, 658, 637, 658, 1008, 1770, 994, 980, 971, 1010, 843, 817, 993, 1022, 464, 955, 967,
  814, 1528, 1020, 996, 967, 1011, 976, 945, 810, 970, 961, 1458, 991, 914, 840, 651, 830, 651, 970, 748, 650, 990,
  1027, 1006, 1020, 1000, 574, 1032, 1035, 498, 538, 1005, 508, 1553, 1021, 1017, 1027, 1020, 710, 972, 625, 1022, 944,
  1426, 940, 944, 790, 696, 443, 697, 1009,
];
const OTHER_ADVANCE = Math.max(...ADVANCE);
/** libass fits the font's ascent plus descent, not its em square, into the font size. */
const LINE_UNITS = 3550;

// The characters Anton has, as ranges of code points. Anything else shows as a crossed box.
const HAS =
  "20-7e a0-181 186-18a 18e-194 196-1a1 1a4-1a5 1a9 1ac-1b9 1c0-1f5 1f8-21b 21e-220 222-223 226-233 237 23a-23e " +
  "241-24f 251 253-254 256-257 259 25b 260 263 265-266 268-26c 26f 272 275 27d-27e 283 288-28c 292 294-295 298 29d " +
  "2b0 2b7 2b9-2bc 2be-2c0 2c6-2cc 2d7-2dd 2ee 300-304 306-30d 30f-313 31b 323-329 32d-332 334-335 358 394 3a3 3a9 " +
  "3c0 1d7d 1dbb 1dc4-1dc7 1dca 1e00-1e95 1e97 1e9e 1ea0-1ef9 2007-200b 2010 2012-2015 2018-201a 201c-201e " +
  "2020-2022 2026 2030 2032-2033 2039-203a 2044 2052 2070 2074-2079 2080-2089 20a1 20a3-20a4 20a6-20a7 20a9 " +
  "20ab-20ad 20b1-20b2 20b5 20b9-20ba 20bc-20bd 2113 2116 2122 2126 212e 2153-2154 215b-215e 2190-2193 2202 " +
  "2205-2206 220f 2211-2212 2215 2219-221a 221e 222b 2248 2260 2264-2265 25a0-25a1 25b2-25b3 25b6-25b7 25bc-25bd " +
  "25c0-25c1 25c6-25c7 25ca 27e8-27e9 2c60-2c66 2c6d 2c72-2c73 a726-a727 a740-a741 a789-a78d a7a8-a7aa a7ad-a7ae " +
  "a7b2-a7b9 ab53 fb01-fb02";
const NOT_DRAWN = new RegExp(`[^${HAS.replace(/[0-9a-f]+/g, "\\u{$&}").replaceAll(" ", "")}]`, "u");

/** Whether every character of the text shows in the video. */
export const drawable = (text: string) => !NOT_DRAWN.test(text);

/** Width in pixels of one line of Anton, ignoring kerning (which only narrows it). */
export function textWidth(text: string, fontSize: number): number {
  let units = 0;
  for (const char of text) units += ADVANCE[char.codePointAt(0)! - 32] ?? OTHER_ADVANCE;
  return (units * fontSize) / LINE_UNITS;
}

/** The time in the clip of a moment of the source, or null if no cut holds it. */
function toClipTime(cuts: Cut[], sourceTime: number): number | null {
  let start = 0;
  for (const cut of cuts) {
    if (sourceTime >= cut.srcIn && sourceTime <= cut.srcOut) return start + (sourceTime - cut.srcIn) / cut.speed;
    start += (cut.srcOut - cut.srcIn) / cut.speed;
  }
  return null;
}

interface TimedWord {
  text: string;
  t0: number;
  t1: number;
}

function fontSize(words: TimedWord[]): number {
  const available = PLAIN.width - 2 * OUTLINE;
  const width = textWidth(words.map((word) => word.text).join(" "), PLAIN.size);
  return width > available ? Math.floor((PLAIN.size * available) / width) : PLAIN.size;
}

// Up to 3 words stay together, and 4 if they fit at full size. Longer runs become groups of 2 or 3,
// so no word is left alone.
function split<T extends TimedWord>(phrase: T[]): T[][] {
  const whole = phrase.length <= 3 || (phrase.length === 4 && fontSize(phrase) === PLAIN.size);
  const count = whole ? 1 : Math.ceil(phrase.length / 3);
  const edge = (i: number) => Math.ceil((i * phrase.length) / count);
  return Array.from({ length: count }, (_, i) => phrase.slice(edge(i), edge(i + 1)));
}

/** The words shown together: a new group after a pause or a sentence end. */
export function groupWords<T extends TimedWord>(words: T[]): T[][] {
  const phrases: T[][] = [];
  for (const word of words) {
    const phrase = phrases.at(-1);
    const previous = phrase?.at(-1);
    if (!previous || word.t0 - previous.t1 > PAUSE_S || /[.?!।…]["')\]]*$/.test(previous.text)) phrases.push([word]);
    else phrase!.push(word);
  }
  return phrases.flatMap((phrase) => split(phrase));
}

/** A word cannot become an ASS command: no override braces, escapes or line breaks. */
export function clean(text: string): string {
  return text.replace(/[{}\\]/g, "").replace(/[\s\p{Cc}]+/gu, " ").trim();
}

/**
 * The words that are shown in the clip, with clip times. A word on an edge counts if its middle is
 * inside. Words of other speakers in the game ("npc") are not shown.
 */
function inClip(words: CaptionWord[], cuts: Cut[]) {
  const result: TimedWord[] = [];
  for (const word of words) {
    const middle = (word.t0 + word.t1) / 2;
    const cut = cuts.find((c) => middle >= c.srcIn && middle <= c.srcOut);
    const text = clean(word.text);
    if (!cut || !text || word.speaker === "npc") continue;
    result.push({
      text,
      t0: toClipTime(cuts, Math.min(cut.srcOut, Math.max(word.t0, cut.srcIn)))!,
      t1: toClipTime(cuts, Math.max(cut.srcIn, Math.min(word.t1, cut.srcOut)))!,
    });
  }
  return result;
}

function assTime(cs: number): string {
  const two = (n: number) => String(n).padStart(2, "0");
  return `${Math.floor(cs / 360000)}:${two(Math.floor(cs / 6000) % 60)}:${two(Math.floor(cs / 100) % 60)}.${two(cs % 100)}`;
}

/** One event per word: its whole group, with that word highlighted. */
function events(words: CaptionWord[], cuts: Cut[]): string[] {
  let previous = -MIN_EVENT_CS;
  const timed = inClip(words, cuts).map((word) => {
    previous = Math.max(Math.round(word.t0 * 100), previous + MIN_EVENT_CS);
    return { ...word, start: previous };
  });

  const groups = groupWords(timed);
  return groups.flatMap((group, g) => {
    const next = groups[g + 1]?.[0]!.start ?? Infinity;
    const last = group.at(-1)!;
    const spoken = Math.round(last.t1 * 100);
    // Stay up until the next group unless there is a real pause.
    const groupEnd =
      next - spoken <= PAUSE_S * 100 ? next : Math.min(next, Math.max(spoken + HOLD_CS, last.start + MIN_EVENT_CS));
    const size = fontSize(group);

    return group.map((current, i) => {
      const text = group.map((word) => `{\\c&H${word === current ? MARIGOLD : WHITE}&}${word.text}`);
      const end = group[i + 1]?.start ?? groupEnd;
      return (
        `Dialogue: 0,${assTime(current.start)},${assTime(end)},Word,,0,0,0,,` +
        `{\\an5\\pos(${PLAIN.x},${PLAIN.y})\\fs${size}}${text.join(" ")}`
      );
    });
  });
}

/** The captions of a clip as an ASS file. Word times are source seconds. */
export function buildAss(words: CaptionWord[], cuts: Cut[]): string {
  return `[Script Info]
ScriptType: v4.00+
PlayResX: ${WIDTH}
PlayResY: ${HEIGHT}
WrapStyle: 2
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Word,Anton,${PLAIN.size},&H00${WHITE},&H00${WHITE},&H00101010,&H80000000,0,0,0,0,100,100,0,0,1,${OUTLINE},4,5,${MARGIN},${MARGIN},0,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${events(words, cuts).join("\n")}
`;
}
