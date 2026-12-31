/** `doctor`: checks what is installed, with a real one-second render. */
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { encoderArgs, encoderName, pickEncoder } from "../lib/encoder.ts";
import { FONT } from "../lib/files.ts";
import { freeBytes, MODELS, modelsDir, modelState } from "../lib/models.ts";
import { capture } from "../lib/proc.ts";
import { findTool, installLine, toolProblem, type ToolName } from "../lib/tools.ts";

const MIN_FREE_GB = 15;

const SUBTITLES = `[Script Info]
ScriptType: v4.00+
PlayResX: 1080
PlayResY: 1920

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, Alignment
Style: Default,Anton,80,&H00FFFFFF,5

[Events]
Format: Layer, Start, End, Style, Text
Dialogue: 0,0:00:00.00,0:00:01.00,Default,ok
`;

const PICTURE = ["-f", "lavfi", "-i", "color=c=gray:s=1080x1920:r=60:d=1"];
const SOUND = ["-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=1"];
const SHIFT =
  "perspective=x0=0:y0=0:x1=W:y1=0:x2=0:y2=H:x3=W:y3=H:sense=source:interpolation=cubic:eval=frame";
const TEXT = "drawtext=fontfile=font.ttf:text=ok:fontsize=64:x=40:y=40";
const HOLD = "tpad=stop_mode=clone:stop_duration=1,trim=end_frame=60,setpts=N/60/TB";
const BURN = "ass=test.ass:fontsdir=.";
const LIMITER = "alimiter=limit=0.8:level=false:latency=1";
const LOUDNESS = "loudnorm=I=-14:TP=-1.5";

/** Each part on its own, to name the first one this ffmpeg cannot do. */
const PARTS: [string, string[]][] = [
  ["-fps_mode passthrough (it needs ffmpeg 5.1 or newer)", [...PICTURE, "-fps_mode", "passthrough"]],
  ["the perspective filter with eval=frame", [...PICTURE, "-vf", SHIFT]],
  ["the tpad filter", [...PICTURE, "-vf", HOLD]],
  ["the drawtext filter", [...PICTURE, "-vf", TEXT]],
  ["the ass filter (libass)", [...PICTURE, "-vf", BURN]],
  ["alimiter with latency=1 (it needs ffmpeg 5.1 or newer)", [...SOUND, "-af", LIMITER]],
  ["the loudnorm filter", [...SOUND, "-af", LOUDNESS]],
  ["the AAC sound encoder", [...SOUND, "-c:a", "aac"]],
];

/** A 1 s clip made the way real clips are. Throws with the name of the first part that fails. */
export async function renderTest(ffmpeg: string, encoder: string[]): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), "clipmaker-doctor-"));
  const quiet = ["-hide_banner", "-nostdin", "-v", "error", "-y"];
  try {
    copyFileSync(FONT, join(dir, "font.ttf"));
    writeFileSync(join(dir, "test.ass"), SUBTITLES);
    try {
      await capture(
        ffmpeg,
        [
          ...quiet,
          ...PICTURE,
          ...SOUND,
          "-filter_complex",
          `[0:v]${SHIFT},${TEXT},${HOLD},format=yuv420p,${BURN}[v];[1:a]${LOUDNESS},${LIMITER},aresample=48000[a]`,
          ...["-map", "[v]", "-map", "[a]", ...encoder, "-c:a", "aac", "-b:a", "192k", "-t", "1", "test.mp4"],
        ],
        { cwd: dir },
      );
    } catch (error) {
      for (const [name, args] of PARTS) {
        try {
          await capture(ffmpeg, [...quiet, ...args, "-t", "0.2", "-f", "null", "-"], { cwd: dir });
        } catch (failure) {
          throw new Error(`this ffmpeg cannot use ${name}\n${(failure as Error).message}`);
        }
      }
      throw error;
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const line = (status: "ok" | "MISSING" | "optional" | "warning", text: string) =>
  console.log(`${status.padEnd(10)}${text}`);

/** The first lines of an error, indented under a result line. */
const reason = (error: unknown) =>
  console.log(
    (error as Error).message
      .split("\n")
      .slice(0, 4)
      .map((text) => `          ${text}`)
      .join("\n"),
  );

export async function main(args: string[]): Promise<void> {
  let folder: string;
  try {
    const { values } = parseArgs({ args, options: { folder: { type: "string" } } });
    folder = resolve(values.folder ?? process.cwd());
  } catch (error) {
    throw new Error(`${(error as Error).message}\nUsage: doctor`);
  }

  const todo = new Set<string>();
  line("ok", `Node ${process.versions.node}`);

  const missing = (name: ToolName) => {
    const why = toolProblem(name);
    line("MISSING", `${name}${why ? ` (${why})` : ""}`);
    todo.add(installLine(name));
  };
  const ffmpeg = findTool("ffmpeg");
  if (ffmpeg) {
    const { stdout } = await capture(ffmpeg, ["-version"]);
    const version = /version (\S+)/.exec(stdout.toString())?.[1] ?? "";
    line("ok", `ffmpeg ${version}, can draw text (${ffmpeg})`);
  } else missing("ffmpeg");
  const ffprobe = findTool("ffprobe");
  if (ffprobe) line("ok", `ffprobe (${ffprobe})`);
  else missing("ffprobe");

  if (ffmpeg) {
    let encoder: string[] | null = null;
    let noEncoder: unknown;
    try {
      encoder = await pickEncoder(ffmpeg);
    } catch (error) {
      noEncoder = error;
    }
    try {
      await renderTest(ffmpeg, encoder ?? encoderArgs("libx264"));
      if (!encoder) throw noEncoder;
      line("ok", `test render of 1 s at 1080x1920, encoder ${encoderName(encoder)}`);
    } catch (error) {
      line("MISSING", "the test render failed:");
      reason(error);
      todo.add(`Install a newer, full ffmpeg (5.1 or newer): ${installLine("ffmpeg")}`);
    }
  }

  const free = freeBytes(folder) / 1e9;
  if (free < MIN_FREE_GB) {
    line("warning", `only ${free.toFixed(1)} GB free here. Keep at least ${MIN_FREE_GB} GB free for streams and clips.`);
  } else line("ok", `${Math.floor(free)} GB free here`);

  console.log("\nExtras. Clips can be made without them.");
  const extras: [ToolName, string][] = [
    ["whisper-cli", "for a transcript"],
    ["whisper-vad-speech-segments", "for a transcript"],
    ["yt-dlp", "for YouTube links"],
    ["deno", "helps yt-dlp; without it Node is used"],
  ];
  for (const [name, use] of extras) {
    const found = findTool(name);
    if (found) line("ok", `${name}, ${use} (${found})`);
    else {
      const why = toolProblem(name);
      line("optional", `${name} is not installed${why ? ` (${why})` : ""}, ${use}. To get it: ${installLine(name)}`);
    }
  }
  const dir = modelsDir();
  for (const model of Object.values(MODELS)) {
    const state = modelState(model, dir);
    const what = model.key === "vad" ? "speech finder" : `${model.key} speech model`;
    const get =
      model.key === "vad"
        ? "setup --download (it also gets the speech model, 574 MB or 874 MB, if that is not there)"
        : `setup --model ${model.key} --download`;
    if (state === "ok") line("ok", `${what} (checked by size only)`);
    else if (state === "missing") line("optional", `${what} is not downloaded. To get it: ${get}`);
    else line("optional", `${what} has the wrong size. To get it again: ${get}`);
  }

  console.log("");
  if (!todo.size) {
    console.log("You can make clips now.");
    return;
  }
  console.log("Not ready yet. Do this, then run doctor again:");
  for (const step of todo) console.log(`  ${step}`);
  process.exitCode = 1;
}
