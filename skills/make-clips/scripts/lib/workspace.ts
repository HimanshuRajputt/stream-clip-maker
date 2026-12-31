/**
 * The streamer's work folder: clipmaker.json and one folder per stream under streams/.
 * Nothing is ever written into the plugin.
 */
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, parse, relative, resolve, sep } from "node:path";
import { SKILL_DIR, writeFileAtomic } from "./files.ts";
import { checkSource, type Rect } from "./layout.ts";
import { isConstant60, type ProbeResult } from "./probe.ts";

export interface StreamAudioTrack {
  channels: number;
  title: string | null;
}

/** streams/<name>/stream.json */
export interface Stream {
  name: string;
  /** The video. `readStream` gives it as a full path. */
  source: string;
  /** Size of the picture as it is played. */
  w: number;
  h: number;
  fps: number;
  /** A steady 60 frames a second. */
  constant60: boolean;
  durationS: number;
  /** Size of the video file when it was added, to notice that it changed. Missing means: not known. */
  bytes?: number;
  audioTracks: StreamAudioTrack[];
  /** Which track is heard in clips and which is listened to for words. Counted from 1, as in OBS. */
  audio: { clip: number; voice: number };
  /** The face camera in source pixels, null if there is none. A missing key means: not set yet. */
  camera?: Rect | null;
  title?: string;
}

export interface StreamPaths {
  dir: string;
  json: string;
  /** Where a downloaded video goes. A streamer's own file stays where it is. */
  download: string;
  parts: string;
  words: string;
  wordsText: string;
  hints: string;
  sheets: string;
  peek: string;
  edits: string;
  out: string;
  look: string;
  cache: string;
}

/** The title of the stream that `demo` makes. */
export const DEMO_TITLE = "made-up test video";
const STREAM_NAME = /^[a-z0-9][a-z0-9-]{0,39}$/;
const EDIT_ID = /^[A-Za-z0-9_][\w-]{0,39}$/;
/** Windows cannot make a file or folder with these names. */
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
const NEW_FOLDER = "Open Claude in a new empty folder for your clips.";
/** The folders of a stream that hold pictures of it. */
const PICTURES = /^(sheets(-.*)?|peek|look)$/;
/** A file with this name in such a folder says that its pictures may show the face. */
const UNCOVERED = "uncovered";

export function checkName(name: string): string {
  if (typeof name !== "string" || !STREAM_NAME.test(name) || RESERVED.test(name)) {
    throw new Error(
      `${JSON.stringify(name)} cannot be a stream name. Use up to 40 small letters, digits and "-", ` +
        `starting with a letter or digit.`,
    );
  }
  return name;
}

export function checkEditId(id: string): string {
  if (typeof id !== "string" || !EDIT_ID.test(id) || RESERVED.test(id)) {
    throw new Error(
      `${JSON.stringify(id)} cannot be an edit id. Use up to 40 letters, digits, "_" and "-", not starting with "-".`,
    );
  }
  return id;
}

const real = (path: string) => (existsSync(path) ? realpathSync.native(path) : resolve(path));
/** Mac and Windows disks do not tell large and small letters apart. */
const fold = (path: string) => (process.platform === "linux" ? path : path.toLowerCase());

function isInside(path: string, folder: string): boolean {
  const way = relative(fold(folder), fold(path));
  return way === "" || (way !== ".." && !way.startsWith(`..${sep}`) && !isAbsolute(way));
}

/** The skill folder, or the whole plugin when the skill sits inside one. */
function pluginDir(): string {
  const root = resolve(SKILL_DIR, "..", "..");
  return existsSync(join(root, ".claude-plugin", "plugin.json")) ? root : SKILL_DIR;
}

/** Refuses a folder that must not be filled with streams. Gives the full path back. */
export function checkRoot(folder: string, options: { home?: string; plugin?: string } = {}): string {
  const { home = homedir(), plugin = pluginDir() } = options;
  const root = resolve(folder);
  if (!existsSync(root) || !statSync(root).isDirectory()) throw new Error(`There is no folder ${root}.`);
  const path = real(root);
  let why: string | undefined;
  if (fold(path) === fold(real(home))) why = "your home folder";
  else if (path === parse(path).root) why = "a whole drive";
  else if (isInside(path, real(plugin))) why = "inside the plugin";
  if (why) throw new Error(`${root} is ${why}. ${NEW_FOLDER}`);
  return root;
}

/** Takes `--folder <dir>` out of a command's arguments. Without it, the current folder is used. */
export function openWorkspace(given: string[]): { root: string; args: string[] } {
  const args: string[] = [];
  let folder: string | undefined;
  for (let i = 0; i < given.length; i++) {
    const arg = given[i]!;
    if (arg === "--folder" || arg.startsWith("--folder=")) {
      folder = arg === "--folder" ? given[++i] : arg.slice("--folder=".length);
      if (!folder) throw new Error("--folder needs a folder after it");
    } else args.push(arg);
  }
  return { root: checkRoot(folder ?? process.cwd()), args };
}

export function streamPaths(root: string, name: string): StreamPaths {
  const dir = join(resolve(root), "streams", checkName(name));
  return {
    dir,
    json: join(dir, "stream.json"),
    download: join(dir, "source.mkv"),
    parts: join(dir, "parts"),
    words: join(dir, "words.json"),
    wordsText: join(dir, "words.txt"),
    hints: join(dir, "hints.txt"),
    sheets: join(dir, "sheets"),
    peek: join(dir, "peek"),
    edits: join(dir, "edits"),
    out: join(dir, "out"),
    look: join(dir, "look"),
    cache: join(dir, "cache"),
  };
}

const entries = (folder: string, wanted: RegExp) =>
  existsSync(folder) ? readdirSync(folder).filter((name) => wanted.test(name)).map((name) => join(folder, name)) : [];

/**
 * Refuses a stream with a folder that is a link: writing or deleting there would reach files outside
 * the work folder. A link to the video itself is fine.
 */
function refuseLinks(paths: StreamPaths): void {
  const check = (folder: string) => {
    if (!lstatSync(folder, { throwIfNoEntry: false })?.isSymbolicLink()) return;
    throw new Error(`${folder} is a link to another place, so nothing was done. Put a real folder there.`);
  };
  // From the outside in, so that nothing is listed through a link.
  check(dirname(paths.dir));
  check(paths.dir);
  [paths.parts, paths.edits, paths.out, paths.cache, ...entries(paths.dir, PICTURES)].forEach(check);
  const listen = join(paths.cache, "listen");
  check(listen);
  entries(listen, /^batches-/).forEach(check);
}

/** Deletes the pictures of a stream. With `onlyUncovered`, only folders that may show the face. */
export function dropPictures(dir: string, onlyUncovered = false): void {
  for (const folder of entries(dir, PICTURES)) {
    if (!onlyUncovered || existsSync(join(folder, UNCOVERED))) rmSync(folder, { recursive: true, force: true });
  }
}

/** Remembers that a folder gets pictures that show the face, so they can be deleted later. */
export function markUncovered(folder: string): void {
  mkdirSync(folder, { recursive: true });
  writeFileAtomic(join(folder, UNCOVERED), "");
}

/** A camera box: whole numbers inside the picture, at least 32 x 32. */
export function checkCamera(value: unknown, w: number, h: number): Rect {
  const good = Array.isArray(value) && value.length === 4 && value.every((n) => Number.isInteger(n));
  if (good) {
    const [x, y, cw, ch] = value as Rect;
    if (x >= 0 && y >= 0 && cw >= 32 && ch >= 32 && x + cw <= w && y + ch <= h) return [x, y, cw, ch];
  }
  throw new Error(
    `The camera box must be 4 whole numbers x,y,w,h inside the ${w}x${h} picture, at least 32x32. ` +
      `Got ${JSON.stringify(value)}.`,
  );
}

/** Track 1 is heard in the clip. With two or more tracks, track 2 is taken to be the microphone. */
export const defaultAudio = (tracks: number): Stream["audio"] => ({ clip: 1, voice: tracks >= 2 ? 2 : 1 });

/** Checks the content of stream.json and names every problem in one error. */
export function parseStream(data: unknown): Stream {
  if (typeof data !== "object" || data === null || Array.isArray(data)) throw new Error("stream.json must be an object");
  const given = data as Record<string, unknown>;
  const problems: string[] = [];
  const positive = (key: string, whole = false): number => {
    const value = given[key];
    if (typeof value === "number" && value > 0 && Number.isFinite(value) && (!whole || Number.isInteger(value))) {
      return value;
    }
    problems.push(`${key} must be a ${whole ? "whole " : ""}number above 0`);
    return 1;
  };
  const text = (key: string): string => {
    const value = given[key];
    if (typeof value === "string" && value) return value;
    problems.push(`${key} must be a text`);
    return "";
  };

  const stream: Stream = {
    name: text("name"),
    source: text("source"),
    w: positive("w", true),
    h: positive("h", true),
    fps: positive("fps"),
    constant60: given.constant60 === true,
    durationS: positive("durationS"),
    audioTracks: [],
    audio: { clip: 1, voice: 1 },
  };
  if (typeof given.constant60 !== "boolean") problems.push("constant60 must be true or false");

  const tracks = given.audioTracks;
  if (!Array.isArray(tracks) || !tracks.every((t) => typeof t?.channels === "number")) {
    problems.push("audioTracks must be a list of { channels, title }");
  } else {
    stream.audioTracks = tracks.map((t) => ({
      channels: t.channels,
      title: typeof t.title === "string" ? t.title : null,
    }));
  }

  const audio = (given.audio ?? {}) as Record<string, unknown>;
  for (const key of ["clip", "voice"] as const) {
    const track = audio[key];
    const last = stream.audioTracks.length || Infinity;
    if (typeof track === "number" && Number.isInteger(track) && track >= 1 && track <= last) stream.audio[key] = track;
    else problems.push(`audio.${key} must be a track number from 1 to ${stream.audioTracks.length || 1}`);
  }

  if (given.camera !== undefined) {
    if (given.camera === null) stream.camera = null;
    else {
      try {
        stream.camera = checkCamera(given.camera, stream.w, stream.h);
      } catch (error) {
        problems.push((error as Error).message);
      }
    }
  }
  if (typeof given.title === "string") stream.title = given.title;
  if (given.bytes !== undefined) stream.bytes = positive("bytes", true);

  if (problems.length) throw new Error(`stream.json:\n  ${problems.join("\n  ")}`);
  return stream;
}

/** A new stream.json for a probed video, with the camera not set yet. */
export function describeSource(name: string, source: string, probe: ProbeResult): { stream: Stream; warnings: string[] } {
  const { w, h, warnings } = checkSource(probe);
  const video = probe.video!;
  const bytes = statSync(resolve(source), { throwIfNoEntry: false })?.size;
  return {
    stream: {
      name: checkName(name),
      source: resolve(source),
      w,
      h,
      fps: video.fps,
      constant60: isConstant60(video),
      durationS: probe.durationS,
      ...(bytes === undefined ? {} : { bytes }),
      audioTracks: probe.audio.map(({ channels, title }) => ({ channels, title })),
      audio: defaultAudio(probe.audio.length),
    },
    warnings,
  };
}

/** The stream, or null if there is none. Does not look for the video file. */
export function readStream(root: string, name: string): Stream | null {
  const paths = streamPaths(root, name);
  refuseLinks(paths);
  if (!existsSync(paths.json)) return null;
  let data: unknown;
  try {
    data = JSON.parse(readFileSync(paths.json, "utf8").replace(/^\uFEFF/, ""));
  } catch (error) {
    throw new Error(`${paths.json} is not valid JSON: ${(error as Error).message}`);
  }
  const stream = parseStream(data);
  return { ...stream, name, source: resolve(paths.dir, stream.source) };
}

/** The stream, after checking that it exists and its video can be read. */
export function loadStream(root: string, name: string): Stream {
  const stream = readStream(root, name);
  if (!stream) {
    throw new Error(`There is no stream "${name}" in ${resolve(root)}. Add it first: get <file or link> --name ${name}`);
  }
  const file = statSync(stream.source, { throwIfNoEntry: false });
  if (!file) throw new Error(`I cannot find ${stream.source}. Is the disk connected?`);
  if (stream.bytes !== undefined && file.size !== stream.bytes) {
    throw new Error("The video has changed since it was added. Run get again and check the camera box.");
  }
  return stream;
}

export function saveStream(root: string, stream: Stream): void {
  const paths = streamPaths(root, stream.name);
  const data = `${JSON.stringify(parseStream(stream), null, 2)}\n`;
  refuseLinks(paths);
  let before: Stream | null = null;
  try {
    before = readStream(root, stream.name);
  } catch {
    // A damaged stream.json says nothing about the pictures, so they go.
  }
  // Pictures made with another camera box may show the face.
  if (!before || JSON.stringify(before.camera) !== JSON.stringify(stream.camera)) dropPictures(paths.dir);
  mkdirSync(paths.dir, { recursive: true });
  writeFileAtomic(paths.json, data);
}

/** Names of the streams that have a stream.json, in name order. */
export function listStreams(root: string): string[] {
  const folder = join(resolve(root), "streams");
  if (!existsSync(folder)) return [];
  return readdirSync(folder)
    .filter((name) => STREAM_NAME.test(name) && existsSync(join(folder, name, "stream.json")))
    .sort();
}

/** The camera box, or null for a stream without a camera. Throws if it is not set yet. */
export function cameraOf(stream: Stream): Rect | null {
  if (stream.camera !== undefined) return stream.camera;
  throw new Error(
    `The face camera of "${stream.name}" is not set yet. Run: ruler ${stream.name}\n` +
      `then: ruler ${stream.name} --set x,y,w,h   (or --none if there is no camera)`,
  );
}
