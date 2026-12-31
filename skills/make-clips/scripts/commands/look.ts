/** `look <stream> <id> [fps] [--show-camera]`: a grid of frames of a finished clip with its times. */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { loadConfig } from "../lib/config.ts";
import { TOP_H, type Rect } from "../lib/layout.ts";
import { capture } from "../lib/proc.ts";
import { writeSheets } from "../lib/sheet.ts";
import { needTool } from "../lib/tools.ts";
import {
  cameraOf,
  checkEditId,
  dropPictures,
  markUncovered,
  openWorkspace,
  readStream,
  streamPaths,
} from "../lib/workspace.ts";
import { fileStamp, readRecord } from "./make.ts";

const USAGE = "Usage: look <stream> <id> [fps] [--show-camera]";

/**
 * The part of the clip to black out so that the face camera is not seen. Refuses when the clip may
 * show the face somewhere else.
 */
function coverFor(cache: string, id: string, clip: string, camera: Rect | null): Rect | undefined {
  const record = readRecord(cache, id);
  const known = record !== null && record.output === fileStamp(clip);
  const again = `Run make again, or add --show-camera if Claude may see your face.`;
  if (!known) {
    if (!camera) return undefined;
    throw new Error(`I do not know where the face camera is in this clip. ${again}`);
  }
  if (JSON.stringify(record.camera) !== JSON.stringify(camera)) {
    throw new Error(`The camera box has changed since this clip was made. ${again}`);
  }
  if (record.result.cameraInGame) {
    throw new Error(
      "This clip shows your face camera inside the game picture, where I cannot cover it. " +
        "Change gameX in the edit and run make, or add --show-camera if Claude may see your face.",
    );
  }
  const height = TOP_H[record.mode];
  return height ? [0, 0, 1080, height] : undefined;
}

export async function main(given: string[]): Promise<void> {
  const { root, args } = openWorkspace(given);
  const show = args.includes("--show-camera");
  const [name, id, rate, ...rest] = args.filter((a) => a !== "--show-camera");
  const fps = Number(rate ?? 2);
  if (!name || !id || rest.length || !(fps > 0 && fps <= 60)) throw new Error(USAGE);
  checkEditId(id);
  const stream = readStream(root, name);
  if (!stream) throw new Error(`There is no stream "${name}" in ${root}.`);
  const camera = cameraOf(stream);
  const paths = streamPaths(root, name);
  const clip = join(paths.out, `${id}.mp4`);
  if (!existsSync(clip)) throw new Error(`No clip ${clip}; run make first`);
  const open = show || !loadConfig(root).coverCamera;
  if (camera && open) markUncovered(paths.look);
  else if (camera) dropPictures(paths.dir, true);
  const box = open ? undefined : coverFor(paths.cache, id, clip, camera);

  const { stdout } = await capture(needTool("ffprobe"), [
    ...["-v", "error", "-select_streams", "v", "-show_entries", "stream=duration", "-of", "csv=p=0", "-i", clip],
  ]);
  const files = await writeSheets({
    input: ["-i", clip],
    seconds: Number(stdout.toString("utf8")),
    fps,
    offset: 0,
    cellWidth: 250,
    columns: 6,
    rows: 4,
    output: join(paths.look, id),
    cover: box && { box, w: 1080, h: 1920 },
  });
  console.log(files.join("\n"));
}
