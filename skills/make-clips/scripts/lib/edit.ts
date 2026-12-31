/** Reads and checks an edit file. Every problem is named in one error. */
import { drawable } from "./ass.ts";
import { defaultGameX, gameW, type CamMode } from "./layout.ts";
import { buildTimeline, FPS } from "./timeline.ts";

export const MIN_CLIP_S = 6;
export const MAX_CLIP_S = 45;

export type Crop = [number, number, number, number];

export type Segment =
  | { in: number; out: number; zoom?: number; zoomTo?: number; focus?: [number, number]; gameX?: number; bright?: number; face?: Crop }
  | { freeze: number; dur: number; grey?: boolean; zoom?: number; focus?: [number, number]; gameX?: number; bright?: number; face?: Crop };

export type { CamMode };
export type Look = "white" | "black" | "yellow";
export type SfxKind = "boom" | "ding" | "whoosh" | "womp" | "message";

export interface Edit {
  id: string;
  segments: Segment[];
  cam: { mode: CamMode; crop?: [number, number, number, number] };
  gameX: number;
  hook?: { text: string; dur: number };
  strips: { text: string; from: number; to: number; y?: number; look: Look }[];
  captions: { from: "scan" | "none"; drop: [number, number][]; fix: { t0: number; t1: number; text: string }[] };
  captionY?: number;
  beeps: [number, number][];
  sfx: ({ kind: SfxKind; db: number } & ({ at: number } | { atOut: number }))[];
}

const LOOKS = ["white", "black", "yellow"];
const KINDS = ["boom", "ding", "whoosh", "womp", "message"];

type Obj = Record<string, unknown>;

export interface EditContext {
  /** The name of the edit file, without ".json". */
  id: string;
  durationS: number;
  /** Size of the stream's picture. */
  w: number;
  h: number;
  hasCamera: boolean;
}

export function parseEdit(data: unknown, options: EditContext): Edit {
  const { w, h } = options;
  const problems: string[] = [];
  const bad = (where: string, text: string) => {
    problems.push(`${where}: ${text}`);
  };

  const object = (value: unknown, where: string, keys: string[]): Obj => {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      bad(where, "must be an object");
      return {};
    }
    for (const key of Object.keys(value)) {
      if (!keys.includes(key)) bad(where, `unknown key "${key}" (allowed: ${keys.join(", ")})`);
    }
    return value as Obj;
  };
  const array = (value: unknown, where: string): unknown[] => {
    if (value === undefined) return [];
    if (Array.isArray(value)) return value;
    bad(where, "must be an array");
    return [];
  };
  const number = (value: unknown, where: string, min: number, max: number): number => {
    if (typeof value === "number" && value >= min && value <= max) return value;
    bad(where, `must be a number from ${min} to ${max}, got ${JSON.stringify(value)}`);
    return min;
  };
  const maybe = (value: unknown, where: string, min: number, max: number) =>
    value === undefined ? undefined : number(value, where, min, max);
  const time = (value: unknown, where: string) => number(value, where, 0, options.durationS);
  const oneOf = <T extends string>(value: unknown, where: string, allowed: string[], fallback?: T): T => {
    if (value === undefined && fallback !== undefined) return fallback;
    if (typeof value === "string" && allowed.includes(value)) return value as T;
    bad(where, `must be one of ${allowed.join(", ")}, got ${JSON.stringify(value)}`);
    return allowed[0] as T;
  };
  const text = (value: unknown, where: string, shown = (s: string) => s): string => {
    if (typeof value !== "string" || !value.trim()) {
      bad(where, "must be a non-empty text");
      return "";
    }
    const result = shown(value.trim().replace(/ +/g, " "));
    const missing = [...result].filter((c) => !drawable(c) || "{}\\".includes(c));
    if (missing.length) {
      const names = [...new Set(missing)].map((c) => `"${c}" (U+${c.codePointAt(0)!.toString(16).padStart(4, "0")})`);
      bad(where, `Anton cannot draw ${names.join(", ")} in ${JSON.stringify(value)}`);
    }
    return result;
  };
  const pair = (value: unknown, where: string): [number, number] => {
    if (!Array.isArray(value) || value.length !== 2) {
      bad(where, "must be [start, end]");
      return [0, 1];
    }
    const [a, b] = [time(value[0], `${where}[0]`), time(value[1], `${where}[1]`)];
    if (b <= a) bad(where, `end ${b} is not after start ${a}`);
    return [a, b];
  };

  const root = object(data, "edit", [
    ...["id", "segments", "cam", "gameX", "hook", "strips", "captions", "captionY", "beeps", "sfx"],
  ]);
  if (root.id !== options.id) bad("id", `must be "${options.id}" like the file name, got ${JSON.stringify(root.id)}`);

  const camIn = root.cam === undefined ? {} : object(root.cam, "cam", ["mode", "crop"]);
  const mode = oneOf<CamMode>(camIn.mode, "cam.mode", ["box", "big", "tight", "none"], options.hasCamera ? "box" : "none");
  if (!options.hasCamera && mode !== "none") {
    bad("cam.mode", `this stream has no face camera; use "none" or leave "mode" out`);
  }
  // A piece may not reach past the right edge in any layout with a camera panel.
  const pieceMaxX = w - gameW(mode === "none" ? "none" : "big", h);

  const segments = array(root.segments, "segments").map((value, i): Segment => {
    const where = `segments[${i}]`;
    const freeze = typeof value === "object" && value !== null && "freeze" in value;
    const s = object(value, where, freeze ? ["freeze", "dur", "grey", "zoom", "focus", "gameX", "bright", "face"] : ["in", "out", "zoom", "zoomTo", "focus", "gameX", "bright", "face"]);
    const zoom = maybe(s.zoom, `${where}.zoom`, 1, 1.3);
    const gameX = maybe(s.gameX, `${where}.gameX`, 0, pieceMaxX);
    const bright = maybe(s.bright, `${where}.bright`, 1, 2.5);
    let face: Crop | undefined;
    if (s.face !== undefined && mode === "none") bad(`${where}.face`, 'is not used by "none"');
    if (s.face !== undefined) {
      const f = s.face;
      if (!Array.isArray(f) || f.length !== 4) bad(`${where}.face`, "must be [x, y, w, h]");
      else {
        const x = number(f[0], `${where}.face x`, 0, w - 32);
        const y = number(f[1], `${where}.face y`, 0, h - 32);
        face = [x, y, number(f[2], `${where}.face w`, 32, w - x), number(f[3], `${where}.face h`, 32, h - y)];
      }
    }
    let focus: [number, number] | undefined;
    if (s.focus !== undefined) {
      if (!Array.isArray(s.focus) || s.focus.length !== 2) bad(`${where}.focus`, "must be [x, y]");
      else focus = [number(s.focus[0], `${where}.focus[0]`, 0, 1), number(s.focus[1], `${where}.focus[1]`, 0, 1)];
    }
    if (freeze) {
      if (s.grey !== undefined && typeof s.grey !== "boolean") bad(`${where}.grey`, "must be true or false");
      return {
        freeze: number(s.freeze, `${where}.freeze`, 0, options.durationS - 1 / FPS),
        dur: number(s.dur, `${where}.dur`, 1 / FPS, 10),
        grey: s.grey === true,
        zoom,
        focus,
        gameX,
        bright,
        face,
      };
    }
    const from = time(s.in, `${where}.in`);
    const to = time(s.out, `${where}.out`);
    if (Math.round(to * FPS) <= Math.round(from * FPS)) bad(where, `out ${to} is not at least a frame after in ${from}`);
    return { in: from, out: to, zoom, zoomTo: maybe(s.zoomTo, `${where}.zoomTo`, 1, 1.3), focus, gameX, bright, face };
  });
  if (!segments.length) bad("segments", "needs at least one segment");

  const cam: Edit["cam"] = { mode };
  if (camIn.crop !== undefined) {
    const c = camIn.crop;
    if (mode === "box") bad("cam.crop", 'is not used by "box"; use mode "tight" or "big"');
    if (mode === "none") bad("cam.crop", 'is not used by "none"');
    if (!Array.isArray(c) || c.length !== 4) bad("cam.crop", "must be [x, y, w, h]");
    else {
      const x = number(c[0], "cam.crop x", 0, w - 32);
      const y = number(c[1], "cam.crop y", 0, h - 32);
      cam.crop = [x, y, number(c[2], "cam.crop w", 32, w - x), number(c[3], "cam.crop h", 32, h - y)];
    }
  } else if (mode === "tight") bad("cam", 'mode "tight" needs "crop"');
  const gameX = maybe(root.gameX, "gameX", 0, w - gameW(mode, h)) ?? defaultGameX(mode, w, h);

  let hook: Edit["hook"];
  if (root.hook !== undefined) {
    const h = object(root.hook, "hook", ["text", "dur"]);
    hook = {
      text: text(h.text, "hook.text", (s) => s.toUpperCase()),
      dur: maybe(h.dur, "hook.dur", 0.2, MAX_CLIP_S) ?? 2,
    };
  }

  const strips = array(root.strips, "strips").map((value, i) => {
    const where = `strips[${i}]`;
    const s = object(value, where, ["text", "from", "to", "y", "look"]);
    const strip = {
      text: text(s.text, `${where}.text`),
      from: time(s.from, `${where}.from`),
      to: time(s.to, `${where}.to`),
      y: maybe(s.y, `${where}.y`, 0, 1920),
      look: oneOf<Look>(s.look, `${where}.look`, LOOKS, "white"),
    };
    if (strip.to <= strip.from) bad(where, `to ${strip.to} is not after from ${strip.from}`);
    return strip;
  });

  const capIn = root.captions === undefined ? {} : object(root.captions, "captions", ["from", "drop", "fix"]);
  const captions: Edit["captions"] = {
    from: oneOf<"scan" | "none">(capIn.from, "captions.from", ["scan", "none"], "none"),
    drop: array(capIn.drop, "captions.drop").map((v, i) => pair(v, `captions.drop[${i}]`)),
    fix: array(capIn.fix, "captions.fix").map((value, i) => {
      const where = `captions.fix[${i}]`;
      const f = object(value, where, ["t0", "t1", "text"]);
      const [t0, t1] = pair([f.t0, f.t1], where);
      return { t0, t1, text: text(f.text, `${where}.text`) };
    }),
  };
  const fixes = [...captions.fix].sort((a, b) => a.t0 - b.t0);
  for (let i = 1; i < fixes.length; i++) {
    if (fixes[i]!.t0 < fixes[i - 1]!.t1 - 1e-6) {
      bad("captions.fix", `"${fixes[i - 1]!.text}" and "${fixes[i]!.text}" overlap in time`);
    }
  }

  const captionY = maybe(root.captionY, "captionY", 100, 1800);
  const beeps = array(root.beeps, "beeps").map((v, i) => pair(v, `beeps[${i}]`));

  const sfx = array(root.sfx, "sfx").map((value, i): Edit["sfx"][number] => {
    const where = `sfx[${i}]`;
    const s = object(value, where, ["kind", "at", "atOut", "db"]);
    const kind = oneOf<SfxKind>(s.kind, `${where}.kind`, KINDS);
    const db = maybe(s.db, `${where}.db`, -60, 0) ?? -8;
    if ((s.at === undefined) === (s.atOut === undefined)) bad(where, 'needs exactly one of "at" and "atOut"');
    return s.atOut === undefined
      ? { kind, db, at: time(s.at ?? 0, `${where}.at`) }
      : { kind, db, atOut: number(s.atOut, `${where}.atOut`, 0, MAX_CLIP_S) };
  });

  if (!problems.length) {
    const { seconds } = buildTimeline(segments);
    if (seconds < MIN_CLIP_S - 1e-6 || seconds > MAX_CLIP_S + 1e-6) {
      bad("segments", `the clip would be ${seconds.toFixed(2)} s long; it must be ${MIN_CLIP_S} to ${MAX_CLIP_S} s`);
    }
  }
  if (problems.length) throw new Error(`Edit "${options.id}":\n  ${problems.join("\n  ")}`);
  return { id: options.id, segments, cam, gameX, hook, strips, captions, captionY, beeps, sfx };
}
