/** An edit to a finished 1080x1920 clip: the picture layout, the sound and its loudness. */
import { copyFileSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import type { Edit } from "./edit.ts";
import { FONT, partialPath } from "./files.ts";
import { backgroundCrop, cameraPanel, GAME_H, gameW, type Rect, TOP_H, trimTo } from "./layout.ts";
import { capture } from "./proc.ts";
import { mixGraph, planSound, voiceGraph } from "./sound.ts";
import { planText } from "./text.ts";
import { buildTimeline, FPS, RATE, type Piece } from "./timeline.ts";
import { needTool } from "./tools.ts";
import type { Word } from "./words.ts";
import type { Stream } from "./workspace.ts";

const TARGET_LUFS = -14;
export const LUFS_RANGE = [-16, -13] as const;
const MAX_CORRECTION_DB = 6;
/** Near-silent parts would otherwise be raised until only background noise is heard. */
const MAX_GAIN_DB = 36;
/** A -1.5 dB true peak ceiling, less what AAC encoding adds. */
const LIMIT = 10 ** (-2 / 20);
const TIMEOUT_MS = 20 * 60_000;

/** Frames of lead-in that are read and thrown away when a source is not a steady 60 fps. */
const LEAD_FRAMES = 60;
/** How far the camera may reach into the game picture, in source pixels, without a warning. */
const CAMERA_SLACK = 4;
const CAMERA_WARNING = "the face camera is inside the game picture; change gameX";

/** What the picture graph needs to know about a stream. */
export type Picture = Pick<Stream, "w" | "h" | "camera" | "constant60">;

async function ffmpeg(args: string[], cwd?: string): Promise<string> {
  const { stderr } = await capture(needTool("ffmpeg"), ["-hide_banner", "-nostdin", "-nostats", ...args], {
    cwd,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  return stderr;
}

/** As `ffmpeg`, but logs only errors and writes over old files. */
const work = (args: string[], cwd: string) => ffmpeg(["-v", "error", "-y", ...args], cwd);

/** Integrated loudness in LUFS of the first sound track, after `filter`. -Infinity for silence. */
export async function loudness(input: string[], filter = "aformat=channel_layouts=stereo"): Promise<number> {
  const log = await ffmpeg([
    ...input,
    ...["-map", "0:a:0", "-af", `${filter},loudnorm=print_format=json`, "-f", "null", "-"],
  ]);
  const report = JSON.parse(log.slice(log.lastIndexOf("{"), log.lastIndexOf("}") + 1)) as { input_i: string };
  const value = Number(report.input_i);
  return Number.isFinite(value) ? value : -Infinity;
}

/** One gain for the whole clip with a limiter behind it, oversampled to catch peaks between samples. */
const gainFilter = (db: number) =>
  `aformat=channel_layouts=stereo,volume=${db.toFixed(2)}dB,aresample=192000,` +
  `alimiter=limit=${LIMIT.toFixed(4)}:level=false:latency=1,aresample=48000`;

/** The gain toward -14 LUFS. The limiter takes some of it away, so it is corrected once. */
async function soundGain(input: string[]): Promise<number> {
  const source = await loudness(input);
  if (source === -Infinity) return 0;
  const gain = Math.min(MAX_GAIN_DB, TARGET_LUFS - source);
  const limited = await loudness(input, gainFilter(gain));
  return Math.min(MAX_GAIN_DB, gain + Math.min(MAX_CORRECTION_DB, TARGET_LUFS - limited));
}

/** The camera picture: the source part and the panel it fills. `camera` is the box of the stream. */
export function camCrop(cam: Edit["cam"], camera: Rect): { x: number; y: number; w: number; h: number; outW: number; outH: number } {
  const rect = cam.crop ?? camera;
  // The small panel takes the whole camera and fits itself to its shape.
  if (cam.mode === "box") {
    const [x, y, w, h] = rect;
    return { x, y, w, h, ...cameraPanel(w, h) };
  }
  const [outW, outH] = cam.mode === "big" ? [1080, TOP_H.big] : [720, 402];
  const [x, y, w, h] = trimTo(rect, outW, outH);
  return { x, y, w, h, outW, outH };
}

export interface PieceSource {
  /** Where to start reading the video, seconds, and for how long. */
  start: number;
  length: number;
  /** The filter that turns what was read into exactly the frames of the piece; one frame for a freeze. */
  filter: string;
}

/** How to get the frames of one piece out of the video. */
export function pieceSource(piece: Piece, constant60: boolean): PieceSource {
  const read = piece.freeze ? 2 : piece.frames;
  // A play is padded in case the source ends early; a freeze takes one frame and repeats it at the end.
  if (constant60) {
    return {
      // Just before the frame, so the file's millisecond timestamps do not double or drop one.
      start: Math.max(0, piece.from / FPS - 0.003),
      length: read / FPS + 0.2,
      filter: piece.freeze
        ? `fps=${FPS},trim=end_frame=1`
        : `fps=${FPS},tpad=stop_mode=clone:stop_duration=1,trim=end_frame=${piece.frames},setpts=N/${FPS}/TB`,
    };
  }
  // Any other frame rate: start a second early and count frames, so that each cell of the 60 fps
  // grid gets the source frame that is showing at its time.
  const lead = Math.min(LEAD_FRAMES, piece.from);
  const grid = `setpts=PTS-0.003/TB,fps=${FPS}:start_time=0:round=up`;
  return {
    start: (piece.from - lead) / FPS,
    length: (lead + read) / FPS + 0.2,
    filter: piece.freeze
      ? `${grid},trim=start_frame=${lead}:end_frame=${lead + 1}`
      : `${grid},tpad=stop_mode=clone:stop_duration=1,trim=start_frame=${lead}:end_frame=${lead + piece.frames},` +
        `setpts=N/${FPS}/TB`,
  };
}

/** The game panel: cut from the source for a fixed zoom, drawn frame by frame for a slow push. */
function gameFilter(edit: Edit, piece: Piece, h0: number): string {
  const width = gameW(edit.cam.mode, h0);
  const outH = GAME_H[edit.cam.mode];
  const [fx, fy] = piece.focus;
  const gameX = piece.gameX ?? edit.gameX;
  const scale = `scale=1080:${outH}:flags=lanczos`;
  if (piece.zoom === piece.zoomTo) {
    const w = width / piece.zoom;
    const h = h0 / piece.zoom;
    const x = gameX + Math.min(width - w, Math.max(0, fx * width - w / 2));
    const y = Math.min(h0 - h, Math.max(0, fy * h0 - h / 2));
    return `crop=${Math.round(w)}:${Math.round(h)}:${Math.round(x)}:${Math.round(y)},${scale},setsar=1`;
  }
  const z = `(${piece.zoom}+(${piece.zoomTo}-${piece.zoom})*min(on/${Math.max(1, piece.frames - 1)},1))`;
  const left = `clip(${fx}*W-W/${z}/2,0,W-W/${z})`;
  const top = `clip(${fy}*H-H/${z}/2,0,H-H/${z})`;
  const right = `${left}+W/${z}`;
  const bottom = `${top}+H/${z}`;
  const corners = [left, top, right, top, left, bottom, right, bottom];
  const names = ["x0", "y0", "x1", "y1", "x2", "y2", "x3", "y3"];
  return (
    `crop=${width}:${h0}:${gameX}:0,${scale},perspective=` +
    `${corners.map((c, i) => `${names[i]}='${c}'`).join(":")}:sense=source:interpolation=cubic:eval=frame,setsar=1`
  );
}

/** Lifts the middle tones like a gamma, but keeps black black, so night scenes do not turn grey. */
function brighten(gamma: number): string {
  const lift = (v: number) => `${v}/${(v ** (1 / gamma)).toFixed(3)}`;
  return `,curves=all='0/0 0.05/0.05 ${lift(0.25)} ${lift(0.6)} 1/1',eq=saturation=1.15`;
}

/** One piece: camera on top and game below, or the game alone; `piece.frames` frames from time zero. */
function pieceGraph(edit: Edit, piece: Piece, i: number, picture: Picture): string {
  const source = pieceSource(piece, picture.constant60).filter;
  const hold = piece.freeze ? `,loop=loop=${piece.frames - 1}:size=1:start=0` : "";
  const game = `${gameFilter(edit, piece, picture.h)}${piece.bright ? brighten(piece.bright) : ""}`;
  const grey = piece.grey ? ",hue=s=0" : "";
  const end = `${hold},setpts=N/${FPS}/TB,fps=${FPS}[v${i}]`;
  if (edit.cam.mode === "none") return `[${i}:v:0]${source}[b${i}];[b${i}]${game}${grey}${end}`;

  if (!picture.camera) throw new Error(`Edit "${edit.id}": this stream has no face camera; use mode "none"`);
  const panel = camCrop(edit.cam, picture.camera);
  // A closer crop keeps the panel's size: it is trimmed to the panel's shape.
  const [x, y, w, h] = piece.face ? trimTo(piece.face, panel.outW, panel.outH) : [panel.x, panel.y, panel.w, panel.h];
  const clean = "deblock=filter=weak:block=8,hqdn3d=2:1.5:5:4";
  const face =
    `crop=${w}:${h}:${x}:${y},${clean},scale=${panel.outW}:${panel.outH}:flags=lanczos,unsharp=5:5:0.5:3:3:0`;
  const [bx, by, bw, bh] = backgroundCrop(picture.w, picture.h);
  const top =
    edit.cam.mode === "big"
      ? `[a${i}]${face},setsar=1[top${i}]`
      : `[k${i}]crop=${bw}:${bh}:${bx}:${by},scale=270:130,gblur=sigma=8,scale=1080:${TOP_H.box},eq=brightness=-0.12,setsar=1[bg${i}];` +
        `[a${i}]${face},pad=${panel.outW + 12}:${panel.outH + 12}:6:6:white,setsar=1[c${i}];` +
        `[bg${i}][c${i}]overlay=(W-w)/2:${90 + (402 - panel.outH) / 2}[top${i}]`;
  return [
    `[${i}:v:0]${source},split=${edit.cam.mode === "big" ? `2[a${i}][b${i}]` : `3[a${i}][b${i}][k${i}]`}`,
    top,
    `[b${i}]${game}[g${i}]`,
    `[top${i}][g${i}]vstack${grey}${end}`,
  ].join(";");
}

/** The picture part of the filter graph. `captions` is an ASS file in ffmpeg's working folder. */
export function videoGraph(edit: Edit, pieces: Piece[], captions: string, picture: Picture): string {
  const labels = pieces.map((_, i) => `[v${i}]`).join("");
  return (
    `${pieces.map((piece, i) => pieceGraph(edit, piece, i, picture)).join(";")};` +
    `${labels}concat=n=${pieces.length}:v=1:a=0,format=yuv420p,ass=${captions}:fontsdir=fonts[v]`
  );
}

/** Whether the game picture of any piece shows a part of the face camera. */
export function cameraInGame(edit: Edit, pieces: Piece[], picture: Pick<Picture, "h" | "camera">): boolean {
  if (!picture.camera) return false;
  const [x, , w] = picture.camera;
  const width = gameW(edit.cam.mode, picture.h);
  return pieces.some((piece) => {
    const left = piece.gameX ?? edit.gameX;
    return Math.min(left + width, x + w) - Math.max(left, x) > CAMERA_SLACK;
  });
}

/** The latest time of the stream that a piece reads, seconds. */
const lastTime = (pieces: Piece[]) => Math.max(...pieces.map((p) => (p.from + (p.freeze ? 0 : p.frames)) / FPS));

async function verify(file: string, frames: number, id: string, pieces: Piece[]): Promise<void> {
  const { stdout } = await capture(needTool("ffprobe"), [
    ...["-v", "error", "-of", "json", "-count_packets", "-show_format", "-show_streams", "-i", file],
  ]);
  const { format, streams } = JSON.parse(stdout.toString("utf8"));
  const video = streams.find((s: any) => s.codec_type === "video");
  const audio = streams.find((s: any) => s.codec_type === "audio");
  if (Number(video?.nb_read_packets) < frames) {
    throw new Error(
      `Edit "${id}": the picture ends before this time; use an earlier one. ` +
        `The latest time the edit uses is ${lastTime(pieces).toFixed(2)} s.`,
    );
  }
  const got =
    `${video?.width}x${video?.height} ${video?.codec_name} ${video?.profile} ${video?.pix_fmt} ` +
    `${video?.r_frame_rate} ${video?.nb_read_packets} frames, ${audio?.codec_name} ${audio?.sample_rate} ${audio?.channels}ch`;
  const wanted = `1080x1920 h264 High yuv420p ${FPS}/1 ${frames} frames, aac ${RATE} 2ch`;
  if (got !== wanted || Math.abs(Number(format.duration) - frames / FPS) > 0.1) {
    throw new Error(`The rendered clip is wrong: ${got}, ${format.duration} s. Expected ${wanted}, ${frames / FPS} s.`);
  }
}

export interface RenderJob {
  edit: Edit;
  /** The video of the stream. */
  source: string;
  words: Word[];
  output: string;
  stream: Picture & Pick<Stream, "audioTracks" | "audio">;
  keepClear: [number, number][];
  /** The video output arguments, from `pickEncoder`. */
  encoder: string[];
}

export interface Rendered {
  seconds: number;
  frames: number;
  /** Measured in the finished file, or null if it is silent. */
  lufs: number | null;
  warnings: string[];
  /** The clip shows the face camera outside the camera panel, where `look` cannot cover it. */
  cameraInGame: boolean;
}

/** Writes the clip to a temporary name and renames it when it is complete and right. */
export async function renderEdit(job: RenderJob): Promise<Rendered> {
  const { edit, words, stream, keepClear, encoder } = job;
  const output = resolve(job.output);
  // A full path cannot be read as an option or as a protocol.
  const source = resolve(job.source);
  const timeline = buildTimeline(edit.segments);
  // Everything that can be wrong with the edit is found here, before ffmpeg starts.
  const text = planText(edit, timeline, words, keepClear);
  const sound = planSound(edit, timeline);

  mkdirSync(resolve(output, ".."), { recursive: true });
  // ffmpeg runs in this folder, so no path gets into the filter string.
  const dir = mkdtempSync(`${output}.job-`);
  const partial = partialPath(output);
  try {
    mkdirSync(join(dir, "fonts"));
    copyFileSync(FONT, join(dir, "fonts", basename(FONT)));
    writeFileSync(join(dir, "text.ass"), text.ass);

    // Sound: cut and join, bring the voice to level, add beeps and effects, level the mix.
    const inputs: (number | null)[] = [];
    const audioArgs: string[] = [];
    let count = 0;
    for (const piece of timeline.pieces) {
      const silent = piece.freeze || stream.audioTracks.length === 0;
      inputs.push(silent ? null : count++);
      if (silent) continue;
      audioArgs.push("-ss", (piece.from / FPS).toFixed(6), "-t", (piece.frames / FPS + 0.2).toFixed(6), "-vn", "-i", source);
    }
    const pcm = ["-c:a", "pcm_f32le", "-ar", String(RATE), "-ac", "2"];
    // A clip of freezes only has no input; its sound is silence.
    const voice = voiceGraph(timeline, inputs, stream.audio.clip - 1);
    await work([...audioArgs, "-filter_complex", voice, "-map", "[a]", ...pcm, "voice.wav"], dir);
    const voiceGain = await soundGain(["-i", join(dir, "voice.wav")]);
    await work(
      ["-i", "voice.wav", "-filter_complex", mixGraph(sound, gainFilter(voiceGain)), "-map", "[a]", ...pcm, "mix.wav"],
      dir,
    );
    // Without a recorded sound there is only the effects, which keep the level the edit gives them.
    const hasSound = stream.audioTracks.length > 0;
    const mixGain = hasSound ? await soundGain(["-i", join(dir, "mix.wav")]) : 0;

    const videoArgs = timeline.pieces.flatMap((piece) => {
      const { start, length } = pieceSource(piece, stream.constant60);
      return ["-ss", start.toFixed(6), "-t", length.toFixed(6), "-an", "-i", source];
    });
    const picture = videoGraph(edit, timeline.pieces, "text.ass", stream);
    await work(
      [
        ...videoArgs,
        ...["-i", "mix.wav"],
        ...["-filter_complex", `${picture};[${timeline.pieces.length}:a:0]${gainFilter(mixGain)}[a]`],
        ...["-map", "[v]", "-map", "[a]", "-map_metadata", "-1", "-map_chapters", "-1"],
        ...encoder,
        ...["-c:a", "aac", "-b:a", "192k", "-ar", String(RATE), "-ac", "2"],
        ...["-fflags", "+bitexact", "-flags:v", "+bitexact", "-flags:a", "+bitexact"],
        ...["-movflags", "+faststart", "-f", "mp4", partial],
      ],
      dir,
    );
    await verify(partial, timeline.frames, edit.id, timeline.pieces);
    const measured = await loudness(["-i", partial]);
    const lufs = Number.isFinite(measured) ? measured : null;
    const inGame = cameraInGame(edit, timeline.pieces, stream);
    const warnings = [...text.warnings];
    if (inGame) warnings.push(CAMERA_WARNING);
    if (lufs === null) warnings.push("the clip is silent");
    else if (hasSound && (lufs < LUFS_RANGE[0] || lufs > LUFS_RANGE[1])) {
      warnings.push(`loudness ${lufs.toFixed(1)} LUFS is outside ${LUFS_RANGE[0]} to ${LUFS_RANGE[1]}`);
    }
    renameSync(partial, output);
    return { seconds: timeline.seconds, frames: timeline.frames, lufs, warnings, cameraInGame: inGame };
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(partial, { force: true });
  }
}
