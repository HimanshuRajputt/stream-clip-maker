/** `make <stream> [id ...]`: streams/<stream>/edits/<id>.json to streams/<stream>/out/<id>.mp4. */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { CONFIG_FILE, loadConfig } from "../lib/config.ts";
import { parseEdit, type CamMode } from "../lib/edit.ts";
import { encoderName, pickEncoder } from "../lib/encoder.ts";
import { FONT, LIB_DIR, writeFileAtomic } from "../lib/files.ts";
import type { Rect } from "../lib/layout.ts";
import { renderEdit, type Rendered } from "../lib/render.ts";
import { needTool } from "../lib/tools.ts";
import { loadWords } from "../lib/words.ts";
import { cameraOf, checkEditId, loadStream, openWorkspace, streamPaths } from "../lib/workspace.ts";

const USAGE = "Usage: make <stream> [id ...]";

/** What is kept about a finished clip. */
export interface ClipRecord {
  /** Everything the clip was made from. */
  key: string;
  /** Size and time of the finished file. */
  output: string;
  /** Layout of the clip and the camera box it was made with; `look` needs both. */
  mode: CamMode;
  camera: Rect | null;
  result: Rendered;
}

export interface Made extends Rendered {
  output: string;
  cached: boolean;
}

export const fileStamp = (file: string) => {
  const { size, mtimeMs } = statSync(file);
  return `${size}:${mtimeMs}`;
};

export const recordFile = (cache: string, id: string) => join(cache, `${id}.json`);

export function readRecord(cache: string, id: string): ClipRecord | null {
  try {
    return JSON.parse(readFileSync(recordFile(cache, id), "utf8")) as ClipRecord;
  } catch {
    return null;
  }
}

const contentOf = (file: string) => (existsSync(file) ? readFileSync(file) : "");

/** Renders one edit, or takes the finished clip if nothing it is made from has changed. */
export async function make(root: string, name: string, id: string, encoder?: string[]): Promise<Made> {
  checkEditId(id);
  const stream = loadStream(root, name);
  const camera = cameraOf(stream);
  const config = loadConfig(root);
  const paths = streamPaths(root, name);
  const file = join(paths.edits, `${id}.json`);
  if (!existsSync(file)) throw new Error(`No edit file ${file}`);
  const output = join(paths.out, `${id}.mp4`);
  const video = encoder ?? (await pickEncoder(needTool("ffmpeg")));

  const content = readFileSync(file, "utf8");
  const code = readdirSync(LIB_DIR)
    .filter((f) => f.endsWith(".ts"))
    .sort()
    .map((f) => readFileSync(join(LIB_DIR, f)));
  const hash = createHash("sha256");
  const parts = [
    content,
    ...code,
    readFileSync(FONT),
    contentOf(paths.words),
    contentOf(join(root, CONFIG_FILE)),
    readFileSync(paths.json),
    stream.source,
    fileStamp(stream.source),
    video.join(" "),
  ];
  for (const part of parts) hash.update(part).update("\0");
  const key = hash.digest("hex");
  const saved = readRecord(paths.cache, id);
  if (saved?.key === key && existsSync(output) && saved.output === fileStamp(output)) {
    return { ...saved.result, output, cached: true };
  }

  let data: unknown;
  try {
    data = JSON.parse(content.replace(/^\uFEFF/, ""));
  } catch (error) {
    throw new Error(`${file} is not valid JSON: ${(error as Error).message}`);
  }
  const edit = parseEdit(data, { id, durationS: stream.durationS, w: stream.w, h: stream.h, hasCamera: camera !== null });
  const result = await renderEdit({
    edit,
    source: stream.source,
    words: loadWords(paths.words),
    output,
    stream,
    keepClear: config.keepClear,
    encoder: video,
  });
  mkdirSync(paths.cache, { recursive: true });
  const record: ClipRecord = { key, output: fileStamp(output), mode: edit.cam.mode, camera, result };
  writeFileAtomic(recordFile(paths.cache, id), JSON.stringify(record, null, 2));
  return { ...result, output, cached: false };
}

/** The lines that tell what came out. */
export function report(id: string, clip: Made, took: number): string {
  const time = clip.cached ? "unchanged, kept" : `rendered in ${(took / 1000).toFixed(1)} s`;
  const loud = clip.lufs === null ? "silent" : `${clip.lufs.toFixed(1)} LUFS`;
  const notes = clip.warnings.map((w) => `\n  warning: ${w}`).join("");
  return `${id}: ${clip.seconds.toFixed(2)} s, ${loud}, ${time}\n  ${clip.output}${notes}`;
}

export async function main(given: string[]): Promise<void> {
  const { root, args } = openWorkspace(given);
  const [name, ...wanted] = args;
  if (!name || args.some((a) => a.startsWith("-"))) throw new Error(USAGE);
  // What is wrong with the stream is said once, not once for every clip.
  cameraOf(loadStream(root, name));
  const { coverCamera } = loadConfig(root);

  const edits = streamPaths(root, name).edits;
  const ids = wanted.length
    ? wanted
    : existsSync(edits)
      ? readdirSync(edits).filter((f) => f.endsWith(".json") && !f.startsWith(".")).map((f) => f.slice(0, -5)).sort()
      : [];
  if (!ids.length) throw new Error(`No edit files in ${edits}`);
  if (!coverCamera) {
    console.log(`Note: ${CONFIG_FILE} sets coverCamera to false, so your face camera is shown in pictures that Claude reads.`);
  }

  const encoder = await pickEncoder(needTool("ffmpeg"));
  // Two renders at once at most, and only one when the processor does the encoding.
  const workers = encoderName(encoder) === "h264_videotoolbox" ? 2 : 1;
  const queue = [...new Set(ids)];
  await Promise.all(
    Array.from({ length: workers }, async () => {
      for (let id = queue.shift(); id !== undefined; id = queue.shift()) {
        const started = Date.now();
        try {
          const clip = await make(root, name, id, encoder);
          console.log(report(id, clip, Date.now() - started));
        } catch (error) {
          process.exitCode = 1;
          console.error(`${id}: FAILED\n  ${(error as Error).message}`);
        }
      }
    }),
  );
}
