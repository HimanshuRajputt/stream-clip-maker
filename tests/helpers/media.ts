/** Shared by the tests that make and read real video. */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { probe } from "../../skills/make-clips/scripts/lib/probe.ts";
import { capture } from "../../skills/make-clips/scripts/lib/proc.ts";
import { findTool, needTool } from "../../skills/make-clips/scripts/lib/tools.ts";
import type { Rect } from "../../skills/make-clips/scripts/lib/layout.ts";
import { describeSource, saveStream, type Stream } from "../../skills/make-clips/scripts/lib/workspace.ts";

/** Without ffmpeg these tests are skipped on a streamer's computer. On CI they run and fail. */
export const noMedia =
  !process.env.CI && !(findTool("ffmpeg") && findTool("ffprobe")) ? "ffmpeg is not installed here" : false;

/** Runs ffmpeg and gives back what it wrote to stdout. */
export async function ffmpeg(args: string[], cwd?: string): Promise<Buffer> {
  const { stdout } = await capture(needTool("ffmpeg"), ["-v", "error", "-nostdin", "-y", ...args], { cwd });
  return stdout;
}

export async function ffprobe(args: string[]): Promise<any> {
  const { stdout } = await capture(needTool("ffprobe"), ["-v", "error", "-of", "json", ...args]);
  return JSON.parse(stdout.toString("utf8"));
}

/** A temporary folder with a space in its name. */
export const tempFolder = (name: string) => mkdtempSync(join(tmpdir(), `${name} test `));
export const removeFolder = (folder: string) => rmSync(folder, { recursive: true, force: true });

/** Writes stream.json for a test video, as `get` and `ruler` would. */
export async function addStream(root: string, name: string, source: string, camera: Rect | null): Promise<Stream> {
  const { stream } = describeSource(name, source, await probe(needTool("ffprobe"), source));
  const full = { ...stream, camera };
  saveStream(root, full);
  return full;
}

/** Frame `n` of a video as grey bytes. */
export const greyFrame = (file: string, n = 0) =>
  ffmpeg(["-i", file, "-vf", `select=eq(n\\,${n})`, "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "gray", "-"]);

/** One pixel of frame `n` as [red, green, blue]. */
export async function colourAt(file: string, x: number, y: number, n = 0): Promise<number[]> {
  const pixel = await ffmpeg([
    ...["-i", file, "-vf", `select=eq(n\\,${n}),format=rgb24,crop=1:1:${x}:${y}`],
    ...["-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
  ]);
  return [...pixel];
}
