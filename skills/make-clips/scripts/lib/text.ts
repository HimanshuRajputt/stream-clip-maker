/** The white boxes (hook and strips) and the placing of every text so that no two overlap. */
import { readFileSync } from "node:fs";
import { captionEvents } from "./captions.ts";
import type { Edit, Look } from "./edit.ts";
import { FONT } from "./files.ts";
import { assTime, EPS, mapRange, type Span, type Timeline } from "./timeline.ts";
import type { Word } from "./words.ts";

export const LEFT = 100;
export const RIGHT = 980;
export const HEIGHTS = {
  box: { hook: 600, captions: 740, strips: 900 },
  tight: { hook: 600, captions: 740, strips: 900 },
  big: { hook: 690, captions: 830, strips: 980 },
  none: { hook: 330, captions: 470, strips: 630 },
} as const;
/** A strip that is moved out of the way never goes below this. */
const LOWEST = 1140;
/** A range to keep clear that starts below this height also limits how far a strip is moved. */
const LOWER_PART = 900;
/** A box can be read if it stays this long, plus a bit for each word. */
const READ = { base: 0.3, word: 0.25, slack: 0.02 };

/** `size` is the libass font size; capitals are 0.496 of it. Padding is the same on all four sides. */
export const HOOK = { size: 120, min: 84, pad: 48 };
export const STRIP = { size: 106, min: 84, pad: 40 };
/** Line box of Anton as libass uses it, and its capital height, in font units. */
const [ASCENT, DESCENT, CAP] = [2876, 674, 1760];
const LINE_UNITS = ASCENT + DESCENT;
/** From the baseline of one line to that of the next, in font sizes. */
const PITCH = 0.74;
const CAPTION_OUTLINE = 10;

/** Advance widths from the font file itself (cmap format 4 and hmtx). */
const advance = (() => {
  const font = readFileSync(FONT);
  const tables: Record<string, number> = {};
  for (let i = 0; i < font.readUInt16BE(4); i++) {
    const at = 12 + i * 16;
    tables[font.toString("ascii", at, at + 4)] = font.readUInt32BE(at + 8);
  }
  const cmap = tables.cmap!;
  const sub = Array.from({ length: font.readUInt16BE(cmap + 2) }, (_, i) => cmap + font.readUInt32BE(cmap + 8 + i * 8))
    .find((at) => font.readUInt16BE(at) === 4)!;
  const segments = font.readUInt16BE(sub + 6) / 2;
  const [ends, starts, deltas, offsets] = [0, 1, 2, 3].map((k) => sub + 14 + k * segments * 2 + (k ? 2 : 0));
  const metrics = font.readUInt16BE(tables.hhea! + 34);
  return (code: number): number => {
    let glyph = 0;
    for (let i = 0; i < segments; i++) {
      if (code > font.readUInt16BE(ends! + i * 2)) continue;
      const start = font.readUInt16BE(starts! + i * 2);
      if (code < start) break;
      const delta = font.readUInt16BE(deltas! + i * 2);
      const offset = font.readUInt16BE(offsets! + i * 2);
      if (!offset) glyph = (code + delta) & 0xffff;
      else {
        glyph = font.readUInt16BE(offsets! + i * 2 + offset + (code - start) * 2);
        if (glyph) glyph = (glyph + delta) & 0xffff;
      }
      break;
    }
    return font.readUInt16BE(tables.hmtx! + Math.min(glyph, metrics - 1) * 4);
  };
})();

/** Width in pixels of one line, without kerning, as libass draws it by default. */
export const textWidth = (text: string, size: number) =>
  ([...text].reduce((sum, c) => sum + advance(c.codePointAt(0)!), 0) * size) / LINE_UNITS;

export interface Fit {
  lines: string[];
  size: number;
  width: number;
  height: number;
}

/** A box that stays within x 100 to 980: the size shrinks first, then the text takes two lines. */
export function fitBox(text: string, style: typeof HOOK): Fit {
  const room = RIGHT - LEFT - 2 * style.pad;
  const sizeFor = (lines: string[]) =>
    Math.min(style.size, Math.floor(room / Math.max(...lines.map((l) => textWidth(l, 1)))));
  let lines = [text];
  let size = sizeFor(lines);
  const words = text.split(" ");
  if (size < style.min && words.length > 1) {
    const splits = words.slice(1).map((_, i) => [words.slice(0, i + 1).join(" "), words.slice(i + 1).join(" ")]);
    lines = splits.reduce((best, next) => (sizeFor(next) > sizeFor(best) ? next : best));
    size = sizeFor(lines);
  }
  if (size < style.min) throw new Error(`"${text}" is too long: it does not fit even on two lines`);
  return {
    lines,
    size,
    width: Math.ceil(Math.max(...lines.map((l) => textWidth(l, size)))) + 2 * style.pad,
    height: Math.round((size * (CAP + (lines.length - 1) * PITCH * LINE_UNITS)) / LINE_UNITS) + 2 * style.pad,
  };
}

export interface Placed extends Span {
  name: string;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

const collide = (a: Placed, b: Placed) =>
  Math.min(a.t1, b.t1) - Math.max(a.t0, b.t0) > EPS && a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

/** ASS colours are &HBBGGRR&. Yellow is the marigold of the captions. */
const LOOKS: Record<Look, { box: string; text: string }> = {
  white: { box: "FFFFFF", text: "000000" },
  black: { box: "000000", text: "FFFFFF" },
  yellow: { box: "1FBDFF", text: "000000" },
};
const POP = "\\fscx88\\fscy88\\t(0,80,\\fscx100\\fscy100)";

function boxLines(fit: Fit, y: number, look: Look, span: Span): string[] {
  const { box, text } = LOOKS[look];
  const line = (layer: number, body: string) =>
    `Dialogue: ${layer},${assTime(span.t0)},${assTime(span.t1)},Box,,0,0,0,,${body}`;
  const { width: w, height: h, size } = fit;
  const firstCapCentre = y - ((fit.lines.length - 1) * PITCH * size) / 2;
  return [
    line(1, `{\\an5\\pos(540,${y})${POP}\\1c&H${box}&\\p1}m 0 0 l ${w} 0 ${w} ${h} 0 ${h}{\\p0}`),
    ...fit.lines.map((content, i) => {
      // \an5 centres the line box; the capitals sit a little lower in it.
      const centre = firstCapCentre + i * PITCH * size - (size * (ASCENT - CAP / 2 - LINE_UNITS / 2)) / LINE_UNITS;
      return line(2, `{\\an5\\pos(540,${centre.toFixed(1)})${POP}\\fs${size}\\1c&H${text}&}${content}`);
    }),
  ];
}

const BOX_STYLE =
  "Style: Box,Anton,100,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,5,0,0,0,1";

export interface TextPlan {
  ass: string;
  placed: Placed[];
  warnings: string[];
}

/**
 * Every text of the clip, placed. Throws if something is cut away or two texts would overlap.
 * `keepClear` lists the [top, bottom] heights where the game writes its own messages.
 */
export function planText(edit: Edit, timeline: Timeline, scan: Word[], keepClear: [number, number][] = []): TextPlan {
  const heights = HEIGHTS[edit.cam.mode];
  const captionY = edit.captionY ?? heights.captions;
  const { header, events, warnings } = captionEvents(scan, edit, timeline, captionY);
  const problems: string[] = [];
  const placed: Placed[] = events.map((e) => {
    const half = textWidth(e.text, e.size) / 2 + CAPTION_OUTLINE;
    return {
      name: `caption "${e.text}"`,
      t0: e.t0,
      t1: Math.min(e.t1, timeline.seconds),
      x0: 540 - half,
      x1: 540 + half,
      // From the top of the capitals to the bottom of the descenders.
      y0: captionY - 0.19 * e.size - CAPTION_OUTLINE,
      y1: captionY + 0.42 * e.size + CAPTION_OUTLINE,
    };
  });
  const lines: string[] = [];
  const lowest = Math.min(LOWEST, ...keepClear.filter(([top]) => top > LOWER_PART).map(([top]) => top - 10));
  const readTime = (name: string, content: string, shown: number) => {
    const count = content.split(" ").length;
    const needed = READ.base + READ.word * count;
    if (shown < needed - READ.slack) {
      warnings.push(`${name} shows for ${shown.toFixed(2)} s; ${count} words need about ${needed.toFixed(2)} s`);
    }
  };

  const rect = (name: string, span: Span, fit: Fit, y: number): Placed => ({
    name,
    ...span,
    x0: 540 - fit.width / 2,
    x1: 540 + fit.width / 2,
    y0: y - fit.height / 2,
    y1: y + fit.height / 2,
  });

  if (edit.hook) {
    const fit = fitBox(edit.hook.text, HOOK);
    const span = { t0: 0, t1: Math.min(edit.hook.dur, timeline.seconds) };
    readTime("the hook", edit.hook.text, span.t1 - span.t0);
    placed.push(rect("the hook", span, fit, heights.hook));
    lines.push(...boxLines(fit, heights.hook, "white", span));
  }

  // Strips with a height of their own first, so that the others move around them.
  const order = edit.strips.map((strip, i) => ({ ...strip, i })).sort((a, b) => Number(b.y !== undefined) - Number(a.y !== undefined));
  for (const strip of order) {
    const name = `strip "${strip.text}"`;
    const spans = mapRange(timeline, strip.from, strip.to);
    if (!spans.length) {
      problems.push(`${name} (${strip.from} to ${strip.to}) is wholly in a removed part`);
      continue;
    }
    readTime(name, strip.text, spans.reduce((sum, s) => sum + s.t1 - s.t0, 0));
    const fit = fitBox(strip.text, STRIP);
    let y: number = strip.y ?? heights.strips;
    if (strip.y === undefined) {
      const hit = () => spans.flatMap((s) => placed.filter((p) => collide(p, rect(name, s, fit, y))));
      for (let blockers = hit(); blockers.length && y + fit.height / 2 <= lowest; blockers = hit()) {
        y = Math.ceil(Math.max(...blockers.map((b) => b.y1)) + 12 + fit.height / 2);
      }
      if (y !== heights.strips) warnings.push(`${name} moved down to y ${y} to keep clear of other text`);
      if (y + fit.height / 2 > lowest) problems.push(`${name} has no free place; give it a "y" or another time`);
    }
    if (y - fit.height / 2 < 0 || y + fit.height / 2 > 1920) problems.push(`${name} at y ${y} goes off the picture`);
    for (const span of spans) {
      placed.push(rect(name, span, fit, y));
      lines.push(...boxLines(fit, y, strip.look, span));
    }
  }

  const clashes = new Set<string>();
  for (const [i, a] of placed.entries()) {
    for (const b of placed.slice(i + 1)) {
      if (collide(a, b)) clashes.add(`${a.name} and ${b.name} overlap at ${Math.max(a.t0, b.t0).toFixed(2)} s; change y or captionY`);
    }
  }
  problems.push(...clashes);
  if (problems.length) throw new Error(`Edit "${edit.id}":\n  ${problems.join("\n  ")}`);

  const covering = placed.filter((p) => keepClear.some(([top, bottom]) => p.y0 < bottom && p.y1 > top));
  for (const name of new Set(covering.map((p) => p.name))) {
    warnings.push(`${name} covers where the game shows its own messages`);
  }

  const styles = header.replace(/^Style: Word,.*$/m, (style) => `${style}\n${BOX_STYLE}`);
  const ass = `${styles}\n${[...events.map((e) => e.line), ...lines].join("\n")}\n`;
  return { ass, placed, warnings };
}
