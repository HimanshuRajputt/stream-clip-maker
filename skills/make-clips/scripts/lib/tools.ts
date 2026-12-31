/**
 * Finds the programs the skill runs. They are always used by their full path. The only way to point
 * somewhere else is an environment variable: a work folder can never name a program.
 */
import { execFileSync } from "node:child_process";
import { accessSync, constants, statSync } from "node:fs";
import { delimiter, dirname, isAbsolute, join } from "node:path";

export type ToolName = "ffmpeg" | "ffprobe" | "whisper-cli" | "whisper-vad-speech-segments" | "yt-dlp" | "deno";

export const TOOL_ENV: Record<ToolName, string> = {
  ffmpeg: "CLIPMAKER_FFMPEG",
  ffprobe: "CLIPMAKER_FFPROBE",
  "whisper-cli": "CLIPMAKER_WHISPER_CLI",
  "whisper-vad-speech-segments": "CLIPMAKER_WHISPER_VAD",
  "yt-dlp": "CLIPMAKER_YT_DLP",
  deno: "CLIPMAKER_DENO",
};

export interface FindOptions {
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
}

/** ffmpeg-full comes first: the plain Homebrew ffmpeg may not be able to draw text. */
const MAC_DIRS = [
  "/opt/homebrew/opt/ffmpeg-full/bin",
  "/usr/local/opt/ffmpeg-full/bin",
  "/opt/homebrew/bin",
  "/usr/local/bin",
];

/** Why the last search for a tool passed something by. */
const problems = new Map<ToolName, string>();
const drawsText = new Map<string, boolean>();

function isProgram(file: string, platform: NodeJS.Platform): boolean {
  try {
    if (!statSync(file).isFile()) return false;
    if (platform !== "win32") accessSync(file, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/** True if this ffmpeg has both libass and freetype. */
function canDrawText(ffmpeg: string): boolean {
  let known = drawsText.get(ffmpeg);
  if (known === undefined) {
    try {
      const filters = execFileSync(ffmpeg, ["-hide_banner", "-filters"], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
        timeout: 30_000,
        maxBuffer: 8 * 1024 * 1024,
      });
      known = ["ass", "drawtext"].every((name) => new RegExp(`^\\s*\\S+\\s+${name}\\s`, "m").test(filters));
    } catch {
      known = false;
    }
    drawsText.set(ffmpeg, known);
  }
  return known;
}

const usable = (name: ToolName, file: string) => name !== "ffmpeg" || canDrawText(file);
const cannot = (file: string) => `found ${file}, but it cannot draw text`;

/** The full path of a program, or null. `toolProblem` then may say why. */
export function findTool(name: ToolName, options: FindOptions = {}): string | null {
  const { env = process.env, platform = process.platform } = options;
  const windows = platform === "win32";
  problems.delete(name);

  // A given override is the only candidate, so that nothing else is used without a word.
  const variable = TOOL_ENV[name];
  const override = env[variable];
  if (override) {
    if (!isAbsolute(override)) problems.set(name, `${variable} must be a full path, not "${override}"`);
    else if (windows && !/\.exe$/i.test(override)) problems.set(name, `${variable} must point to an .exe file`);
    else if (!isProgram(override, platform)) problems.set(name, `${variable} points to no program: ${override}`);
    else if (!usable(name, override)) problems.set(name, cannot(override));
    else return override;
    return null;
  }

  const file = windows ? `${name}.exe` : name;
  const dirs: string[] = [];
  if (name === "ffprobe") {
    const ffmpeg = findTool("ffmpeg", options);
    if (ffmpeg) dirs.push(dirname(ffmpeg));
  }
  if (platform === "darwin") dirs.push(...MAC_DIRS);
  // Empty and relative entries would mean the current folder.
  dirs.push(...(env.PATH ?? env.Path ?? "").split(delimiter).filter((dir) => isAbsolute(dir)));
  if (windows && env.LOCALAPPDATA) dirs.push(join(env.LOCALAPPDATA, "Microsoft", "WinGet", "Links"));

  let passedBy: string | undefined;
  for (const dir of new Set(dirs)) {
    const candidate = join(dir, file);
    if (!isProgram(candidate, platform)) continue;
    if (usable(name, candidate)) return candidate;
    passedBy ??= cannot(candidate);
  }
  if (passedBy) problems.set(name, passedBy);
  return null;
}

/** Why `findTool` last gave null, if there is more to say than "not installed". */
export const toolProblem = (name: ToolName): string | null => problems.get(name) ?? null;

const REOPEN = ", then close and reopen Claude";

const INSTALL: Record<ToolName, { darwin: string; win32: string; linux: string }> = {
  ffmpeg: {
    darwin: "brew install ffmpeg-full",
    win32: `winget install Gyan.FFmpeg${REOPEN}`,
    linux: "sudo apt install ffmpeg   (Ubuntu 24.04 or newer)",
  },
  ffprobe: {
    darwin: "brew install ffmpeg-full",
    win32: `winget install Gyan.FFmpeg${REOPEN}`,
    linux: "sudo apt install ffmpeg   (Ubuntu 24.04 or newer)",
  },
  "whisper-cli": {
    darwin: "brew install whisper.cpp",
    win32:
      "unzip the Windows zip from https://github.com/ggml-org/whisper.cpp/releases and set " +
      "CLIPMAKER_WHISPER_CLI to the full path of whisper-cli.exe",
    linux: "build whisper.cpp from https://github.com/ggml-org/whisper.cpp and put whisper-cli on your PATH",
  },
  "whisper-vad-speech-segments": {
    darwin: "brew install whisper.cpp",
    win32:
      "unzip the Windows zip from https://github.com/ggml-org/whisper.cpp/releases and set " +
      "CLIPMAKER_WHISPER_VAD to the full path of whisper-vad-speech-segments.exe",
    linux:
      "build whisper.cpp from https://github.com/ggml-org/whisper.cpp and put " +
      "whisper-vad-speech-segments on your PATH",
  },
  "yt-dlp": {
    darwin: "brew install yt-dlp",
    win32: `winget install yt-dlp.yt-dlp${REOPEN}`,
    linux: "download yt-dlp from https://github.com/yt-dlp/yt-dlp/releases and put it on your PATH",
  },
  deno: {
    darwin: "brew install deno",
    win32: `winget install DenoLand.Deno${REOPEN}`,
    linux: "see https://deno.com for how to install Deno",
  },
};

/** What to type or do to install a tool on this system. */
export function installLine(name: ToolName, platform: NodeJS.Platform = process.platform): string {
  return INSTALL[name][platform === "darwin" || platform === "win32" ? platform : "linux"];
}

/** As `findTool`, but throws with the install line when there is none. */
export function needTool(name: ToolName, options: FindOptions = {}): string {
  const found = findTool(name, options);
  if (found) return found;
  const why = toolProblem(name);
  throw new Error(
    `${name} is missing${why ? ` (${why})` : ""}. To install it:\n  ${installLine(name, options.platform)}`,
  );
}
