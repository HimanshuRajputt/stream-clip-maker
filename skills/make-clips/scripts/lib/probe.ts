/** What ffprobe says about a video file. */
import { resolve } from "node:path";
import { capture } from "./proc.ts";

export interface VideoInfo {
  codec: string;
  /** Size as stored in the file, before any rotation. 0 if unknown. */
  width: number;
  height: number;
  /** Average frames per second, or the base rate if there is no average. 0 if unknown. */
  fps: number;
  avgFps: number;
  rFps: number;
  /** Degrees the picture is turned when played: 0 to 359. */
  rotation: number;
  colorTransfer: string | null;
}

export interface AudioTrack {
  /** Stream index in the file, for `-map 0:<index>`. */
  index: number;
  codec: string;
  channels: number;
  title: string | null;
}

export interface ProbeResult {
  durationS: number;
  /** The kind of file, as ffprobe names it, such as "matroska,webm". */
  format: string;
  video: VideoInfo | null;
  /** In file order: the first is track 1. */
  audio: AudioTrack[];
}

type Obj = Record<string, unknown>;

const object = (value: unknown): Obj => (typeof value === "object" && value !== null ? (value as Obj) : {});
const count = (value: unknown): number => {
  const n = Number(value ?? 0);
  return Number.isFinite(n) && n > 0 ? n : 0;
};
const words = (value: unknown): string | null => (typeof value === "string" && value ? value : null);

function frameRate(value: unknown): number {
  const [top, bottom] = String(value ?? "").split("/").map(Number);
  return top && bottom ? top / bottom : 0;
}

function rotationOf(video: Obj): number {
  const side = Array.isArray(video.side_data_list) ? video.side_data_list.map(object) : [];
  const value = Number(side.find((s) => s.rotation !== undefined)?.rotation ?? object(video.tags).rotate ?? 0);
  return Number.isFinite(value) ? ((Math.round(value) % 360) + 360) % 360 : 0;
}

/** Reads the JSON of `ffprobe -show_format -show_streams`. */
export function parseProbe(data: unknown, file: string): ProbeResult {
  const root = object(data);
  const durationS = count(object(root.format).duration);
  if (!durationS) throw new Error(`No duration in ${file}. The recording may be damaged.`);
  const streams = Array.isArray(root.streams) ? root.streams.map(object) : [];

  // Cover art is stored as a video stream, too.
  const video = streams.find((s) => s.codec_type === "video" && !object(s.disposition).attached_pic);
  return {
    durationS,
    format: words(object(root.format).format_name) ?? "unknown",
    video: video
      ? {
          codec: words(video.codec_name) ?? "unknown",
          width: count(video.width),
          height: count(video.height),
          fps: frameRate(video.avg_frame_rate) || frameRate(video.r_frame_rate),
          avgFps: frameRate(video.avg_frame_rate),
          rFps: frameRate(video.r_frame_rate),
          rotation: rotationOf(video),
          colorTransfer: words(video.color_transfer),
        }
      : null,
    audio: streams
      .filter((s) => s.codec_type === "audio")
      .map((s) => ({
        index: count(s.index),
        codec: words(s.codec_name) ?? "unknown",
        channels: count(s.channels),
        title: words(object(s.tags).title),
      })),
  };
}

/** True only for a steady 60 frames a second. Every other rate takes the slower, careful path. */
export const isConstant60 = (video: Pick<VideoInfo, "avgFps" | "rFps">): boolean =>
  Math.abs(video.avgFps - 60) <= 0.05 && Math.abs(video.rFps - 60) <= 0.05;

export async function probe(ffprobe: string, file: string, signal?: AbortSignal): Promise<ProbeResult> {
  // An absolute path cannot be read as an option or as a protocol.
  const path = resolve(file);
  const { stdout } = await capture(
    ffprobe,
    ["-v", "error", "-of", "json", "-show_format", "-show_streams", "-i", path],
    { signal },
  );
  return parseProbe(JSON.parse(stdout.toString("utf8")), path);
}
