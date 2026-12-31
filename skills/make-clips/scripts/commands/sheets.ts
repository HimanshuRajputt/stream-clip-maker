/** `sheets <name>`: pictures of the whole stream, the words and a few hints, to find moments. */
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { loadConfig } from "../lib/config.ts";
import { writeFileAtomic } from "../lib/files.ts";
import {
  expectedPictures,
  GRID,
  hintLines,
  keyFramesSuffice,
  keyTimes,
  loadSound,
  makeSheets,
  reactions,
  sheetStep,
  wordLines,
} from "../lib/material.ts";
import { needTool } from "../lib/tools.ts";
import { loadWords } from "../lib/words.ts";
import { cameraOf, dropPictures, loadStream, markUncovered, openWorkspace, streamPaths } from "../lib/workspace.ts";

const USAGE = "Usage: sheets <name> [--from seconds] [--to seconds]";
/** Seconds between two pictures of a chosen part. */
const RANGE_STEP_S = 2;
/** A part that gives more sheets than this costs a lot to read. */
const MAX_RANGE_SHEETS = 25;

function options(args: string[]): { name: string; from?: number; to?: number } {
  let parsed;
  try {
    parsed = parseArgs({ args, options: { from: { type: "string" }, to: { type: "string" } }, allowPositionals: true });
  } catch (error) {
    throw new Error(`${(error as Error).message}\n${USAGE}`);
  }
  const [name, ...more] = parsed.positionals;
  if (!name || more.length) throw new Error(USAGE);
  const seconds = (option: "from" | "to") => {
    const text = parsed.values[option];
    if (text === undefined) return undefined;
    const value = Number(text);
    if (!text.trim() || !Number.isFinite(value) || value < 0) {
      throw new Error(`--${option} must be a number of seconds, such as 90.\n${USAGE}`);
    }
    return value;
  };
  return { name, from: seconds("from"), to: seconds("to") };
}

export async function main(argv: string[]): Promise<void> {
  const { root, args } = openWorkspace(argv);
  const { name, from, to } = options(args);
  const stream = loadStream(root, name);
  const config = loadConfig(root);
  const paths = streamPaths(root, name);
  const camera = cameraOf(stream);
  const cover = config.coverCamera ? camera : null;

  let range: { from: number; to: number } | undefined;
  if (from !== undefined || to !== undefined) {
    range = { from: from ?? 0, to: Math.min(to ?? stream.durationS, stream.durationS) };
    if (!(range.to > range.from)) {
      throw new Error(`--from must be before --to, and the stream is ${stream.durationS.toFixed(0)} s long.`);
    }
  } else if (!existsSync(paths.words)) {
    throw new Error(`The stream was not listened to yet. Run listen ${name} first, then sheets ${name}.`);
  }

  const ffmpeg = needTool("ffmpeg");
  const lengthS = range ? range.to - range.from : stream.durationS;
  const step = range ? RANGE_STEP_S : sheetStep(stream.durationS);
  const keys = range ? [] : await keyTimes(needTool("ffprobe"), stream.source);
  const keyFramesOnly = !range && keyFramesSuffice(keys, stream.durationS, step);
  const pictures = expectedPictures(lengthS, step, stream.fps, keyFramesOnly ? keys : null);
  const count = Math.max(1, Math.ceil(pictures / (GRID.cols * GRID.rows)));
  if (range && count > MAX_RANGE_SHEETS) {
    throw new Error(`This part would give ${count} sheets. Choose a shorter part, at most about 15 minutes.`);
  }
  console.log(`Making about ${count} sheet${count === 1 ? "" : "s"} with ${pictures} pictures...`);
  if (!camera) console.log("This stream has no face camera, so nothing in the pictures is covered.");
  else if (!cover) console.log("coverCamera is false in clipmaker.json, so your face camera is NOT covered.");

  const outDir = range ? join(paths.dir, `sheets-${range.from}-${range.to}`) : paths.sheets;
  if (cover) dropPictures(paths.dir, true);
  else if (camera) markUncovered(outDir);
  const { files, times } = await makeSheets({
    ffmpeg,
    source: stream.source,
    w: stream.w,
    h: stream.h,
    outDir,
    step,
    range,
    keyFramesOnly,
    camera: cover,
    hours: (range?.to ?? stream.durationS) > 3600,
  });
  console.log(`${times.length} pictures on ${files.length} sheet${files.length === 1 ? "" : "s"}:`);
  for (const file of files) console.log(`  ${file}`);
  console.log(`Read each sheet left to right, then top to bottom. ${cover ? "The camera is covered in black." : ""}`.trim());
  if (range) return;

  // Old lists must not stay beside new sheets if making the new lists fails.
  rmSync(paths.wordsText, { force: true });
  rmSync(paths.hints, { force: true });
  const words = loadWords(paths.words);
  const text = words.length ? wordLines(words, stream.durationS) : ["There is no transcript of this stream."];
  writeFileAtomic(paths.wordsText, `${text.join("\n")}\n`);

  const sound = loadSound(paths.words);
  if (camera) console.log("Measuring movement in the face camera (numbers only, no pictures are saved)...");
  const moves = camera ? await reactions(ffmpeg, stream.source, camera, stream.durationS) : null;
  const hints = hintLines({ words, sound, moves, tracks: stream.audioTracks.length, covered: !!cover });
  writeFileAtomic(paths.hints, `${hints.join("\n")}\n`);
  console.log(`  ${paths.wordsText}`);
  console.log(`  ${paths.hints}`);
}
