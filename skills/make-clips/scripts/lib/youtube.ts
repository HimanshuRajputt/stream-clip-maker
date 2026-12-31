/** Your own YouTube links: which video is meant, what yt-dlp says about it, and how to fetch it. */
import { dirname } from "node:path";
import { run } from "./proc.ts";

export type LinkState = "finished" | "live" | "processing" | "upcoming";

export interface LinkInfo {
  videoId: string;
  title: string;
  channel: string;
  /** 0 if YouTube does not say. */
  durationS: number;
  /** Null if YouTube does not say. */
  bytes: number | null;
  state: LinkState;
  video: { width: number; height: number; fps: number } | null;
}

export interface YtTools {
  ytDlp: string;
  ffmpeg: string;
  /** Without Deno, yt-dlp uses the Node that runs this skill. */
  deno: string | null;
}

/** A link that cannot be used. The message is for the user. */
export class LinkError extends Error {}

export const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const CHECK_MS = 60_000;
const TEXT_LIMIT = 200;
const YOUTUBE_HOSTS = ["youtube.com", "www.youtube.com", "m.youtube.com"];
/** When YouTube gives no size. */
const GUESS_BYTES_PER_S = 1e6;
const SPARE_BYTES = 5e9;

/** The id in a link to one YouTube video, or null. Nothing else of the link is ever used. */
export function videoIdOf(text: string): string | null {
  const link = text.trim();
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(link) ? link : `https://${link}`);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const [first, second, ...rest] = url.pathname.split("/").filter(Boolean);
  let id: string | null | undefined;
  if (url.hostname === "youtu.be") {
    if (!second) id = first;
  } else if (url.hostname === "studio.youtube.com") {
    if (first === "video") id = second;
  } else if (YOUTUBE_HOSTS.includes(url.hostname)) {
    if (first === "watch" && !second) id = url.searchParams.get("v");
    else if (["live", "shorts", "embed"].includes(first ?? "") && !rest.length) id = second;
  }
  return id && VIDEO_ID.test(id) ? id : null;
}

/** Text from YouTube is only ever shown: no control characters, and not too long. */
export function cleanText(text: string): string {
  return text
    .replace(/[\p{Cc}\u2028\u2029\u202a-\u202e\u2066-\u2069]+/gu, " ")
    .trim()
    .slice(0, TEXT_LIMIT)
    .replace(/[\ud800-\udbff]$/, "");
}

export const watchUrl = (id: string) => `https://www.youtube.com/watch?v=${id}`;

/**
 * What the check and the download share, so both choose the same formats. No settings file, no
 * plugins, no code from elsewhere and no cookies. `-sr` is YouTube's AI-upscaled picture.
 */
export function sharedArgs(tools: YtTools): string[] {
  return [
    "--ignore-config",
    "--no-plugin-dirs",
    "--no-remote-components",
    "--no-cookies",
    "--no-cache-dir",
    ...["--use-extractors", "youtube"],
    "--no-playlist",
    "--no-live-from-start",
    "--no-wait-for-video",
    "--no-js-runtimes",
    ...["--js-runtimes", tools.deno ? `deno:${tools.deno}` : `node:${process.execPath}`],
    ...["--ffmpeg-location", dirname(tools.ffmpeg)],
    ...["--color", "never"],
    ...["-f", "bv*[format_id!$=-sr]+ba/b"],
    ...["-S", "res:1080,fps,vcodec:h264,proto"],
  ];
}

export function checkArgs(tools: YtTools, id: string): string[] {
  return [
    ...sharedArgs(tools),
    ...["--socket-timeout", "15"],
    ...["--retries", "3"],
    "--ignore-no-formats-error",
    "--dump-single-json",
    "--skip-download",
    "--",
    watchUrl(id),
  ];
}

/** yt-dlp is started in the folder that gets the files, so no path is part of these arguments. */
export function downloadArgs(tools: YtTools, id: string): string[] {
  return [
    ...sharedArgs(tools),
    ...["--merge-output-format", "mkv"],
    ...["--remux-video", "mkv"],
    "--abort-on-unavailable-fragments",
    ...["--socket-timeout", "30"],
    ...["--retries", "15"],
    ...["--fragment-retries", "15"],
    ...["--retry-sleep", "http:exp=1:30"],
    ...["--retry-sleep", "fragment:exp=1:30"],
    "--no-mtime",
    "--no-progress",
    ...["-o", "video.%(ext)s"],
    "--",
    watchUrl(id),
  ];
}

export type FailureKind =
  | "robot"
  | "private"
  | "members"
  | "age"
  | "country"
  | "gone"
  | "disk"
  | "network"
  | "refused"
  | "missing"
  | "old"
  | "other";

const OWN_FILE = "download the video in YouTube Studio and run get with that file";

const MESSAGES: Record<FailureKind, string> = {
  robot: `YouTube asked for a robot check. Wait an hour and try again, or ${OWN_FILE}.`,
  private: `This video is private. Set it to Unlisted, or ${OWN_FILE}.`,
  members: `This video is for members only. To use it, ${OWN_FILE}.`,
  age: `This video has an age limit. To use it, ${OWN_FILE}.`,
  country: `This video is blocked in your country. To use it, ${OWN_FILE}.`,
  gone: "This video is not on YouTube any more, or the link is wrong. Check the link.",
  disk: "The disk is full. Free some space, then run the same command again.",
  network: "The internet connection was lost. What was downloaded is kept. Run the same command again.",
  refused: "YouTube refused the download. Wait an hour, then run the same command again.",
  missing: "yt-dlp or its JavaScript runtime did not start. Run doctor to see what to install.",
  old:
    "yt-dlp is too old for YouTube. Update it (Mac: brew upgrade yt-dlp, Windows: winget upgrade yt-dlp.yt-dlp), " +
    "then run the same command again.",
  other: `YouTube did not give the video. Try again later, or ${OWN_FILE}.`,
};

/** The first kind that matches counts. */
const FAILURES: [FailureKind, RegExp][] = [
  ["robot", /not a bot|captcha/i],
  ["private", /private video|video is private/i],
  ["members", /members-only|join this channel/i],
  ["age", /confirm your age|age-restricted/i],
  ["country", /your country/i],
  // Before "gone": YouTube words its rate limit as "Video unavailable" too.
  ["refused", /rate-limited/i],
  // A busy server or a missing piece of the file does not mean the video is gone.
  ["gone", /^(?!.*(?:service unavailable|temporarily unavailable|fragment|formats)).*(?:removed|unavailable|terminated|no longer available)/i],
  ["disk", /no space left/i],
  ["network", /resolve|timed out|connection|unreachable|bytes read/i],
  ["refused", /HTTP Error (?:403|429)|Forbidden|Too Many Requests/i],
  ["missing", /could not run|no supported javascript runtime/i],
  ["old", /no such option|challenge|signature|format is not available|no video formats|\bSABR\b/i],
];

/** What went wrong, from the lines yt-dlp wrote. Its ERROR lines count before its warnings. */
export function explainFailure(lines: string[]): { kind: FailureKind; message: string } {
  for (const group of [lines.filter((line) => line.startsWith("ERROR:")), lines]) {
    const found = FAILURES.find(([, pattern]) => group.some((line) => pattern.test(line)));
    if (found) return { kind: found[0], message: MESSAGES[found[0]] };
  }
  return { kind: "other", message: MESSAGES.other };
}

/** A format or the whole video, as far as it is read here. */
interface FormatJson {
  vcodec?: unknown;
  width?: unknown;
  height?: unknown;
  fps?: unknown;
  filesize?: unknown;
  filesize_approx?: unknown;
}

interface InfoJson extends FormatJson {
  title?: unknown;
  channel?: unknown;
  uploader?: unknown;
  channel_id?: unknown;
  duration?: unknown;
  live_status?: unknown;
  format_id?: unknown;
  requested_formats?: unknown;
}

const STATES: Record<string, LinkState> = { is_live: "live", is_upcoming: "upcoming", post_live: "processing" };

const text = (value: unknown): string => (typeof value === "string" ? value : "");
const positive = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0);
const isObject = (value: unknown): value is object => typeof value === "object" && value !== null && !Array.isArray(value);

/** What YouTube says about a video now. Nothing is downloaded. Fails with a `LinkError`. */
export async function readLink(tools: YtTools, id: string, options: { timeoutMs?: number } = {}): Promise<LinkInfo> {
  if (!VIDEO_ID.test(id)) throw new LinkError(MESSAGES.gone);
  const stdout: string[] = [];
  const stderr: string[] = [];
  const refuse = (lines: string[]) => {
    const said = [...new Set(lines.filter((line) => line.startsWith("ERROR:")))].slice(-3).map(cleanText);
    return new LinkError([explainFailure(lines).message, ...said].join("\n"));
  };
  const signal = AbortSignal.timeout(options.timeoutMs ?? CHECK_MS);
  try {
    await run(tools.ytDlp, checkArgs(tools, id), {
      signal,
      onStdoutLine: (line) => stdout.push(line),
      onStderrLine: (line) => stderr.push(line),
    });
  } catch (error) {
    if (signal.aborted) throw refuse([...stderr, "ERROR: timed out"]);
    throw refuse([...stderr, ...(error as Error).message.split("\n")]);
  }

  let info: unknown;
  try {
    info = JSON.parse(stdout.findLast((line) => line.startsWith("{")) ?? "");
  } catch {
    throw refuse(stderr);
  }
  if (!isObject(info)) throw refuse(stderr);
  const video = info as InfoJson;

  const state = STATES[text(video.live_status)] ?? "finished";
  const requested = Array.isArray(video.requested_formats) ? video.requested_formats.filter(isObject) : null;
  const chosen: FormatJson[] = requested ?? (video.format_id ? [video] : []);
  // With --ignore-no-formats-error a refusal is only a warning, and the answer has nothing to download.
  if (state === "finished" && (!chosen.length || !video.channel_id)) throw refuse(stderr);
  const bytes = chosen.map((format) => positive(format.filesize) || positive(format.filesize_approx));
  const picture = chosen.find((format) => format.vcodec !== "none" && positive(format.width) && positive(format.height));
  return {
    videoId: id,
    title: cleanText(text(video.title)),
    channel: cleanText(text(video.channel) || text(video.uploader)),
    durationS: positive(video.duration),
    // One size missing would make the total far too small.
    bytes: bytes.length && bytes.every(Boolean) ? Math.round(bytes.reduce((sum, size) => sum + size, 0)) : null,
    state,
    video: picture
      ? { width: positive(picture.width), height: positive(picture.height), fps: positive(picture.fps) || positive(video.fps) }
      : null,
  };
}

/** Why this video cannot be downloaded yet, or null. */
export function stateProblem(info: LinkInfo): string | null {
  if (info.state === "live") return "This stream is still live. Come back when it has ended.";
  if (info.state === "processing") return "YouTube is still preparing this stream. Try again in a few hours.";
  if (info.state === "upcoming") return "This stream has not started yet. Come back after it has ended.";
  return null;
}

/** The size of the video, or a guess from its length when YouTube gives none. */
export const expectedBytes = (info: Pick<LinkInfo, "bytes" | "durationS">): number =>
  info.bytes ?? info.durationS * GUESS_BYTES_PER_S;

/**
 * Free space that a download needs: picture and sound are joined, so the video is there twice for a
 * while. `have` is what is downloaded already.
 */
export const spaceNeeded = (info: Pick<LinkInfo, "bytes" | "durationS">, have = 0): number =>
  Math.max(0, 2 * expectedBytes(info) - have) + SPARE_BYTES;
