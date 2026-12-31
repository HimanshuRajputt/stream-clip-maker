/** `peek <stream> <in> <out> [fps] [--show-camera]`: frames and words of a short range of the stream. */
import { join } from "node:path";
import { loadConfig } from "../lib/config.ts";
import { writeFileAtomic } from "../lib/files.ts";
import type { Rect } from "../lib/layout.ts";
import { writeSheets } from "../lib/sheet.ts";
import { loadWords } from "../lib/words.ts";
import { cameraOf, dropPictures, loadStream, markUncovered, openWorkspace, streamPaths } from "../lib/workspace.ts";

const USAGE = "Usage: peek <stream> <in> <out> [fps] [--show-camera]   (stream seconds)";
const MAX_SECONDS = 120;
const MAX_FPS = 10;
/** The cover reaches this far beyond the camera box, in source pixels. */
const GROW = 4;

/** The camera box, a little larger, on even pixels and inside the picture. */
function coverOfCamera([x, y, w, h]: Rect, width: number, height: number): Rect {
  const down = (v: number) => Math.max(0, 2 * Math.floor((v - GROW) / 2));
  const x0 = down(x);
  const y0 = down(y);
  const x1 = Math.min(width, 2 * Math.ceil((x + w + GROW) / 2));
  const y1 = Math.min(height, 2 * Math.ceil((y + h + GROW) / 2));
  return [x0, y0, x1 - x0, y1 - y0];
}

export async function main(given: string[]): Promise<void> {
  const { root, args } = openWorkspace(given);
  const show = args.includes("--show-camera");
  const [name, ...numbers] = args.filter((a) => a !== "--show-camera");
  const [from, to, fps = 2] = numbers.map(Number);
  if (!name || numbers.length < 2 || numbers.length > 3 || !(from! >= 0 && to! > from! && fps > 0)) {
    throw new Error(USAGE);
  }
  if (to! - from! > MAX_SECONDS) throw new Error(`peek shows at most ${MAX_SECONDS} seconds at a time.`);
  if (fps > MAX_FPS) throw new Error(`peek shows at most ${MAX_FPS} frames per second.`);
  const stream = loadStream(root, name);
  const camera = cameraOf(stream);
  if (from! >= stream.durationS) throw new Error(`The stream is only ${stream.durationS.toFixed(2)} s long.`);
  const end = Math.min(to!, stream.durationS);
  const covered = camera !== null && !show && loadConfig(root).coverCamera;

  const paths = streamPaths(root, name);
  if (covered) dropPictures(paths.dir, true);
  else if (camera) markUncovered(paths.peek);
  const base = join(paths.peek, `${from}-${to}`);
  const files = await writeSheets({
    input: ["-ss", String(from), "-t", (end - from!).toFixed(6), "-i", stream.source],
    seconds: end - from!,
    fps,
    offset: from!,
    cellWidth: 480,
    columns: 4,
    rows: 5,
    output: base,
    cover: covered ? { box: coverOfCamera(camera, stream.w, stream.h), w: stream.w, h: stream.h } : undefined,
  });

  const all = loadWords(paths.words);
  const said = all
    .filter((w) => w.t1 > from! && w.t0 < end)
    .map((w) => `${w.t0.toFixed(2)} ${w.t1.toFixed(2)} ${w.speaker}${w.unclear ? " ?" : ""}  ${w.text}`)
    .join("\n");
  const words = said || (all.length ? "no words in this range" : "no transcript");
  writeFileAtomic(`${base}.txt`, `${words}\n`);
  console.log(`${words}\n\n${[...files, `${base}.txt`].join("\n")}`);
}
