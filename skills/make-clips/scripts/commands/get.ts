/** `get <file or link> --name <name>`: adds a stream from your own recording or YouTube link. */
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { CONFIG_FILE, loadConfig } from "../lib/config.ts";
import { writeFileAtomic } from "../lib/files.ts";
import { freeBytes } from "../lib/models.ts";
import { probe, type ProbeResult } from "../lib/probe.ts";
import { run } from "../lib/proc.ts";
import { findTool, needTool } from "../lib/tools.ts";
import {
  checkName,
  DEMO_TITLE,
  describeSource,
  listStreams,
  openWorkspace,
  readStream,
  saveStream,
  streamPaths,
  type Stream,
} from "../lib/workspace.ts";
import {
  cleanText,
  downloadArgs,
  expectedBytes,
  explainFailure,
  readLink,
  spaceNeeded,
  stateProblem,
  videoIdOf,
  watchUrl,
  type YtTools,
} from "../lib/youtube.ts";

const USAGE = "Usage: get <video file or YouTube link> --name <name> [--clip-track N] [--voice-track N] [--download]";
/** A download may be this much shorter than YouTube says: 10 s, or 1% of a long stream. */
const SHORT_S = 10;
const SHORT_PART = 0.01;
const REPORT_MS = 30_000;

interface Options {
  input: string;
  name: string;
  clipTrack?: number;
  voiceTrack?: number;
  download: boolean;
}

function options(args: string[]): Options {
  let parsed;
  try {
    parsed = parseArgs({
      args,
      options: {
        name: { type: "string" },
        "clip-track": { type: "string" },
        "voice-track": { type: "string" },
        download: { type: "boolean" },
      },
      allowPositionals: true,
    });
  } catch (error) {
    throw new Error(`${(error as Error).message}\n${USAGE}`);
  }
  const [input, ...more] = parsed.positionals;
  const { name } = parsed.values;
  if (!input || more.length) throw new Error(`Give one video file or one link, in quotes.\n${USAGE}`);
  if (name === undefined) throw new Error(`Give the stream a short name with --name, such as --name friday.\n${USAGE}`);
  const track = (option: "clip-track" | "voice-track") => {
    const text = parsed.values[option];
    if (text === undefined) return undefined;
    const value = Number(text);
    if (!Number.isInteger(value) || value < 1) throw new Error(`--${option} must be 1, 2, 3 and so on.\n${USAGE}`);
    return value;
  };
  return {
    input,
    name: checkName(name),
    clipTrack: track("clip-track"),
    voiceTrack: track("voice-track"),
    download: parsed.values.download === true,
  };
}

const same = (a: string, b: string) => {
  const real = (path: string) => (existsSync(path) ? realpathSync.native(path) : resolve(path));
  return real(a) === real(b);
};

const taken = (name: string, what: string) =>
  new Error(`The name "${name}" is already used for ${what}. Use another --name.`);

const length = (seconds: number) => {
  const s = Math.round(seconds);
  return `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
};

const gb = (bytes: number) => (bytes < 1e8 ? `${Math.round(bytes / 1e6)} MB` : `${(bytes / 1e9).toFixed(1)} GB`);

/** Another stream of the same size, with a camera box. The demo's made-up box is never offered. */
function cameraFromAnother(root: string, stream: Stream): { from: string; camera: NonNullable<Stream["camera"]> } | null {
  for (const other of listStreams(root)) {
    if (other === stream.name) continue;
    try {
      const found = readStream(root, other);
      if (found?.camera && found.title !== DEMO_TITLE && found.w === stream.w && found.h === stream.h) {
        return { from: other, camera: found.camera };
      }
    } catch {
      // A damaged stream.json is no help, and not this command's problem.
    }
  }
  return null;
}

/** Writes stream.json for a video file and says what was found. */
function addStream(root: string, source: string, found: ProbeResult, given: Options): void {
  const { name, clipTrack, voiceTrack } = given;
  const existing = readStream(root, name);
  if (existing && !same(existing.source, source)) throw taken(name, `another video: ${existing.source}`);

  const { stream, warnings } = describeSource(name, source, found);
  const tracks = stream.audioTracks.length;
  // What was chosen before stays, as long as the video still has that track.
  const kept = (track: number | undefined, otherwise: number) => (track && track <= tracks ? track : otherwise);
  stream.audio = {
    clip: clipTrack ?? kept(existing?.audio.clip, stream.audio.clip),
    voice: voiceTrack ?? kept(existing?.audio.voice, stream.audio.voice),
  };
  for (const [option, track] of [["--clip-track", clipTrack], ["--voice-track", voiceTrack]] as const) {
    if (track !== undefined && track > tracks) {
      throw new Error(`${option} ${track}: this video has ${tracks} sound track${tracks === 1 ? "" : "s"}.`);
    }
  }
  if (existing?.title) stream.title = existing.title;

  const changed = existing?.bytes !== undefined && existing.bytes !== stream.bytes;
  const sameSize = existing?.w === stream.w && existing?.h === stream.h;
  if (existing?.camera !== undefined && sameSize && !changed) stream.camera = existing.camera;
  // A box from before or from another stream is only offered: saved unchecked, the face could show.
  let offer: string | undefined;
  let box: Stream["camera"];
  if (stream.camera === undefined) {
    const other = cameraFromAnother(root, stream);
    if (existing?.camera && sameSize) [offer, box] = ["Before, this stream had", existing.camera];
    else if (other) [offer, box] = [`Your other stream "${other.from}" has`, other.camera];
  }
  saveStream(root, stream);

  console.log(`Added "${name}": ${stream.w}x${stream.h}, ${Math.round(stream.fps * 100) / 100} fps, ${length(stream.durationS)} long.`);
  console.log(`Video: ${stream.source}`);
  if (!tracks) console.log("It has no sound, so clips will be silent and there is no transcript.");
  else {
    console.log("Sound tracks:");
    for (const [i, track] of stream.audioTracks.entries()) {
      const title = track.title ? `, "${cleanText(track.title)}"` : "";
      console.log(`  ${i + 1}: ${track.channels} channel${track.channels === 1 ? "" : "s"}${title}`);
    }
    if (tracks === 1) console.log("Clips and words both use this one track.");
    else {
      console.log(`In clips you hear track ${stream.audio.clip}. The words are taken from track ${stream.audio.voice}.`);
      console.log(`To change that, run get again with --clip-track N and --voice-track N.`);
    }
  }
  for (const warning of warnings) console.log(`Warning: ${warning}.`);
  if (changed) console.log("The video has changed since it was added, so check the face camera again.");
  if (box) {
    console.log(`${offer} the box ${box.join(",")}. If the camera is in the same place, run: ruler ${name} --set ${box.join(",")}`);
  }
  console.log(stream.camera === undefined ? `Next: ruler ${name}   (to mark your face camera)` : `Next: listen ${name}`);
}

async function addFile(root: string, given: Options): Promise<void> {
  const source = resolve(given.input);
  if (!statSync(source).isFile()) throw new Error(`${source} is a folder. Give the video file itself.`);
  if (given.download) console.log("--download is only for links. Your file stays where it is.");
  const ffprobe = needTool("ffprobe");
  let found: ProbeResult;
  try {
    found = await probe(ffprobe, source);
  } catch (error) {
    throw new Error(`I could not read ${source} as a video. Use the recording itself.\n${(error as Error).message}`);
  }
  addStream(root, source, found, given);
}

const folderBytes = (dir: string): number =>
  existsSync(dir)
    ? readdirSync(dir, { withFileTypes: true }).reduce(
        (sum, entry) => sum + (entry.isFile() ? (statSync(join(dir, entry.name), { throwIfNoEntry: false })?.size ?? 0) : 0),
        0,
      )
    : 0;

/** The video id that a stream folder was started for. */
function linkOf(file: string): string | null {
  try {
    return (JSON.parse(readFileSync(file, "utf8")) as { videoId?: string }).videoId ?? null;
  } catch {
    return null;
  }
}

async function fetchVideo(tools: YtTools, id: string, parts: string): Promise<void> {
  const lines: string[] = [];
  const timer = setInterval(() => console.log(`  ${gb(folderBytes(parts))} so far`), REPORT_MS);
  try {
    await run(tools.ytDlp, downloadArgs(tools, id), { cwd: parts, onStderrLine: (line) => lines.push(line) });
  } catch (error) {
    const said = lines.filter((line) => line.startsWith("ERROR:")).slice(-3).map(cleanText);
    lines.push(...(error as Error).message.split("\n"));
    throw new Error([explainFailure(lines).message, ...said].join("\n"), { cause: error });
  } finally {
    clearInterval(timer);
  }
}

async function addLink(root: string, id: string, given: Options): Promise<void> {
  const { name, download } = given;
  const paths = streamPaths(root, name);
  const mark = join(paths.dir, "link.json");
  const existing = readStream(root, name);
  const previous = linkOf(mark);
  if (existing && !same(existing.source, paths.download)) throw taken(name, `another video: ${existing.source}`);
  if (previous && previous !== id) throw taken(name, "another link");

  const ffprobe = needTool("ffprobe");
  if (previous === id && existsSync(paths.download)) {
    console.log("This video is downloaded already.");
    addStream(root, paths.download, await probe(ffprobe, paths.download), given);
    return;
  }

  const tools: YtTools = { ytDlp: needTool("yt-dlp"), ffmpeg: needTool("ffmpeg"), deno: findTool("deno") };
  console.log("Asking YouTube about the video...");
  const info = await readLink(tools, id);
  const problem = stateProblem(info);
  if (problem) throw new Error(problem);

  const need = spaceNeeded(info, folderBytes(paths.parts));
  const free = freeBytes(root);
  console.log(`Title:   ${info.title}`);
  console.log(`Channel: ${info.channel}`);
  console.log(`Length:  ${length(info.durationS)}`);
  console.log(`Size:    ${info.bytes === null ? `about ${gb(expectedBytes(info))} (a guess)` : gb(info.bytes)}`);
  console.log(`Needs:   ${gb(need)} free while it downloads. You have ${gb(free)}.`);
  console.log("Only use videos of your own stream.");

  const again = `get '${watchUrl(id)}' --name ${name} --download`;
  if (!download) {
    console.log(`Nothing was downloaded. To download it, run: ${again}`);
    return;
  }
  if (free < need) throw new Error(`Not enough room. Free some space, then run: ${again}`);

  mkdirSync(paths.parts, { recursive: true });
  writeFileAtomic(mark, JSON.stringify({ videoId: id }));
  if (!existsSync(paths.download)) {
    console.log("Downloading. If it stops, run the same command again and it goes on where it was.");
    await fetchVideo(tools, id, paths.parts);
    const video = join(paths.parts, "video.mkv");
    if (!existsSync(video)) throw new Error(`yt-dlp finished without a video. Run again: ${again}`);
    let whole = false;
    try {
      const found = await probe(ffprobe, video);
      const missing = info.durationS - found.durationS;
      whole = !!found.video && found.audio.length > 0 && missing <= Math.max(SHORT_S, info.durationS * SHORT_PART);
    } catch {
      // A file that cannot be read is not whole.
    }
    if (!whole) {
      rmSync(paths.parts, { recursive: true, force: true });
      throw new Error(`The download was not complete, so I removed it. Run again: ${again}`);
    }
    renameSync(video, paths.download);
  }
  rmSync(paths.parts, { recursive: true, force: true });
  addStream(root, paths.download, await probe(ffprobe, paths.download), given);
}

export async function main(argv: string[]): Promise<void> {
  const { root, args } = openWorkspace(argv);
  const given = options(args);
  // Fails early on a broken settings file.
  loadConfig(root);

  const id = videoIdOf(given.input);
  if (existsSync(resolve(given.input))) await addFile(root, given);
  else if (id) await addLink(root, id, given);
  else if (/^https?:|youtu\.?be/i.test(given.input)) {
    throw new Error("Only a link to one YouTube video works, such as https://youtu.be/... Or give a video file.");
  } else {
    throw new Error(`I cannot find the file ${resolve(given.input)}. Check the path and put it in quotes.`);
  }

  const settings = join(root, CONFIG_FILE);
  if (!existsSync(settings) && listStreams(root).length) {
    const { coverCamera, keepClear, language, model } = loadConfig(root);
    writeFileAtomic(settings, `${JSON.stringify({ coverCamera, keepClear, language, model }, null, 2)}\n`);
    console.log(`Settings are in ${CONFIG_FILE}. You can leave them as they are.`);
  }
}
